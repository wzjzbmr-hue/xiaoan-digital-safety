"""S1 browser checks against an explicitly testMode isolated HTTP server; never cloud."""
from pathlib import Path
import argparse
import hashlib
import json
import os
import sys
import time

if os.environ.get("PLAYWRIGHT_PYTHON_PATH"):
    sys.path.insert(0, os.environ["PLAYWRIGHT_PYTHON_PATH"])
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--base-url", default="http://127.0.0.1:4383/app/")
parser.add_argument("--output", type=Path, default=Path("test-results/backend-ui"))
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)
checks, errors, forbidden, screenshots, submissions, run_checks = [], [], [], [], [], []
quote = "作业前必须核对设备名称和编号，并按规定履行许可手续。"
document = "第一章 总则\n第一条 作业要求\n" + quote + "\n<img src=x onerror=alert('untrusted')>\n"
root = Path(__file__).resolve().parent.parent
def client_snapshot():
    names = [*sorted((root / "app").glob("*")), root / "design/styles.css"]
    return {file.relative_to(root).as_posix(): hashlib.sha256(file.read_bytes()).hexdigest()
            for file in names if file.is_file()}
snapshot_before = client_snapshot()

def check(value, name, details=None):
    checks.append({"check": name, "passed": bool(value), "details": details})
    if not value:
        print("FAIL: " + name, flush=True)

def capture(page, name):
    file = args.output / (name + ".png")
    page.screenshot(path=str(file), full_page=False)
    screenshots.append({"id": name, "file": str(file), "sha256": hashlib.sha256(file.read_bytes()).hexdigest(), "viewport": page.viewport_size})

def wait_ready(page):
    page.wait_for_function("() => window.XIAOAN_APP_READY === true")

def send(page, question):
    page.locator("#composer").fill(question)
    page.locator("#composer").press("Enter")

def completed(page, count):
    page.wait_for_function("""count => {
      const answers=[...document.querySelectorAll('.message-assistant')];
      return answers.length>=count && answers.at(-1).querySelectorAll('[data-action="suggestion"]').length===3 &&
        !document.querySelector('#send-button')?.textContent.includes('停止');
    }""", arg=count)

def upload(page, name, text):
    with page.expect_file_chooser() as chooser:
        page.locator('[data-action="upload"]').click()
    chooser.value.set_files({"name": name, "mimeType": "text/markdown", "buffer": text.encode("utf-8")})
    page.locator(".app-resource-chip").filter(has_text=name).wait_for()

