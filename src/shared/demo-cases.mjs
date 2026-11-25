// Questions and resources only. Every click starts a real run; no answer fixtures.
export const STARTERS = Object.freeze([
  {id:'live-line-clearance', label:'10kV带电杆塔作业，人员垂直安全距离是多少？', question:'在10kV及以下的带电杆塔上工作，作业人员距最下层带电导线的垂直距离至少是多少？'},
  {id:'work-leader', label:'配电作业中，工作负责人有哪些职责？', question:'配电作业中，工作负责人的安全职责有哪些？请引用规程原文。'},
  {id:'class-one', label:'Ⅰ类严重违章主要违反哪些要求？', question:'依据《安全生产反违章工作管理标准》，Ⅰ类严重违章主要包括违反什么要求的违章？'},
]);
export const IMAGE_CASE = Object.freeze({id:'site-worker', name:'施工现场违章识别', question:'在该施工现场中的作业人员存在哪些违章行为', imageName:'test.png', version:'f7342854fb30ad00e3cf7df1934bc03479f45c320f77efaf97e8c2015270105e', mimeType:'image/png'});
export const imageCaseUrl = image => '/api/cases/'+encodeURIComponent(image.id)+'/image?version='+encodeURIComponent(image.version);

export const DOCUMENT_CASE=Object.freeze({id:'weekly-work-plan',name:'围绕文档持续提问',question:'今天有哪些作业现场？有哪些存在较高违章风险的作业点？'});
