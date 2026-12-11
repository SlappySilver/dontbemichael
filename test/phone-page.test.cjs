'use strict';
// The phone page (src/phone) builds into one self-contained page: nothing is loaded from an outside address,
// and the manifest's icons exist.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-page-'));
execFileSync(process.execPath, [path.join(root, 'tools/phone-build.mjs'), out], { stdio: 'pipe' });
const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');

test('the page loads nothing from outside', () => {
  assert.doesNotMatch(html, /<script[^>]*\ssrc=/i);
  assert.doesNotMatch(html, /<(link|img|iframe)[^>]*\s(href|src)="(https?:)?\/\//i);
  assert.doesNotMatch(html, /url\(\s*['"]?(https?:)?\/\//i);
  assert.doesNotMatch(html, /@import/);
});

test('home screen files: manifest, icons, safe area, 16 px inputs', () => {
  const m = JSON.parse(fs.readFileSync(path.join(out, 'manifest.webmanifest'), 'utf8'));
  assert.equal(m.display, 'standalone');
  for (const i of m.icons) assert.ok(fs.existsSync(path.join(out, i.src)), i.src);
  assert.ok(fs.existsSync(path.join(out, 'apple-touch-icon.png')));
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /safe-area-inset-bottom/);
  assert.match(html, /\.pv-input\{[^}]*font-size:16px/);
});

// ---- The Notifications place, run in a headless browser (skipped when no Chrome or Edge is installed) ----
const http = require('node:http');
const { spawn } = require('node:child_process');
const browserPath = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'
].find((p) => fs.existsSync(p));
const snapshot = { rev: '1', officeName: 'Test office', michaelRunning: true, windowOpen: true, messages: [], questions: [], tasks: [],
  members: [{ id: 'god', name: 'Michael', role: 'Boss', look: 'a', live: 'working', doing: 'Planning', boss: true }] };
const SWITCHES = ['Notifications', 'Michael has a question', 'A job is finished', 'A worker is stuck or stopped', 'Michael replied'];

// A pretend app bridge, set up before the page's own script runs.
const bridgeScript = `(() => {
  const st = { on: true, question: true, done: true, stuck: true, reply: true, allowed: true };
  window.__st = st; window.__calls = [];
  window.DbmAlerts = {
    get: () => JSON.stringify(st),
    set: (n, v) => { if (typeof v !== 'boolean') throw new Error('not a boolean'); window.__calls.push(['set', n, v]); st[n] = v; },
    openSettings: () => window.__calls.push(['openSettings']),
    allowSleep: () => window.__calls.push(['allowSleep']),
    seeing: (p) => window.__calls.push(['seeing', p])
  };
})();`;

async function withPage(scheme, bridge, run) {
  const srv = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    if (req.method === 'POST' && u === '/api/pair') { req.resume(); res.setHeader('content-type', 'application/json'); return res.end('{"ok":true,"token":"t"}'); }
    if (u === '/api/state') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify(snapshot)); }
    if (u === '/api/events') { res.writeHead(200, { 'content-type': 'text/event-stream' }); return res.write(':\n\n'); }
    const f = path.join(out, u === '/' ? 'index.html' : u.slice(1));
    if (!f.startsWith(out) || !fs.existsSync(f)) { res.statusCode = 404; return res.end(); }
    res.setHeader('content-type', f.endsWith('.html') ? 'text/html' : f.endsWith('.png') ? 'image/png' : 'application/json');
    res.end(fs.readFileSync(f));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-chrome-'));
  const proc = spawn(browserPath, ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--enable-unsafe-swiftshader', 'about:blank'], { stdio: 'ignore' });
  let ws;
  try {
    const portFile = path.join(dir, 'DevToolsActivePort');
    for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await new Promise((r) => setTimeout(r, 100));
    const port = fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0];
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((r) => { ws.onopen = r; });
    let n = 0; const waiting = new Map();
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); } };
    const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
    const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.text + ' ' + (r.result.exceptionDetails.exception?.description ?? '')); return r.result.result.value; };
    const until = async (expr, what) => { for (let i = 0; i < 100; i++) { if (await ev(expr).catch(() => false)) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('never became true: ' + (what ?? expr)); };
    const shot = async (name) => { if (!process.env.DBM_SHOTS) return; await new Promise((r) => setTimeout(r, 400)); const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(process.env.DBM_SHOTS, `notify-${scheme}-${name}.png`), Buffer.from(r.result.data, 'base64')); };
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    if (bridge) await send('Page.addScriptToEvaluateOnNewDocument', { source: bridgeScript });
    await send('Page.navigate', { url: `http://127.0.0.1:${srv.address().port}/#code=ABC` });
    await until(`!!document.querySelector('.pv-list')`, 'the office');
    await run({ ev, until, shot });
  } finally {
    try { ws?.close(); } catch { /* closed */ }
    proc.kill();
    srv.closeAllConnections(); srv.close();
    await new Promise((r) => setTimeout(r, 300));
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}
const sw = (i) => `document.querySelectorAll('[role=switch]')[${i}]`;
const opts = { skip: browserPath ? false : 'no Chrome or Edge on this PC', timeout: 90_000 };

