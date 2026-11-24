import {BaiduSession,safeSpeechText} from './voice-kit/adapters/baidu-avatar.js';
import {answerSpeechText} from './answer-speech.mjs';
import {PendingAvatar} from './pending-avatar.mjs';
// Client-side composition point for the one implemented avatar provider.
export const createAvatarAdapter=(host,sessionURL)=>new PendingAvatar(new BaiduSession(host),sessionURL);
export const speechText=text=>safeSpeechText(answerSpeechText(text));
