'use strict';
// The phone page (src/phone) builds into one self-contained page: nothing is loaded from an outside address,
// and the manifest's icons exist.
require('./scratch.cjs');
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

// ---- The page itself, run in a headless browser (skipped when no Chrome or Edge is installed) ----
const http = require('node:http');
const { spawn } = require('node:child_process');
const browserPath = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'
].find((p) => fs.existsSync(p));
const snapshot = { rev: '1', officeName: 'Test office', questions: [
  { id: 'ask:hr_1', q: 'Can I hire a new Designer?', from: 'Michael', boss: true, about: 'Three logo jobs are waiting and nobody on the team draws.', yesNo: true },
  { id: 't1#0#aaaaaaaa', q: 'Which colour should the logo be?', from: 'Pam', about: 'New logo for the bakery', options: [{ label: 'Red', note: 'Matches the shop sign', recommended: true }, { label: 'Blue' }] },
  { id: 't2#0#bbbbbbbb', q: 'What time do you open on Sunday?', from: 'Kelly', about: 'Reply to Maria' },
  { id: 't3#0#cccccccc', q: 'Two things before I send this.', from: 'Oscar', parts: [{ q: 'Which month?', options: [{ label: 'May' }, { label: 'June' }] }, { q: 'Who signs it?' }] }
] };

// A pretend app bridge, set up before the page's own script runs.
const bridgeScript = `(() => {
  const st = { on: true, question: true, allowed: true };
  window.__st = st; window.__calls = [];
  window.DbmAlerts = {
    get: () => JSON.stringify(st),
    set: (n, v) => { if (typeof v !== 'boolean') throw new Error('not a boolean'); window.__calls.push(['set', n, v]); st[n] = v; },
    openSettings: () => window.__calls.push(['openSettings']),
    allowSleep: () => window.__calls.push(['allowSleep']),
    seeing: (p) => window.__calls.push(['seeing', p])
  };
})();`;

async function withPage(scheme, bridge, run, { questions = snapshot.questions } = {}) {
  let left = [...questions]; const sent = []; let refuse = 0;
  const srv = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    if (req.method === 'POST' && u === '/api/pair') { req.resume(); res.setHeader('content-type', 'application/json'); return res.end('{"ok":true,"token":"t"}'); }
    if (u === '/api/state') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ ...snapshot, questions: left })); }
    if (u === '/api/answer') { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { res.setHeader('content-type', 'application/json'); if (refuse) { refuse--; return res.end('{"ok":false,"error":"The office is busy."}'); } const j = JSON.parse(b); sent.push(j); left = left.filter((q) => q.id !== j.questionId); res.end('{"ok":true}'); }); return; }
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
    await until(`!!document.querySelector('.pv-q, .pv-empty h2')`, 'the questions');
    await run({ ev, until, shot, sent, refuseOnce: () => { refuse = 1; } });
  } finally {
    try { ws?.close(); } catch { /* closed */ }
    proc.kill();
    srv.closeAllConnections(); srv.close();
    await new Promise((r) => setTimeout(r, 300));
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}
const opts = { skip: browserPath ? false : 'no Chrome or Edge on this PC', timeout: 90_000 };
const calm = () => new Promise((r) => setTimeout(r, 600));
const Q = `document.querySelector('.pv-q')?.textContent`;
const tap = (text) => `(() => { const b = [...document.querySelectorAll('.pv-app button')].find((x) => x.textContent.startsWith(${JSON.stringify(text)})); if (!b || b.disabled) throw new Error('cannot tap ' + ${JSON.stringify(text)}); b.click(); return true; })()`;
const type = (n, text) => `(() => { const t = document.querySelectorAll('textarea')[${n}]; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, ${JSON.stringify(text)}); t.dispatchEvent(new Event('input', { bubbles: true })); })()`;

