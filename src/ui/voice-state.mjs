// Pure design-preview state: no microphone, network, timers, fixtures or audible playback.
export const ASR_STATUSES = Object.freeze(['idle', 'partial', 'final', 'cancelled']);
export const OUTPUT_STATUSES = Object.freeze(['idle', 'playing', 'paused', 'completed', 'interrupted']);
export const VOICE_EVENTS = Object.freeze([
  'START_VOICE', 'END_VOICE', 'TOGGLE_MIC', 'COLLAPSE_VOICE',
  'ASR_START', 'ASR_PARTIAL', 'ASR_FINAL', 'ASR_CONSUME', 'ASR_CANCEL',
  'PLAY_OUTPUT', 'PAUSE_OUTPUT', 'RESUME_OUTPUT', 'STOP_OUTPUT', 'OUTPUT_TICK',
]);
const initialASR = () => ({utteranceId: null, revision: 0, text: '', status: 'idle', consumed: false});
const initialOutput = () => ({messageId: null, playbackId: null, status: 'idle', offset: 0});
export function createVoiceState() {
  return {active: false, collapsed: false, muted: false, mode: 'preview', sessionId: null,
    seenUtteranceIds: [], asr: initialASR(), output: initialOutput()};
}
const id = value => typeof value === 'string' && value.length > 0;
const inputMatches = (voice, command) => voice.active && id(voice.sessionId) &&
  command.sessionId === voice.sessionId && command.utteranceId === voice.asr.utteranceId;
const cancelPartial = asr => asr.status === 'partial' ? {...asr, status: 'cancelled'} : asr;
const cancelInput = asr => ['partial', 'final'].includes(asr.status) && !asr.consumed ? {...asr, status: 'cancelled'} : asr;
const interrupt = output => ['playing', 'paused'].includes(output.status) ? {...output, status: 'interrupted'} : output;
export function reduceVoiceState(voice, command, {messages = []} = {}) {
  if (!command || !VOICE_EVENTS.includes(command.type)) return voice;
  switch (command.type) {
    case 'START_VOICE': return voice.active ? {...voice, collapsed: false}
      : {...createVoiceState(), active: true, sessionId: id(command.sessionId) ? command.sessionId : null};
    case 'END_VOICE': return {...voice, active: false, collapsed: false, muted: false,
      sessionId: null, seenUtteranceIds: [], asr: cancelInput(voice.asr), output: interrupt(voice.output)};
    case 'TOGGLE_MIC': return voice.active ? {...voice, muted: !voice.muted,
      asr: voice.muted ? voice.asr : cancelPartial(voice.asr)} : voice;
    case 'COLLAPSE_VOICE': return voice.active ? {...voice, collapsed: !voice.collapsed} : voice;
    case 'ASR_START': {
      if (!voice.active || voice.muted || !id(voice.sessionId) || command.sessionId !== voice.sessionId ||
        !id(command.utteranceId) || voice.seenUtteranceIds.includes(command.utteranceId) ||
        (voice.asr.status === 'final' && !voice.asr.consumed)) return voice;
      return {...voice, seenUtteranceIds: [...voice.seenUtteranceIds, command.utteranceId],
        asr: {...initialASR(), utteranceId: command.utteranceId, status: 'partial'}, output: interrupt(voice.output)};
    }
    case 'ASR_PARTIAL': case 'ASR_FINAL': {
      if (!inputMatches(voice, command) || voice.muted || voice.asr.status !== 'partial' ||
        !Number.isInteger(command.revision) || typeof command.text !== 'string') return voice;
      const final = command.type === 'ASR_FINAL';
      if (final ? command.revision < voice.asr.revision : command.revision <= voice.asr.revision) return voice;
      return {...voice, asr: {...voice.asr, text: command.text, revision: command.revision,
        status: final ? 'final' : 'partial'}};
    }
    case 'ASR_CONSUME':
      return inputMatches(voice, command) && voice.asr.status === 'final' && !voice.asr.consumed
        ? {...voice, asr: {...voice.asr, consumed: true}} : voice;
    case 'ASR_CANCEL':
      return inputMatches(voice, command) && ['partial', 'final'].includes(voice.asr.status) && !voice.asr.consumed
        ? {...voice, asr: {...voice.asr, status: 'cancelled'}} : voice;
    case 'PLAY_OUTPUT': {
      if (!voice.active || !id(command.playbackId) || command.playbackId === voice.output.playbackId ||
        !messages.some(message => message.id === command.messageId && message.role === 'assistant' && message.status === 'completed')) return voice;
      return {...voice, output: {messageId: command.messageId, playbackId: command.playbackId, status: 'playing', offset: 0}};
    }
    case 'PAUSE_OUTPUT': return voice.active && voice.output.status === 'playing'
      ? {...voice, output: {...voice.output, status: 'paused'}} : voice;
    case 'RESUME_OUTPUT': return voice.active && voice.output.status === 'paused'
      ? {...voice, output: {...voice.output, status: 'playing'}} : voice;
    case 'STOP_OUTPUT': {
      const output = interrupt(voice.output);
      return output === voice.output ? voice : {...voice, output};
    }
    case 'OUTPUT_TICK': {
      if (!voice.active || voice.output.status !== 'playing' || command.messageId !== voice.output.messageId ||
        command.playbackId !== voice.output.playbackId || !Number.isFinite(command.offset) ||
        command.offset < voice.output.offset || (command.status !== undefined && !['playing', 'completed'].includes(command.status))) return voice;
      return {...voice, output: {...voice.output, offset: command.offset, status: command.status ?? 'playing'}};
    }
    default: return voice;
  }
}
