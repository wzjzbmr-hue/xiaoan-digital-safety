import {renderEvidence} from './source-reader.mjs';

// Reuse the existing safe table renderer. Format text segments only, never tags,
// attributes, external HTML, images or links supplied by a model.
export function renderAnswer(text) {
  return renderEvidence(text, {verification:'unverifiable'})
    .split(/(<[^>]+>)/g).map((part,index)=>index%2 ? part : part
      .replace(/^#{1,4} (.+)$/gm,'<strong>$1</strong>')
      .replace(/\*\*([^\n]+?)\*\*/g,'<strong>$1</strong>')
      .replace(/^---+\s*$/gm,'<hr>')).join('');
}
