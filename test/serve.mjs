// A small static server for site/. `npm start` runs it on port 4391 (or PORT); the tests start their own.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const here = path.dirname(fileURLToPath(import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.xml': 'application/xml' };
export function serve(port = 0, root = path.join(here, '..', 'site')) {
  const server = http.createServer((q, s) => {
    const name = decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html');
    // the test pilot lives with the tests, so that it is never published
    const file = name === '/pilot.test.js' ? path.join(here, 'pilot.test.js') : path.join(root, name);
    if (!file.startsWith(path.join(root, path.sep)) && !file.startsWith(here)) { s.writeHead(403).end(); return; }
    try { const body = readFileSync(file); s.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'text/plain', 'cache-control': 'no-store' }); s.end(body); } catch { s.writeHead(404).end(); }
  });
  return new Promise((r) => server.listen(port, '127.0.0.1', () => r(server)));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const s = await serve(Number(process.env.PORT) || 4391); console.log(`http://localhost:${s.address().port}`); }
