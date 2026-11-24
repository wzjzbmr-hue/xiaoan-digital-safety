import {readFile,writeFile,mkdir,stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const [packageRoot,outputRoot,url='http://127.0.0.1:4394/app/']=process.argv.slice(2);
if(!packageRoot||!outputRoot)throw Error('Usage: node tools/prepare-voice-test.mjs <extracted-package-root> <private-output-dir> [candidate-url]');
const fixtureRoot=path.resolve(packageRoot,'mic-signal-lab/fixtures'),out=path.resolve(outputRoot);
await stat(fixtureRoot);const suite=JSON.parse(await readFile(path.join(root,'tests/scenarios/voice-ui.json'),'utf8'));
function expand(v){if(Array.isArray(v))return v.map(expand);if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,expand(x)]));if(typeof v==='string'&&v.startsWith('@fixtures/'))return path.join(fixtureRoot,v.slice(10));return v;}
const adapter=JSON.parse(await readFile(path.join(root,'tests/scenarios/voice-adapter.json'),'utf8'));adapter.url=url;
await mkdir(out,{recursive:true});await writeFile(path.join(out,'suite.json'),JSON.stringify(expand(suite),null,2)+'\n');await writeFile(path.join(out,'adapter.json'),JSON.stringify(adapter,null,2)+'\n');
console.log('Prepared six real-UI scenarios; this command executes no tests and makes no external requests.');
