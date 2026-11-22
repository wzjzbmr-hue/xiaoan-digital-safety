// Review-only orchestration: synthetic ASR revisions and silent caption playback.
// No microphone, speech synthesis, model API or prerecorded answer fallback.
import { currentConversation } from '../src/ui/workspace.mjs';
import { dashboardSnapshot, voiceExamples } from './fixtures.mjs';
import { voiceCaption, voiceAsr, renderVoiceCaption, renderVoiceAsr } from './voice-render.mjs';
import { escapeHtml, icons } from './render.mjs';

export function voiceIntent(text) {
  const value = String(text).trim().replace(/[，,。.!！?？\s]+$/g, '');
  if (/^(?:小安[，,]?\s*)?(?:请)?(?:帮我)?(?:打开|进入|显示)(?:一下)?(?:BI)?看板(?:吧)?$/i.test(value)) return 'open-bi';
  if (/^(?:小安[，,]?\s*)?(?:请)?(?:帮我)?(?:关闭|退出|收起)(?:一下)?(?:BI)?看板(?:吧)?$/i.test(value) || /^(?:请)?回到数字人(?:吧)?$/.test(value)) return 'close-bi';
  return 'question';
}

export function revisionFrames(text) {
  const characters = Array.from(String(text).trim()).slice(0, 400);
  if (!characters.length) return [];
  const stride = Math.max(1, Math.ceil(characters.length / 8));
  const frames = [];
  for (let count = stride; count < characters.length; count += stride) frames.push(characters.slice(0, count).join(''));
  return [...frames, characters.join('')];
}

