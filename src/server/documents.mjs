import {workPlanSources,parseWorkPlan,workPlanEvidence} from './work-plan.mjs';
import {shanghaiDate} from '../shared/business-date.mjs';
import {createHash} from 'node:crypto';
import {AppError, LIMITS} from './contracts.mjs';

export function validateDocument({name, text} = {}) {
  if (typeof name !== 'string' || !/\.(txt|md)$/i.test(name) || name.length > 160 || /[\x00-\x1f/\\]/.test(name)) throw new AppError('UNSUPPORTED_DOCUMENT', '当前增量支持UTF-8的TXT、Markdown资料；PDF等格式尚未接入。');
  if (typeof text !== 'string' || !text.trim() || text.includes('\0') || Buffer.byteLength(text) > LIMITS.uploadBytes) throw new AppError('INVALID_DOCUMENT', '资料为空、格式异常或超过2MB，请选择有效的UTF-8文本资料。');
  return {name, text, version: createHash('sha256').update(text).digest('hex'), kind: 'document', state: 'ready'};
}

const terms = text => {
  const input = String(text).toLowerCase(), result = new Set(input.match(/[a-z\d]{2,}/g) ?? []);
  for (const han of input.match(/[\u3400-\u9fff]+/g) ?? []) for (let index = 0; index < han.length - 1; index++) result.add(han.slice(index, index + 2));
  return result;
};
function chunks(resource) {
  const text = resource.text;
  const headings = [...text.matchAll(/^(?:#{1,6}\s+.*|第[一二三四五六七八九十百千零〇\d]+[章节条款].*|\d+(?:\.\d+){1,4}\s+.*)$/gm)].map(match => ({text: match[0], start: match.index}));
  const result = [];
  const boundaries = [...new Set([0, ...headings.map(heading => heading.start), text.length])];
  const kind = heading => /^第[一二三四五六七八九十百千零〇\d]+([章节条款])/.exec(heading.replace(/^#{1,6}\s+/, ''))?.[1];
  let chapter = null, article = null, clause = null;
  for (let part = 0; part < boundaries.length - 1; part++) {
    const sectionStart = boundaries[part], sectionEnd = boundaries[part + 1];
    const section = headings.find(heading => heading.start === sectionStart);
    if (kind(section?.text ?? '') === '章') { chapter = section; article = null; clause = null; }
    if (kind(section?.text ?? '') === '条') { article = section; clause = null; }
    if (kind(section?.text ?? '') === '款') clause = section;
    const parentStart = chapter?.start ?? sectionStart;
    const parentEnd = chapter ? headings.find(heading => heading.start > chapter.start && kind(heading.text) === '章')?.start ?? text.length : sectionEnd;
    for (let start = sectionStart; start < sectionEnd; start += 1250) {
      const end = Math.min(start + 1500, sectionEnd);
      result.push({id: resource.id + ':' + start, sourceId: resource.id, sourceVersion: resource.version, versionKnown: true,
        title: resource.name, text: text.slice(start, end), context: text.slice(Math.max(0, start - 240), Math.min(text.length, end + 240)),
        parentText: parentEnd - parentStart <= 12000 ? text.slice(parentStart, parentEnd) : '',
        locator: {section: section?.text ?? '', chapter: chapter?.text ?? '', article: article?.text ?? '', clause: clause?.text ?? '', pages: []}, origin: 'upload'});
      if (end === sectionEnd) break;
    }
  }
  return result;
}

// Small-document retrieval stays behind a function; it does not require a vector service.
export function retrieveUploads(resources, question, history = [], referenceDate = shanghaiDate()) {
  const plans=resources.flatMap(resource=>workPlanSources(resource,question,history,referenceDate)||[]);

  const query = terms(question + ' ' + history.filter(item => item.role === 'user').at(-1)?.content);
  const candidates = resources.filter(resource=>!parseWorkPlan(resource.text)).flatMap(chunks).map(chunk => {
    const words = terms(chunk.text);
    return {...chunk, score: [...query].filter(word => words.has(word)).length};
  });
  const ranked=candidates.sort((a,b)=>b.score-a.score);
  return plans.length?[...plans.slice(0,ranked.length?4:6),...ranked.slice(0,2)]:ranked.slice(0,6);
}

export function locateQuote(text, quote) {
  const exact = text.indexOf(quote);
  if (exact >= 0) return {text: quote, start: exact, end: exact + quote.length};
  const normalize = input => {
    const chars = [], positions = [];
    for (let index = 0; index < input.length; index++) {
      if (/\s/.test(input[index])) {
        let end = index + 1;
        while (end < input.length && /\s/.test(input[end])) end++;
        // Whitespace between two numbers can separate distinct values.
        if (/\d/.test(input[index-1] ?? '') && /\d/.test(input[end] ?? '')) { chars.push(' '); positions.push(index); }
        index = end - 1;
      } else { chars.push(input[index]); positions.push(index); }
    }
    return {text: chars.join(''), positions};
  };
  const compact = normalize(text), target = normalize(quote).text;
  if (target.length < 8) return null;
  const at = compact.text.indexOf(target);
  if (at < 0) return null;
  const start = compact.positions[at], end = compact.positions[at + target.length - 1] + 1;
  return {text: text.slice(start, end), start, end};
}
export function normalizeCitationId(value) {
  return String(value ?? '').trim().replace(/^\[(\d+)\]$/,'$1');
}
export function verifyEvidence(candidates, body, metadata) {
  const cited = new Set([...body.matchAll(/\[(\d+)\]/g)].map(match => match[1]));
  const ids=candidates.map((source,index)=>String(source.citationId ?? index+1));
  const claims = [...(Array.isArray(metadata?.evidence) ? metadata.evidence : []),...workPlanEvidence(candidates,body)].map(value=> {
    const claim={source:value?.source,quote:value?.quote};
    const id=normalizeCitationId(claim?.source);
    if(ids.includes(id) || !/^\d+(?:\.\d+)+$/.test(id) || typeof claim?.quote!=='string' || claim.quote.length<8)return claim;
    // Some models put an article number in source. Recover only from a unique
    // verbatim quote in exactly one source actually cited by this answer.
    // Unused retrieval duplicates don't change the body's explicit choice;
    // two cited sources sharing the quotation remain ambiguous.
    const matches=candidates.flatMap((source,index)=>cited.has(ids[index]) && locateQuote(source.text,claim.quote)?[ids[index]]:[]);
    return matches.length===1 && cited.has(matches[0]) ? {...claim,source:matches[0],resolvedBy:'unique_verbatim_quote'} : claim;
  });
  return candidates.flatMap((source, index) => {
    const id = String(source.citationId ?? index + 1);
    if (!cited.has(id)) return [];
    const matches = claims.filter(claim => normalizeCitationId(claim?.source) === id && typeof claim.quote === 'string' && claim.quote.length >= 8).map(claim => locateQuote(source.text, claim.quote)).filter(Boolean);
    const matched = [...new Map(matches.map(match => [match.start + ':' + match.end, match])).values()].slice(0, 12);
    const quote = matched[0]?.text ?? '';
    const verificationMethod=!quote?'unverified':source.locator?.kind==='work-plan'?'structured_plan_projection':claims.some(claim=>normalizeCitationId(claim?.source)===id && claim.resolvedBy==='unique_verbatim_quote' && typeof claim.quote==='string' && locateQuote(source.text,claim.quote))?'unique_verbatim_quote':'declared_id';
    return [{id, name: source.title, sourceId: source.sourceId, version: source.sourceVersion, versionKnown: source.versionKnown, verificationMethod,
      location: source.locator ?? {}, text: source.text, context: source.context?.includes(source.text) ? source.context : source.text, parentText: source.parentText?.includes(source.text) ? source.parentText : '',
      quote, quotes: matched, verification: quote ? 'verified' : 'unverifiable', origin: source.origin ?? 'knowledge'}];
  });
}

export function validateSuggestions(value, question) {
  if (!Array.isArray(value) || value.length !== 3 || value.some(item => typeof item !== 'string' || item.trim().length < 3 || item.length > 160)) return null;
  const suggestions = value.map(item => item.trim());
  return new Set(suggestions).size === 3 && !suggestions.includes(question.trim()) ? suggestions : null;
}
