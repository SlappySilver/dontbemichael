// Start-up cost of the built main screen (out/renderer after `npx electron-vite build`), headless Chrome, no app.
// node tools/measure-bundle.mjs [out/renderer/index.html]   (the page throws at once without the app's preload; that is fine, parse+run of the bundle is what counts)
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import http from 'node:http';
const file = path.resolve(process.argv[2] ?? 'out/renderer/index.html');
const assets = path.join(path.dirname(file), 'assets');
for (const f of fs.readdirSync(assets).filter((n) => /\.(js|css)$/.test(n))) { const b = fs.readFileSync(path.join(assets, f)); console.log(f.padEnd(28), (b.length / 1024).toFixed(0).padStart(6), 'KB  gzip', (gzipSync(b).length / 1024).toFixed(0), 'KB'); }
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rows = [];
const srv = http.createServer((q, r) => { const p = path.join(path.dirname(file), decodeURIComponent(q.url.split('?')[0])); const f = fs.existsSync(p) && fs.statSync(p).isFile() ? p : file; r.setHeader('content-type', { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' }[path.extname(f)] ?? 'application/octet-stream'); r.end(fs.readFileSync(f)); }).listen(0);
const base = `http://127.0.0.1:${srv.address().port}/`;
for (let run = 0; run < 5; run++) {
  const port = 9800 + Math.floor(Math.random() * 500);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-'));
  const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  try {
    let t; for (let i = 0; i < 50; i++) { try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page'); if (t) break; } catch {} await sleep(200); }
    const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
    let id = 0; const pend = new Map(); ws.onmessage = (m) => { const d = JSON.parse(m.data); pend.get(d.id)?.(d.result ?? d.error); };
    const send = (method, params = {}) => new Promise((r) => { const n = ++id; pend.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
    await send('Performance.enable'); await send('Page.navigate', { url: base }); await sleep(4000);
    const m = Object.fromEntries((await send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
    rows.push([m.ScriptDuration * 1000, m.TaskDuration * 1000]); ws.close();
  } finally { proc.kill(); await sleep(400); try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} }
}
const med = (i) => rows.map((r) => r[i]).sort((a, b) => a - b)[2].toFixed(0);
srv.close();
console.log(`load (median of 5, cold profile): script ${med(0)} ms, main-thread tasks ${med(1)} ms`);
