#!/usr/bin/env node
/**
 * Looks at the phone page by eye: runs the fake server, drives a headless Chrome (no window)
 * at phone sizes through every place and state, saves pictures, and checks the page never
 * scrolls sideways.   node tools/phone-shots.mjs <outDir> [chrome.exe]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFake } from './phone-fake-server.mjs';

const out = path.resolve(process.argv[2] ?? 'shots');
const chrome = process.argv[3] ?? ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
fs.mkdirSync(out, { recursive: true });
const fake = await startFake({ port: 0 });
const base = `http://127.0.0.1:${fake.port}/`;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-shots-'));
const proc = spawn(chrome, ['--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${profile}`, '--no-first-run', '--disable-gpu', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) { await sleep(200); try { target = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t) => t.type === 'page'); } catch { /* not up yet */ } }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const wait = new Map();
ws.onmessage = (m) => { const j = JSON.parse(m.data); wait.get(j.id)?.(j); };
const cdp = (method, params = {}) => new Promise((r) => { const id = ++n; wait.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expr) => (await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const results = [];
async function size(w, h, dark = false) {
  await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true });
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
}
async function open(url) { await cdp('Page.navigate', { url: 'about:blank' }); await sleep(150); await cdp('Page.navigate', { url }); await sleep(1200); }
const click = (label) => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(label)})); if (b) b.click(); return !!b; })()`);
const type = (sel, v) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(e, ${JSON.stringify(v)}); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
async function shot(name) {
  await sleep(500);
  const over = await js('document.documentElement.scrollWidth - innerWidth');
  const bodyOver = await js('document.body.scrollWidth - innerWidth');
  results.push(`${name}: page sideways overflow ${Math.max(over, bodyOver)} px`);
  const { result } = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(result.data, 'base64'));
}
/** One finger dragged (dx, dy) px from the middle of `sel` (the office floor pans under a finger, round dbm6). */
async function swipe(sel, dx, dy) {
  const r = await js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
  const t = (type, x, y) => cdp('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  await t('touchStart', r.x, r.y);
  for (let i = 1; i <= 8; i++) await t('touchMove', r.x + (dx * i) / 8, r.y + (dy * i) / 8);
  await t('touchEnd');
}
async function ctl(q) { await fetch(`${base}__ctl?${q}`, { method: 'POST' }); }

for (const [w, h] of [[390, 844], [360, 740]]) {
  const s = `${w}x${h}`;
  await size(w, h);
  await ctl('reset=1');
  await open(base); await js('localStorage.clear()'); await open(base);
  await shot(`${s}-0-howto`);
  await open(`${base}#BAD`); await sleep(500); await shot(`${s}-0-badcode`);
  await js('localStorage.clear()'); await open(`${base}#DEMO`);
  results.push(`${s} address after pairing: "${await js('location.href')}" (should have no #), token kept: ${await js("!!localStorage.getItem('dbm.phone.token')")}`);
  await sleep(800); await shot(`${s}-1-office`);
  await swipe('.pv-pic', -120, 0); await shot(`${s}-1-office-panned`);
  await js("document.querySelector('.pv-main').scrollTop = 520"); await shot(`${s}-1-office-list`);
  await click('Tasks'); await shot(`${s}-2-tasks`);
  await click('Refund for'); await shot(`${s}-2-tasks-open`);
  await js("document.querySelector('.pv-main').scrollTop = 9999"); await click('Show'); await shot(`${s}-2-tasks-done`);
  await click('Questions'); await shot(`${s}-3-questions`);
  await click('Refund $240'); await shot(`${s}-3-questions-picked`);
  await js("document.querySelector('.pv-main').scrollTop = 9999"); await shot(`${s}-3-questions-second`);
  await click('Michael'); await shot(`${s}-4-michael`);
  await type('.pv-compose textarea', 'Please refund Maria and tell Kelly.'); await click('Send'); await sleep(300); await shot(`${s}-4-michael-sent`);
  await type('.pv-compose textarea', 'this will fail once'); await click('Send'); await shot(`${s}-4-michael-failed`);
  await ctl('michael=0'); await shot(`${s}-4-michael-away`); await ctl('michael=1');
  // answer flow: pick, send, sent
  await click('Questions'); await click('Refund $240'); await click('Send answer'); await sleep(400); await shot(`${s}-3-questions-sent`);
  await js("document.querySelector('.pv-main').scrollTop = 9999"); await click('Business checking'); await type('.pv-part:nth-of-type(2) textarea', 'Last 30 days'); await click('Send answer'); await sleep(400); await shot(`${s}-3-questions-failed`);
  await click('Try again'); await sleep(400); await shot(`${s}-3-questions-sent2`);
  await ctl('down=1'); await sleep(500); await js("dispatchEvent(new Event('online'))"); await click('Office'); await sleep(2500); await shot(`${s}-5-unreachable`);
  await ctl('down=0'); await ctl('revoke=1'); await sleep(300); await js("dispatchEvent(new Event('online'))"); await sleep(1500); await shot(`${s}-6-gone`);
  results.push(`${s} token after revoke: ${await js("localStorage.getItem('dbm.phone.token')")}`);
}
await size(390, 844, true); await ctl('revoke=0');
await open(`${base}#DEMO`); await sleep(800); await shot('390x844-7-dark-office');
await click('Questions'); await shot('390x844-7-dark-questions');
fs.writeFileSync(path.join(out, 'results.txt'), results.join('\n') + '\n');
console.log(results.join('\n'));
ws.close(); proc.kill(); fake.close();
setTimeout(() => process.exit(0), 300);
