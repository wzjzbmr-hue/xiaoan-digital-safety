import fs from 'node:fs';
import path from 'node:path';

export function createDiagnostics({directory, secrets = [], now = () => Date.now(), maxBytes = 100_000_000, retentionMs = 30 * 86400000}) {
  let healthy = true;
  const redact = value => {
    let text = JSON.stringify(value);
    for (const secret of secrets.filter(Boolean)) text = text.split(secret).join('[redacted]');
    return text.replace(/sk-[a-zA-Z0-9_-]{16,}/g, '[redacted]');
  };
  function cleanup(incomingBytes = 0) {
    fs.mkdirSync(directory, {recursive: true, mode: 0o700});
    const timestamp = now();
    const files = fs.readdirSync(directory).filter(name => /^\d{4}-\d\d-\d\d-\d+\.jsonl$/.test(name)).map(name => ({name, ...fs.statSync(path.join(directory, name))})).sort((a, b) => a.name.localeCompare(b.name));
    let total = files.reduce((sum, file) => sum + file.size, 0);
    for (const file of files) {
      const dayEnd = Date.parse(file.name.slice(0, 10) + 'T23:59:59.999Z');
      if (timestamp - Math.min(file.mtimeMs, dayEnd) >= retentionMs || total + incomingBytes > maxBytes) {
        fs.unlinkSync(path.join(directory, file.name)); total -= file.size; file.removed = true;
      }
    }
    return files.filter(file => !file.removed);
  }
  return {
    get healthy() { return healthy; },
    cleanup() { try { cleanup(); healthy = true; return true; } catch { healthy = false; return false; } },
    record(type, payload = {}) {
      try {
        const timestamp = now();
        const date = new Date(timestamp).toISOString().slice(0, 10);
        const record = Buffer.from(redact({at: new Date(timestamp).toISOString(), type, ...payload}) + '\n');
        // Rotate small segments so deleting the oldest never requires keeping
        // an over-budget open log. The bound covers the entire log directory.
        const files = cleanup(record.length);
        if (record.length > maxBytes) { healthy = false; return false; }
        const current = files.filter(file => file.name.startsWith(date)).at(-1);
        const index = current ? Number(current.name.match(/-(\d+)\.jsonl$/)[1]) + (current.size + record.length > Math.min(1024 * 1024, maxBytes) ? 1 : 0) : 0;
        const target = path.join(directory, date + '-' + String(index).padStart(6, '0') + '.jsonl');
        fs.appendFileSync(target, record, {mode: 0o600});
        healthy = true; return true;
      } catch { healthy = false; return false; } // Diagnostics can never alter business outcome.
    },
  };
}
