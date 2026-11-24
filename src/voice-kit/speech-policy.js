function normalize(text){if(typeof text!=='string')return null;return text.trim().toLowerCase()||null;}
export function isHangupIntent(text){
  const t=String(text||'').trim().toLowerCase();
  if(/不要|不用|请勿|别|无需|怎么|如何|怎样|解释/.test(t))return false;
  const core=t.replace(/[，。！？、,.!?~…\s]/g,'').replace(/^(?:(?:小安|数字人|助手|好的|谢谢|请|帮我|现在|麻烦|我想|我要|我们|今天|这次|那就))+/,'');
  const words=['挂断','挂断通话','挂断电话','挂掉','挂电话','挂了','结束通话','结束对话','结束聊天','停止通话','关闭通话','退出通话','断开通话','拜拜','再见','不聊了','结束吧','就到这','就到这里','hangup'];
  return words.some(word=>core===word||['吧','啦','了','谢谢','好吗'].some(end=>core===word+end));
}
/** 语音打断意图：数字人正在回答时，说“打断/等一下/我有问题/不对”等即打断当前播报。
 *  仅在语音通话播报进行中由调用方启用；匹配到即打断，打断词本身不作为新问题。 */
export function matchInterrupt(text) {
  return interruptionIntent(text).interrupt;
}

/** Consume only leading interruption commands; retain the actual replacement question. */
export function interruptionIntent(text) {
  let question=String(text||'').trim(),interrupt=false;
  // ASR can join background conversation and a new command into one turn.
  // Recover an explicit interruption at a clause boundary only when the
  // preceding material is not itself a request or explanation of the command.
  const boundary=/[。！？；!?;，,]\s*(?=(?:小安[，,、\s]*)?(?:请)?(?:等一下|等等|打断一下|我换个问题|换个问题|我改一下问题))/g;
  for(const match of question.matchAll(boundary)){
    const before=question.slice(0,match.index);
    if(!looksLikeVoiceRequest(before)){question=question.slice(match.index+match[0].length);break;}
  }
  const prefix=/^(?:小安[，,、\s]*)?(?:请)?(?:等一下|等等|打断一下|打断|我换个问题|我改一下问题|换个问题|我想改问|我想问|我有问题|听我说|不是这个|不对(?!称)|换个)[，,、。.!！\s]*/;
  for(let i=0;i<8;i++){const next=question.replace(prefix,'');if(next===question)break;interrupt=true;question=next.trim();}
  return {interrupt,question};
}

/** Background statements do not seize a running turn; explicit requests still can. */
export function looksLikeVoiceRequest(text) {
  return /[?？]|什么|为何|为什么|怎么|如何|哪些|哪个|多少|能否|是否|^(?:小安[，,\s]*)?(?:请|帮我|给我|我想|介绍|查询|查一下|分析|打开|开启|进入|退出|关闭|返回|看看|告诉我|切换|显示|查看|只看|筛选|重置|收起)/i.test(String(text||'').trim());
}

// Conservative guard for observed ASR tails after overlap. This is not a
// general grammar classifier; complete questions and contextual followups stay usable.
export function looksLikeSpeechTail(text) {
  return /^的(?:作用|要求|规定|内容|措施|职责)/.test(String(text||'').trim());
}

/** A condition without its main question is still being composed. */
export function looksLikeIncompleteConditional(text) {
  const t=String(text||'').trim();
  return /^(?:如果|假如|假设)/.test(t)&&!/[?？]|怎么|如何|是否|能否|可否|是不是|什么|为何|为什么|能不能|可不可以|吗|呢|请|帮我/.test(t);
}

// 附和/碎语词：播报中听到这些不应打断（“嗯/对/好的”等是倾听反馈，非新意图）。
const BACKCHANNEL = new Set([
  '嗯', '嗯嗯', '恩', '哦', '噢', '喔', '啊', '呃', '唉', '诶',
  '对', '对对', '对的', '对啊', '是', '是的', '是啊', '好', '好的', '好吧', '好啊',
  '行', '行吧', '可以', '明白', '知道了', '懂了', '哈哈', '嗯哼',
  'ok', 'okay', 'yeah', 'yes', 'yep', 'uh', 'um',
]);

/** 是否为附和/碎语（全双工打断时用来过滤，避免倾听反馈被当成新问题）。
 *  去掉标点后整句命中附和词表才算；空串也视为附和（不触发打断）。 */
export function matchBackchannel(text) {
  const t = normalize(text);
  if (!t) return true;
  const stripped = t.replace(/[，。！？、,.!?~…\s]/g, '');
  return stripped.length === 0 || BACKCHANNEL.has(stripped);
}
