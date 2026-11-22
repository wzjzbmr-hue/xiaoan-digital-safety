import { createWorkspace, currentConversation, reduceWorkspace } from '../src/ui/workspace.mjs';
import { renderWorkspace, renderMessages } from './render.mjs';
import { fixtures, previewAnswer } from './fixtures.mjs';
import { installPreviewNavigation, restorePresentation } from './navigation.mjs';
import { installVoicePreview } from './voice-preview.mjs';

let state = createWorkspace();
let scenario = 'normal';
let composing = false;
let noticeTimer;
let navigation;
let voicePreview;
let hadDialog = false;
let returnFocus;
let outerReturnFocus;
let previousDialogKey;
const timers = new Map();
const objectUrls = new Set();
const app = document.getElementById('app');
const fileInput = document.getElementById('file-input');
const toast = document.getElementById('toast');
const id = prefix => `${prefix}-${crypto.randomUUID()}`;
const viewFixtures = () => ({ ...fixtures, previewScenario: scenario, currentUnit: state.dashboard.unit, voiceOutput: state.voice.output, voiceActive: state.voice.active });

function notify(message) {
  clearTimeout(noticeTimer); toast.textContent = message; toast.hidden = false;
  noticeTimer = setTimeout(() => { toast.hidden = true; }, 3500);
}

function reconcileTimers() {
  const active = new Set(state.conversations.map(item => item.active?.runId).filter(Boolean));
  for (const [runId, timer] of timers) if (!active.has(runId)) {
    clearInterval(timer); timers.delete(runId);
  }
}

function surface(node) {
  return node.closest('.voice-mini-chat') ? 'mini' : node.closest('[role="dialog"]') ? 'dialog' : 'workspace';
}
function focusToken(node) {
  return node?.dataset?.action ? { data: { ...node.dataset }, surface: surface(node) } : null;
}
function restoreActionFocus(token, container = app) {
  if (!token) return false;
  const target = [...container.querySelectorAll('[data-action]')].find(node =>
    !node.closest('[inert]') && surface(node) === token.surface && Object.entries(token.data).every(([key, value]) => node.dataset[key] === value));
  target?.focus({ preventScroll: true });
  return Boolean(target);
}
function messageScrollers() {
  return [...app.querySelectorAll('[data-message-scroll]')].map(node => ({ node, key: surface(node) }));
}

function render() {
  const focused = document.activeElement;
  const focusedAction = focusToken(focused);
  const textarea = document.getElementById('composer');
  const restore = textarea === document.activeElement;
  const caret = restore ? [textarea.selectionStart, textarea.selectionEnd] : null;
  const scrolls = new Map(messageScrollers().map(({ node, key }) => [key, { top: node.scrollTop,
    follows: node.scrollHeight - node.scrollTop - node.clientHeight < 100 }]));
  app.innerHTML = renderWorkspace(state, viewFixtures());
  const input = document.getElementById('composer');
  if (restore && input && !state.overlay && !state.pendingNavigation) {
    input.focus({ preventScroll: true }); input.setSelectionRange(...caret);
  }
  for (const { node, key } of messageScrollers()) {
    const saved = scrolls.get(key);
    node.scrollTop = !saved || saved.follows ? node.scrollHeight : saved.top;
  }
  const dialog = app.querySelector('[role="dialog"]');
  const dialogKey = state.pendingNavigation ? 'navigation' : state.overlay?.type;
  if (dialog) {
    const candidates = hadDialog && previousDialogKey !== dialogKey ? [returnFocus, focusedAction] : [focusedAction, returnFocus];
    if (!candidates.some(token => restoreActionFocus(token, dialog))) dialog.querySelector('button, [href], input, [tabindex="0"]')?.focus({ preventScroll: true });
  } else if (hadDialog) { if (!restoreActionFocus(returnFocus)) restoreActionFocus(outerReturnFocus); }
  else restoreActionFocus(focusedAction);
  hadDialog = Boolean(dialog);
  previousDialogKey = dialogKey;
  updateComposer();
  voicePreview?.paint();
  document.title = `${state.view === 'home' ? '欢迎' : state.view === 'dashboard' ? 'BI看板' : state.view === 'voice' ? '全屏数字人' : '文字问答'} · 小安交互设计稿`;
}

