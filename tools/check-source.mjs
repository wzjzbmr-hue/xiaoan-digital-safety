import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
async function files(folder, all = false) {
  const result = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) result.push(...await files(file, all));
    else if (all || file.endsWith('.mjs')) result.push(file);
  }
  return result;
}
let failed = false;
for (const folder of ['src', 'design', 'tools', 'tests']) for (const file of await files(path.join(root, folder))) {
  const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (check.status !== 0) { console.error(check.stderr); failed = true; }
}
const contracts = await files(path.join(root, 'src'));
for (const file of contracts) {
  const code = await readFile(file, 'utf8');
  if (/(?:from|import\s*\()\s*['"][^'"]*design\//.test(code)) {
    console.error(`Design fixture leaked into source: ${file}`); failed = true;
  }
}
const models = spawnSync(process.execPath, ['tools/model-docs.mjs', '--check'], { cwd: root, encoding: 'utf8' });
process.stdout.write(models.stdout); process.stderr.write(models.stderr);
if (models.status !== 0) failed = true;
let verification;
try {
  verification = JSON.parse(await readFile(path.join(root, 'docs/verification.json'), 'utf8'));
  if (!verification.sourceSnapshot || !Object.keys(verification.sourceSnapshot).length) throw new Error('sourceSnapshot is missing');
} catch (error) {
  console.error(`UI verification record is missing or invalid: ${error.message}`); failed = true;
}
for (const [file, expected] of Object.entries(verification?.sourceSnapshot ?? {})) {
  const value = await readFile(path.join(root, file)).catch(() => null);
  if (!value || createHash('sha256').update(value).digest('hex') !== expected) {
    console.error(`UI verification no longer matches source: ${file}`); failed = true;
  }
}
try {
  const review = JSON.parse(await readFile(path.join(root, 'docs/state-review-model.json'), 'utf8'));
  const names = [...await files(path.join(root, 'src'), true), ...await files(path.join(root, 'design'), true)]
    .map(file => path.relative(root, file).split(path.sep).join('/')).sort();
  if (JSON.stringify(names) !== JSON.stringify(Object.keys(review.sourceSnapshot).sort())) throw new Error('runtime file set changed');
  for (const file of names) {
    if (createHash('sha256').update(await readFile(path.join(root, file))).digest('hex') !== review.sourceSnapshot[file]) throw new Error(`outdated screenshot: ${file}`);
  }
  const theme = createHash('sha256').update(await readFile(path.join(root, 'docs/diagram-style.md'))).digest('hex');
  if (theme !== review.theme.styleGuideHash) throw new Error('diagram style changed');
} catch (error) {
  console.error(`Screenshot state review is missing or stale: ${error.message}`); failed = true;
}
process.exitCode = failed ? 1 : 0;