with sync_playwright() as pw:
    executable = os.environ.get("BROWSER_EXECUTABLE")
    if not executable and os.name == "nt":
        executable = "C:/Program Files/Google/Chrome/Application/chrome.exe"
    browser = pw.chromium.launch(**({"executable_path": executable} if executable else {}), headless=True)
    context = browser.new_context(viewport={"width": 1440, "height": 900})
    context.set_default_timeout(20000)
    context.add_init_script("""window.__mediaRequests=0;if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{window.__mediaRequests++;throw new Error('S1 must not request media')};
    window.__testTurnControllers=[];const originalFetch=window.fetch.bind(window);window.fetch=(url,options={})=>{if(String(url).endsWith('/turns')){const control=new AbortController();if(options.signal)options.signal.addEventListener('abort',()=>control.abort(),{once:true});window.__testTurnControllers.push(control);return originalFetch(url,{...options,signal:control.signal})}return originalFetch(url,options)};""")
    origin = args.base_url.split("/app/")[0]
    def routing(route):
        url = route.request.url
        if not url.startswith((origin + "/", "data:", "blob:")) or "/design/" in url and not url.endswith("/design/styles.css"):
            forbidden.append(url)
            route.abort()
        else:
            route.continue_()
    context.route("**/*", routing)
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    def observed(request):
        if request.method == "GET" and "/api/runs/" in request.url:
            run_checks.append(request.url)
        if request.method == "POST" and request.url.endswith("/turns"):
            submissions.append({"url": request.url, "body": request.post_data_json})
    page.on("request", observed)
    permitted = False
    try:
        page.goto(args.base_url)
        wait_ready(page)
        status = page.request.get(origin + "/api/status").json()
        permitted = status.get("testMode") is True and status.get("capabilities", {}).get("text") is True
        if not permitted:
            raise RuntimeError("Refusing automated submissions: isolated testMode text server required.")
        check(page.locator("[data-home-page]").is_visible(), "real-app-default-HOME")
        check(page.locator(".home-entry-actions button").first.get_attribute("data-action") == "voice", "voice-remains-primary-but-explicitly-unavailable")
        page.locator(".home-entry-actions [data-action=voice]").click()
        check("尚未接入" in page.locator('[role="dialog"]').inner_text(), "S2-unavailable-does-not-fake-connection")
        page.keyboard.press("Escape")
        capture(page, "home-1440")
        page.locator(".home-entry-actions [data-action=workspace]").click()
        page.locator("#composer").wait_for()
        upload(page, "A-合成作业要求.md", document)
        send(page, "根据这份资料，作业前要核对什么？")
        completed(page, 1)
        check(page.locator(".message-assistant").last.locator("[data-action=suggestion]").count() == 3, "same-message-answer-and-three-suggestions")
        check(quote in page.locator(".message-assistant").last.inner_text(), "answer-from-isolated-provider-not-design-fixture")
        page.locator("[data-action=source]").last.click()
        page.locator('[role="dialog"]').wait_for()
        check(page.locator("mark").first.inner_text() == quote, "source-highlights-complete-exact-basis")
        check("第一章" in page.locator(".source-metadata").inner_text() and "第一条" in page.locator(".source-metadata").inner_text(), "source-has-actual-chapter-article")
        check(page.locator(".evidence-text img").count() == 0, "untrusted-document-is-text-not-executable-HTML")
        capture(page, "source-1440")
        page.keyboard.press("Escape")
        check(page.evaluate("document.activeElement.dataset.action") == "source", "source-close-restores-focus")
        page.locator("#composer").fill("保留尚未发送的草稿")
        page.locator(".message-assistant").last.locator("[data-action=suggestion]").first.click()
        completed(page, 2)
        check(page.locator("#composer").input_value() == "保留尚未发送的草稿", "suggestion-preserves-draft")
        check(page.locator(".app-resource-chip").count() == 1, "resource-persists-through-followup")
        first_url = submissions[0]["url"].removesuffix("/turns")
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            saved = page.request.get(first_url).json()["conversation"]
            if saved["draft"] == "保留尚未发送的草稿":
                break
            page.wait_for_timeout(50)
        check(saved["draft"] == "保留尚未发送的草稿", "draft-reaches-server")
        page.reload()
        wait_ready(page)
        check(page.locator("#composer").input_value() == "保留尚未发送的草稿", "refresh-restores-current-conversation-and-draft")
        check(page.locator(".message-assistant").count() == 2 and page.locator(".app-resource-chip").count() == 1, "refresh-restores-history-and-resources")
        send(page, "慢速：继续分析原资料要求。")
        page.locator("#send-button[data-action=stop]").wait_for()
        page.locator(".message-assistant").last.locator("[data-message-body]").filter(has_text="作").wait_for()
        page.locator("#send-button[data-action=stop]").click()
        page.locator(".message-assistant").last.locator("[data-action=retry]").wait_for()
        check("已停止" in page.locator(".message-assistant").last.inner_text(), "cancel-status-is-authoritative")
        original_run = submissions[-1]["body"]
        page.locator(".app-resource-chip [data-action=remove-resource]").click()
        page.locator(".app-resource-chip").wait_for(state="hidden")
        upload(page, "B-后续资料.md", "这是后续的新资料，不能替换原轮重试的资料快照。")
        page.locator(".message-assistant").last.locator("[data-action=retry]").click()
        completed(page, 4)
        check(bool(submissions[-1]["body"].get("retryRunId")) and submissions[-1]["body"]["question"] == original_run["question"], "retry-uses-original-run-and-question")
        check("A-合成作业要求" in page.locator(".message-assistant").last.inner_text(), "retry-retains-A-after-A-detach-and-B-upload")
        page.evaluate("""() => {
          window.__metadataProgress = [];
          const collect = records => {
            for (const record of records) for (const node of record.addedNodes) {
              if (node.nodeType !== Node.ELEMENT_NODE) continue;
              const notices = node.matches('[data-progress-notice]') ? [node] : [...node.querySelectorAll('[data-progress-notice]')];
              for (const notice of notices) window.__metadataProgress.push({code: notice.dataset.progressCode, text: notice.textContent});
            }
          };
          window.__metadataObserver = new MutationObserver(collect);
          window.__metadataObserver.observe(document.getElementById('app'), {childList: true, subtree: true});
        }""")
        send(page, "建议失败：说明本轮信息。")
        page.locator(".message-assistant").last.locator(".app-suggestion-note.failed").wait_for()
        check("本轮回答已完成" in page.locator(".message-assistant").last.inner_text() and bool(page.locator(".message-assistant").last.locator("[data-message-body]").inner_text()), "suggestion-failure-keeps-completed-answer")
        progress = page.evaluate("() => {window.__metadataObserver.disconnect(); return window.__metadataProgress;}")
        check(any(item["code"] == "VERIFYING_METADATA" and "核验原文" in item["text"] for item in progress), "metadata-progress-notice-rendered-without-timing-assumptions")
        check(page.locator("[data-submission] [data-progress-notice]").count() == 0, "answer-completion-clears-progress-notice")
        send(page, "测试失败：展示实际上游失败。")
        page.locator(".message-assistant").last.locator("[data-action=retry]").wait_for()
        check("未完成" in page.locator(".message-assistant").last.inner_text() or "失败" in page.locator(".message-assistant").last.inner_text(), "provider-failure-visible-with-original-retry")
        old_id = first_url.rsplit("/", 1)[-1]
        send(page, "慢速：独立完成这个原会话问题。")
        page.locator("#send-button[data-action=stop]").wait_for()
        page.locator("[data-action=new-chat]").click()
        page.locator(".app-empty").wait_for()
        send(page, "新会话自由问题，不能混入上一轮内容。")
        completed(page, 1)
        check(page.locator(".message-user").count() == 1, "late-old-stream-never-writes-new-conversation")
        page.locator('[data-action=select-chat][data-id="' + old_id + '"]').click()
        page.wait_for_function("() => !document.querySelector('#send-button')?.textContent.includes('停止')")
        check("慢速：独立完成" in page.locator(".message-user").last.inner_text(), "navigation-keeps-old-stream-and-conversation")
        with page.expect_file_chooser() as original_upload:
            page.locator('[data-action="upload"]').click()
        page.locator("[data-action=new-chat]").click()
        page.locator(".app-empty").wait_for()
        original_upload.value.set_files({"name": "发起会话所属.md", "mimeType": "text/markdown", "buffer": "只归属文件选择器的原发起会话。".encode("utf-8")})
        page.wait_for_timeout(350)
        check(page.locator(".app-resource-chip").count() == 0, "upload-never-binds-to-newly-selected-conversation")
        page.locator('[data-action=select-chat][data-id="' + old_id + '"]').click()
        page.locator(".app-resource-chip").filter(has_text="发起会话所属.md").wait_for()
        check(True, "upload-belongs-to-original-launch-conversation")
        send(page, "慢速：断线后只核对一次状态。")
        page.locator("#send-button[data-action=stop]").wait_for()
        fail_reconciliation = {"once": True}
        def drop_once(route):
            if fail_reconciliation["once"] and route.request.method == "GET":
                fail_reconciliation["once"] = False
                route.abort("internetdisconnected")
            else:
                route.fallback()
        context.route("**/api/runs/*", drop_once)
        before_checks = len(run_checks)
        page.evaluate("window.__testTurnControllers.at(-1).abort()")
        page.locator(".submission-notice.is-uncertain").wait_for()
        page.wait_for_timeout(350)
        check(len(run_checks) == before_checks + 1, "disconnect-reconciles-once-without-background-polling")
        check("尚未确认" in page.locator(".submission-notice").inner_text(), "disconnect-is-not-falsely-marked-complete")
        page.locator("[data-action=check-run]").click()
        page.wait_for_function("() => !document.querySelector('.submission-notice.is-uncertain')")
        check("已停止" in page.locator(".message-assistant").last.inner_text(), "one-explicit-reconciliation-reads-server-cancelled-state")
        capture(page, "workspace-1440")
        page.set_viewport_size({"width": 390, "height": 844})
        page.locator("#composer").fill("手机端保留草稿")
        check(page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"), "390-no-page-overflow")
        rect = page.locator("#composer").bounding_box()
        check(rect["y"] + rect["height"] <= 844, "390-composer-remains-visible")
        capture(page, "workspace-390")
        check(page.locator('img[src*="avatar"],.voice-panel,.voice-experience').count() == 0, "S1-ordinary-page-has-no-avatar")
        check(page.evaluate("window.__mediaRequests") == 0, "S1-never-requests-microphone")
        check(not forbidden, "no-design-modules-or-external-browser-requests", forbidden)
        check(not errors, "no-browser-runtime-errors", errors)
        check(snapshot_before == client_snapshot(), "client-sources-stable-during-browser-QA")
    except Exception as error:
        check(False, "unexpected-browser-failure", str(error))
        page.screenshot(path=str(args.output / "failure.png"), full_page=False)
    finally:
        browser.close()

receipt = {"scope": "S1 actual browser + real local HTTP/persistence; isolated test provider only, no cloud validation",
    "clientSourceSnapshot": snapshot_before,
    "testModeConfirmed": permitted, "checks": len(checks), "passed": sum(row["passed"] for row in checks),
    "failures": [row for row in checks if not row["passed"]], "checks_detail": checks, "screenshots": screenshots}
(args.output / "browser-qa.json").write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({key: receipt[key] for key in ["scope", "checks", "passed", "failures"]}, ensure_ascii=False, indent=2))
sys.exit(0 if not receipt["failures"] else 1)
