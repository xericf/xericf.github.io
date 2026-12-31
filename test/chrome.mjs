// Test tool: serves site/ on its own port and opens it in a private headless Chrome.
// const b = await open({ width, height, dpr, touch, flags, query }); await b.run('js'); await b.shot('file.jpg'); await b.close();
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { here, serve } from './serve.mjs';
const CHROME = process.env.CHROME_PATH || { win32: path.join(process.env.PROGRAMFILES || '', 'Google/Chrome/Application/chrome.exe'), darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' }[process.platform] || 'google-chrome';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function open({ width = 1280, height = 720, dpr = 1, touch = false, flags = [], query = '?test', limit = 55000, root = 'site' } = {}) {
  const server = await serve(0, path.join(here, '..', root));
  const base = `http://127.0.0.1:${server.address().port}`;
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ericfu-test-'));
  const proc = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--mute-audio', '--autoplay-policy=no-user-gesture-required', ...flags, 'about:blank'], { stdio: 'ignore' });
  let closed = false;
  const close = async () => {
    if (closed) return; closed = true; clearTimeout(timer);
    try { if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); else proc.kill('SIGKILL'); } catch {} // Windows leaves the child processes running otherwise
    server.close(); server.closeAllConnections(); await sleep(400);
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  };
  const timer = setTimeout(async () => { console.log('time limit reached, closing Chrome'); await close(); process.exit(1); }, limit);
  let port; for (let i = 0; i < 60 && !port; i++) { await sleep(150); try { port = readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch {} }
  const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
  const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let id = 0; const waiting = new Map(); const errors = [];
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) waiting.get(d.id)(d); else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); else if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type)) errors.push(d.params.args.map((a) => a.value ?? a.description).join(' ')); };
  const call = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const run = async (expression) => { const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text); return r.result.result.value; };
  const shot = async (file, quality = 88) => { mkdirSync(path.join(here, 'out'), { recursive: true }); writeFileSync(path.join(here, 'out', file), Buffer.from((await call('Page.captureScreenshot', { format: 'jpeg', quality })).result.data, 'base64')); };
  await call('Runtime.enable'); await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: touch });
  if (touch) await call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const goto = async (q) => { await call('Page.navigate', { url: `${base}/${q}` }); for (let i = 0; i < 60; i++) { await sleep(100); if (await run(q.includes('test') ? '!!window.app' : 'document.readyState === "complete"').catch(() => false)) break; } await sleep(300); };
  await goto(query);
  return { run, shot, call, close, goto, errors, base };
}