function dispatch(command, { full = true, route = true } = {}) {
  state = reduceWorkspace(state, command); reconcileTimers();
  voicePreview?.reconcile();
  if (route) navigation?.sync();
  if (full) render();
  else {
    updateActivity(); voicePreview?.paint();
    if (command.type === 'ASR_START' || (command.type === 'OUTPUT_TICK' && command.status === 'completed')) patchMessages(state.currentId);
  }
}

function updateActivity() {
  for (const node of app.querySelectorAll('.conversation-link')) {
    const active = state.conversations.find(item => item.id === node.dataset.id)?.active;
    const dot = node.querySelector('.conversation-activity');
    if (!active) dot?.remove();
    else if (!dot) {
      const marker = document.createElement('span'); marker.className = 'conversation-activity';
      marker.setAttribute('aria-label', '示例回答展示中'); node.append(marker);
    }
  }
  const analyze = app.querySelector('[data-action="analyze-dashboard"]');
  if (analyze) for (const child of analyze.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) child.textContent = currentConversation(state).active ? '打断并分析' : '分析当前范围';
  }
}

function updateComposer() {
  const conversation = currentConversation(state);
  const input = document.getElementById('composer');
  const button = document.getElementById('send-button');
  if (!input || !button) return;
  const hasText = Boolean(conversation.draft.trim());
  const stop = Boolean(conversation.active) && !hasText;
  const label = stop ? '停止' : conversation.active ? '打断并发送' : '发送';
  button.type = stop ? 'button' : 'submit';
  button.dataset.action = stop ? 'stop' : 'send';
  button.disabled = !stop && !hasText;
  button.setAttribute('aria-label', label);
  const text = button.querySelector('[data-send-label]');
  if (text) text.textContent = label;
  input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 160) + 'px';
}

function patchMessageHost(host) {
  if (!currentConversation(state).messages.length) return;
  const scroller = host.closest('[data-message-scroll]');
  const follows = !scroller || scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 100;
  const template = document.createElement('template');
  template.innerHTML = renderMessages(currentConversation(state), { ...viewFixtures(), chartIdentityPrefix: host.dataset.chartIdentityPrefix ?? '' });
  for (const next of [...template.content.children]) {
    const current = [...host.children].find(node => node.dataset.messageId === next.dataset.messageId);
    if (!current) { host.append(next); continue; }
    if (current.isEqualNode(next)) continue;
    // Keep completed messages and their pressed/focused controls attached during streaming.
    for (const selector of ['[data-message-body]', '.answer-state', '.message-tools']) {
      const oldPart = current.querySelector(selector), newPart = next.querySelector(selector);
      if (!oldPart || !newPart || oldPart.isEqualNode(newPart)) continue;
      if (selector === '.message-tools') {
        const wanted = [...newPart.children];
        for (const child of [...oldPart.children]) if (!wanted.some(node => node.dataset.action === child.dataset.action)) child.remove();
        for (const [index, child] of wanted.entries()) if (![...oldPart.children].some(node => node.dataset.action === child.dataset.action)) oldPart.insertBefore(child, oldPart.children[index] ?? null);
      } else if (selector === '[data-message-body]' && oldPart.childNodes.length === 1 && oldPart.firstChild.nodeType === Node.TEXT_NODE && newPart.childNodes.length === 1 && newPart.firstChild.nodeType === Node.TEXT_NODE && newPart.textContent.startsWith(oldPart.textContent)) {
        oldPart.firstChild.appendData(newPart.textContent.slice(oldPart.textContent.length));
      } else {
        oldPart.className = newPart.className;
        oldPart.replaceChildren(...newPart.childNodes);
      }
    }
    const slots = ['.message-rich-chart', '.message-error', '.message-sources', '.message-footer', '.suggestions'];
    for (const [index, selector] of slots.entries()) {
      if (selector === '.message-footer') continue;
      const oldPart = current.querySelector(selector), newPart = next.querySelector(selector);
      if (oldPart?.isEqualNode(newPart)) continue;
      if (oldPart && newPart) oldPart.replaceWith(newPart);
      else if (oldPart) oldPart.remove();
      else if (newPart) {
        const after = slots.slice(index + 1).map(slot => current.querySelector(slot)).find(Boolean);
        current.querySelector('.message-content').insertBefore(newPart, after ?? null);
      }
    }
  }
  if (follows) scroller?.scrollTo({ top: scroller.scrollHeight });
}
function patchMessages(conversationId) {
  if (state.currentId !== conversationId) return;
  for (const host of app.querySelectorAll('[data-messages]')) patchMessageHost(host);
  updateComposer();
  voicePreview?.paint();
}

