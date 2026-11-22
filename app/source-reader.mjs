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

function markdownAt(raw,start) {
  const rows=[];let cursor=start,end=start;
  while(rows.length<200 && raw[cursor]==='|') {
    const lineEnd=raw.indexOf('\n',cursor),line=raw.slice(cursor,lineEnd<0?raw.length:lineEnd).trimEnd();
    if(!line.endsWith('|'))return rows.length>=2?{invalid:true,end:raw.length}:null;
    const pipes=[...line.matchAll(/\|/g)].map(x=>cursor+x.index);
    const cells=pipes.slice(0,-1).map((p,i)=>({start:p+1,end:pipes[i+1]}));
    if(!rows.length && (cells.length<2 || cells.length>16))return null;
    if(rows.length===1 && !cells.every(c=>/^\s*:?-{3,}:?\s*$/.test(raw.slice(c.start,c.end))))return null;
    if(rows.length && cells.length!==rows[0].length)return {invalid:true,end:raw.length};
    rows.push(cells);end=pipes.at(-1)+1;
    if(lineEnd<0)break;
    const next=/^[ \t]*\|/.exec(raw.slice(lineEnd+1));
    if(!next)break;
    cursor=lineEnd+next[0].length;
  }
  return rows.length>=2?{rows,end}:null;
}

function tableAt(raw, start) {
  // Explicit Markdown rows disambiguate whitespace-only empty cells from the
  // flattened upstream "| |" boundary. Preserve original offsets in both paths.
  const markdown=markdownAt(raw,start);if(markdown)return markdown;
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
      if (close < 0 || close-at > 4000 || raw.slice(at,close).includes('\n')) return rows.length ? {invalid:true,end:raw.length} : null;
      cells.push({start:at,end:close}); at = close+1;
    }
    // A short row must not borrow cells from its following row.
    boundary.lastIndex = cursor + 1;
    const nextBoundary = boundary.exec(raw);
    if (nextBoundary && nextBoundary.index < at - 1) return {invalid:true, end:raw.length};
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
    if(table.invalid) return result + '<p class="evidence-structure-note">该片段的表格行列不完整，暂按原文展示，请对照原页核实；未补齐或移动单元格。</p>' + piece(cursor,raw.length);
    result += piece(cursor,start);
    const rows = table.rows.filter(row => !row.every(cell => /^\s*:?-{3,}:?\s*$/.test(raw.slice(cell.start,cell.end))));
    const hasHeader = table.rows.length !== rows.length || rows[0].some(cell => /电压|距离|等级|项目|字段|名称|备注|单位|数值|类型|编号|\bname\b|\bvalue\b/i.test(raw.slice(cell.start,cell.end)));
    if(!hasHeader) result += '<p class="evidence-structure-note">该片段未提供可确认的表头，以下仅展示原始单元格顺序，请对照原页核实列含义。</p>';
    result += '<div class="evidence-table-scroll" tabindex="0" aria-label="引用原文表格，可横向滚动"><table class="evidence-table">';
    if(hasHeader) result += '<thead><tr>'+rows[0].map(cell => '<th scope="col">'+piece(cell.start,cell.end)+'</th>').join('')+'</tr></thead>';
    result += '<tbody>';
    result += rows.slice(hasHeader?1:0).map(row => {
      const labels = row.map(cell=>raw.slice(cell.start,cell.end).trim()).filter(Boolean);
      const merged = labels.length && labels.every(text=>text===labels[0]) && /^(?:交流线路$|直流线路$|注[:：])/.test(labels[0]);
      if(merged) {
        const cell=row.find(cell=>raw.slice(cell.start,cell.end).trim());
        const highlighted=row.some(cell=>spans.some(([a,b])=>a<cell.end&&b>cell.start));
        return '</tbody><tbody><tr class="evidence-group-row"><th scope="'+(/^注[:：]/.test(labels[0])?'row':'rowgroup')+'" colspan="'+row.length+'">'+(highlighted?'<mark>'+escape(raw.slice(cell.start,cell.end))+'</mark>':piece(cell.start,cell.end))+'</th></tr>';
      }
      return '<tr>'+row.map((cell,index)=> {
        const tag=index===0&&hasHeader?'th':'td';
        return '<'+tag+(tag==='th'?' scope="row"':'')+'>'+piece(cell.start,cell.end)+'</'+tag+'>';
      }).join('')+'</tr>';
    }).join('');
    result += '</tbody></table></div>';
    cursor = table.end; search = cursor;
  }
  return result + piece(cursor,raw.length);
}
