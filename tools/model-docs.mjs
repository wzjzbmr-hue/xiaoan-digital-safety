import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createWorkspace, currentConversation, reduceWorkspace, UI_ACTIONS, UI_VIEWS } from '../src/ui/workspace.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const step = (state, type, extra = {}) => reduceWorkspace(state, { type, ...extra });
const initial = createWorkspace();
const voice = step(initial, 'START_VOICE');
const board = step(initial, 'NAVIGATE', { view: 'dashboard' });
const voiceBoard = step(voice, 'NAVIGATE', { view: 'dashboard' });
const exampleSource = { id: 'model-example', name: '结构投影用占位', quote: '示例' };
const states = {
  W: { label: '当前会话工作台', value: initial },
  B: { label: '当前会话BI', value: board },
  V: { label: '工作台与语音预览', value: voice },
  BV: { label: 'BI与语音并存', value: voiceBoard },
  E: { label: '原文抽屉 保留BI与语音', value: step(voiceBoard, 'OPEN_EVIDENCE', { source: exampleSource }) },
  C: { label: '人物已收起 语音未结束', value: step(voiceBoard, 'COLLAPSE_VOICE') },
  N: { label: '等待明确切换确认', value: step(voiceBoard, 'REQUEST_NEW', { id: 'model-new' }) },
};
function presentation(state) {
  return JSON.stringify({ view: state.view, voice: state.voice.active, collapsed: state.voice.collapsed, overlay: state.overlay?.type ?? null, confirm: Boolean(state.pendingNavigation) });
}
const probes = [
  ['W', 'B', 'NAVIGATE', { view: 'dashboard' }, '打开BI'],
  ['B', 'W', 'NAVIGATE', { view: 'workspace' }, '返回工作台'],
  ['W', 'V', 'START_VOICE', {}, '开始语音预览'],
  ['V', 'BV', 'NAVIGATE', { view: 'dashboard' }, '打开BI 不挂断'],
  ['BV', 'E', 'OPEN_EVIDENCE', { source: exampleSource }, '点击引用'],
  ['E', 'BV', 'CLOSE_OVERLAY', {}, '关闭详情'],
  ['BV', 'C', 'COLLAPSE_VOICE', {}, '收起人物'],
  ['C', 'BV', 'COLLAPSE_VOICE', {}, '展开人物'],
  ['BV', 'N', 'REQUEST_NEW', { id: 'model-new' }, '请求新会话'],
  ['N', 'BV', 'CANCEL_NAVIGATION', {}, '取消切换'],
  ['N', 'W', 'CONFIRM_NAVIGATION', {}, '结束语音并新建'],
  ['BV', 'B', 'END_VOICE', {}, '结束语音 保留BI'],
].map(([from, to, command, payload, label]) => {
  const result = step(states[from].value, command, payload);
  assert.equal(presentation(result), presentation(states[to].value), `${command} no longer matches navigation model`);
  return { from, to, command, label };
});
const submitted = step(initial, 'SUBMIT', { question: '结构投影', runId: 'shape-run', userMessageId: 'shape-user', answerMessageId: 'shape-answer' });
const answerStates = {
  streaming: submitted,
  completed: step(submitted, 'COMPLETE_ANSWER', { runId: 'shape-run', suggestions: ['一', '二', '三'], sources: [] }),
  stopped: step(submitted, 'STOP_ANSWER'),
  failed: step(submitted, 'FAIL_ANSWER', { runId: 'shape-run', message: '结构投影' }),
};
for (const [name, sample] of Object.entries(answerStates)) assert.equal(currentConversation(sample).messages.at(-1).status, name);
const codeFiles = ['src/ui/workspace.mjs', 'design/app.mjs', 'design/render.mjs', 'design/navigation.mjs'];
const sourceDigests = {};
for (const file of codeFiles) sourceDigests[file] = createHash('sha256').update(await readFile(path.join(root, file))).digest('hex');
const shape = value => Array.isArray(value) ? { type: 'array', itemExamples: value.map(shape) } : value && typeof value === 'object'
  ? { type: 'object', fields: Object.fromEntries(Object.entries(value).map(([key, child]) => [key, shape(child)])) }
  : { type: value === null ? 'null' : typeof value };
const metadata = {
  version: 'S0-UI-1', scope: 'actual_design_preview_only', storage: 'browser_memory_only', sourceDigests,
  views: UI_VIEWS, actions: UI_ACTIONS, observedNavigation: probes,
  previewStateShape: shape(submitted), answerStatuses: Object.keys(answerStates),
  trueApisConnected: [], productionPersistenceTables: [], userAcceptance: 'pending',
  limitation: 'Executable UI examples and source fingerprints do not prove real API, microphone, avatar, RAG or all-state behavior.',
};
const navigation = ['flowchart LR', ...Object.entries(states).map(([id, state]) => `  ${id}["${state.label}"]`),
  ...probes.map(probe => `  ${probe.from} -->|${probe.label}| ${probe.to}`)].join('\n') + '\n';