export function installVoicePreview({ getState, dispatch, submit, notify, id }) {
  let recognition = null;
  let playbackTimer = null;
  let playbackIdentity = null;
  const cancelRecognition = () => { if (recognition) clearTimeout(recognition.timer); recognition = null; };
  const cancelPlayback = () => { clearInterval(playbackTimer); playbackTimer = null; playbackIdentity = null; };

  function captureDashboard() {
    const snapshot = dashboardSnapshot(getState().dashboard.unit);
    dispatch({ type: 'SET_DASHBOARD_CONTEXT', snapshot }, { full: false, route: false });
    return snapshot;
  }
  function openDashboard() {
    captureDashboard(); dispatch({ type: 'NAVIGATE', view: 'dashboard' });
  }
  function closeDashboard() {
    dispatch({ type: 'CLOSE_DASHBOARD' });
  }
  function control(text) {
    const intent = voiceIntent(text);
    if (intent === 'open-bi') openDashboard();
    else if (intent === 'close-bi') closeDashboard();
    return intent !== 'question';
  }
  function startVoice() {
    dispatch({ type: 'START_VOICE', sessionId: id('voice-session') });
  }
  function play(messageId) {
    if (!getState().voice.active) startVoice();
    dispatch({ type: 'PLAY_OUTPUT', messageId, playbackId: id('caption') });
  }
  function rehearse(exampleOrText, { freeText = false } = {}) {
    if (!getState().voice.active) startVoice();
    if (getState().voice.muted) { notify('请先取消静音，再预演输入。'); return; }
    cancelRecognition();
    const frames = freeText ? revisionFrames(exampleOrText) : voiceExamples[exampleOrText]?.frames;
    if (!frames?.length) return;
    const sessionId = getState().voice.sessionId, utteranceId = id('utterance');
    dispatch({ type: 'ASR_START', sessionId, utteranceId }, { full: false, route: false });
    if (getState().voice.asr.utteranceId !== utteranceId) { notify('当前语句尚未处理，请先完成或打断。'); return; }
    const token = { sessionId, utteranceId, frames, index: 0, timer: null };
    recognition = token;
    document.querySelector('.voice-preview-controls')?.removeAttribute('open');
    function next() {
      if (recognition !== token) return;
      const voice = getState().voice;
      if (!voice.active || voice.muted || voice.sessionId !== sessionId || voice.asr.utteranceId !== utteranceId) { cancelRecognition(); return; }
      if (token.index < frames.length) {
        dispatch({ type: 'ASR_PARTIAL', sessionId, utteranceId, revision: token.index + 1, text: frames[token.index] }, { full: false, route: false });
        token.index += 1; token.timer = setTimeout(next, 430);
      } else {
        cancelRecognition();
        dispatch({ type: 'ASR_FINAL', sessionId, utteranceId, revision: frames.length + 1, text: frames.at(-1) }, { full: false, route: false });
        const before = getState().voice.asr;
        if (before.utteranceId !== utteranceId || before.status !== 'final' || before.consumed) return;
        dispatch({ type: 'ASR_CONSUME', sessionId, utteranceId }, { full: false, route: false });
        if (getState().voice.asr.consumed && !control(before.text)) submit(before.text, { source: 'voice', preserveDraft: true });
      }
    }
    next();
  }
  function interrupt() {
    cancelRecognition();
    dispatch({ type: 'ASR_CANCEL', sessionId: getState().voice.sessionId, utteranceId: getState().voice.asr.utteranceId }, { full: false, route: false });
    dispatch({ type: 'STOP_OUTPUT' }, { full: false, route: false });
    dispatch({ type: 'STOP_ANSWER' });
  }
  function reconcile() {
    const voice = getState().voice;
    if (recognition && (!voice.active || voice.muted || voice.sessionId !== recognition.sessionId || voice.asr.utteranceId !== recognition.utteranceId || voice.asr.status === 'cancelled')) cancelRecognition();
    const identity = voice.output?.playbackId;
    if (!voice.active || voice.output?.status !== 'playing') { cancelPlayback(); return; }
    if (identity === playbackIdentity && playbackTimer) return;
    cancelPlayback(); playbackIdentity = identity;
    playbackTimer = setInterval(() => {
      const state = getState(), output = state.voice.output;
      if (output.playbackId !== identity || output.status !== 'playing') { cancelPlayback(); return; }
      const message = currentConversation(state).messages.find(item => item.id === output.messageId);
      if (!message) { cancelPlayback(); return; }
      const offset = Math.min(message.text.length, output.offset + 5);
      dispatch({ type: 'OUTPUT_TICK', playbackId: identity, messageId: message.id, offset, ...(offset === message.text.length && { status: 'completed' }) }, { full: false, route: false });
    }, 110);
  }
  function paint() {
    const state = getState(), asr = voiceAsr(state);
    const put = (selector, text) => {
      const element = document.querySelector(selector);
      if (!element || element.textContent === text) return;
      const follows = selector === '[data-live-asr]' && element.scrollHeight - element.scrollTop - element.clientHeight < 24;
      element.textContent = text;
      if (follows) element.scrollTop = element.scrollHeight;
    };
    const caption = voiceCaption(state);
    const captionHost = document.querySelector('[data-voice-caption]');
    const captionKey = JSON.stringify([caption.message?.id, caption.message?.status, caption.message?.sources?.map(item => item.id), state.voice.output.status]);
    if (captionHost && captionHost.dataset.renderKey !== captionKey) {
      captionHost.innerHTML = renderVoiceCaption(state, {}, { escapeHtml, icons }); captionHost.dataset.renderKey = captionKey;
    }
    const asrHost = document.querySelector('[data-voice-asr]');
    const asrKey = JSON.stringify([asr.statusKey, state.voice.muted]);
    if (asrHost && asrHost.dataset.renderKey !== asrKey) {
      asrHost.innerHTML = renderVoiceAsr(state, { escapeHtml, icons }); asrHost.dataset.renderKey = asrKey;
    }
    put('[data-live-asr]', asr.text);
    put('[data-asr-status]', asr.status);
    put('[data-output-text]', caption.text);
    put('[data-output-status]', caption.status);
    const asrInner = document.querySelector('[data-asr-state]');
    asrInner?.setAttribute('data-asr-state', asr.statusKey);
    asrInner?.setAttribute('data-asr-revision', String(asr.revision));
    document.querySelector('[data-live-asr]')?.setAttribute('data-asr-phase', asr.statusKey);
    document.querySelector('[data-output-text]')?.setAttribute('data-output-phase', state.voice.output.status);
    const interruptButton = document.querySelector('[data-action="interrupt-voice"]');
    if (interruptButton) interruptButton.disabled = !(currentConversation(state).active || ['playing', 'paused'].includes(state.voice.output.status) || state.voice.asr.status === 'partial');
  }
  return { startVoice, openDashboard, closeDashboard, captureDashboard, control, rehearse, play, interrupt, reconcile, paint,
    dispose() { cancelRecognition(); cancelPlayback(); } };
}
