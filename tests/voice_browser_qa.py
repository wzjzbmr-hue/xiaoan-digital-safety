"""Actual clickable S0 voice UI checks and screenshot evidence. No real media/API."""
from pathlib import Path
import argparse
import hashlib
import json
import os
import sys

if os.environ.get('PLAYWRIGHT_PYTHON_PATH'):
    sys.path.insert(0, os.environ['PLAYWRIGHT_PYTHON_PATH'])
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--base-url', default='http://127.0.0.1:4371/design/')
parser.add_argument('--output', type=Path, default=Path('test-results/voice'))
args = parser.parse_args()
(args.output / 'states').mkdir(parents=True, exist_ok=True)
checks, states, errors, network = [], [], [], []
visit = 0
def source_hashes():
    return {str(path).replace('\\', '/'): hashlib.sha256(path.read_bytes()).hexdigest()
        for base in ('src', 'design') for path in sorted(Path(base).rglob('*')) if path.is_file()}
source_snapshot = source_hashes()

def check(ok, name, details=None):
    checks.append({'check': name, 'passed': bool(ok), 'details': details})
    if not ok:
        print('FAIL: ' + name, flush=True)

def ready(page, voice=False):
    global visit
    visit += 1
    page.goto(args.base_url + '?ui-review=' + str(visit) + ('#/voice' if voice else '#/workspace'))
    page.locator('.review-bar').wait_for()

def example(page, name):
    page.locator('.voice-preview-controls summary').click()
    page.locator('[data-action="preview-utterance"][data-id="' + name + '"]').click()

def final(page):
    page.locator('[data-asr-state="final"]').wait_for()

def transcript(page, text):
    page.wait_for_function('(expected) => document.querySelector("[data-live-asr]")?.textContent === expected', arg=text, polling=25)

def output(page):
    page.locator('[data-output-phase="playing"]').wait_for()

def answer_count(page):
    small = page.locator('.voice-room-actions [data-action="voice-history"] small')
    return int(small.inner_text()) if small.count() else 0

def capture(page, identifier, title):
    file = args.output / 'states' / (identifier + '.png')
    page.screenshot(path=str(file), full_page=False)
    states.append({'id': identifier, 'title': title, 'file': str(file), 'sha256': hashlib.sha256(file.read_bytes()).hexdigest(),
        'url': page.url, 'viewport': page.viewport_size,
        'asr': page.locator('[data-live-asr]').inner_text() if page.locator('[data-live-asr]').count() else None,
        'captionState': page.locator('[data-output-status]').inner_text() if page.locator('[data-output-status]').count() else None})

def bounded(page, selector):
    rect = page.locator(selector).bounding_box()
    return bool(rect and rect['height'] > 0 and rect['y'] >= 0 and rect['y'] + rect['height'] <= page.viewport_size['height'] + 1)

