"""Opt-in S1 integration check. Reports counts only, never quotes/keys/answers."""
import argparse
import http.cookiejar
import json
import time
import urllib.request
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--base-url', default='http://127.0.0.1:4384')
parser.add_argument('--allow-live', action='store_true', help='Explicitly run three authorized real model calls')
parser.add_argument('--output', default='test-results/live-s1.json')
args = parser.parse_args()
if not args.allow_live:
    parser.error('Use --allow-live to opt into actual provider calls; ordinary tests stay offline.')
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
def request(route, value=None):
    payload = None if value is None else json.dumps(value, ensure_ascii=False).encode('utf-8')
    req = urllib.request.Request(args.base_url.rstrip('/') + route, data=payload, headers={'Content-Type': 'application/json'})
    return opener.open(req, timeout=160)
def json_request(route, value=None):
    with request(route, value) as response:
        return json.load(response)

status = json_request('/api/status')
if status.get('testMode') or not status['capabilities']['text'] or not status['capabilities']['retrieval']:
    raise SystemExit('Real text + retrieval configuration required; refusing to mislabel a fixture as live.')
checks, samples = [], []
def check(name, passed):
    checks.append({'check': name, 'passed': bool(passed)})
def conversation():
    return json_request('/api/conversations', {})['conversation']['id']
def ask(cid, question, key):
    start = time.monotonic()
    with request('/api/conversations/' + cid + '/turns', {'question': question, 'idempotencyKey': key}) as response:
        events = [json.loads(line[6:]) for line in response if line.startswith(b'data: ')]
    answer = next((item['payload'] for item in events if item['type'] == 'answer_done'), None)
    suggestions = next((item['payload']['suggestions'] for item in events if item['type'] == 'suggestions'), [])
    sample = {'id': key, 'status': events[-1]['payload'].get('status') if events else 'no_events',
              'eventCount': len(events), 'deltaCount': sum(item['type'] == 'delta' for item in events),
              'sourceCount': len(answer['sources']) if answer else 0,
              'verifiedSourceCount': sum(item['verification'] == 'verified' for item in answer['sources']) if answer else 0,
              'hasParent': any(item['parentText'] for item in answer['sources']) if answer else False,
              'hasLocator': any(any(item['location'].values()) for item in answer['sources']) if answer else False,
              'suggestionCount': len(suggestions), 'elapsedSeconds': round(time.monotonic() - start, 2),
              'errorCodes': [item['payload'].get('code') for item in events if item['type'] == 'error']}
    samples.append(sample)
    print(json.dumps(sample, ensure_ascii=False), flush=True)
    check(key + '-completed', sample['status'] == 'completed')
    check(key + '-streamed', sample['deltaCount'] > 0)
    check(key + '-three-suggestions', sample['suggestionCount'] == 3)
    return answer

run_key = str(time.time_ns())
cid = conversation()
rag = ask(cid, '作业前核对设备名称、编号和位置有哪些要求？请引用规程依据。', 'rag-' + run_key)
check('real-rag-returned-adopted-source', rag and rag['sources'])
check('real-rag-literal-evidence-matched', rag and any(source['verification'] == 'verified' for source in rag['sources']))
check('real-rag-locator-returned', samples[-1]['hasLocator'])

cid = conversation()
document = '第一章 联调样本\n第一条 测试信息\n本资料仅用于联调测试，不是实际安全规程。测试站代号为联调松柏站，复核标记为青松-27。'
json_request('/api/conversations/' + cid + '/resources', {'name': '联调样本.md', 'text': document})
first = ask(cid, '我上传的资料中测试站代号是什么？', 'doc-first-' + run_key)
second = ask(cid, '它的复核标记是什么？', 'doc-second-' + run_key)
check('uploaded-context-first-answer', first and '联调松柏站' in first['text'])
check('uploaded-context-second-answer', second and '青松-27' in second['text'])
check('uploaded-source-exactly-verified', first and second and all(any(source['origin'] == 'upload' and source['verification'] == 'verified' for source in answer['sources']) for answer in [first, second]))

report = {'scope': 'Three real-provider samples, not accuracy/SLO/semantic or user acceptance',
          'rawContentPolicy': 'No answers, original passages, document names, credentials or cookies in this receipt',
          'checks': len(checks), 'passed': sum(item['passed'] for item in checks),
          'failures': [item for item in checks if not item['passed']], 'checks_detail': checks, 'samples': samples,
          'notCovered': ['Domain expert semantic review', 'Broad query accuracy', 'Real audio/ASR/avatar/BI/vision', 'Production deployment']}
file = Path(args.output)
file.parent.mkdir(parents=True, exist_ok=True)
file.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({key: report[key] for key in ['checks', 'passed', 'failures']}, ensure_ascii=False), flush=True)
raise SystemExit(1 if report['failures'] else 0)
