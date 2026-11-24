export function createStreamingSpeech(session, signal, {toSpeech=String}={}) {
  let stream = null, sent = '', pending = '', error = null;
  function update(text, final = false) {
    if (signal.aborted) return;
    if(error)return;
    try {
    const speech = toSpeech(text);
    if (!speech.startsWith(sent)) { error=new Error('回答已修订，已停止旧播报，可重播最终回答。'); session.interrupt(); return; }
    pending = speech.slice(sent.length);
    if (pending && (final || pending.length >= 24 || /[。！？!?；;\n]/.test(pending))) {
      if (!stream) {
        stream = session.textStream(signal);
        stream.completion.catch(e => { error ||= e; });
      }
      stream.push(pending); sent += pending; pending = '';
    }
    } catch(e) { error=e; }
  }
  return {
    update,
    async finish(text) {
      update(text, true);
      if (signal.aborted) throw new DOMException('已停止', 'AbortError');
      if (error) throw error;
      if (!stream) throw new Error('回答没有可播报的文字。');
      stream.finish(); await stream.completion;
      if (signal.aborted) throw new DOMException('已停止', 'AbortError');
    },
  };
}