with sync_playwright() as pw:
    executable = os.environ.get('BROWSER_EXECUTABLE')
    if not executable and os.name == 'nt':
        executable = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
    browser = pw.chromium.launch(**({'executable_path': executable} if executable else {}), headless=True)
    context = browser.new_context(viewport={'width': 1440, 'height': 900})
    context.add_init_script("window.__previewMediaRequests=0;if(navigator.mediaDevices){navigator.mediaDevices.getUserMedia=async()=>{window.__previewMediaRequests++;throw new Error('UI preview forbids capture')}}")
    origin = args.base_url.split('/design/')[0]
    def route(request):
        url = request.request.url
        if url.startswith((origin + '/', 'data:', 'blob:')):
            if '/api/' in url:
                network.append(url)
            request.continue_()
        else:
            network.append(url)
            request.abort()
    context.route('**/*', route)
    page = context.new_page()
    page.on('pageerror', lambda error: errors.append(str(error)))
    try:
        ready(page)
        capture(page, 'workspace', '工作台入口')
        page.locator('#composer').fill('保留的工作台草稿')
        page.locator('[data-action="start-voice"]').click()
        check(page.locator('.voice-experience').is_visible() and page.locator('.sidebar').count() == 0, 'one-click-full-screen-voice')
        check(bounded(page, '.voice-dock'), 'full-screen-ASR-dock-visible')
        check(bounded(page, '.voice-mini-chat') and page.locator('.voice-mini-chat-empty').is_visible(), 'persistent-chat-visible-even-before-first-message')
        check(page.locator('.voice-mini-chat').evaluate('(node)=>getComputedStyle(node).opacity==="1" && getComputedStyle(node).backgroundColor.includes("0.87")'), 'chat-transparency-affects-background-only')
        capture(page, 'voice-idle', '全屏数字人 · 等待输入')
        example(page, 'knowledge')
        transcript(page, '巡检记路')
        check(answer_count(page) == 0, 'partial-does-not-submit')
        check(page.locator('.voice-mini-chat .message-user').count() == 0, 'ASR-partial-is-not-fake-chat-history')
        capture(page, 'asr-partial', '临时识别 · 巡检记路')
        transcript(page, '巡检记录')
        check(page.locator('[data-asr-state]').get_attribute('data-asr-state') == 'partial', 'revision-replaces-before-final')
        capture(page, 'asr-revised', '临时修订 · 巡检记录')
        final(page)
        capture(page, 'asr-final', '整句确认 · 本轮已受理')
        output(page)
        check(answer_count(page) == 1, 'one-final-one-answer')
        check(page.locator('.voice-mini-chat .message-user').count() == 1 and page.locator('.voice-mini-chat .message-assistant').count() == 1, 'persistent-chat-shows-both-sides')
        page.locator('.voice-mini-chat [data-action="open-source"]').first.click()
        page.locator('mark').first.wait_for()
        page.keyboard.press('Escape')
        page.locator('[role="dialog"]').wait_for(state='hidden')
        check(page.evaluate('!!document.activeElement.closest(".voice-mini-chat") && document.activeElement.dataset.action==="open-source"'), 'inline-source-returns-focus-to-visible-original-control')
        capture(page, 'voice-answer', '极简字幕 · 示例回答')
        page.locator('.voice-answer-region [data-action="pause-output"]').click()
        paused = page.locator('[data-output-text]').inner_text()
        page.wait_for_timeout(260)
        check(page.locator('[data-output-text]').inner_text() == paused, 'pause-keeps-caption-position')
        capture(page, 'output-paused', '字幕回放已暂停')
        page.locator('[data-action="voice-history"]').first.click()
        check(page.locator('.voice-history-drawer').is_visible(), 'minimal-subtitle-opens-full-history')
        capture(page, 'history-source', '历史回答 · 规章引用')
        page.locator('.voice-history-drawer [data-action="open-source"]').first.click()
        check(page.locator('mark').first.inner_text() == '巡检记录应包含检查时间、地点、发现事项、处理状态和记录人。', 'history-citation-full-quote')
        check('第一章 · 第二条' in page.locator('.source-metadata').inner_text(), 'history-citation-location')
        capture(page, 'evidence', '完整原文依据 · 章节条款')
        page.keyboard.press('Escape')
        page.locator('.voice-history-drawer').wait_for()
        check(page.evaluate('!!document.activeElement.closest(".voice-history-drawer")'), 'source-returns-to-dialog-not-background-chat-copy')
        check('paused' == page.locator('[data-output-text]').get_attribute('data-output-phase'), 'source-reader-preserves-playback-pause')
        page.locator('.voice-history-drawer [data-action="stop-output"]').click()
        before = answer_count(page)
        page.locator('.voice-history-drawer [data-action="play-output"]').click()
        page.locator('.voice-history-drawer [data-action="pause-output"]').wait_for()
        check(answer_count(page) == before, 'history-replay-does-not-create-answer')
        page.locator('.voice-history-drawer [data-action="pause-output"]').click()
        page.locator('.voice-history-drawer [data-action="resume-output"]').click()
        check('字幕回放中' in page.locator('.voice-history-drawer [data-history-output-status]').last.inner_text(), 'rich-history-replay-controls')
        capture(page, 'history-replay', '历史字幕回放 · 原回答不变')
        page.keyboard.press('Escape')
        page.locator('.voice-history-drawer').wait_for(state='hidden')
        before = answer_count(page)
        page.locator('.voice-mini-chat [data-action="stop-output"]').click()
        page.locator('.voice-mini-chat [data-action="play-output"]').click()
        check(answer_count(page) == before, 'inline-history-replay-does-not-create-an-answer')
        before = answer_count(page)
        example(page, 'open-bi')
        transcript(page, '打开BI')
        check(page.locator('.voice-bi-main').count() == 0, 'partial-open-command-does-not-navigate')
        page.locator('.voice-bi-main').wait_for()
        check(answer_count(page) == before, 'final-BI-control-is-not-an-extra-question')
        check(bounded(page, '.voice-dock'), 'BI-retains-visible-ASR-dock')
        chart_box = page.locator('.voice-bi-main .dashboard-chart').bounding_box()
        panel_box = page.locator('.voice-bi-main').bounding_box()
        check(chart_box['y'] + chart_box['height'] <= panel_box['y'] + panel_box['height'] + 1, 'desktop-BI-overview-chart-fully-visible')
        capture(page, 'bi-open', '语音呼出BI · 语音条持续显示')
        page.locator('#unit-filter').select_option('电气三班')
        check('电气三班' in page.locator('[data-voice-context]').inner_text(), 'BI-visible-data-in-context')
        check(bounded(page, '.voice-mini-chat'), 'BI-keeps-persistent-chat-visible')
        page.locator('[data-mini-chat-scroll]').evaluate('(node)=>node.scrollTop=0')
        capture(page, 'bi-filtered', 'BI筛选 · 电气三班上下文')
        example(page, 'analyze-bi')
        transcript(page, '分析当前看板数句')
        capture(page, 'bi-asr', 'BI中边说边识别')
        final(page)
        output(page)
        check('电气三班' in page.locator('[data-voice-context]').inner_text(), 'analysis-still-bound-to-selected-scope')
        check(page.locator('[data-mini-chat-scroll]').evaluate('(node)=>node.scrollTop<5'), 'new-voice-answer-does-not-pull-old-chat-reading-to-bottom')
        check(page.locator('.voice-mini-chat .message-rich-chart').count() == 1, 'inline-chat-renders-answer-chart')
        capture(page, 'bi-answer', 'BI分析 · 极简字幕')
        page.locator('[data-action="voice-history"]').first.click()
        chart = page.locator('.voice-history-drawer .message-rich-chart').last
        chart.scroll_into_view_if_needed()
        check('电气三班' in chart.inner_text(), 'history-renders-original-chart-scope')
        check(chart.locator('svg title').count() == 1, 'history-chart-is-semantic-SVG')
        ids = page.locator('[id]').evaluate_all('(nodes)=>nodes.map(node=>node.id)')
        check(len(ids) == len(set(ids)), 'inline-and-expanded-charts-have-unique-document-ids')
        capture(page, 'history-chart', '历史回答 · 图表保持原数据范围')
        page.keyboard.press('Escape')
        page.locator('.voice-history-drawer').wait_for(state='hidden')
        page.locator('#unit-filter').select_option('全部单位')
        page.locator('[data-action="voice-history"]').first.click()
        check('电气三班' in page.locator('.voice-history-drawer .message-rich-chart').last.inner_text(), 'filter-change-does-not-rewrite-old-chart')
        page.keyboard.press('Escape')
        page.locator('.voice-history-drawer').wait_for(state='hidden')
        example(page, 'close-bi')
        page.locator('.voice-stage-person').wait_for()
        check(page.locator('[data-live-asr]').inner_text() == '退出BI看板', 'voice-exit-keeps-final-transcript')
        check('全部单位' in page.locator('[data-voice-context]').inner_text(), 'voice-exit-preserves-latest-data-context')
        capture(page, 'voice-after-bi', '退出BI · 回到人物并保留上下文')
        page.locator('.voice-preview-controls summary').click()
        page.locator('#voice-preview-input').fill('刚才这些数据的待复核事项有多少？')
        page.locator('#voice-preview-form button').click()
        final(page)
        output(page)
        check(answer_count(page) == 3, 'question-after-BI-exit-uses-same-conversation')
        page.locator('[data-action="voice-history"]').first.click()
        charts = page.locator('.voice-history-drawer .message-rich-chart')
        check(charts.count() == 2 and '全部单位' in charts.last.inner_text() and '电气三班' in charts.first.inner_text(), 'old-and-current-context-charts-coexist')
        svg_ids = page.locator('.voice-history-drawer svg[id],.voice-history-drawer svg title,.voice-history-drawer svg desc').evaluate_all('(nodes)=>nodes.map(node=>node.id).filter(Boolean)')
        check(len(svg_ids) == len(set(svg_ids)), 'rich-history-SVG-ids-unique')
        page.locator('[data-mini-chat-scroll]').evaluate('(node)=>node.scrollTop=0')
        page.locator('.voice-history-scroll').evaluate('(node)=>node.scrollTop=0')
        page.locator('.voice-history-drawer [data-action="play-output"]').first.click()
        check(page.locator('[data-mini-chat-scroll]').evaluate('(node)=>node.scrollTop<5') and page.locator('.voice-history-scroll').evaluate('(node)=>node.scrollTop<5'), 'inline-and-expanded-history-keep-independent-old-reading-positions')
        inline = page.locator('.voice-mini-chat .message-assistant').evaluate_all('(nodes)=>nodes.map(node=>({id:node.dataset.messageId,text:node.querySelector("[data-message-body]").textContent}))')
        expanded = page.locator('.voice-history-drawer .message-assistant').evaluate_all('(nodes)=>nodes.map(node=>({id:node.dataset.messageId,text:node.querySelector("[data-message-body]").textContent}))')
        check(inline == expanded, 'both-message-hosts-show-the-same-answer-content')
        page.keyboard.press('Escape')
        page.locator('.voice-history-drawer').wait_for(state='hidden')
        example(page, 'knowledge')
        transcript(page, '巡检记路')
        before = answer_count(page)
        page.locator('[data-action="toggle-mic"]').click()
        muted_text = page.locator('[data-live-asr]').inner_text()
        page.wait_for_timeout(650)
        check(page.locator('[data-asr-state]').get_attribute('data-asr-state') == 'cancelled' and page.locator('[data-live-asr]').inner_text() == muted_text, 'mute-cancels-partial-and-late-revisions')
        check(answer_count(page) == before, 'cancelled-utterance-never-submits')
        capture(page, 'voice-muted', '静音 · 取消当前临时语句')
        page.locator('[data-action="toggle-mic"]').click()
        example(page, 'knowledge')
        transcript(page, '巡检记路')
        page.locator('[data-action="interrupt-voice"]').click()
        capture(page, 'voice-interrupted', '打断 · 保留已有回答')
        check(page.locator('[data-asr-state]').get_attribute('data-asr-state') == 'cancelled', 'interrupt-cancels-partial')
        page.locator('[data-action="workspace"]').click()
        check(page.locator('#composer').input_value() == '保留的工作台草稿', 'full-screen-return-preserves-original-draft')
        capture(page, 'workspace-voice', '工作台 · 语音仍保持')
        page.locator('.composer [data-action="voice-fullscreen"]').click()
        check(page.locator('.voice-experience').is_visible(), 'one-click-return-to-full-screen')
        page.locator('[data-action="end-voice"]').click()
        check(page.locator('.voice-experience').count() == 0, 'end-voice-returns-to-workspace')
        capture(page, 'voice-ended', '语音结束 · 会话历史仍在')
        page.go_back()
        check(page.locator('.voice-experience').count() == 0, 'browser-back-does-not-restart-ended-call')
        page.locator('[data-action="design-help"]').click()
        page.locator('[data-action="scenario"][data-scenario="media-error"]').click()
        check(page.locator('.person-unavailable').is_visible(), 'avatar-unavailable-state')
        capture(page, 'avatar-error', '人物不可用 · 问答与BI仍可用')
        example(page, 'open-bi')
        page.locator('.voice-bi-main').wait_for()
        check(bounded(page, '.voice-dock'), 'avatar-failure-does-not-block-BI-or-ASR')
        capture(page, 'bi-avatar-error', '人物不可用 · BI与语音条仍可用')
        ready(page)
        page.locator('[data-action="starter"][data-id="image"]').click()
        page.locator('.message-assistant [data-action="suggestion"]').first.wait_for()
        capture(page, 'image-answer', '图片回答 · 同一会话')
        page.locator('[data-action="open-image"]').first.click()
        page.locator('.large-image img').wait_for()
        capture(page, 'image-detail', '现场图片详情')
        for width, height in [(390, 844), (1280, 640)]:
            page.set_viewport_size({'width': width, 'height': height})
            ready(page, voice=True)
            check(bounded(page, '.voice-dock'), 'responsive-voice-dock-in-viewport', [width, height])
            check(bounded(page, '.voice-mini-chat') and page.locator('.voice-mini-chat').bounding_box()['y'] + page.locator('.voice-mini-chat').bounding_box()['height'] <= page.locator('.voice-dock').bounding_box()['y'], 'responsive-chat-visible-without-covering-ASR', [width, height])
            check(page.locator('.voice-person-figure img').bounding_box()['height'] > 20, 'responsive-avatar-remains-visible', [width, height])
            check(page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'), 'responsive-voice-no-page-overflow', [width, height])
            capture(page, f'voice-{width}', f'全屏语音 · {width}px布局')
            page.locator('.voice-room-actions [data-action="dashboard"]').click()
            check(bounded(page, '.voice-dock'), 'responsive-BI-dock-in-viewport', [width, height])
            check(bounded(page, '.voice-mini-chat'), 'responsive-BI-chat-stays-visible', [width, height])
            check(page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'), 'responsive-BI-no-page-overflow', [width, height])
            capture(page, f'bi-{width}', f'BI与语音条 · {width}px布局')
        check(page.evaluate('window.__previewMediaRequests') == 0, 'voice-preview-never-requests-microphone')
        check(not network, 'voice-preview-no-external-or-real-API-requests', network)
        check(not errors, 'voice-preview-no-browser-runtime-errors', errors)
        check(source_snapshot == source_hashes(), 'runtime-source-stable-during-browser-checks')
    except Exception as error:
        check(False, 'unexpected-voice-browser-failure', str(error))
        page.screenshot(path=str(args.output / 'failure.png'), full_page=False)
    finally:
        browser.close()

receipt = {'scope': 'S0 UI design preview; synthetic ASR and silent caption playback only', 'sourceSnapshot': source_snapshot, 'checks': len(checks),
    'passed': sum(row['passed'] for row in checks), 'failures': [row for row in checks if not row['passed']], 'checks_detail': checks, 'states': states}
(args.output / 'browser-qa.json').write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({key: receipt[key] for key in ('scope', 'checks', 'passed', 'failures')}, ensure_ascii=False, indent=2))
sys.exit(0 if not receipt['failures'] else 1)
