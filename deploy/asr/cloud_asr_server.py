import asyncio
import json
import logging
import os
import time
import uuid
import signal
from experience_log import logger as experience_log,SessionAudit

import websockets
from websockets.exceptions import ConnectionClosedOK

HOST = os.environ.get("ASR_HOST", "127.0.0.1")
PORT = int(os.environ.get("ASR_PORT", "8792"))
API_KEY = os.environ.get("DASHSCOPE_API_KEY", "").strip()
WORKSPACE = os.environ.get("DASHSCOPE_WORKSPACE", "ws-fx7hfqm6x499qick").strip()
UPSTREAM_URL = os.environ.get(
    "DASHSCOPE_WS_URL",
    f"wss://{WORKSPACE}.cn-beijing.maas.aliyuncs.com/api-ws/v1/inference",
)
MODEL = "qwen-audio-3.1-asr-flash-message"
MAX_SESSIONS = int(os.environ.get("ASR_MAX_SESSIONS", "2"))
MAX_SESSION_SECONDS = int(os.environ.get("ASR_MAX_SESSION_SECONDS", "600"))

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s",
)
log = logging.getLogger("avatar-cloud-asr")
sessions = set()


def task_message(action, task_id, payload=None):
    return json.dumps(
        {
            "header": {
                "action": action,
                "task_id": task_id,
                "streaming": "duplex",
            },
            "payload": payload or {"input": {}},
        },
        ensure_ascii=False,
    )


def run_task(task_id):
    return task_message(
        "run-task",
        task_id,
        {
            "task_group": "audio",
            "task": "asr",
            "function": "recognition",
            "model": MODEL,
            "parameters": {
                "sample_rate": 16000,
                "format": "pcm",
                "intermediate_result_enabled": True,
                "disfluency_removal_enabled": True,
                "language_hints": ["zh"],
                "heartbeat": True,
                "vad_model": "near_meeting_16k",
                "max_sentence_silence": 800,
            },
            "input": {
                "context": [
                    {
                        "role": "user",
                        "content": [{"type": "input_text", "text": "你好"}],
                    },
                    {
                        "role": "assistant",
                        "content": [
                            {
                                "type": "text",
                                "text": "你好，我是栩生数字人助手，可以回答关于数字人、知识库和语音功能的问题。",
                            }
                        ],
                    },
                ]
            },
        },
    )


async def send_json(socket, message, audit=None):
    if audit:
        audit.record('asr.output',type=message.get('type'),text=message.get('text'),utteranceId=str(message.get('sentenceId','')),state=message.get('state'),message=message.get('message'),engine=message.get('engine'))
        message=audit.wire(message)
    await socket.send(json.dumps(message, ensure_ascii=False))


async def wait_until_started(upstream):
    while True:
        message = json.loads(await asyncio.wait_for(upstream.recv(), timeout=25))
        event = message.get("header", {}).get("event")
        if event == "task-started":
            return
        if event == "task-failed":
            header = message.get("header", {})
            raise RuntimeError(header.get("error_message") or "云端识别任务启动失败")


async def browser_to_upstream(browser, upstream, task_id, state):
    try:
        async for message in browser:
            if isinstance(message, bytes):
                if len(message) > 65536:
                    raise RuntimeError("音频数据块过大")
                if message:
                    await upstream.send(message)
                continue
            try:
                command = json.loads(message)
            except (TypeError, json.JSONDecodeError):
                continue
            if command.get("type") == "end":
                await upstream.send(task_message("finish-task", task_id))
                state["ending"] = True
                return
    except ConnectionClosedOK:
        return