for (const scheme of ['light', 'dark']) {
  test(`notifications (${scheme}): bell, five real switches, the app's choices, back`, opts, async () => {
    await withPage(scheme, true, async ({ ev, until, shot }) => {
      await shot('1-office');
      assert.equal(await ev(`document.querySelectorAll('.pv-bell').length`), 1);
      assert.equal(await ev(`document.querySelectorAll('.pv-tab').length`), 4, 'still four tabs');
      // In the top line beside the name: 48 px to touch, and the line is as tall as without it.
      assert.deepEqual(await ev(`(() => { const b = document.querySelector('.pv-top .pv-bell').getBoundingClientRect(), t = document.querySelector('.pv-top'), h = t.offsetHeight; const e = document.querySelector('.pv-bell'); e.style.display = 'none'; const without = t.offsetHeight; e.style.display = ''; return [b.width, b.height, b.right <= innerWidth, h === without]; })()`), [48, 48, true, true]);
      await ev(`document.querySelector('.pv-bell').click()`);
      await until(`document.querySelectorAll('[role=switch]').length === 5`);
      assert.deepEqual(await ev(`[...document.querySelectorAll('[role=switch]')].map((b) => b.textContent)`), SWITCHES);
      assert.equal(await ev(`[...document.querySelectorAll('[role=switch]')].every((b) => b.getAttribute('aria-checked') === 'true' && b.getBoundingClientRect().height >= 48 && parseFloat(getComputedStyle(b).fontSize) >= 16)`), true, 'on, 48 px tall, 16 px text');
      assert.equal(await ev(`document.querySelector('.pv-bell')`), null);
      await shot('2-all-on');
      // Tapping the label (not just the track) flips it; the page shows what the app now says.
      await ev(`document.querySelectorAll('.pv-sw-l')[2].click()`);
      await until(`${sw(2)}.getAttribute('aria-checked') === 'false'`);
      assert.deepEqual(await ev(`window.__calls.filter((c) => c[0] === 'set')`), [['set', 'done', false]]);
      // Main switch off: the four are greyed and cannot be tapped, but keep their values.
      await ev(`${sw(0)}.click()`);
      await until(`${sw(0)}.getAttribute('aria-checked') === 'false'`);
      assert.equal(await ev(`[1, 2, 3, 4].every((i) => document.querySelectorAll('[role=switch]')[i].disabled)`), true);
      assert.deepEqual(await ev(`[1, 2, 3, 4].map((i) => document.querySelectorAll('[role=switch]')[i].getAttribute('aria-checked'))`), ['true', 'false', 'true', 'true']);
      assert.deepEqual(await ev(`window.__calls.filter((c) => c[0] === 'set').pop()`), ['set', 'on', false]);
      await shot('3-main-off');
      // Read again when the screen becomes visible: a change made elsewhere shows up.
      await ev(`window.__st.on = true; window.__st.done = true; document.dispatchEvent(new Event('visibilitychange'))`);
      await until(`${sw(0)}.getAttribute('aria-checked') === 'true' && ${sw(2)}.getAttribute('aria-checked') === 'true'`);
      // Android blocks this app: one line and a button.
      await ev(`window.__st.allowed = false; document.dispatchEvent(new Event('visibilitychange'))`);
      await until(`!!document.querySelector('.pv-warn button')`);
      await shot('4-blocked');
      await ev(`document.querySelector('.pv-warn button').click()`);
      assert.deepEqual(await ev(`window.__calls.filter((c) => c[0] === 'openSettings')`), [['openSettings']]);
      // Allowed, but asleep it would be late: one line and a button, gone once Android lets it run (the question takes only the focus).
      await ev(`window.__st.allowed = true; window.__st.sleepOk = false; dispatchEvent(new Event('focus'))`);
      await until(`document.querySelector('.pv-warn')?.textContent === 'Alerts can come late while the phone sleeps.Allow'`);
      await shot('5-sleep');
      await ev(`document.querySelector('.pv-warn button').click()`);
      assert.deepEqual(await ev(`window.__calls.filter((c) => c[0] === 'allowSleep')`), [['allowSleep']]);
      await ev(`window.__st.sleepOk = true; dispatchEvent(new Event('focus'))`);
      await until(`!document.querySelector('.pv-warn')`);
      // Back returns to the office.
      await ev(`[...document.querySelectorAll('button')].find((b) => b.textContent === 'Back').click()`);
      await until(`!!document.querySelector('.pv-bell')`);
      assert.equal(await ev(`document.querySelectorAll('[role=switch]').length`), 0);
    });
  });
}

test('notifications: the app can open a place; the page says where it is', opts, async () => {
  await withPage('light', true, async ({ ev, until }) => {
    const on = `document.querySelector('.pv-tab-on span').textContent`;
    await ev(`window.dbmOpen('questions')`);
    await until(`${on} === 'Questions'`);
    await ev(`window.dbmOpen('nonsense'); window.dbmOpen('notifications'); window.dbmOpen('')`);
    assert.equal(await ev(on), 'Questions', 'an unknown word does nothing');
    await ev(`window.dbmOpen('tasks')`);
    await until(`${on} === 'Tasks'`);
    await ev(`window.dbmOpen('michael')`);
    await until(`${on} === 'Michael'`);
    await ev(`window.dbmOpen('office')`);
    await until(`${on} === 'Office'`);
    assert.deepEqual(await ev(`window.__calls.filter((c) => c[0] === 'seeing').map((c) => c[1])`), ['office', 'questions', 'tasks', 'michael', 'office']);
  });
});

test('notifications: no bridge, no bell; a bridge without seeing() is fine', opts, async () => {
  await withPage('light', false, async ({ ev }) => {
    assert.equal(await ev(`document.querySelectorAll('.pv-bell').length`), 0);
    assert.equal(await ev(`typeof window.dbmOpen`), 'function');
  });
});