function submitQuestion(question, { source = 'text', inputSnapshot, preserveDraft = false } = {}) {
  const text = String(inputSnapshot?.question ?? question).trim();
  if (!text) return;
  if (voicePreview?.control(text)) {
    if (!preserveDraft && source !== 'voice' && !inputSnapshot) dispatch({ type: 'SET_DRAFT', text: '' });
    return;
  }
  if (state.view === 'dashboard') voicePreview.captureDashboard();
  const conversation = currentConversation(state);
  const selected = inputSnapshot?.attachments ?? conversation.attachments;
  const kind = inputSnapshot?.kind ?? (selected.some(item => item.kind === 'image') && /图片|照片|这张|图中/.test(text) ? 'vision' : /看板|BI|bi|班组|单位|当前范围|闭环率|当前数据|这些数据|刚才.*数据/.test(text) ? 'bi' : 'text');
  const dashboardData = inputSnapshot ? inputSnapshot.dashboardSnapshot : conversation.dashboardContext;
  const snapshot = inputSnapshot ?? { question: text, attachments: selected, kind, source, dashboardUnit: dashboardData?.unit ?? state.dashboard.unit, dashboardSnapshot: dashboardData };
  const runId = id('preview-run');
  const conversationId = state.currentId;
  dispatch({ type: 'SUBMIT', question: text, runId, userMessageId: id('user'), answerMessageId: id('answer'), kind, source, preserveDraft, dashboardSnapshot: dashboardData, ...(inputSnapshot && { inputSnapshot }) });
  const plan = previewAnswer(text, { kind, unit: snapshot.dashboardUnit, snapshot: snapshot.dashboardSnapshot });
  const fails = scenario === 'answer-error';
  if (fails) scenario = 'normal';
  let offset = 0;
  const timer = setInterval(() => {
    if (fails) {
      dispatch({ type: 'FAIL_ANSWER', conversationId, runId, message: '回答失败状态预览。原问题和资料已保留，可以重试。' }, { full: false });
    } else if (offset < plan.text.length) {
      const part = plan.text.slice(offset, offset + 8); offset += part.length;
      dispatch({ type: 'APPEND_ANSWER', conversationId, runId, text: part }, { full: false });
    } else {
      dispatch({ type: 'COMPLETE_ANSWER', conversationId, runId, sources: plan.sources, suggestions: plan.suggestions, chart: plan.chart }, { full: false });
      const completed = state.conversations.find(item => item.id === conversationId)?.messages.find(item => item.runId === runId && item.role === 'assistant');
      if (source === 'voice' && state.currentId === conversationId && state.voice.active && completed?.status === 'completed') voicePreview.play(completed.id);
    }
    patchMessages(conversationId);
  }, 35);
  timers.set(runId, timer);
  document.getElementById('composer')?.focus({ preventScroll: true });
}

function openStarter(starterId) {
  const starter = fixtures.starters.find(item => item.id === starterId);
  if (!starter) return;
  if (['knowledge', 'document'].includes(starterId)) dispatch({ type: 'ADD_ATTACHMENT', attachment: fixtures.attachments[0] }, { full: false });
  if (starterId === 'image') dispatch({ type: 'ADD_ATTACHMENT', attachment: fixtures.attachments[1] }, { full: false });
  if (starterId === 'dashboard') voicePreview.captureDashboard();
  dispatch({ type: 'NAVIGATE', view: starterId === 'dashboard' ? 'dashboard' : 'workspace' }, { full: false });
  submitQuestion(starter.question, { preserveDraft: true });
}

