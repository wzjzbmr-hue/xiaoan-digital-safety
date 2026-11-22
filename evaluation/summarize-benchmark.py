"""Independent HTML/row audit. No provider calls and no production mutations."""
import argparse
import collections
import csv
import hashlib
import html
from html.parser import HTMLParser
import json
import re
from pathlib import Path

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--root',required=True)
args=parser.parse_args()
root=Path(args.root)
def read(file):return json.loads(file.read_text(encoding='utf-8-sig'))
def norm(text):return re.sub(r'\s+','',html.unescape(text))
class TableReader(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tables=[];self.table=None;self.row=None;self.cell=None;self.section=''
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=='table':self.table=[];self.tables.append(self.table)
        if tag in ('thead','tbody','tfoot'):self.section=tag
        if tag=='tr' and self.table is not None:self.row=[];self.table.append(self.row)
        if tag in ('th','td') and self.row is not None:
            self.cell={'tag':tag,'scope':a.get('scope'),'colspan':int(a.get('colspan','1')),'text':'','section':self.section};self.row.append(self.cell)
    def handle_data(self,data):
        if self.cell is not None:self.cell['text']+=data
    def handle_endtag(self,tag):
        if tag in ('th','td'):self.cell=None
        if tag=='tr':self.row=None
        if tag=='table':self.table=None

def raw_rows(text):
    # Oracle uses explicit line/row delimiters, not the production fixed-width scanner.
    rows=[]
    for line in text.splitlines():
        first,last=line.find('|'),line.rfind('|')
        if first<0 or last<=first:continue
        pieces=re.split(r'(?<=\|)[ \t]+(?=\|)',line[first:last+1])
        for part in pieces:
            cells=part[1:-1].split('|')
            if len(cells)>=2:rows.append(cells)
    return rows
def is_separator(row):return all(re.fullmatch(r'\s*:?-{3,}:?\s*',x) for x in row)
def repeated_label(row):
    values=[norm(x) for x in row if norm(x)]
    return values and len(set(values))==1 and not re.fullmatch(r'[\d.+±()（）-]+',values[0])
def audit(record):
    text=record['text'];rows=[r for r in raw_rows(text) if not is_separator(r)]
    reader=TableReader();reader.feed(record['html'])
    has_raw=len(rows)>=2
    if not has_raw and not reader.tables:return None
    flags=[];notes=[]
    fallback='行列不完整' in record['html'];headerless='未提供可确认的表头' in record['html']
    all_cells={norm(cell) for row in rows for cell in row}
    for ti,table in enumerate(reader.tables):
        widths=[sum(cell['colspan'] for cell in row) for row in table]
        if len(set(widths))>1:flags.append({'type':'rendered_width_mismatch','table':ti,'widths':widths})
        for ri,row in enumerate(table):
            for ci,cell in enumerate(row):
                value=norm(cell['text'])
                if rows and value and value not in all_cells:flags.append({'type':'cell_not_in_raw_table','table':ti,'row':ri,'column':ci,'preview':cell['text'][:140]})
            body=[cell for cell in row if cell['section']=='tbody']
            if not body:continue
            numeric_headers=sum(bool(re.search(r'电压|距离|阻值|数值|数量|等级',c['text'])) for c in table[0])
            if numeric_headers and len(row)>1:
                labels=[cell['text'].strip() for cell in row]
                if sum(len(x)<25 and bool(re.search(r'电压等级|安全距离|距离[（(]?m|^kV$',x,re.I)) for x in labels)>=2:
                    flags.append({'type':'header_row_inside_data_body','table':ti,'row':ri,'cells':labels})
                for ci,cell in enumerate(row):
                    value=cell['text'].strip()
                    if len(value)<30 and re.fullmatch(r'[±+-]?\d+(?:\.\d+){2,}[a-f①-⑨]*',value):
                        flags.append({'type':'ambiguous_numeric_concatenation','table':ti,'row':ri,'column':ci,'preview':value})
                    if re.match(r'^(?:注\s*\d*\s*[:：]|[a-f]\s+.*(?:括号|数据|海拔|距离)|[①-⑨].*)',value,re.S):
                        flags.append({'type':'footnote_in_numeric_data_row','table':ti,'row':ri,'column':ci,'preview':value[:180]})
                    elif len(value)>130 and len(re.findall(r'\b\d+\.\d+(?:\.\d+)?',value))>=3 and re.search(r'应|不得|作业|措施',value):
                        notes.append({'type':'long_clause_in_cell_review_required','table':ti,'row':ri,'column':ci,'preview':value[:180]})
            if len(row)>1 and repeated_label([cell['text'] for cell in row]):
                labels=[cell['text'] for cell in row]
                if max(map(len,labels))>35:flags.append({'type':'merged_long_note_repeated_as_data','table':ti,'row':ri,'preview':labels[0][:180]})
    header_labels=sum(len(cell.strip())<45 and bool(re.search(r'电压|安全距离|项目|字段|名称|数值|数量|内容',cell)) for cell in rows[0]) if rows else 0
    strong_table=has_raw and (any(is_separator(r) for r in raw_rows(text)) or (len(set(map(len,rows)))==1 and header_labels>=2))
    if has_raw and not reader.tables and not fallback:
        if strong_table:flags.append({'type':'raw_table_not_rendered','rows':len(rows)})
        else:notes.append({'type':'pipe_rows_not_rendered_review','rows':len(rows)})
    if fallback:notes.append({'type':'safe_fallback_incomplete_structure'})
    if headerless:notes.append({'type':'header_missing_in_fragment'})
    if rows:
        width_counts=collections.Counter(len(row) for row in rows)
        if len(width_counts)>1:notes.append({'type':'upstream_row_widths_vary','width_counts':dict(width_counts)})
    return {'kind':record['kind'],'sourceIndex':record['index'],'sourceId':record.get('id'),'title':record['title'],
            'contentHash':hashlib.sha256(text.encode()).hexdigest(),'rawRows':len(rows),'renderedTables':len(reader.tables),
            'flags':flags,'reviewNotes':notes,'matrix':reader.tables,'rawText':text,'html':record['html']}

manual=read(root/'manual-review.json') if (root/'manual-review.json').exists() else {'cases':{},'findings':[]}
original_references=read(root/'reference-originals.json') if (root/'reference-originals.json').exists() else {}
partial_answers=read(root/'partial-answers.json') if (root/'partial-answers.json').exists() else {}
case_results=[];unique={};all_flags=[]
for file in sorted((root/'cases').glob('*.json')):
    case=read(file);render_file=root/'rendered'/file.name
    audits=[result for record in read(render_file) if (result:=audit(record))] if render_file.exists() else []
    for result in audits:
        unique.setdefault(result['contentHash'],result)
        for flag in result['flags']:all_flags.append({'caseId':case['id'],'contentHash':result['contentHash'],**flag})
    judgment=case.get('judgment') or {}
    # An empty extra-case reference cannot become a gold answer because a judge says so.
    if not case.get('reference','').strip():
        judgment={**judgment,'reference_quality':'not_provided','reference_alignment':'not_scorable'}
    capture_file=root/case.get('retrievalFile','not-captured')
    capture=read(capture_file) if capture_file.is_file() else None
    case_results.append({**case,'judgment':judgment,'tableAudits':audits,
                         'retrievalHttp':capture.get('http') if capture else None,
                         'originalReference':original_references.get(case['id'],case.get('reference','')),
                         'partialAnswer':partial_answers.get(case['id']),
                         'unresolvedBracketNumbers':sorted(set(re.findall(r'\[(\d+)\]',case.get('answer','')))-set(str(s['id']) for s in case.get('sources',[]))),
                         'manualReview':manual['cases'].get(case['id'])})

by_group={}
for group in sorted(set(case['group'] for case in case_results)):
    selected=[case for case in case_results if case['group']==group]
    by_group[group]={'cases':len(selected),'status':dict(collections.Counter(case.get('status') for case in selected)),
        'aiAssessment':dict(collections.Counter(case.get('judgment',{}).get('answer_assessment','unscored') for case in selected)),
        'referenceQuality':dict(collections.Counter(case.get('judgment',{}).get('reference_quality','unscored') for case in selected)),
        'referenceAlignment':dict(collections.Counter(case.get('judgment',{}).get('reference_alignment','unscored') for case in selected)),
        'casesWithTables':sum(bool(case['tableAudits']) for case in selected),
        'casesWithTableFlags':sum(any(a['flags'] for a in case['tableAudits']) for case in selected)}
progress=read(root/'progress.json') if (root/'progress.json').exists() else {}
manifest=read(root/'manifest.json') if (root/'manifest.json').exists() else {}
inventory=read(root/'runtime-inventory.json') if (root/'runtime-inventory.json').exists() else {}
segments=read(root/'execution-segments.json') if (root/'execution-segments.json').exists() else None
assessment_counts=collections.Counter(c.get('judgment',{}).get('answer_assessment','unscored') for c in case_results)
table_scopes={}
for kind in ['retrieved','adopted']:
    fragments={a['contentHash']:a for c in case_results for a in c['tableAudits'] if a['kind']==kind}
    table_scopes[kind]={
        'uniqueFragments':len(fragments),
        'uniqueFragmentsWithFlags':sum(bool(a['flags']) for a in fragments.values()),
        'casesWithTables':sum(any(a['kind']==kind for a in c['tableAudits']) for c in case_results),
        'casesWithFlags':sum(any(a['kind']==kind and a['flags'] for a in c['tableAudits']) for c in case_results),
        'flaggedUniqueFragmentsByType':dict(collections.Counter(t for a in fragments.values() for t in set(f['type'] for f in a['flags'])))
    }
summary={'scope':'Complete execution' if progress.get('remaining')==0 else 'Interim; execution incomplete',
    'baseline':manifest.get('baseline'),'model':inventory.get('textModel'),
    'inputHashes':manifest.get('inputHashes'),
    'sourceHashes':inventory.get('sourceHashes'),
    'execution':{'firstStartedAt':(segments or {}).get('firstSegmentManifest',manifest).get('startedAt'),
                 'resumedAt':(segments or {}).get('resumeAt'), 'currentWorkers':manifest.get('concurrency'),
                 'completedBeforeResume':(segments or {}).get('firstSegmentProgress',{}).get('complete'),
                 'inflightPolicy':(segments or {}).get('inflightPolicy'),'performanceCertification':False},
    'accuracyCaveat':'Same-provider model assessments are auxiliary, not domain-expert accuracy; references are not expert gold.',
    'methodNotes':['584 original questions plus 19 voltage/scenario probes; all original questions preserved.',
                   'CSV reference embedded line breaks normalized away; questions unchanged. Reference excerpts are not gold.',
                   'One fresh conversation per row. Missing image/ledger/history tests boundaries, not real multi-turn or multimodal accuracy.',
                   'All table flags are screening candidates; duplicate appearances and unique text fragments are counted separately.',
                   'All retrieved and adopted sources audited, not only citations clicked in one browser.',
                   'Raw provider captures remain private. Report does not include signed URLs or credentials.'],
    'planned':progress.get('total'),
    'cases':len(case_results),'groups':by_group,'uniqueTableFragments':len(unique),
    'answerAssessmentCounts':dict(assessment_counts),
    'automaticPassFractionAllAttempts':{'numerator':assessment_counts['pass'],'denominator':len(case_results)},
    'uniqueTableFragmentsWithFlags':sum(bool(a['flags']) for a in unique.values()),
    'uniqueTableFlagCounts':dict(collections.Counter(flag['type'] for a in unique.values() for flag in {f['type']:f for f in a['flags']}.values())),
    'tableFlagCounts':dict(collections.Counter(flag['type'] for flag in all_flags)),
    'rendererCellsNotInRawRows':sum(f['type']=='cell_not_in_raw_table' for f in all_flags),
    'renderedRowWidthMismatches':sum(f['type']=='rendered_width_mismatch' for f in all_flags),
    'upstreamForeignTextStatus':'No exhaustive PDF verification; legitimate notes are not foreign prose. See selected source comparisons.',
    'casesMissingRenderArtifact':sum(not (root/'rendered'/(c['id']+'.json')).exists() for c in case_results),
    'tableScopes':table_scopes,
    'casesWithTables':sum(bool(c['tableAudits']) for c in case_results),
    'casesWithRenderedTables':sum(any(a['renderedTables'] for a in c['tableAudits']) for c in case_results),
    'casesWithTableFlags':sum(any(a['flags'] for a in c['tableAudits']) for c in case_results),
    'retrievalHttp':dict(collections.Counter(str(c['retrievalHttp']) for c in case_results)),
    'retrievalUnavailableNotices':sum(any(e.get('code')=='RETRIEVAL_UNAVAILABLE' for e in c.get('events',[])) for c in case_results),
    'byIntent':{intent:dict(collections.Counter(c.get('judgment',{}).get('answer_assessment','unscored') for c in case_results if c['intent']==intent)) for intent in sorted(set(c['intent'] for c in case_results))},
    'manualReviewCases':sum(c['manualReview'] is not None for c in case_results),
    'casesWithUnresolvedBracketNumbers':sum(bool(c['unresolvedBracketNumbers']) for c in case_results),
    'failedCaseCodes':dict(collections.Counter(e.get('code','unknown') for c in case_results if c.get('status')!='completed' for e in c.get('events',[]) if e.get('type')=='error')),
    'failedCasesWithRecoveredPartial':sum(bool(c['partialAnswer']) for c in case_results),
    'citationVerification':dict(collections.Counter(s.get('verification','unknown') for c in case_results for s in c.get('sources',[]))),
    'manualReviewNote':'Evidence-based selected sample review; not expert-certified or a population accuracy estimate.',
    'judgeErrors':sum(bool(case.get('judgeError')) for case in case_results),
    'answerMarkdownTablesNotRichRendered':sum(len(raw_rows(case.get('answer','')))>1 for case in case_results)}
(root/'summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
(root/'table-audit.json').write_text(json.dumps({'cases':[{ 'id':case['id'],'audits':case['tableAudits']} for case in case_results]},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
with (root/'scores.csv').open('w',encoding='utf-8-sig',newline='') as file:
    fields=['id','group','intent','query','status','ai_assessment','reference_quality','reference_alignment','citation_support','numeric_context','table_fragments','table_flags','judge_error','manual_review','unresolved_bracket_numbers']
    writer=csv.DictWriter(file,fields);writer.writeheader()
    for case in case_results:
        j=case.get('judgment',{})
        writer.writerow({'id':case['id'],'group':case['group'],'intent':case['intent'],'query':case['query'],'status':case.get('status'),
          'ai_assessment':j.get('answer_assessment','unscored'),'reference_quality':j.get('reference_quality','unscored'),
          'reference_alignment':j.get('reference_alignment','unscored'),'citation_support':j.get('citation_support','unscored'),
          'numeric_context':j.get('numeric_context','unscored'),'table_fragments':len(case['tableAudits']),
          'table_flags':';'.join(sorted(set(flag['type'] for audit in case['tableAudits'] for flag in audit['flags']))),'judge_error':case.get('judgeError',''),
          'manual_review':json.dumps(case['manualReview'],ensure_ascii=False) if case['manualReview'] else '',
          'unresolved_bracket_numbers':';'.join(case['unresolvedBracketNumbers'])})
print(json.dumps(summary,ensure_ascii=False,indent=2))

# Private review page: deduplicate table fragments; never embed signed URLs,
# cookies, credentials or raw provider response metadata in the HTML.
bank={}
cards=[]
for case in case_results:
    refs=[]
    for audit in case['tableAudits']:
        key=hashlib.sha256((audit['contentHash']+'\0'+audit['html']+'\0'+audit['kind']+'\0'+audit['title']).encode()).hexdigest()
        bank.setdefault(key,{k:audit[k] for k in ['title','html','rawText','flags','reviewNotes','kind','sourceId'] if k in audit})
        refs.append(key)
    cards.append({k:case.get(k) for k in ['id','group','intent','query','answer','reference','status','judgment','judgeError','elapsedMs','manualReview','unresolvedBracketNumbers','partialAnswer']}|{'reference':case.get('originalReference',case.get('reference','')),'tableRefs':refs,'sources':[{k:s.get(k) for k in ['id','name','text','location','verification']} for s in case.get('sources',[])]})
payload=json.dumps({'summary':summary,'cases':cards,'bank':bank,'manual':manual},ensure_ascii=False).replace('<','\\u003c').replace('>','\\u003e').replace('&','\\u0026')
page='''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RAG回答与表格测试记录</title>
<style>*{box-sizing:border-box}body{margin:0;background:#fff;color:#1e3150;font:14px/1.8 system-ui,"Microsoft YaHei",sans-serif}header,main{max-width:1280px;margin:auto;padding:28px}header{border-bottom:1px solid #dce5f2}h1{font-size:27px}h2{font-size:20px}h3{font-size:16px}.muted{color:#6e819c}.callout{background:#f4f7fc;border-left:3px solid #245ed5;padding:13px 18px}.stats{display:flex;gap:14px;flex-wrap:wrap}.stats div{border:1px solid #dce5f2;padding:12px 20px;border-radius:6px}.stats b{font-size:24px;display:block;color:#245ed5}.filters{display:flex;gap:10px;flex-wrap:wrap;position:sticky;top:0;background:#fff;padding:14px 0;border-bottom:1px solid #dce5f2;z-index:1}input,select,button{font:inherit;padding:7px 10px;border:1px solid #c9d8eb;border-radius:5px;background:white;color:inherit}input{min-width:260px}article{border-bottom:1px solid #dce5f2;padding:18px 0}.bad{color:#b63c3c}.pill{font-size:12px;background:#edf3fc;border-radius:4px;padding:3px 7px;margin-right:7px}.text{white-space:pre-wrap;overflow-wrap:anywhere;background:#fafcff;border:1px solid #dce5f2;padding:14px;margin:10px 0}summary{cursor:pointer;font-weight:600;padding:8px 0}details details{margin-left:12px}.tablebox{white-space:pre-wrap;overflow-wrap:anywhere;padding:16px;border:1px solid #dce5f2}.evidence-table-scroll{max-width:100%;overflow-x:auto;margin:12px 0;white-space:normal}.evidence-table{border-collapse:collapse;width:max-content;min-width:100%;font-size:13px}.evidence-table th,.evidence-table td{padding:7px 10px;border:1px solid #c9d8eb;min-width:80px;max-width:360px;white-space:pre-wrap}.evidence-table th{background:#edf3fc}.evidence-structure-note{background:#fff8ef;color:#8b6245;padding:10px}mark{background:#fff0ee;color:#c53131}.raw{max-height:500px;overflow:auto}#list{min-height:200px}a{color:#245ed5}@media(max-width:640px){header,main{padding:18px}h1{font-size:22px}input{min-width:0;width:100%}}</style>
<header><div class="muted">固定基线 · 只测试，不修运行代码</div><h1>RAG回答、引用与表格测试记录</h1><p class="callout">评估分开记录：①真实链路是否完成；②回答与参考口径/原文的符合度；③表头、数值列、脚注及正文是否正确呈现。模型评分未经专家认证，不代表专业准确率。脚注属于原表内容；“脚注当数值单元格”与“正文从表外混入”分别统计。</p><div class="stats" id="stats"></div><details><summary>方法与分组统计</summary><div id="summary"></div></details><details><summary>展开：原文对照核验、严重问题与分层结论</summary><div id="findings"></div></details><p class="muted">本机私有原件对照：<a href="source-01.pdf#page=13">线路PDF：表3</a> · <a href="source-01.pdf#page=14">表4</a> · <a href="source-01.pdf#page=23">等电位表8</a> · <a href="source-02.pdf#page=6">变电PDF：车辆表2</a> · <a href="source-02.pdf#page=27">地电位表4</a> · <a href="source-03.pdf#page=51">建设变电PDF：脚手架表13</a></p></header>
<main><div class="filters"><input id="search" placeholder="搜索题号、问题或异常"><select id="group"><option value="">全部分组</option></select><select id="type"><option value="">全部结果</option><option value="table">存在表格待核标记</option><option value="manual">已做原文／人工核验</option><option value="fail">模型评审不通过</option><option value="unknown">模型未判定／未评分</option></select><span id="count" class="muted"></span></div><div id="list"></div><button id="more">显示更多</button></main><script type="application/json" id="data">__DATA__</script>
<script>(()=>{const d=JSON.parse(document.getElementById('data').textContent),$=id=>document.getElementById(id),e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));let limit=30;const flagNames={ambiguous_numeric_concatenation:'数字/备选值缺分隔',header_row_inside_data_body:'表头落入数据区',footnote_in_numeric_data_row:'脚注落入数值区',merged_long_note_repeated_as_data:'长注释重复充当数据',cell_not_in_raw_table:'单元格不在原始表格行内',rendered_width_mismatch:'渲染列宽数量不一致',raw_table_not_rendered:'原始表格未渲染'};const flags=c=>c.tableRefs.flatMap(key=>d.bank[key].flags);$('stats').innerHTML=[['已执行/计划',d.summary.cases+'/'+d.summary.planned],['独立表格片段',d.summary.uniqueTableFragments],['结构异常待核片段',d.summary.uniqueTableFragmentsWithFlags],['评审接口异常',d.summary.judgeErrors],['AI辅助通过（非准确率）',(d.summary.answerAssessmentCounts?.pass??0)+'/'+d.summary.cases]].map(x=>'<div><b>'+e(x[1])+'</b>'+e(x[0])+'</div>').join('');$('findings').innerHTML=(d.manual.findings??[]).map(f=>'<details><summary>'+e(f.id+' · '+f.title)+'</summary><div class="text">'+e(f.detail)+'</div><p class="muted">'+e(f.evidence)+'</p></details>').join('');$('summary').innerHTML='<table class="evidence-table"><thead><tr><th>分组</th><th>执行</th><th>AI辅助通过</th><th>AI辅助不通过</th><th>证据不足/未评分</th></tr></thead><tbody>'+Object.entries(d.summary.groups).map(([g,v])=>'<tr><th>'+e(g)+'</th><td>'+v.cases+'</td><td>'+(v.aiAssessment.pass??0)+'</td><td>'+(v.aiAssessment.fail??0)+'</td><td>'+((v.aiAssessment.insufficient_evidence??0)+(v.aiAssessment.unscored??0))+'</td></tr>').join('')+'</tbody></table><p class="muted">上表为机器辅助评审数量，不是专业正确/错误率。dynamic/multimodal/followup无对应业务输入，仅测试缺输入边界。详见方法说明。</p><pre class="text">'+e(JSON.stringify(d.summary,null,2))+'</pre>';[...new Set(d.cases.map(c=>c.group))].sort().forEach(group=>$('group').insertAdjacentHTML('beforeend','<option>'+e(group)+'</option>'));function draw(){const q=$('search').value.toLowerCase(),group=$('group').value,type=$('type').value;const selected=d.cases.filter(c=>(!group||c.group===group)&&(!q||JSON.stringify([c.id,c.query,flags(c)]).toLowerCase().includes(q))&&(!type||type==='manual'&&c.manualReview||type==='table'&&flags(c).length||type==='fail'&&c.judgment?.answer_assessment==='fail'||type==='unknown'&&(!c.judgment?.answer_assessment||c.judgment.answer_assessment==='insufficient_evidence')));$('count').textContent=selected.length+'条';$('list').innerHTML=selected.slice(0,limit).map(c=>{const f=flags(c),j=c.judgment??{};return '<article id="'+e(c.id)+'"><h2>'+e(c.id)+' · '+e(c.query)+'</h2><span class="pill">'+e(c.group)+'</span><span class="pill">链路 '+e(c.status)+'</span><span class="pill">AI辅助评分 '+e(j.answer_assessment??'未评分')+'</span><span class="pill">表格标记 '+f.length+'</span><p class="bad">'+e([...new Set(f.map(x=>flagNames[x.type]??x.type))].join('；'))+'</p>'+(c.manualReview?'<details open><summary>选样核验结论（独立于AI评分）</summary><div class="text">'+e(JSON.stringify(c.manualReview,null,2))+'</div></details>':'')+'<details><summary>实际回答与评审理由</summary><div class="text">'+e(c.answer||(c.partialAnswer?'[未完成的部分输出，不能当作完整答案] '+c.partialAnswer.text:''))+'</div><div class="text">'+e(JSON.stringify(j,null,2))+'</div></details><details><summary>测试集原始参考（评审时换行归一化；并非专家金标）</summary><div class="text">'+e(c.reference||'定向变体没有预置标准答案')+'</div></details><details><summary>引用与原始片段（'+c.sources.length+'）</summary>'+c.sources.map(s=>'<details><summary>['+e(s.id)+'] '+e(s.name)+' · '+e(s.verification)+'</summary><div class="text raw">'+e(s.text)+'</div></details>').join('')+'</details><details><summary>表格渲染与异常详情（'+c.tableRefs.length+'）</summary>'+c.tableRefs.map(key=>{const t=d.bank[key];return '<details><summary>'+e(t.kind)+' · '+e(t.title)+'</summary><div class="tablebox">'+t.html+'</div><div class="text">'+e(JSON.stringify({flags:t.flags,review:t.reviewNotes},null,2))+'</div><details><summary>原始片段</summary><div class="text raw">'+e(t.rawText)+'</div></details></details>';}).join('')+'</details></article>';}).join('');$('more').hidden=selected.length<=limit;}['search','group','type'].forEach(id=>$(id).addEventListener(id==='search'?'input':'change',()=>{limit=30;draw();}));$('more').onclick=()=>{limit+=30;draw();};draw();})();</script></html>'''
(root/'report.html').write_text(page.replace('__DATA__',payload),encoding='utf-8')
