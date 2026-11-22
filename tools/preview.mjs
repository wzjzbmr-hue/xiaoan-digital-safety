import http from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.md': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8' };

export function createPreviewServer() {
  return http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); res.end(); return; }
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (pathname === '/') { res.writeHead(302, { Location: '/design/' }); res.end(); return; }
      if (pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
      if (!['/design/', '/src/ui/', '/docs/'].some(prefix => pathname.startsWith(prefix))) {
        res.writeHead(404); res.end('Design preview only.'); return;
      }
      const relative = pathname.endsWith('/') ? pathname + 'index.html' : pathname;
      const candidate = path.resolve(root, '.' + relative);
      const file = await realpath(candidate);
      const allowed = ['design', 'src/ui', 'docs'].map(folder => path.resolve(root, folder) + path.sep);
      if (!allowed.some(prefix => file.startsWith(prefix)) || !types[path.extname(file)]) { res.writeHead(404); res.end(); return; }
      const data = await readFile(file);
      res.writeHead(200, { 'Content-Type': types[path.extname(file)], 'Content-Length': data.length });
      res.end(req.method === 'HEAD' ? undefined : data);
    } catch { res.writeHead(404); res.end('Not found.'); }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const option = process.argv.indexOf('--port');
  const port = option >= 0 ? Number(process.argv[option + 1]) : Number(process.env.UI_PREVIEW_PORT || 4371);
  const server = createPreviewServer();
  server.on('error', error => { console.error(error.message); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => console.log(`Xiaoan UI design preview: http://127.0.0.1:${server.address().port}/design/`));
}
