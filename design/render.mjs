// Pure S0 design renderer. No listeners, network calls, media access or input mutation.
import { renderVoiceExperience } from './voice-render.mjs';
export function escapeHtml(value = '') {
  return String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[character]));
}
const svg = body => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
export const icons = Object.freeze({
  book: svg('<path d="M12 5c-3-2-6-2-9-1v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1Z"/><path d="M12 5v15"/>'),
  file: svg('<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8Z"/><path d="M14 3v5h5M9 12h6m-6 4h6"/>'),
  image: svg('<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m4 17 5-5 4 4 3-3 5 5"/>'),
  chart: svg('<path d="M4 3v17h17M8 15v-4m5 4V6m5 9V9"/>'),
  home: svg('<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  chat: svg('<path d="M20 11a8 8 0 0 1-8 8H5l-3 3V11a9 9 0 0 1 18 0Z"/><path d="M7 9h9m-9 4h6"/>'),
  mic: svg('<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/>'),
  micOff: svg('<path d="m3 3 18 18M9 9v3a3 3 0 0 0 5 2m1-4V5a3 3 0 0 0-5-2M5 10v2a7 7 0 0 0 12 5m2-5v-2M12 19v3m-4 0h8"/>'),
  send: svg('<path d="m12 4 7 7m-7-7-7 7m7-7v16"/>'),
  stop: svg('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
  close: svg('<path d="m6 6 12 12M6 18 18 6"/>'),
  collapse: svg('<path d="m6 9 6 6 6-6"/>'),
  expand: svg('<path d="m6 15 6-6 6 6"/>'),
  arrow: svg('<path d="M5 12h14m-5-5 5 5-5 5"/>'),
  copy: svg('<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 8V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h4"/>'),
  retry: svg('<path d="M4 9a8 8 0 1 1 0 6M4 4v5h5"/>'),
  play: svg('<path d="m9 5 11 7-11 7Z"/>'),
  pause: svg('<path d="M8 5v14M16 5v14"/>'),
  fullscreen: svg('<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>'),
  info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>'),
  check: svg('<path d="m5 12 4 4L19 6"/>'),
  layers: svg('<path d="m12 3 10 5-10 5L2 8Zm-9 9 9 5 9-5m-18 5 9 5 9-5"/>'),
});
const icon = name => icons[name] || icons.file;
const e = escapeHtml;
const finite = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const numberText = value => Number.isFinite(Number(value)) ? new Intl.NumberFormat('zh-CN').format(Number(value)) : '—';
function safeImageUrl(value) {
  const text = String(value ?? '');
  return /^(?:\.\/assets\/[\w./-]+\.svg|blob:[^<>"'\s]+|data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/=]+)$/.test(text) ? text : '';
}
function imageMarkup(attachment, className = '') {
  const url = safeImageUrl(attachment?.url);
  return url ? `<img class="${e(className)}" src="${e(url)}" alt="${e(attachment?.name || '所选图片')}" loading="lazy">` : `<span class="image-unavailable">${icon('image')}图片预览不可用</span>`;
}
function renderCapabilityCards(fixtures) {
  return `<div class="starter-grid">${(fixtures.starters ?? []).map(starter => `
      <button class="starter-card" type="button" data-action="starter" data-id="${e(starter.id)}">
        <span class="starter-icon">${icon(starter.icon)}</span>
        <span class="starter-title">${e(starter.title)}</span>
        <span class="starter-description">${e(starter.description)}</span>
        <span class="starter-arrow">${icon('arrow')}</span>
      </button>`).join('')}
    </div>`;
}
function renderStarterCards(fixtures) {
  return `<div class="empty-state">
    <span class="section-kicker">当前会话 · 开放提问</span>
    <h1>从一个问题开始</h1>
    <p>直接提问，也可以带上文档、现场图片或看板数据。</p>
    ${renderCapabilityCards(fixtures)}
    <p class="sample-footnote">以上入口展示示例流程；你也可以自由输入，当前不提供真实业务判断。</p>
  </div>`;
}
function renderMessageAttachments(attachments = []) {
  if (!attachments.length) return '';
  return `<div class="message-attachments">${attachments.map(attachment => attachment.kind === 'image'
    ? `<button class="message-image" type="button" data-action="open-image" data-id="${e(attachment.id)}" aria-label="查看图片：${e(attachment.name)}">${imageMarkup(attachment)}<span>${e(attachment.name)} · 预览</span></button>`
    : `<span class="message-file">${icon('file')}<span>${e(attachment.name)}</span></span>`).join('')}</div>`;
}
export function renderMessages(conversation, fixtures = {}) {
  const messages = conversation?.messages ?? [];
  if (!messages.length) return renderStarterCards(fixtures);
  return messages.map(message => {
    const mine = message.role === 'user';
    const failed = message.status === 'failed';
    const streaming = message.status === 'streaming';
    const stopped = message.status === 'stopped';
    const text = String(message.text ?? '');
    const sources = message.sources ?? [];
    const suggestions = message.suggestions ?? [];
    const changedScope = !mine && message.kind === 'bi' && message.input?.dashboardUnit && fixtures.currentUnit && message.input.dashboardUnit !== fixtures.currentUnit;
    const output = fixtures.voiceOutput;
    const replaying = fixtures.voiceActive === true && output?.messageId === message.id && ['playing','paused'].includes(output.status);
    return `<article class="message ${mine ? 'message-user' : 'message-assistant'}" data-message-id="${e(message.id)}" aria-label="${mine ? '我的问题' : '小安示例回答'}">
      <div class="message-heading">${mine ? '<span>我</span>' : `<span class="assistant-mark">${icon('layers')}</span><span>小安</span><span class="message-preview-label">示例回答</span>`}</div>
      <div class="message-content">
        ${changedScope ? `<p class="message-preview-label">此回答依据：${e(message.input.dashboardUnit)}；当前看板范围已变更。</p>` : ''}
        ${renderMessageAttachments(message.attachments)}
        <div class="message-body" data-message-body>${text ? e(text) : streaming ? '<span class="pending-text">正在展示示例回答…</span>' : ''}</div>
        ${!mine && message.chart ? `<figure class="message-rich-chart"><figcaption>${fixtures.chartIdentityPrefix === 'mini-' ? `<button type="button" class="mini-chart-open" data-action="voice-history" data-message="${e(message.id)}" title="放大查看完整回答与此图表">${e(message.chart.title || '当前回答图表')}${icon('arrow')}</button>` : e(message.chart.title || '当前回答图表')}<span>${e(message.chart.unit || message.input?.dashboardUnit || '')} · ${e(message.chart.period || '示例数据')}</span></figcaption>${renderChart(message.chart, (fixtures.chartIdentityPrefix || '') + 'message-' + message.id)}</figure>` : ''}
        ${failed ? `<div class="message-error" role="status">${icon('info')}<span>${e(message.error || '本次预览未完成，原问题和资料已保留。')}</span></div>` : ''}
        ${sources.length ? `<div class="message-sources"><span class="source-label">示例引用</span>${sources.map((source, index) => `<button type="button" class="source-chip" data-action="open-source" data-message="${e(message.id)}" data-source="${e(source.id)}" title="打开示例原文：${e(source.location)}"><span class="source-number">${index + 1}</span><span>${e(source.name)}<small>${e(source.location)}</small></span>${icon('arrow')}</button>`).join('')}</div>` : ''}
        ${!mine ? `<div class="message-footer">
          <span class="answer-state ${failed ? 'state-error' : ''}" data-history-output-status data-output-message="${e(message.id)}">${replaying ? (output.status === 'playing' ? '字幕回放中 · 无声音' : '字幕回放已暂停 · 无声音') : failed ? '预览失败' : stopped ? '已停止 · 已有内容保留' : streaming ? '示例内容展示中' : '交互示例 · 非实际业务回答'}</span>
          <span class="message-tools">${failed && message.input ? `<button type="button" class="text-button" data-action="retry" data-message="${e(message.id)}">${icon('retry')}重试原问题</button>` : ''}${fixtures.voiceActive === true && message.status === 'completed' && text ? (replaying ? `<button type="button" class="text-button" data-action="${output.status === 'playing' ? 'pause-output' : 'resume-output'}" title="${output.status === 'playing' ? '暂停' : '继续'}字幕回放，无声音">${icon(output.status === 'playing' ? 'pause' : 'play')}${output.status === 'playing' ? '暂停' : '继续'}</button><button type="button" class="text-button" data-action="stop-output" title="结束字幕回放，保留回答">${icon('stop')}结束回放</button>` : `<button type="button" class="text-button" data-action="play-output" data-message="${e(message.id)}" title="字幕回放预览，无声音，不重新生成回答">${icon('play')}字幕回放</button>`) : ''}${text ? `<button type="button" class="icon-button" data-action="copy-answer" data-message="${e(message.id)}" title="复制这条回答" aria-label="复制这条回答">${icon('copy')}</button>` : ''}</span>
        </div>` : ''}
        ${!mine && message.status === 'completed' && suggestions.length ? `<div class="suggestions"><p>继续提问</p><div>${suggestions.slice(0, 3).map(question => `<button type="button" data-action="suggestion" data-question="${e(question)}"><span>${e(question)}</span>${icon('arrow')}</button>`).join('')}</div></div>` : ''}
      </div>
    </article>`;
  }).join('');
}
function renderAttachmentTray(attachments = []) {
  if (!attachments.length) return '';
  return `<div class="attachment-tray" aria-label="当前会话资料">${attachments.map(attachment => `<div class="attachment-chip">
    ${attachment.kind === 'image'
      ? `<button class="attachment-preview" type="button" data-action="open-image" data-id="${e(attachment.id)}" title="查看图片：${e(attachment.name)}">${icon('image')}<span>${e(attachment.name)}</span></button>`
      : `<span class="attachment-document">${icon('file')}<span>${e(attachment.name)}</span></span>`}
    <span class="attachment-preview-tag">预览</span>
    <button class="attachment-remove" type="button" data-action="remove-attachment" data-id="${e(attachment.id)}" aria-label="移除资料：${e(attachment.name)}" title="从后续提问资料中移除">${icon('close')}</button>
  </div>`).join('')}</div>`;
}
function renderComposer(conversation) {
  const busy = Boolean(conversation.active);
  const hasText = Boolean(conversation.draft?.trim());
  const stop = busy && !hasText;
  const label = stop ? '停止' : busy ? '打断并发送' : '发送';
  return `<div class="composer-wrap">
    ${renderAttachmentTray(conversation.attachments)}
    <form id="composer-form" class="composer">
      <label class="sr-only" for="composer">输入问题</label>
      <textarea id="composer" name="question" rows="2" placeholder="输入问题，也可以添加资料后继续问…" autocomplete="off">${e(conversation.draft)}</textarea>
      <div class="composer-toolbar"><div class="composer-input-actions">
        <button type="button" class="composer-action" data-action="upload" title="添加文档或现场图片" aria-label="添加文档或现场图片">${icon('plus')}<span>添加资料</span></button>
      </div><button id="send-button" class="send-button" type="${stop ? 'button' : 'submit'}" data-action="${stop ? 'stop' : 'send'}" aria-label="${label}" ${!busy && !hasText ? 'disabled' : ''}><span class="send-icon">${icon('send')}</span><span class="stop-icon">${icon('stop')}</span><span data-send-label>${label}</span></button></div>
    </form>
    <p class="composer-note">当前为文字交互预览，资料尚未上传或解析。<span>Enter 发送 · Shift + Enter 换行</span></p>
  </div>`;
}
function renderChart(data, identity = 'current-dashboard', compact = false) {
  const rows = data.rows ?? [];
  if (!rows.length) return '<p class="empty-data">当前范围没有示例数据。</p>';
  const maxValue = Math.max(1, ...rows.flatMap(row => [finite(row.findings), finite(row.resolved)]));
  const max = Math.ceil(maxValue / 5) * 5;
  const step = compact ? 44 : 65;
  const plotX = 105, plotW = 330, height = rows.length * step + 48;
  const ticks = [0, max / 2, max];
  const chartId = 'chart-' + Array.from(String(identity)).map(character => /[a-zA-Z0-9_-]/.test(character) ? character : '-' + character.codePointAt(0).toString(16) + '-').join('');
  return `<svg class="dashboard-chart" viewBox="0 0 500 ${height}" role="img" aria-labelledby="${e(chartId)}-title ${e(chartId)}-desc">
    <title id="${e(chartId)}-title">当前范围各班组发现事项与已处理数量（示例）</title>
    <desc id="${e(chartId)}-desc">${e(rows.map(row => `${row.label}，发现${row.findings}项，已处理${row.resolved}项`).join('；'))}</desc>
    ${ticks.map(tick => {const x=plotX+plotW*tick/max; return `<path d="M${x} 10V${height-25}" stroke="#e4ebf5" stroke-dasharray="3 4"/><text x="${x}" y="${height-6}" text-anchor="middle" fill="#697d97" font-size="12">${numberText(tick)}</text>`;}).join('')}
    ${rows.map((row, index) => {const y=18+index*step; return `<text x="93" y="${y+19}" text-anchor="end" fill="#405570" font-size="13">${e(row.label)}</text>
      <rect x="${plotX}" y="${y}" width="${Math.max(0,finite(row.findings))*plotW/max}" height="14" rx="3" fill="#386bd6"/><text x="${plotX+Math.max(0,finite(row.findings))*plotW/max+7}" y="${y+11}" fill="#264778" font-size="12">${numberText(row.findings)}</text>
      <rect x="${plotX}" y="${y+23}" width="${Math.max(0,finite(row.resolved))*plotW/max}" height="10" rx="3" fill="#a8c1ef"/><text x="${plotX+Math.max(0,finite(row.resolved))*plotW/max+7}" y="${y+32}" fill="#637b9d" font-size="12">${numberText(row.resolved)}</text>`;}).join('')}
  </svg>`;
}
function renderDashboard(state, fixtures, conversation) {
  const data = typeof fixtures.dashboardFor === 'function' ? fixtures.dashboardFor(state.dashboard?.unit || '全部单位') : {rows:[],units:[],metrics:{}};
  const metrics = data.metrics ?? {};
  return `<section class="dashboard-panel" aria-label="当前会话BI看板">
    <div class="dashboard-title"><div><span class="section-kicker">同一会话 · 同一数据范围</span><h1>${e(data.title || '现场巡检看板')}</h1><p>${e(data.period || '示例数据')}</p></div><span class="sample-label">示例数据</span></div>
    <div class="dashboard-filter"><label for="unit-filter">单位范围</label><select id="unit-filter" data-action="filter" aria-label="筛选BI单位范围">${(data.units ?? []).map(unit => `<option value="${e(unit.id)}" ${unit.id === state.dashboard?.unit ? 'selected' : ''}>${e(unit.label)}</option>`).join('')}</select><span>切换后，下一次分析使用此范围。</span></div>
    <div class="metric-grid">${[
      ['巡检记录',metrics.checks,'条'],['发现事项',metrics.findings,'项'],['待复核',metrics.pending,'项'],['已处理占比',metrics.completionRate,'%']
    ].map(([label,value,unit]) => `<div class="metric"><span>${label}</span><strong>${numberText(value)}<small>${unit}</small></strong></div>`).join('')}</div>
    <section class="chart-card"><header><h2>班组事项分布</h2><div class="chart-legend"><span><i></i>发现事项</span><span><i></i>已处理</span></div></header>${renderChart(data, 'current-dashboard', state.voice.active)}</section>
    <section class="dashboard-table"><h2>当前范围明细</h2><div class="table-scroll" tabindex="0" role="region" aria-label="班组示例数据表，可横向滚动"><table><thead><tr><th scope="col">班组</th><th scope="col">巡检记录</th><th scope="col">发现</th><th scope="col">已处理</th><th scope="col">待复核</th></tr></thead><tbody>${(data.rows ?? []).map(row => `<tr><th scope="row"><button type="button" class="table-filter" data-action="filter" data-unit="${e(row.id)}" title="只查看${e(row.label)}">${e(row.label)}</button></th><td>${numberText(row.checks)}</td><td>${numberText(row.findings)}</td><td>${numberText(row.resolved)}</td><td>${numberText(row.pending)}</td></tr>`).join('')}</tbody></table></div></section>
    <div class="dashboard-bottom"><p>当前范围：<strong>${e(data.unitLabel || state.dashboard?.unit)}</strong><br>分析与图表使用相同示例数值。</p><button class="primary-button" type="button" data-action="analyze-dashboard" title="在当前会话分析此页可见范围">${icon('chart')}${conversation.active ? '打断并分析' : '分析当前范围'}</button></div>
  </section>`;
}
function highlightQuote(context, quote) {
  const text = String(context ?? '');
  const match = String(quote ?? '');
  return match && text.includes(match) ? text.split(match).map(e).join(`<mark>${e(match)}</mark>`) : e(text);
}
function renderOverlay(state) {
  if (state.pendingNavigation) return `<div class="modal-layer"><div class="modal-scrim"></div><section class="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="navigation-title"><span class="dialog-symbol">${icon('mic')}</span><h2 id="navigation-title">语音仍属于当前会话</h2><p>切换前需要结束当前语音预览。已有文字、资料和独立文字回答会保留。</p><div class="confirm-actions"><button type="button" class="secondary-button" data-action="cancel-navigation">留在当前会话</button><button type="button" class="primary-button" data-action="confirm-navigation">结束语音并切换</button></div></section></div>`;
  const overlay = state.overlay;
  if (!overlay) return '';
  let title, content, className = '';
  if (overlay.type === 'evidence') {
    const source = overlay.source ?? {};
    title = '原文依据';
    content = `<div class="evidence-disclaimer">示例资料·非作业依据</div><h3 class="source-document-title">${e(source.name)}</h3><dl class="source-metadata"><div><dt>章节位置</dt><dd>${e(source.location || '未提供')}</dd></div><div><dt>资料版本</dt><dd>${e(source.version || '未提供')}</dd></div></dl><div class="evidence-reading"><div class="reading-heading"><span>相邻原文</span><span class="highlight-key">红色标记为完整引用依据</span></div><div class="evidence-text">${highlightQuote(source.context || source.quote, source.quote)}</div></div>${source.parentText ? `<details class="parent-evidence"><summary>展开所在完整片段</summary><div class="evidence-text">${highlightQuote(source.parentText, source.quote)}</div></details>` : ''}<p class="drawer-footnote">此处展示引用阅读交互，不代表已连接本地知识库。</p>`;
  } else if (overlay.type === 'image') {
    title = '图片预览';
    className = 'image-drawer';
    content = `<p class="image-name">${e(overlay.attachment?.name)}</p><div class="large-image">${imageMarkup(overlay.attachment)}</div><p class="drawer-footnote">仅本地交互预览，图片未上传、未调用视觉模型，不形成实际违章结论。</p>`;
  } else {
    title = '设计预览说明';
    content = `<div class="help-intro">这是S0可点击交互稿，尚未连接真实服务。</div><ul class="help-list"><li>自由提问与四个示例入口共用同一交互流程，展示的回答均为明确标注的示例。</li><li>资料保留在当前会话；仅全屏语音内的BI和引用详情保留语音，返回HOME或文字问答会结束语音。</li><li>普通文字与BI页面不启动数字人。只有显式进入全屏语音才展示人物；当前为原创静态插画，不采集音频，也不实际播报。</li><li>BI使用本地示例数值；照片为原创示意图，不能作为作业或违章判断依据。</li><li>本稿不包含声纹操作。真实问答、语音、数字人和图像能力将在后续阶段验收。</li></ul><section class="review-scenarios"><h3>评审用状态切换</h3><p>仅影响当前设计稿，不调用任何服务。</p><button class="secondary-button" type="button" data-action="scenario" data-scenario="normal">正常布局</button><button class="secondary-button" type="button" data-action="scenario" data-scenario="answer-error">下一问回答失败</button><button class="secondary-button" type="button" data-action="scenario" data-scenario="media-error">人物不可用，保留问答</button></section>`;
  }
  const returnHistory = overlay.returnTo === 'history';
  return `<div class="overlay-layer"><button type="button" class="overlay-scrim" data-action="close-overlay" aria-label="${returnHistory ? '返回对话历史' : '关闭详情'}"></button><aside class="detail-drawer ${className}" role="dialog" aria-modal="true" aria-labelledby="drawer-title"><header><div><span class="section-kicker">当前会话 · 详情</span><h2 id="drawer-title">${title}</h2></div><button class="${returnHistory ? 'drawer-back-button' : 'icon-button'}" type="button" data-action="close-overlay" title="${returnHistory ? '返回对话历史' : '关闭详情'}" aria-label="${returnHistory ? '返回对话历史' : '关闭详情'}">${returnHistory ? icon('arrow') + '<span>返回历史</span>' : icon('close')}</button></header><div class="drawer-content">${content}</div></aside></div>`;
}
function renderBrand(className = 'brand') {
  return `<button type="button" class="${className}" data-action="home" title="返回HOME首页" aria-label="小安工作台，返回HOME首页"><span class="brand-mark">${icon('layers')}</span><span>小安工作台</span></button>`;
}
function renderMainNavigation(state,className = 'view-navigation') {
  const items=[['home','HOME','home'],['workspace','文字问答','chat'],['dashboard','BI看板','chart'],['start-voice','全屏语音','mic']];
  return `<nav class="${className}" aria-label="主导航">${items.map(([action,label,glyph])=>`<button type="button" class="nav-item ${state.view===action?'selected':''}" data-action="${action}" ${state.view===action?'aria-current="page"':''} title="${action==='start-voice'?'明确进入全屏语音交互；当前仅设计预览':label}">${icon(glyph)}<span>${label}</span></button>`).join('')}</nav>`;
}
function renderReviewBar() {
  return `<div class="review-bar"><span>${icon('info')}<strong>交互设计稿 · 未连接真实服务</strong><span class="review-detail">示例内容不构成业务依据</span></span><button type="button" data-action="design-help">预览说明${icon('arrow')}</button></div>`;
}
function renderHome(state,fixtures) {
  const conversation=state.conversations.find(item=>item.id===state.currentId);
  const continued=Boolean(conversation && (conversation.messages.length || conversation.draft?.trim() || conversation.attachments.length));
  return `${renderReviewBar()}<main class="home-page" data-home-page ${state.overlay || state.pendingNavigation?'inert':''}>
    <header class="home-topbar">${renderBrand('brand home-brand')}${renderMainNavigation(state,'home-navigation')}</header>
    <div class="home-content">
      <section class="home-introduction" aria-labelledby="home-title"><span class="home-eyebrow">电力安全监察 · 数字人语音交互</span><h1 id="home-title">开口问小安，<br>边对话，边分析。</h1><p class="home-description">与小安语音对话，识别文字边说边修订；核对规章原文、查看现场图片，一句话打开BI，继续分析当前数据。</p>
        <div class="home-entry-actions"><button type="button" class="home-voice-entry" data-home-voice-entry data-action="start-voice">${icon('mic')}进入全屏语音交互${icon('arrow')}</button><button type="button" class="home-text-entry" data-home-text-entry data-action="workspace">${icon('chat')}${continued?'继续当前问答':'使用文字问答'}</button></div>
        <div class="home-voice-cost" data-voice-cost-note><p>正式服务中，进入全屏语音后启动数字人，退出即结束连接；数字人服务按使用时长计费。</p><span>当前仅设计预览，不启动真实连接，不产生数字人费用。</span></div>
      </section>
      <section class="home-capabilities" data-home-capabilities aria-labelledby="home-capabilities-title"><header><div><span class="section-kicker">同一会话 · 连续上下文</span><h2 id="home-capabilities-title">从你的任务开始</h2></div><span>以下为交互示例</span></header>${renderCapabilityCards(fixtures)}<p>也可以直接进入文字问答，自由输入问题，无需选择示例。</p></section>
      <footer class="home-footer"><span>小安工作台 · 电力安全监察RAG</span><span>普通文字问答与BI页面不启动数字人</span></footer>
    </div>
  </main>${renderOverlay(state)}`;
}
function renderSidebar(state) {
  return `<aside class="sidebar" aria-label="会话和视图导航">${renderBrand()}<button class="new-chat-button" type="button" data-action="new-chat" title="新会话" aria-label="新会话">${icon('plus')}<span>新会话</span></button>${renderMainNavigation(state)}<div class="conversation-list"><h2>会话</h2><nav aria-label="选择会话">${state.conversations.map(conversation=>`<button type="button" class="conversation-link ${conversation.id===state.currentId?'selected':''}" data-action="select-chat" data-id="${e(conversation.id)}" ${conversation.id===state.currentId?'aria-current="true"':''} title="${e(conversation.title)}"><span>${e(conversation.title || '新会话')}</span>${conversation.active?'<span class="conversation-activity" aria-label="示例回答展示中"></span>':''}</button>`).join('')}</nav></div><div class="sidebar-footer"><span class="preview-dot"></span><p>文字问答与资料溯源<span>普通页面不启动数字人</span></p></div></aside>`;
}
export function renderWorkspace(state, fixtures = {}) {
  if (state.voice?.active && ['voice','dashboard'].includes(state.view)) {
    return renderVoiceExperience(state,{...fixtures,voiceActive:true},{escapeHtml,icons,renderMessages,renderDashboard,renderOverlay,renderChart});
  }
  if (state.view==='home') return renderHome(state,fixtures);
  const conversation=state.conversations.find(item=>item.id===state.currentId) ?? state.conversations[0] ?? {title:'新会话',draft:'',attachments:[],messages:[],active:null};
  const modal=Boolean(state.overlay || state.pendingNavigation);
  const textFixtures={...fixtures,voiceActive:false};
  return `${renderReviewBar()}
    <div class="workspace-shell" ${modal?'inert':''}>${renderSidebar(state)}
      <main class="main-workspace">
        <header class="workspace-header"><div><span class="workspace-eyebrow">${state.view==='dashboard'?'当前会话 / BI看板':'当前会话 / 文字问答'}</span><p>${e(conversation.title || '新会话')}</p></div><span class="header-context">资料与问答持续保留在当前会话</span></header>
        <div class="work-area ${state.view==='dashboard'?'dashboard-layout':'chat-layout'}">
          ${state.view==='dashboard'?renderDashboard(state,textFixtures,conversation):''}
          <section class="conversation-panel" aria-label="${state.view==='dashboard'?'当前会话的看板分析与提问':'当前会话文字问答'}">
            ${state.view==='dashboard'?'<header class="conversation-panel-header"><h2>继续分析</h2><span>与文字问答共用当前会话</span></header>':''}
            <div class="message-scroll" data-message-scroll><div class="messages" data-messages>${renderMessages(conversation,textFixtures)}</div></div>
            ${renderComposer(conversation)}
          </section>
        </div>
      </main>
    </div>${renderOverlay(state)}`;
}