async def upstream_to_browser(browser, upstream, audit=None):
    async for raw in upstream:
        message = json.loads(raw)
        header = message.get("header", {})
        event = header.get("event")
        if event == "task-failed":
            log.warning("ASR task failed: %s", header.get("error_message") or event)
            await send_json(
                browser,
                {
                    "type": "error",
                    "message": header.get("error_message") or "云端识别任务失败，请重试。",
                },audit,
            )
            return
        if event == "task-finished":
            await send_json(browser, {"type": "finished"},audit)
            return
        if event != "result-generated":
            continue
        payload = message.get("payload") or {}
        sentence = (payload.get("output") or {}).get("sentence") or {}
        text = str(sentence.get("text") or "").strip()
        if sentence.get("heartbeat"):continue
        final = bool(sentence.get("sentence_end"))
        if audit:audit.record('asr.final.raw' if final else 'asr.partial.raw',text=str(sentence.get('text') or ''),utteranceId=str(sentence.get('sentence_id','')),audioStartMs=sentence.get('begin_time'),audioEndMs=sentence.get('end_time'),confidence=sentence.get('confidence'))
        if not text:continue
        await send_json(
            browser,
            {
                "type": "result" if final else "partial",
                "text": text,
                "sentenceId": sentence.get("sentence_id"),
            },audit,
        )


async def handle_browser(browser):
    sessions.add(browser)
    upstream = None
    tasks = []
    state = {"ending": False}
    started = time.monotonic()
    audit=SessionAudit(experience_log,browser.request.path);audit.record('asr.session.start',build=os.environ.get('EXPERIENCE_BUILD','unknown'))
    try:
        upstream = await websockets.connect(
            UPSTREAM_URL,
            additional_headers={"Authorization": f"bearer {API_KEY}"},
            open_timeout=20,
            close_timeout=5,
            ping_interval=20,
            ping_timeout=20,
            max_size=2 * 1024 * 1024,
        )
        task_id = uuid.uuid4().hex
        await upstream.send(run_task(task_id))
        await wait_until_started(upstream)
        await send_json(browser, {"type": "ready", "engine": MODEL},audit)
        log.info("ASR session started")

        sender = asyncio.create_task(browser_to_upstream(browser, upstream, task_id, state))
        receiver = asyncio.create_task(upstream_to_browser(browser, upstream,audit))
        tasks = [sender, receiver]
        done, _ = await asyncio.wait(
            tasks,
            timeout=MAX_SESSION_SECONDS,
            return_when=asyncio.FIRST_COMPLETED,
        )
        if not done:
            await send_json(browser, {"type": "error", "message": "本次识别已达到时长上限，请重新开始。"},audit)
            return
        if sender in done:
            error = sender.exception()
            if error:
                raise error
            if state["ending"]:
                await asyncio.wait_for(receiver, timeout=20)
            else:
                receiver.cancel()
        else:
            error = receiver.exception()
            if error:
                raise error
            sender.cancel()
    except (websockets.exceptions.ConnectionClosed, asyncio.CancelledError):
        pass
    except Exception as error:
        audit.record('asr.error',errorType=type(error).__name__,message=str(error));log.warning('ASR session failed: %s',type(error).__name__)
        try:
            await send_json(browser, {"type": "error", "message": str(error) if isinstance(error, ValueError) else "云端识别暂时不可用，请稍后重试。"},audit)
        except Exception:
            pass
    finally:
        for task in tasks:
            task.cancel()
        if upstream is not None:
            await upstream.close()
        audit.record('asr.session.end',durationMs=round((time.monotonic()-started)*1000,3))
        sessions.discard(browser)
        log.info("ASR session ended after %.1fs", time.monotonic() - started)


async def guarded_handler(browser):
    if len(sessions) >= MAX_SESSIONS:
        await browser.close(code=1013, reason="Too many recognition sessions")
        return
    await handle_browser(browser)


async def main():
    if not API_KEY.startswith("sk-"):
        raise RuntimeError("DASHSCOPE_API_KEY is missing or invalid")
    async with websockets.serve(
        guarded_handler,
        HOST,
        PORT,
        ping_interval=20,
        ping_timeout=20,
        close_timeout=5,
        max_size=128 * 1024,
    ):
        log.info("Cloud ASR proxy listening on %s:%s", HOST, PORT)
        await asyncio.Future()


if __name__ == "__main__":
    def terminate(*args):raise SystemExit(0)
    signal.signal(signal.SIGTERM,terminate)
    try:asyncio.run(main())
    finally:experience_log.flush()