const actions = {
  home: () => dispatch({ type: 'NAVIGATE', view: 'home' }),
  'new-chat': () => dispatch({ type: 'REQUEST_NEW', id: id('conversation') }),
  'select-chat': node => dispatch({ type: 'REQUEST_SELECT', id: node.dataset.id }),
  workspace: () => dispatch({ type: 'NAVIGATE', view: 'workspace' }),
  dashboard: () => voicePreview.openDashboard(),
  'close-dashboard': () => voicePreview.closeDashboard(),
  upload: () => fileInput.click(),
  stop: () => { dispatch({ type: 'STOP_ANSWER' }, { full: false }); patchMessages(state.currentId); notify('已停止，已生成内容保留。'); },
  'start-voice': () => voicePreview.startVoice(),
  'voice-fullscreen': () => voicePreview.startVoice(),
  'voice-history': node => {
    dispatch({ type: 'OPEN_HISTORY' });
    if (node?.dataset.message) [...app.querySelectorAll('.voice-history-drawer [data-message-id]')]
      .find(message => message.dataset.messageId === node.dataset.message)?.scrollIntoView({ block: 'start' });
  },
  'preview-utterance': node => voicePreview.rehearse(node.dataset.id),
  'play-output': node => voicePreview.play(node.dataset.message),
  'pause-output': () => { dispatch({ type: 'PAUSE_OUTPUT' }, { full: false }); patchMessages(state.currentId); },
  'resume-output': () => { dispatch({ type: 'RESUME_OUTPUT' }, { full: false }); patchMessages(state.currentId); },
  'stop-output': () => { dispatch({ type: 'STOP_OUTPUT' }, { full: false }); patchMessages(state.currentId); },
  'interrupt-voice': () => voicePreview.interrupt(),
  'toggle-mic': () => dispatch({ type: 'TOGGLE_MIC' }),
  'collapse-voice': () => dispatch({ type: 'COLLAPSE_VOICE' }),
  'end-voice': () => dispatch({ type: 'END_VOICE' }),
  starter: node => openStarter(node.dataset.id),
  suggestion: node => submitQuestion(node.dataset.question, { preserveDraft: true }),
  filter: node => { dispatch({ type: 'SET_FILTER', unit: node.dataset.unit ?? node.value }, { full: false }); voicePreview.captureDashboard(); render(); },
  'analyze-dashboard': () => submitQuestion('分析当前看板范围内的发现事项和待复核情况。', { preserveDraft: true }),
  'remove-attachment': node => dispatch({ type: 'REMOVE_ATTACHMENT', id: node.dataset.id }),
  'close-overlay': () => dispatch({ type: 'CLOSE_OVERLAY' }),
  'confirm-navigation': () => dispatch({ type: 'CONFIRM_NAVIGATION' }),
  'cancel-navigation': () => dispatch({ type: 'CANCEL_NAVIGATION' }),
  'design-help': () => dispatch({ type: 'OPEN_HELP' }),
  'open-source': node => {
    const message = currentConversation(state).messages.find(item => item.id === node.dataset.message);
    const source = message?.sources?.find(item => item.id === node.dataset.source);
    if (source) dispatch({ type: 'OPEN_EVIDENCE', source });
  },
  'open-image': node => {
    const conversation = currentConversation(state);
    const attachment = [...conversation.attachments, ...conversation.messages.flatMap(item => item.input?.attachments ?? item.attachments ?? []), ...fixtures.attachments].find(item => item.id === node.dataset.id);
    if (attachment) dispatch({ type: 'OPEN_IMAGE', attachment });
  },
  retry: node => {
    const message = currentConversation(state).messages.find(item => item.id === node.dataset.message);
    if (message?.input) submitQuestion(message.input.question, { inputSnapshot: message.input, source: 'text' });
  },
  'copy-answer': async node => {
    const message = currentConversation(state).messages.find(item => item.id === node.dataset.message);
    if (!message?.text) return;
    try { await navigator.clipboard.writeText(message.text); notify('已复制回答。'); }
    catch { notify('浏览器未允许复制，可以选择文字后复制。'); }
  },
  scenario: node => {
    scenario = ['normal', 'answer-error', 'media-error'].includes(node.dataset.scenario) ? node.dataset.scenario : 'normal';
    dispatch({ type: 'CLOSE_OVERLAY' }, { full: false, route: false });
    navigation?.replace();
    render(); notify(scenario === 'answer-error' ? '下一问展示一次失败状态，随后可以重试。' : '已切换设计预览状态。');
  },
};

