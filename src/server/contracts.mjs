// Current S1 contracts, not a registry of future capabilities.
export const LIMITS = Object.freeze({uploadBytes: 2 * 1024 * 1024, questionChars: 8000, answerChars: 32000, contextChars: 24000, metadataChars: 16000, historyChars: 16000});
export const STREAM_EVENTS = Object.freeze({
  accepted: ['userMessage', 'assistantMessage'], delta: ['text'],
  notice: ['code', 'userMessage'], answer_done: ['text', 'sources', 'provenance'],
  suggestions: ['suggestions'], suggestions_failed: ['message'],
  done: ['status'], error: ['code', 'userMessage'],
});
export const RUN_STATUSES = Object.freeze(['running', 'completed', 'failed', 'cancelled']);
export class AppError extends Error {
  constructor(code, userMessage, status = 400) { super(userMessage); this.code = code; this.userMessage = userMessage; this.status = status; }
}
