'use strict';

// Phone alerts, run for real: the real phoneServer and phoneAlerts on temp folders.
// Each kind once and only once; a restart sends nothing twice; a crash gives one
// alert and nothing else does; missed ones replay; no token is refused; a path or
// a key in a title never leaves; nothing is read while no phone is paired.

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { PhoneServer } = loadTs('src/main/phone/phoneServer.ts');
const { PhoneAlerts } = loadTs('src/main/phone/phoneAlerts.ts');

const T0 = Date.parse('2026-12-10T10:00:00Z');
const iso = (ms) => new Date(ms).toISOString();

function world() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alerts-test-'));
  fs.mkdirSync(path.join(dir, 'page'));
  fs.writeFileSync(path.join(dir, 'page', 'index.html'), '<html></html>');
  const w = { dir, clock: T0, tasks: [], dock: [], reads: 0, registry: [{ id: 'ann', name: 'Ann' }, { id: 'bob', name: 'Bob' }] };
  // A finished card counts at the second look, so a tick here is two looks; `look1` is one.
  const twice = (a) => { a.look1 = a.tick.bind(a); a.tick = (on) => { a.look1(on); a.look1(on); }; return a; };
  w.make = () => twice(new PhoneAlerts({
    path: path.join(dir, 'phone-alerts.json'), now: () => w.clock,
    registry: () => { w.reads++; return w.registry; }, tasks: () => w.tasks, dock: () => w.dock
  }));
  w.alerts = w.make();
  w.server = new PhoneServer({
    storePath: path.join(dir, 'phone.json'), pageDir: path.join(dir, 'page'), addresses: () => ['127.0.0.1'],
    snapshot: () => ({ rev: 'x' }), say: async () => ({ ok: true }), answer: async () => ({ ok: true }),
    alerts: w.alerts, alertBeatMs: 60, pollMs: 50, now: () => w.clock
  });
  w.call = (url, token) => http.get({ host: '127.0.0.1', port: w.server.port, path: url, headers: { host: `127.0.0.1:${w.server.port}`, ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  return w;
}
async function pairedStream(w, query = '') {
  const { code } = w.server.newCode();
  const r = await fetch(`http://127.0.0.1:${w.server.port}/api/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, name: 'P' }) });
  const token = (await r.json()).token;
  return openStream(w, token, query);
}
function openStream(w, token, query = '') {
  return new Promise((resolve) => {
    const got = { text: '', status: 0, closed: false, token };
    got.req = w.call(`/api/alerts${query}`, token);
    got.req.on('response', (res) => { got.status = res.statusCode; res.on('data', (c) => { got.text += c; }); res.on('close', () => { got.closed = true; }); resolve(got); });
    got.req.on('error', () => { got.closed = true; resolve(got); });
  });
}
const events = (g) => g.text.split('\n\n').filter((b) => b.includes('event: alert')).map((b) => ({ id: /^id: (.*)$/m.exec(b)[1], ...JSON.parse(/^data: (.*)$/m.exec(b)[1]) }));
const until = async (f, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await new Promise((r) => setTimeout(r, 15)); } return false; };
const settle = () => new Promise((r) => setTimeout(r, 120));
const card = (id, status, extra = {}) => ({ id, title: `Card ${id}`, status, assignee: 'ann', ...extra });
const ask = (id, q, extra = {}) => card(id, 'blocked', { humanQA: [{ q, raisedBy: 'ann', askedAt: iso(T0 - 60_000), ...extra }] });
async function start(w) { assert.ok((await w.server.start(0)).ok); }

test('each kind once and only once; joined when several arrive together', async () => {
  const w = world(); await start(w);
  try {
    // The starting line: old questions, done cards and replies give nothing.
    w.tasks = [card('old-done', 'done'), ask('old-q', 'An old question?')];
    w.dock = [{ kind: 'michael', id: 'm0', text: 'old answer', at: iso(T0 - 3600_000) }];
    w.alerts.tick(true);
    const g = await pairedStream(w);
    w.alerts.tick(true);
    await settle();
    assert.equal(events(g).length, 0, 'nothing for what already existed');

    w.clock += 11_000;
    w.tasks = [...w.tasks, ask('q1', 'Which colour for the logo?'), card('d1', 'done', { title: 'Write the intro' }), card('b1', 'blocked', { title: 'Fix the footer' })];
    w.dock = [...w.dock, { kind: 'michael', id: 'm1', text: 'Done, I picked red.', at: iso(w.clock) }];
    w.alerts.noteEnded('bob');
    w.alerts.tick(true);
    assert.ok(await until(() => events(g).length === 4), g.text);
    const by = Object.fromEntries(events(g).map((a) => [a.kind, a]));
    assert.deepEqual(Object.keys(by).sort(), ['done', 'question', 'reply', 'stuck']);
    assert.match(by.question.body, /^Which colour for the logo\?/);
    assert.equal(by.done.body, 'Write the intro');
    assert.equal(by.reply.body, 'Done, I picked red.');
    assert.equal(by.stuck.body, '2 things are stuck');
    assert.equal(by.question.place, 'questions'); assert.equal(by.done.place, 'tasks'); assert.equal(by.reply.place, 'michael');
    const ids = events(g).map((a) => a.id);
    assert.deepEqual([...ids].sort(), ids, 'ids grow');

    // Again and again: nothing twice.
    for (let i = 0; i < 3; i++) { w.clock += 11_000; w.alerts.tick(true); }
    await settle();
    assert.equal(events(g).length, 4);

    // Several of one kind at once are one alert.
    w.tasks = [...w.tasks, card('d2', 'done'), card('d3', 'done'), card('d4', 'done')];
    w.alerts.noteEnded('ann'); w.alerts.noteSilent('bob');
    w.alerts.tick(true);
    assert.ok(await until(() => events(g).length === 6), g.text);
    const more = events(g).slice(4);
    assert.ok(more.some((a) => a.kind === 'done' && a.body === '3 jobs are finished'));
    assert.ok(more.some((a) => a.kind === 'stuck' && a.body === '2 workers are stuck'));
  } finally { w.server.stop(); fs.rmSync(w.dir, { recursive: true, force: true }); }
});

test('a card that is blocked because it asks the owner is a question, not stuck', async () => {
  const w = world();
  try {
    w.alerts.tick(true);
    const got = []; w.alerts.subscribe((a) => got.push(a));
    w.tasks = [ask('q1', 'Red or blue?')];
    w.alerts.tick(true);
    assert.deepEqual(got.map((a) => a.kind), ['question']);
  } finally { fs.rmSync(w.dir, { recursive: true, force: true }); }
});

test('a restart sends nothing twice; what came while it was off comes once, if under a day old', async () => {
  const w = world();
  try {
    w.tasks = [card('d0', 'done')];
    w.alerts.tick(true);
    w.clock += 11_000;
    w.tasks = [...w.tasks, ask('q1', 'First?')];
    w.alerts.tick(true);
    // Restart: a new object on the same file.
    const again = w.make(); const got = []; again.subscribe((a) => got.push(a));
    again.tick(true); again.tick(true);
    assert.equal(got.length, 0, 'q1 was already sent');
    assert.equal(again.since('000000000000000').length, 1, 'the last alerts survived');
    // Away, then new things: one fresh, one old.
    w.clock += 3600_000;
    w.tasks = [...w.tasks, ask('q2', 'Second?'), ask('q3', 'Ancient?', { askedAt: iso(w.clock - 30 * 3600_000) }), card('d9', 'done')];
    const third = w.make(); const got3 = []; third.subscribe((a) => got3.push(a));
    third.tick(true); third.tick(true);
    assert.deepEqual(got3.map((a) => a.kind).sort(), ['done', 'question']);
    assert.match(got3.find((a) => a.kind === 'question').body, /^Second\?/);
    // A file older than a day is a new starting line.
    w.clock += 25 * 3600_000;
    w.tasks = [...w.tasks, card('d10', 'done')];
    const fourth = w.make(); const got4 = []; fourth.subscribe((a) => got4.push(a));
    fourth.tick(true);
    assert.equal(got4.length, 0);
  } finally { fs.rmSync(w.dir, { recursive: true, force: true }); }
});

test('nothing happens while no phone is paired, and what came meanwhile is a new starting line', () => {
  const w = world();
  try {
    w.alerts.tick(true);
    const got = []; w.alerts.subscribe((a) => got.push(a));
    w.alerts.tick(false);
    const before = w.reads;
    w.tasks = [card('d1', 'done')]; w.alerts.noteEnded('ann');
    for (let i = 0; i < 5; i++) w.alerts.tick(false);
    assert.equal(w.reads, before, 'the office files are not read');
    w.alerts.tick(true);
    assert.equal(got.length, 0);
    w.tasks = [...w.tasks, card('d2', 'done')];
    w.alerts.tick(true);
    assert.equal(got.length, 1);
  } finally { fs.rmSync(w.dir, { recursive: true, force: true }); }
});

test('an owner stop gives none, a crash gives one (the two hooks in index.ts)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/main/index.ts'), 'utf8');
  const hooks = src.match(/phoneView\.noteEnded\(/g) ?? [];
  assert.equal(hooks.length, 1);
  // The one hook sits inside the natural exit handler, which kill() and killAll() never reach.
  const handler = src.slice(src.indexOf('ptyManager.setExitHandler('), src.indexOf('const pending = pendingInstallRelaunch.get(id)'));
  assert.ok(handler.includes('phoneView.noteEnded('));
  assert.ok(/abnormal\) \{ try \{ phoneView\.noteEnded/.test(handler), 'only an abnormal end');
  // The stop paths (owner/Michael control, pty:kill, the silent watch) do not call it.
  const control = src.slice(src.indexOf('const runOfficeControl'), src.indexOf("ipcMain.handle('office:control'"));
  assert.ok(!/noteEnded|noteSilent/.test(control));
  const pty = fs.readFileSync(path.join(__dirname, '..', 'src/main/pty.ts'), 'utf8');
  assert.ok(/killAll\(\) \{\s*this\.exitHandler = null;/.test(pty), 'quit and reset stops never reach the handler');
  // And the engine: with no hook called, no alert; one call, one alert.
  const w = world();
  try {
    w.alerts.tick(true);
    const got = []; w.alerts.subscribe((a) => got.push(a));
    w.alerts.tick(true); assert.equal(got.length, 0);
    w.alerts.noteEnded('ann'); w.alerts.tick(true); w.alerts.tick(true);
    assert.equal(got.length, 1);
    assert.equal(got[0].kind, 'stuck'); assert.equal(got[0].body, 'Ann is stuck');
  } finally { fs.rmSync(w.dir, { recursive: true, force: true }); }
});

test('replay with ?after=<id>; without it only new ones; no token is refused; a disconnected phone loses its stream', async () => {
  const w = world(); await start(w);
  try {
    w.alerts.tick(true);
    const g1 = await pairedStream(w);
    for (const n of ['a', 'b', 'c']) { w.clock += 11_000; w.tasks = [...w.tasks, card(n, 'done', { title: `Job ${n}` })]; w.alerts.tick(true); }
    assert.ok(await until(() => events(g1).length === 3));
    const ids = events(g1).map((a) => a.id);

    const g2 = await openStream(w, g1.token, `?after=${ids[0]}`);
    assert.ok(await until(() => events(g2).length === 2));
    assert.deepEqual(events(g2).map((a) => a.body), ['Job b', 'Job c']);
    const g3 = await openStream(w, g1.token);
    await settle();
    assert.equal(events(g3).length, 0, 'without after, only new ones');
    assert.match(g3.text, /^: hello/m);
    // The beat comment arrives on a quiet stream.
    assert.ok(await until(() => (g3.text.match(/: beat/g) ?? []).length >= 1));

    // Older than a day: not replayed.
    w.clock += 25 * 3600_000;
    const g4 = await openStream(w, g1.token, `?after=000000000000001`);
    await settle();
    assert.equal(events(g4).length, 0);

    const none = await openStream(w, undefined);
    assert.equal(none.status, 401);
    const wrong = await openStream(w, 'x'.repeat(43));
    assert.equal(wrong.status, 401);

    const id = w.server.phones()[0].id;
    w.server.disconnect(id);
    assert.ok(await until(() => g1.closed && g3.closed), 'the streams end');
  } finally { w.server.stop(); fs.rmSync(w.dir, { recursive: true, force: true }); }
});

test('a path or a key in a title never leaves', async () => {
  const w = world();
  try {
    w.alerts.tick(true);
    const got = []; w.alerts.subscribe((a) => got.push(a));
    const bad = 'Fix C:\\Users\\Sam\\Documents\\taxes.pdf with sk-ant-AAAAAAAAAAAAAAAAAAAAAAAA for me@example.com';
    w.tasks = [card('d1', 'done', { title: bad }), card('p1', 'blocked', { title: bad }), ask('q1', `${bad} ok?`)];
    w.dock = [{ kind: 'michael', id: 'm1', text: bad, at: iso(w.clock) }];
    w.alerts.tick(true);
    assert.equal(got.length, 4);
    const all = JSON.stringify(got) + fs.readFileSync(path.join(w.dir, 'phone-alerts.json'), 'utf8');
    for (const s of ['taxes', 'Sam', 'sk-ant', 'example.com']) assert.ok(!all.includes(s), s);
    // A title that is empty after cleaning: plain words.
    w.tasks = [...w.tasks, card('d2', 'done', { title: '' })];
    w.alerts.tick(true);
    assert.equal(got.at(-1).body, 'A job is finished');
  } finally { fs.rmSync(w.dir, { recursive: true, force: true }); }
});

test('a phone that remembers a later alert than this PC still hears the next one', async () => {
  const w = world(); await start(w);
  try {
    w.alerts.tick(true); // starting line; the file was lost, the phone's last id is an hour ahead
    const ahead = String(T0 + 3600_000).padStart(15, '0');
    const s = await pairedStream(w, `?after=${ahead}`);
    assert.equal(events(s).length, 0);
    w.tasks = [card('T1', 'done')]; w.alerts.tick(true);
    assert.ok(await until(() => events(s).length === 1));
    assert.ok(events(s)[0].id > ahead, 'a later id than the phone has');
    w.alerts.since('9'.repeat(15)); w.alerts.since('zzz');
    assert.ok(w.alerts.last() < '0'.padEnd(15, '2'), 'a made-up id moves nothing');
  } finally { w.server.stop(); }
});

test('a first-time phone: nothing old, and nothing lost when it reconnects before its first alert', async () => {
  const w = world(); w.tasks = [card('OLD', 'done')]; await start(w);
  try {
    w.alerts.tick(true);
    const s = await pairedStream(w);
    assert.ok(await until(() => /^id: /m.test(s.text)));
    const from = /^id: (\d+)$/m.exec(s.text)[1];
    assert.equal(events(s).length, 0);
    s.req.destroy(); await settle();
    w.tasks = [...w.tasks, card('T1', 'done')]; w.alerts.tick(true); // made while the phone is away
    const again = await openStream(w, s.token, `?after=${from}`);
    assert.ok(await until(() => events(again).length === 1));
    assert.match(events(again)[0].body, /T1/);
  } finally { w.server.stop(); }
});

test('a board that could not be read for a moment makes no old card new', () => {
  const w = world(); w.tasks = [card('A', 'done'), card('B', 'done'), card('S', 'blocked'), ask('Q', 'Which one?')];
  const got = []; w.alerts.subscribe((a) => got.push(a));
  w.alerts.tick(true);
  const all = w.tasks; w.tasks = []; w.alerts.tick(true);
  w.tasks = all; w.alerts.tick(true);
  assert.deepEqual(got, []);
});

test('a newer stream of the same phone ends the older one; another phone keeps its own', async () => {
  const w = world(); await start(w);
  try {
    w.alerts.tick(true);
    const one = await pairedStream(w), other = await pairedStream(w);
    const two = await openStream(w, one.token);
    assert.ok(await until(() => one.closed));
    w.tasks = [card('T1', 'done')]; w.alerts.tick(true);
    assert.ok(await until(() => events(two).length === 1 && events(other).length === 1));
    assert.equal(events(one).length, 0);
    w.server.disconnect(w.server.phones()[0].id); // the old stream's late close must not hide the new one
    assert.ok(await until(() => two.closed));
  } finally { w.server.stop(); }
});

test('a card marked done and pulled back to be checked gives no alert until it really is finished, then one', () => {
  const w = world(); w.tasks = [card('T1', 'doing')];
  const got = []; w.alerts.subscribe((a) => got.push(a.body));
  const look = (status) => { w.tasks = [card('T1', status)]; w.alerts.look1(true); };
  look('doing'); look('done'); look('doing'); look('done'); look('doing');
  assert.deepEqual(got, []);
  look('done'); look('done'); look('done');
  assert.deepEqual(got, ['Card T1']);
});