const generation = `stateDiagram-v2\n  [*] --> streaming\n  streaming --> streaming: APPEND_ANSWER\n  streaming --> completed: COMPLETE_ANSWER\n  streaming --> stopped: STOP_ANSWER\n  streaming --> failed: FAIL_ANSWER\n`;
const safe = value => String(value).replaceAll('|', '\\|').replaceAll('\n', ' ');
const viewRows = UI_VIEWS.map(view => `| ${view.id} | ${view.label} | ${view.effect} | ${view.requirement} |`).join('\n');
const actionRows = UI_ACTIONS.map(action => `| ${action.id} | ${action.label} | ${action.effect} | ${action.guard} | ${action.requirement} |`).join('\n');
const document = `# S0交互设计与实际UI模型

由\`tools/model-docs.mjs\`从实际UI契约和可执行导航样例生成；修改主源后运行\`npm run models:generate\`，不另手写第二套按钮事实。

## 交付边界

这是独立\`/design/\`入口的可点击设计预览，常显“未连接真实服务”。合成资料、图片、消息及数据只用于界面验收，不能成为正式API失败回退。当前实际数据仅在浏览器内存；刷新会清空会话，真实持久化和业务ER尚未实现。

## 页面与区域

| 视图 | 名称 | 职责 | 需求 |
| --- | --- | --- | --- |
${viewRows}

引用和图片是详情抽屉，语音是可收起的并行区域；它们不是新的业务会话。新会话/切换历史在语音活动时需明确结束语音。静音不取消回答，收起人物不挂断；打开BI或引用保留输入、资料和语音。

## 按钮契约

| action | 用户看到的操作 | 实际效果 | 条件/边界 | 需求 |
| --- | --- | --- | --- | --- |
${actionRows}

## 实际导航投影

以下12个转移是对当前reducer运行得到的呈现样例，不代表所有状态组合已经穷尽验证。

\`\`\`mermaid
${navigation.trim()}
\`\`\`

## 当前消息显示状态

这是设计预览消息的实际状态，不是后端权威Run/供应商播放状态。停止后迟到更新无效；引用/建议和语音不拥有改写旧消息终态的权限。

\`\`\`mermaid
${generation.trim()}
\`\`\`

## 输入与反馈

- 冷启动只准备输入/示例资料，再走与自由提问相同的SUBMIT预览通道；独立夹具输出始终标为示例。
- Enter发送，Shift+Enter换行；中文输入法组合期间Enter不提交。增量显示保留输入框、旧消息按钮及正在选择的追加文本节点，不因逐字更新丢失点击或选区。
- 忙且空草稿时显示停止；有草稿时显示打断并发送。停止保留可见部分，重试使用原问题/资料范围快照，当前新草稿不被偷清。
- 打开或关闭引用不清草稿、资料或语音；原文完整句子标红，相邻及父段用于布局核验，示例资料不构成作业依据。
- 地址中的\`#/workspace\`与\`#/dashboard\`表示视图；浏览器返回可关闭详情或返回上一视图，不倒退业务会话、不结束语音、不回滚BI数据。刷新仅恢复基础视图，真实会话持久化待S1。
- BI筛选更新实际示例数据视图；旧问题保留旧筛选快照。三个建议属于该消息，点击后进入当前会话新轮。
- 语音区域仅呈现布局/状态预览，不申请麦克风，不假称实时识别、真人连接或已播报；媒体错误预览仍允许问答和BI操作。
- 设计说明可选择一次回答失败或人物不可用，检查恢复布局；这些场景只能存在于design入口。

## 代码一致性与差距

\`docs/ui-contract.json\`记录当前代码摘要、按钮/视图契约、观察到的导航和内存数据结构。\`npm run models:check\`发现源代码/投影漂移即失败；交互和竞态仍由测试核验，不能只靠摘要证明语义。

长期目标与测试参考见\`docs/reference/\`。当前没有真实问答/检索/ASR/数字人/视觉服务，也没有新业务持久化、实际业务数据库ER或用户验收通过记录。下一步按\`docs/status.md\`推进。
`;
const outputs = new Map([
  ['docs/interaction.md', document],
  ['docs/ui-contract.json', JSON.stringify(metadata, null, 2) + '\n'],
  ['docs/models/ui-navigation.mmd', navigation],
  ['docs/models/ui-answer-state.mmd', generation],
]);
const write = process.argv.includes('--write');
const differences = [];
for (const [name, expected] of outputs) {
  const file = path.join(root, name);
  if (write) { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, expected); }
  else {
    const existing = await readFile(file, 'utf8').catch(() => '');
    if (existing !== expected) differences.push(name);
  }
}
if (differences.length) {
  console.error('UI contract/model drift: ' + differences.join(', ')); process.exitCode = 1;
} else console.log(`${write ? 'Generated' : 'Checked'} ${outputs.size} actual UI model artifacts; real API acceptance remains pending.`);
