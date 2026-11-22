// Design-only, authored synthetic material. Never import from a real service.
const sampleSource = {
  id: 'example-record-1', name: '巡检记录填写说明（示例）', version: 'UI-1',
  location: '第一章 · 第二条 · 第1页',
  quote: '巡检记录应包含检查时间、地点、发现事项、处理状态和记录人。',
  context: '第一章　记录要求\n第一条　记录应按实际检查顺序填写，便于后续核对。\n第二条　巡检记录应包含检查时间、地点、发现事项、处理状态和记录人。\n第三条　无法确认的事项应单独标注，不得以推测代替事实。',
  parentText: '巡检记录填写说明（交互示例资料，非作业依据）\n\n第一章　记录要求\n第一条　记录应按实际检查顺序填写，便于后续核对。\n第二条　巡检记录应包含检查时间、地点、发现事项、处理状态和记录人。\n第三条　无法确认的事项应单独标注，不得以推测代替事实。\n\n第二章　整理与核对\n第四条　整理时保留原记录，以便核对信息。',
};

const teams = [
  { id: '土建一班', label: '土建一班', checks: 36, findings: 9, resolved: 7, pending: 2 },
  { id: '安装二班', label: '安装二班', checks: 32, findings: 7, resolved: 5, pending: 2 },
  { id: '电气三班', label: '电气三班', checks: 28, findings: 5, resolved: 4, pending: 1 },
  { id: '检修四班', label: '检修四班', checks: 24, findings: 3, resolved: 2, pending: 1 },
];

export const attachments = [
  { id: 'example-doc', name: '巡检记录填写说明（示例）.txt', kind: 'document', preview: true },
  { id: 'example-photo', name: '现场图片（交互示例）.svg', kind: 'image', url: './assets/scene.svg', preview: true },
];

export const starters = [
  { id: 'knowledge', icon: 'book', title: '问规程，找依据', description: '从问题出发，展开原文核对', question: '巡检记录应包含哪些内容？' },
  { id: 'document', icon: 'file', title: '围绕文档提问', description: '资料留在会话中，可以继续问', question: '这份文档对巡检记录有什么要求？' },
  { id: 'image', icon: 'image', title: '查看现场图片', description: '看清发现、位置与复核范围', question: '帮我看看这张现场图片。' },
  { id: 'dashboard', icon: 'chart', title: '打开并分析BI', description: '图表与分析使用同一数据范围', question: '本月哪个班组的发现事项最多？' },
];

export function dashboardFor(unit = '全部单位') {
  const rows = unit === '全部单位' ? teams : teams.filter(row => row.id === unit);
  const metrics = rows.reduce((sum, row) => {
    for (const key of ['checks', 'findings', 'resolved', 'pending']) sum[key] += row[key];
    return sum;
  }, { checks: 0, findings: 0, resolved: 0, pending: 0 });
  metrics.completionRate = metrics.findings ? Math.round(metrics.resolved / metrics.findings * 100) : 0;
  return {
    title: '现场巡检看板', period: '2026年11月 · 示例数据', unitLabel: unit,
    units: [{ id: '全部单位', label: '全部单位' }, ...teams.map(({ id, label }) => ({ id, label }))],
    rows, metrics,
  };
}

export const fixtures = { starters, attachments, sources: [sampleSource], dashboardFor };

export function dashboardSnapshot(unit = '全部单位') {
  const data = dashboardFor(unit);
  return structuredClone({ id: `sample-UI-1-${unit}`, version: 'UI-1', unit, title: data.title, period: data.period,
    rows: data.rows, metrics: data.metrics, source: 'design-synthetic' });
}

export const voiceExamples = {
  knowledge: { label: '规章问答 · 边说边纠正', frames: ['巡', '巡检', '巡检记路', '巡检记录', '巡检记录应包含', '巡检记录应包含哪些内荣', '巡检记录应包含哪些内容？'] },
  'open-bi': { label: '打开BI看板', frames: ['打', '打开', '打开逼爱', '打开BI', '打开BI看板'] },
  'analyze-bi': { label: '分析当前看板', frames: ['分析', '分析当前', '分析当前看板数句', '分析当前看板数据，哪些班组的待复核事项最多？'] },
  'close-bi': { label: '退出BI看板', frames: ['退', '退出', '退出看板', '退出BI看板'] },
};

export function previewAnswer(question, { kind = 'text', unit = '全部单位', snapshot } = {}) {
  if (kind === 'bi') {
    const data = snapshot ?? dashboardSnapshot(unit);
    unit = data.unit ?? unit;
    const first = [...data.rows].sort((a, b) => b.findings - a.findings)[0];
    return {
      text: `示例数据分析\n当前范围：${unit}，2026年11月。\n共${data.metrics.checks}条巡检记录、${data.metrics.findings}项发现事项，其中${data.metrics.pending}项待复核。${first ? `${first.label}的发现事项为${first.findings}项。` : '当前范围暂无数据。'}\n以上数值直接根据此页示例数据计算；模型分析能力尚未接入。`,
      sources: [],
      chart: structuredClone(data),
      suggestions: ['按班组比较待复核事项。', '当前范围的闭环率是多少？', '回到全部单位查看分布。'],
    };
  }
  if (kind === 'vision') return {
    text: '图片分析布局预览\n这里将展示本次图片的发现事项、定位及判断限制。\n当前图片为原创示意图，尚未调用视觉模型，不形成实际违章结论。你可以点击图片查看大图，也可以继续补充问题。',
    sources: [],
    suggestions: ['这张图片中哪些内容需要进一步确认？', '我补充一张其他角度的照片。', '针对同一张图片继续说明。'],
  };
  if (/巡检|记录|文档|资料/.test(question)) return {
    text: '引用阅读布局预览\n示例资料将记录内容列为：检查时间、地点、发现事项、处理状态和记录人。点击引用可以核对完整句子、相邻段落和章节位置。\n这段内容仅用于交互设计验收，非专业规程结论。实际问答与检索服务尚未接入。',
    sources: [sampleSource],
    suggestions: ['这份文档如何处理无法确认的事项？', '请把记录内容整理成一个清单。', '展示这一条所在的完整章节。'],
  };
  return {
    text: '当前消息布局预览\n你的自由提问已进入与示例入口相同的交互流程。这里将展示针对本次问题生成的回答。\n当前为独立UI设计稿，尚未连接问答服务；不会将示例资料冒充这个问题的真实答案。',
    sources: [],
    suggestions: [`我想补充“${question.slice(0, 24)}”的背景。`, '结合当前会话中的资料继续分析。', '请说明回答所依据的信息。'],
  };
}
