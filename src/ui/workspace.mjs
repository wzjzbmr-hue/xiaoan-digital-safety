// S0 UI state only: no persistence, service calls, microphone access or answer fixtures.
import {createVoiceState, reduceVoiceState, VOICE_EVENTS} from './voice-state.mjs';
const clone = value => value === undefined ? undefined : structuredClone(value);
const conversation = id => ({id, title: '新会话', draft: '', attachments: [], messages: [], active: null, dashboardContext: null});
export function createWorkspace() {
  return {view: 'home', currentId: 'c-1', conversations: [conversation('c-1')],
    voice: createVoiceState(), overlay: null, pendingNavigation: null, dashboard: {unit: '全部单位'}};
}
export function currentConversation(state) {
  return state.conversations.find(item => item.id === state.currentId) ?? null;
}
function changeConversation(state, id, update) {
  const before = state.conversations.find(item => item.id === id);
  if (!before) return state;
  const after = update(before);
  return before === after ? state : {...state, conversations: state.conversations.map(item => item.id === id ? after : item)};
}
function stop(convo) {
  if (!convo.active) return convo;
  const id = convo.active.answerMessageId;
  return {...convo, active: null, messages: convo.messages.map(message =>
    message.id === id && message.status === 'streaming' ? {...message, status: 'stopped'} : message)};
}
function endVoice(state) {
  const next = changeConversation(state, state.currentId, convo => convo.active?.source === 'voice' ? stop(convo) : convo);
  return {...next, voice: reduceVoiceState(next.voice, {type: 'END_VOICE'}),
    view: next.view === 'voice' ? 'workspace' : next.view};
}
function navigateView(state, view) {
  if (!['home', 'workspace', 'voice', 'dashboard'].includes(view) || (view === 'voice' && !state.voice.active)) return state;
  if (view === 'home' || view === 'workspace') return {...endVoice(state), view, overlay: null, pendingNavigation: null};
  return {...state, view};
}
function navigateConversation(state, target) {
  if (target.type === 'new' && state.conversations.some(item => item.id === target.id)) return state;
  if (target.type === 'select' && !state.conversations.some(item => item.id === target.id)) return state;
  const next = state.voice.active ? endVoice(state) : state;
  return {...next, currentId: target.id, view: 'workspace', overlay: null, pendingNavigation: null,
    conversations: target.type === 'new' ? [conversation(target.id), ...next.conversations] : next.conversations};
}
function submit(state, command) {
  return changeConversation(state, command.conversationId ?? state.currentId, original => {
    const previous = command.inputSnapshot;
    const question = String(previous?.question ?? command.question ?? original.draft).trim();
    if (!question || !command.runId || !command.userMessageId || !command.answerMessageId || command.userMessageId === command.answerMessageId) return original;
    if (original.messages.some(message => message.runId === command.runId ||
      message.id === command.userMessageId || message.id === command.answerMessageId)) return original;
    const source = command.source === 'voice' ? 'voice' : 'text';
    const input = previous ? clone(previous) : {question, attachments: clone(original.attachments),
      kind: command.kind ?? 'question', source, dashboardUnit: state.dashboard.unit,
      dashboardSnapshot: clone(command.dashboardSnapshot ?? original.dashboardContext)};
    input.question = question;
    const attachments = clone(input.attachments ?? []);
    const kind = input.kind ?? command.kind ?? 'question';
    const attachmentId = ['vision', 'image'].includes(kind) ? attachments.find(item => item.kind === 'image' || item.type?.startsWith('image/'))?.id : undefined;
    const convo = stop(original);
    const user = {id: command.userMessageId, role: 'user', text: question, status: 'completed',
      runId: command.runId, attachments: clone(attachments), kind};
    const assistant = {id: command.answerMessageId, role: 'assistant', text: '', status: 'streaming',
      runId: command.runId, sources: [], suggestions: [], chart: null, kind, attachmentId, input: clone(input)};
    return {...convo, title: convo.messages.length ? convo.title : Array.from(question).slice(0, 24).join(''),
      draft: previous || command.preserveDraft ? convo.draft : '', messages: [...convo.messages, user, assistant],
      active: {runId: command.runId, userMessageId: user.id, answerMessageId: assistant.id,
        question, attachments, kind, source, input: clone(input)}};
  });
}
function answerEvent(state, command) {
  return changeConversation(state, command.conversationId ?? state.currentId, convo => {
    if (!convo.active || convo.active.runId !== command.runId) return convo;
    const id = convo.active.answerMessageId;
    const messages = convo.messages.map(message => {
      if (message.id !== id || message.status !== 'streaming') return message;
      if (command.type === 'APPEND_ANSWER') return {...message, text: message.text + String(command.text ?? '')};
      if (command.type === 'COMPLETE_ANSWER') return {...message, status: 'completed',
        sources: clone(command.sources ?? []), suggestions: clone(command.suggestions ?? []), chart: clone(command.chart ?? null)};
      return {...message, status: 'failed', error: String(command.message ?? '本次预览未完成')};
    });
    return {...convo, messages, active: command.type === 'APPEND_ANSWER' ? convo.active : null};
  });
}
function detailOverlay(state, type, content) {
  const history = state.overlay?.type === 'history' || state.overlay?.returnTo === 'history';
  return {type, ...content, ...(history ? {returnTo: 'history'} : {})};
}
export function reduceWorkspace(state, command) {
  if (!command || typeof command.type !== 'string') return state;
  const id = command.conversationId ?? state.currentId;
  if (VOICE_EVENTS.includes(command.type)) {
    if (command.type === 'END_VOICE') return endVoice(state);
    const voice = reduceVoiceState(state.voice, command, {messages: currentConversation(state)?.messages ?? []});
    if (command.type === 'START_VOICE') return {...state, view: 'voice', voice};
    if (voice === state.voice) return state;
    const next = {...state, voice};
    return command.type === 'ASR_START'
      ? changeConversation(next, state.currentId, convo => convo.active?.source === 'voice' ? stop(convo) : convo)
      : next;
  }
  switch (command.type) {
    case 'SET_DRAFT': return changeConversation(state, id, convo => ({...convo, draft: String(command.text ?? '')}));
    case 'ADD_ATTACHMENT':
      if (!command.attachment?.id) return state;
      return changeConversation(state, id, convo => convo.attachments.some(a => a.id === command.attachment.id)
        ? convo : {...convo, attachments: [...convo.attachments, clone(command.attachment)]});
    case 'REMOVE_ATTACHMENT': return changeConversation(state, id, convo =>
      ({...convo, attachments: convo.attachments.filter(a => a.id !== command.id)}));
    case 'SUBMIT': {
      const next = submit(state, command);
      return next === state || id !== state.currentId ? next
        : {...next, voice: reduceVoiceState(next.voice, {type: 'STOP_OUTPUT'})};
    }
    case 'APPEND_ANSWER': case 'COMPLETE_ANSWER': case 'FAIL_ANSWER': return answerEvent(state, command);
    case 'STOP_ANSWER': return changeConversation(state, id, stop);
    case 'NAVIGATE': return navigateView(state, command.view);
    case 'CLOSE_DASHBOARD': return {...state, view: state.voice.active ? 'voice' : 'workspace'};
    case 'SET_DASHBOARD_CONTEXT': return changeConversation(state, id, convo => ({...convo, dashboardContext: clone(command.snapshot ?? null)}));
    case 'OPEN_HISTORY': return {...state, overlay: {type: 'history'}};
    case 'OPEN_EVIDENCE': return command.source ? {...state, overlay: detailOverlay(state, 'evidence', {source: clone(command.source)})} : state;
    case 'OPEN_IMAGE': return command.attachment ? {...state, overlay: detailOverlay(state, 'image', {attachment: clone(command.attachment)})} : state;
    case 'OPEN_HELP': return {...state, overlay: {type: 'help'}};
    case 'CLOSE_OVERLAY': return {...state, overlay: state.overlay?.returnTo === 'history' ? {type: 'history'} : null};
    case 'REQUEST_NEW': case 'REQUEST_SELECT': {
      if (!command.id) return state;
      const type = command.type === 'REQUEST_NEW' ? 'new' : 'select';
      if (command.id === state.currentId) return type === 'select' ? navigateView(state, 'workspace') : state;
      if (type === 'new' && state.conversations.some(c => c.id === command.id)) return state;
      if (type === 'select' && !state.conversations.some(c => c.id === command.id)) return state;
      const target = {type, id: command.id};
      return state.voice.active ? {...state, overlay: null, pendingNavigation: target} : navigateConversation(state, target);
    }
    case 'CONFIRM_NAVIGATION': return state.pendingNavigation ? navigateConversation(state, state.pendingNavigation) : state;
    case 'CANCEL_NAVIGATION': return {...state, pendingNavigation: null};
    case 'SET_FILTER': return typeof command.unit === 'string' && command.unit.trim()
      ? {...state, dashboard: {...state.dashboard, unit: command.unit}} : state;
    default: return state;
  }
}
const action = (id, label, effect, guard, requirement) => Object.freeze({id, label, effect, guard, requirement});
export const UI_ACTIONS = Object.freeze([
  action('new-chat', '新会话', '新建明确归属的空会话；活动语音需确认结束', 'ID未存在', 'R01/R09'),
  action('select-chat', '选择会话', '保留旧文字run归属；活动语音跨会话需确认', '目标会话存在', 'R01/R03'),
  action('home', '返回欢迎页', '结束语音预览并回首页；保留当前会话、资料与文字run', '始终；实际SDK释放与停止计费尚未接入', 'R01/R09/R12'),
  action('workspace', '文字工作台', '进入同会话RAG工作区并结束语音预览，保留资料与文字run', '始终；普通页面不保持数字人在线', 'R01/R09/R12'),
  action('dashboard', '打开看板', '打开同会话BI；活动语音保session，普通BI不启动语音', '始终；S0仅交互预览', 'R01/R10'),
  action('upload', '添加资料或图片', '打开选择器并添加元数据，既有资料不被替换', '选择器完成；S0不解析文件', 'R02/R03'),
  action('remove-attachment', '移除资料', '仅移除后续选用绑定，保留旧问题快照', '附件存在', 'R03'),
  action('send', '发送 / 打断并发送', '接受非空问题，忙时先停同会话旧run', '非空且非中文组合输入；只form submit', 'R04/R09'),
  action('stop', '停止', '保留部分文字并隔离旧run后续事件', '当前会话有活动run', 'R09'),
  action('start-voice', '进入全屏语音预览', '显式开启当前会话语音舞台；已有session不重建', 'S0不采麦、不连接数字人；真实计费生命周期待接入', 'R07/R12/R13'),
  action('toggle-mic', '静音 / 取消静音', '仅切输入预览状态，不取消已受理回答', '语音预览活动', 'R09'),
  action('collapse-voice', '收起 / 展开语音', '仅切活动语音布局，不把语音带到普通页面', '语音预览活动', 'R01/R09'),
  action('end-voice', '结束语音', '关闭语音预览、取消未处理输入与字幕；只停语音run，保留普通BI/文字run及历史', '语音或对应run存在；真实SDK释放尚未实现', 'R09/R12'),
  action('open-source', '查看原文', '打开该消息来源预览，不取消run或挂断', '来源存在；S0内容标为示例', 'R05'),
  action('close-overlay', '关闭详情', '返回原视图，保留草稿/资料/通话', '详情打开', 'R01/R03'),
  action('open-image', '查看图片', '打开指定图片元数据/预览', '指定图片存在', 'R11'),
  action('suggestion', '继续问建议问题', '当前会话新轮，可自由改问', '该建议属于对应消息', 'R01/R06'),
  action('starter', '从示例开始', '仅准备输入/资料，进入同一预览通道', 'S0示例常显标识', 'R02/R14'),
  action('filter', '筛选看板', '更新可见单位，旧问题范围快照不变', '单位非空', 'R10'),
  action('analyze-dashboard', '分析当前看板', '以当前单位形成同会话问题', 'S0预览，不宣称真实BI计算', 'R10'),
  action('copy-answer', '复制回答', '根侧复制这条可见文本，不重跑问答', '消息存在', 'R01'),
  action('retry', '重试原问题', '新run沿用原输入快照，不默换当前附件', '原失败消息有input；根侧传新ID和inputSnapshot', 'R03/R04'),
  action('confirm-navigation', '结束语音并切换', '只停止本语音来源run并完成明确导航', '有待确认导航', 'R01/R09'),
  action('cancel-navigation', '留在当前会话', '保留语音/草稿/运行，撤销待切换意图', '有待确认导航', 'R01'),
  action('design-help', '预览说明', '展示S0设计范围与未接真实服务说明', '始终', 'R14/R16'),
  action('voice-fullscreen', '进入全屏语音', '显式进入语音预览；活动时复用session，不重跑问题', '仅显式START开启；普通页面不隐式连接数字人', 'R01/R07/R12'),
  action('close-dashboard', '退出看板', '返回活动语音舞台或工作台，保留ASR与BI上下文', '看板打开', 'R01/R10'),
  action('voice-history', '字幕与历史', '打开同会话历史，查看图表与原文后可返回', '当前会话存在', 'R01/R05'),
  action('play-output', '字幕回放预览', '独立timeline呈现已完成真实消息，不新建问答；S0无声音', '语音活动且当前会话completed assistant，新的playbackId', 'R01/R08/R14'),
  action('pause-output', '暂停字幕', '保留当前timeline与offset', '当前输出playing', 'R08/R09'),
  action('resume-output', '继续字幕', '继续同一timeline，不重跑问题', '当前输出paused', 'R08'),
  action('stop-output', '停止字幕', '中断当前timeline并隔离迟到tick', '输出playing或paused', 'R09'),
  action('interrupt-voice', '插话', '根侧停止旧回答/字幕，保留新识别语句归属', '语音会话活动', 'R07/R09'),
  action('preview-utterance', '模拟说一句', '仅design入口驱动partial/final修订，不采麦不联网', 'active未静音；新utteranceId，无待消费终稿', 'R07/R14/R16'),
  action('scenario', '预览情境', '根侧选择normal/answer-error/media-error设计替身', '仅design入口，不能作真实服务回退', 'R14/R16'),
]);
export const UI_VIEWS = Object.freeze([
  Object.freeze({id: 'home', label: '欢迎页', effect: '独立入口；保留会话内容，不开启语音或数字人连接', requirement: 'R01/R12'}),
  Object.freeze({id: 'workspace', label: '工作台', effect: '同会话文字RAG的输入、资料、消息及来源；不保持语音活动', requirement: 'R01/R03/R05'}),
  Object.freeze({id: 'voice', label: '全屏语音舞台', effect: '同会话人物/BI舞台、修订字幕与独立历史回放预览', requirement: 'R01/R07/R08/R10'}),
  Object.freeze({id: 'dashboard', label: '违章积分看板', effect: '同会话筛选与分析；活动语音内保session，普通BI不启动语音', requirement: 'R01/R10'}),
]);