for (const scheme of ['light', 'dark']) {
  test(`one question at a time, answered with a thumb (${scheme})`, opts, async () => {
    await withPage(scheme, true, async ({ ev, until, shot, sent, refuseOnce }) => {
      assert.equal(await ev(Q), 'Can I hire a new Designer?');
      assert.equal(await ev(`document.querySelectorAll('.pv-q').length`), 1);
      assert.equal(await ev(`document.querySelector('.pv-badge').textContent`), '4');
      await shot('1-hire');
      assert.equal(await ev(`[...document.querySelectorAll('.pv-app button')].every((b) => b.getBoundingClientRect().height >= 48)`), true, 'every button is 48 px tall');
      assert.equal(await ev(`document.documentElement.scrollWidth <= innerWidth`), true, 'nothing sticks out sideways');
      // A refusal keeps the card and says why; the next try goes through.
      await calm(); refuseOnce();
      await ev(tap('Decline'));
      await until(`document.querySelector('.pv-bad')?.textContent === 'Not sent. The office is busy. Try again.'`);
      assert.equal(await ev(Q), 'Can I hire a new Designer?');
      await shot('2-refused');
      await ev(tap('Decline'));
      await until(`${Q} === 'Which colour should the logo be?'`);
      assert.deepEqual(sent.pop(), { questionId: 'ask:hr_1', yes: false });
      const y = `document.querySelector('.pv-q').getBoundingClientRect().top`; const at = await ev(y);
      assert.equal(await ev(`document.querySelector('.pv-done').textContent`), 'Declined');
      // A choice: nothing goes until Send; Later loses nothing. A second tap right away does not answer it.
      await assert.rejects(ev(tap('Send')), /cannot tap Send/);
      await ev(tap('Red')); await new Promise((r) => setTimeout(r, 0)); await ev(tap('Send'));
      assert.equal(sent.length, 0, 'too soon after the last answer');
      await shot('3-choice');
      await until(`document.querySelector('.pv-done').textContent === ''`);
      assert.equal(await ev(y), at, 'nothing moved when the word went');
      await ev(tap('Later'));
      await until(`${Q} === 'What time do you open on Sunday?'`);
      await shot('4-typed');
      await ev(type(0, '10 to 4')); await calm(); await ev(tap('Send'));
      await until(`${Q} === 'Two things before I send this.'`);
      assert.deepEqual(sent.pop(), { questionId: 't2#0#bbbbbbbb', note: '10 to 4' });
      await ev(tap('June'));
      await assert.rejects(ev(tap('Send')), /cannot tap Send/, 'one part is still open');
      await ev(type(1, 'Pat'));
      await shot('5-parts');
      await calm(); await ev(tap('Send'));
      await until(`${Q} === 'Which colour should the logo be?'`);
      assert.deepEqual(sent.pop(), { questionId: 't3#0#cccccccc', parts: [{ text: undefined, chip: 1 }, { text: 'Pat' }].map((x) => JSON.parse(JSON.stringify(x))) });
      assert.equal(await ev(`document.querySelector('.pv-opt[aria-pressed=true]').textContent.startsWith('Red')`), true, 'what was picked before Later is still picked');
      assert.equal(await ev(`[...document.querySelectorAll('button')].some((b) => b.textContent === 'Later')`), false, 'the last one has nothing to wait for');
      await ev(tap('Add a note')); await ev(type(0, 'dark red')); await calm(); await ev(tap('Send'));
      await until(`document.querySelector('.pv-empty h2')?.textContent === 'Nothing needs you'`);
      assert.deepEqual(sent.pop(), { questionId: 't1#0#aaaaaaaa', pick: 0, note: 'dark red' });
      await until(`document.querySelector('.pv-done').textContent === ''`, 'the word goes');
      await shot('6-empty');
    });
  });
}

test('settings: one switch, Android\'s own blocks, disconnect asks first; the app is told what is on screen', opts, async () => {
  await withPage('light', true, async ({ ev, until, shot }) => {
    const sw = `document.querySelector('[role=switch]')`;
    await ev(`document.querySelector('.pv-gear').click()`);
    await until(`!!${sw}`);
    assert.equal(await ev(`document.querySelectorAll('[role=switch]').length`), 1);
    await shot('7-settings');
    await ev(`${sw}.click()`);
    await until(`${sw}.getAttribute('aria-checked') === 'false'`);
    assert.deepEqual(await ev(`window.__calls.filter((c) => c[0] === 'set')`), [['set', 'question', false], ['set', 'on', false]]);
    await ev(`window.__st.on = true; window.__st.question = true; window.__st.allowed = false; dispatchEvent(new Event('focus'))`);
    await until(`document.querySelector('.pv-warn')?.textContent.startsWith('Android is blocking')`);
    await ev(tap('Open Android settings'));
    await ev(`window.__st.allowed = true; window.__st.sleepOk = false; dispatchEvent(new Event('focus'))`);
    await until(`document.querySelector('.pv-warn')?.textContent.startsWith('Notifications can come late')`);
    await ev(tap('Allow'));
    assert.deepEqual(await ev(`window.__calls.filter((c) => /open|allow/.test(c[0]))`), [['openSettings'], ['allowSleep']]);
    await ev(tap('Disconnect this phone'));
    await until(`!!document.querySelector('[role=alert]')`);
    // A tapped notification leads back to the questions.
    await ev(`window.dbmOpen('questions')`);
    await until(`!${sw}`);
    assert.deepEqual(await ev(`window.__calls.filter((c) => c[0] === 'seeing').map((c) => c[1])`), ['questions', 'office', 'questions']);
  });
});

test('a plain browser: no switch, and nothing breaks without the app', opts, async () => {
  await withPage('light', false, async ({ ev, until }) => {
    assert.equal(await ev(`document.querySelector('.pv-empty h2').textContent`), 'Nothing needs you');
    await ev(`document.querySelector('.pv-gear').click()`);
    await until(`!!document.querySelector('.pv-app .pv-link')`);
    assert.equal(await ev(`document.querySelectorAll('[role=switch]').length`), 0);
  }, { questions: [] });
});
