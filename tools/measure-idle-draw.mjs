// Idle drawing cost of the studio lab in headless Chrome. Run:
//   node tools/studio-lab/build.mjs <tmp>/lab.html && node tools/measure-idle-draw.mjs <tmp>/lab.html [query]
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
const file = path.resolve(process.argv[2]);
const query = process.argv[3] ?? '?clean';
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const port = 9300 + Math.floor(Math.random() * 500);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'idle-draw-'));
const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--window-size=1440,900', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  let targets;
  for (let i = 0; i < 50; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.find((t) => t.type === 'page')) break; } catch {} await sleep(200); }
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pend = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); pend.get(d.id)?.(d.result ?? d.error); };
  const send = (method, params = {}) => new Promise((r) => { const n = ++id; pend.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  await send('Performance.enable');
  await send('Page.navigate', { url: pathToFileURL(file).href + query });
  await sleep(6000);
  const ev = async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true })).result?.value;
  if (process.env.PAUSE_ALL) await ev(`document.getAnimations().forEach(a=>a.pause())`);
  if (process.env.FORCE_CALM) await ev(`document.querySelectorAll('svg[aria-hidden]').forEach(s=>s.setAttribute('data-calm',''))`);
  const info = await ev(`JSON.stringify({animations: document.getAnimations().length, running: document.getAnimations().filter(a=>a.playState==='running').length, smil: document.querySelectorAll('animate,animateTransform,animateMotion,set').length, svgNodes: document.querySelectorAll('svg *').length, byName: Object.entries(document.getAnimations().filter(a=>a.playState==='running').reduce((o,a)=>{const k=(a.animationName||a.constructor.name)+' '+(a.effect?.target?.getAttribute?.('class')||a.effect?.target?.tagName);o[k]=(o[k]||0)+1;return o},{}))})`);
  const m = async () => Object.fromEntries((await send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
  // All of Chrome's processes: drawing handed to the compositor or the GPU process still costs the PC.
  const bws = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl);
  await new Promise((r) => (bws.onopen = r));
  const cpu = () => new Promise((r) => { bws.onmessage = (m) => r(JSON.parse(m.data).result.processInfo.reduce((n, p) => n + p.cpuTime, 0)); bws.send(JSON.stringify({ id: 1, method: 'SystemInfo.getProcessInfo' })); });
  if (process.env.CSS) await ev(`document.head.append(Object.assign(document.createElement('style'),{textContent:${JSON.stringify(process.env.CSS)}}))`);
  await sleep(1000);
  const a = await m(), c0 = await cpu();
  await sleep(10000);
  const b = await m(), c1 = await cpu();
  const d = (k) => ((b[k] - a[k]) * 1000).toFixed(0) + ' ms';
  console.log('page', info);
  console.log('over 10 s idle: main-thread task', d('TaskDuration'), '| script', d('ScriptDuration'), '| style', d('RecalcStyleDuration'), '| layout', d('LayoutDuration'));
  console.log('all browser processes:', ((c1 - c0) * 1000).toFixed(0), 'ms of cpu');
  if (process.env.SHOT) fs.writeFileSync(process.env.SHOT, Buffer.from((await send('Page.captureScreenshot')).data, 'base64'));
  ws.close(); bws.close();
} finally { proc.kill(); await sleep(500); try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} }
