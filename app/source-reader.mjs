const escape = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

// Offsets always address original text. Formatting never changes source data.
export function evidenceSpans(raw, source) {
  if (source.verification !== 'verified') return [];
  const original = String(source.text ?? ''), base = raw.indexOf(original);
  if (base < 0) return [];
  const quotes = source.quotes?.length ? source.quotes : source.quote ? [{text: source.quote, start: original.indexOf(source.quote), end: original.indexOf(source.quote) + source.quote.length}] : [];
  const spans = quotes.filter(q => Number.isInteger(q.start) && q.start >= 0 && q.end > q.start && original.slice(q.start,q.end) === q.text).map(q => [base+q.start,base+q.end]).sort((a,b)=>a[0]-b[0]);
  const merged = [];
  for (const span of spans) {
    const last = merged.at(-1);
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1],span[1]);
    else merged.push([...span]);
  }
  return merged;
}

function tableAt(raw, start) {
  // Explicit row boundaries support both Markdown newlines and Bailian's
  // flattened "| ... | | ... |" rows. No columns are inferred from numbers.
  const boundary = /\|(?:[ \t]+\||[ \t]*\r?\n[ \t]*\|)/g;
  boundary.lastIndex = start + 1;
  const first = boundary.exec(raw);
  if (!first || first.index-start > 2000) return null;
  const width = raw.slice(start+1,first.index).split('|').length;
  if (width < 2 || width > 16) return null;
  const rows = []; let cursor = start, end = start;
  for (let count = 0; count < 200; count++) {
    if (raw[cursor] !== '|') break;
    const cells = []; let at = cursor + 1;
    for (let column = 0; column < width; column++) {
      const close = raw.indexOf('|', at);
      if (close < 0 || close-at > 4000 || raw.slice(at,close).includes('\n')) return rows.length > 1 ? {rows,end} : null;
      cells.push({start:at,end:close}); at = close+1;
    }
    rows.push(cells); end = at;
    const gap = /^[ \t]*(?:\r?\n[ \t]*)?\|/.exec(raw.slice(at));
    if (!gap) break;
    cursor = at + gap[0].length - 1;
  }
  return rows.length >= 2 ? {rows,end} : null;
}

export function renderEvidence(rawValue, source) {
  const raw = String(rawValue ?? ''), spans = evidenceSpans(raw,source);
  function piece(start,end) {
    let cursor = start, html = '';
    for (const [a,b] of spans) {
      if (a >= end || b <= start) continue;
      const from = Math.max(a,start), to = Math.min(b,end);
      html += escape(raw.slice(cursor,from)) + '<mark>' + escape(raw.slice(from,to)) + '</mark>'; cursor = to;
    }
    return html + escape(raw.slice(cursor,end));
  }
  let result = '', cursor = 0, search = 0;
  while (search < raw.length) {
    const start = raw.indexOf('|',search);
    if (start < 0) break;
    const table = tableAt(raw,start);
    if (!table) { search = start+1; continue; }
    result += piece(cursor,start);
    const rows = table.rows.filter(row => !row.every(cell => /^\s*:?-{3,}:?\s*$/.test(raw.slice(cell.start,cell.end))));
    result += '<div class="evidence-table-scroll" tabindex="0" aria-label="引用原文表格，可横向滚动"><table class="evidence-table"><thead><tr>' + rows[0].map(cell => '<th scope="col">'+piece(cell.start,cell.end)+'</th>').join('')+'</tr></thead><tbody>';
    result += rows.slice(1).map(row => '<tr>'+row.map(cell => '<td>'+piece(cell.start,cell.end)+'</td>').join('')+'</tr>').join('');
    result += '</tbody></table></div>';
    cursor = table.end; search = cursor;
  }
  return result + piece(cursor,raw.length);
}