app.addEventListener('click', event => {
  const node = event.target.closest('[data-action]');
  if (!node || node.disabled || node.dataset.action === 'send' || node.tagName === 'SELECT') return;
  if (['open-source', 'open-image', 'design-help', 'new-chat', 'select-chat', 'voice-history'].includes(node.dataset.action)) {
    returnFocus = focusToken(node);
    if (!node.closest('[role="dialog"]')) outerReturnFocus = returnFocus;
  }
  actions[node.dataset.action]?.(node);
});
app.addEventListener('change', event => {
  const node = event.target.closest('[data-action="filter"]');
  if (node) actions.filter(node);
});
app.addEventListener('input', event => {
  if (event.target.id !== 'composer') return;
  dispatch({ type: 'SET_DRAFT', text: event.target.value }, { full: false }); updateComposer();
});
app.addEventListener('compositionstart', () => { composing = true; });
app.addEventListener('compositionend', () => { composing = false; });
app.addEventListener('submit', event => {
  if (event.target.id === 'voice-preview-form') {
    event.preventDefault(); if (!composing) voicePreview.rehearse(document.getElementById('voice-preview-input').value, { freeText: true });
    return;
  }
  if (event.target.id !== 'composer-form') return;
  event.preventDefault(); if (!composing) submitQuestion(document.getElementById('composer').value);
});
app.addEventListener('keydown', event => {
  if (event.target.id === 'composer' && event.key === 'Enter' && !event.shiftKey && !event.isComposing && !composing && event.keyCode !== 229) {
    event.preventDefault();
    if (currentConversation(state).active && !event.target.value.trim()) actions.stop();
    else event.target.form.requestSubmit();
  }
});

fileInput.addEventListener('change', () => {
  for (const file of fileInput.files) {
    const image = file.type.startsWith('image/');
    const url = image ? URL.createObjectURL(file) : undefined;
    if (url) objectUrls.add(url);
    dispatch({ type: 'ADD_ATTACHMENT', attachment: { id: id('local-preview'), name: file.name, kind: image ? 'image' : 'document', size: file.size, preview: true, ...(url && { url }) } }, { full: false });
  }
  fileInput.value = ''; render(); notify('已选择资料，当前仅预览交互，尚未解析或上传。');
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && (state.overlay || state.pendingNavigation)) {
    event.preventDefault(); dispatch({ type: state.pendingNavigation ? 'CANCEL_NAVIGATION' : 'CLOSE_OVERLAY' });
  }
  if (event.key !== 'Tab') return;
  const dialog = app.querySelector('[role="dialog"]');
  if (!dialog) return;
  const items = [...dialog.querySelectorAll('button:not(:disabled),a[href],input,select,textarea,[tabindex="0"]')].filter(item => item.getClientRects().length);
  if (!items.length) return;
  if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items.at(-1).focus(); }
  else if (!event.shiftKey && document.activeElement === items.at(-1)) { event.preventDefault(); items[0].focus(); }
});
window.addEventListener('beforeunload', () => { voicePreview?.dispose(); for (const url of objectUrls) URL.revokeObjectURL(url); });
voicePreview = installVoicePreview({ getState: () => state, dispatch, submit: submitQuestion, notify, id });
navigation = installPreviewNavigation({
  getState: () => state,
  restore: saved => {
    dispatch({ type: 'CANCEL_NAVIGATION' }, { full: false, route: false });
    dispatch({ type: 'CLOSE_OVERLAY' }, { full: false, route: false });
    if (state.overlay) dispatch({ type: 'CLOSE_OVERLAY' }, { full: false, route: false });
    const presentation = restorePresentation(saved, state);
    if (presentation.endVoice) dispatch({ type: 'END_VOICE' }, { full: false, route: false });
    dispatch({ type: 'NAVIGATE', view: presentation.view }, { full: false, route: false });
    const overlay = presentation.view === saved.view && (!saved.voiceSessionId || saved.voiceSessionId === state.voice.sessionId) ? saved.overlay : null;
    if (overlay?.returnTo === 'history') dispatch({ type: 'OPEN_HISTORY' }, { full: false, route: false });
    if (overlay?.type === 'history') dispatch({ type: 'OPEN_HISTORY' }, { full: false, route: false });
    if (overlay?.type === 'evidence') dispatch({ type: 'OPEN_EVIDENCE', source: overlay.source }, { full: false, route: false });
    if (overlay?.type === 'image') dispatch({ type: 'OPEN_IMAGE', attachment: overlay.attachment }, { full: false, route: false });
    if (overlay?.type === 'help') dispatch({ type: 'OPEN_HELP' }, { full: false, route: false });
    render();
  },
});
render();
window.XIAOAN_PREVIEW_READY = true;
