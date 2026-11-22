// Questions and resources only. Every click starts a real run; no answer fixtures.
export const STARTERS = Object.freeze([
  {id:'assessment', label:'隐患评估与认定流程', question:'事故隐患发现后应按什么流程评估和认定？', suggestions:['专项隐患排查方案应包含哪些内容？','专项隐患排查方案由哪个部门或单位编制？请引用原文。','安全隐患排查按周期分为哪两种形式？请给出原文依据。']},
  {id:'hazards', label:'隐患排查的两种形式', question:'安全隐患排查按周期分为哪两种形式？请给出原文依据。', suggestions:['专项隐患排查方案应包含哪些内容？','事故隐患发现后应按什么流程评估和认定？','专项隐患排查方案由哪个部门或单位编制？请引用原文。']},
]);
export const IMAGE_CASE = Object.freeze({id:'site-worker', name:'施工现场违章识别', question:'在该施工现场中的作业人员存在哪些违章行为', imageName:'test.png', version:'f7342854fb30ad00e3cf7df1934bc03479f45c320f77efaf97e8c2015270105e', mimeType:'image/png'});
export const imageCaseUrl = image => '/api/cases/'+encodeURIComponent(image.id)+'/image?version='+encodeURIComponent(image.version);
export function starterSuggestions(question) { return STARTERS.find(item=>item.question===question)?.suggestions.slice() ?? null; }
