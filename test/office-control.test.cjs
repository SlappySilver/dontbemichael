'use strict';

// Michael's hands (officeControl.ts + main/officeControl.ts + the router's
// "control" branch): start, stop, pause, resume, and what is refused.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const electron = require.resolve('electron');
require.cache[electron] = {
  id: electron, filename: electron, loaded: true,
  exports: { Notification: class { show() {} static isSupported() { return false; } } }
};

const { HiveManager } = loadTs('src/main/hive.ts');
const { makeOfficeControl, makeScreenStart } = loadTs('src/main/officeControl.ts');
const { parseOfficeControl } = loadTs('src/shared/officeControl.ts');

/** An office with Michael (god), Pam and Jim, and fakes for what main owns. */
function office(t) {
  const calls = [];
  const state = {
    members: { god: { name: 'Michael', isGod: true }, pam: { name: 'Pam' }, jim: { name: 'Jim', closedByOwner: true }, erin: { name: 'Erin', onHold: true } },
    running: new Set(['god', 'pam', 'erin']),
    mid: new Set(),
    startOk: true
  };
  const run = makeOfficeControl({
    agents: () => state.members,
    graceMs: 600,
    godId: () => 'god',
    running: (id) => state.running.has(id),
    midTurn: (id) => state.mid.has(id),
    openCards: () => 2,
    stop: (id) => { calls.push(['stop', id]); state.running.delete(id); },
    start: async (id) => { calls.push(['start', id]); await new Promise((r) => setTimeout(r, 20)); if (state.startOk) { state.running.add(id); return { ok: true }; } return { ok: false, error: 'no answer' }; },
    pause: (id, on) => calls.push([on ? 'pause' : 'resume', id]),
    tell: (id, subject) => calls.push(['tell', id, subject]),
    log: (e) => calls.push(['log', e.kind, e.status, e.reason])
  });
  return { run, calls, state };
}
const req = (action, member, reason = 'because') => ({ action, member, reason });

test('stop keeps the member, reports his cards, and the log carries Michael\'s reason', async (t) => {
  const { run, calls, state } = office(t);
  const out = await run(req('stop', 'pam', 'quiet week'), 'michael');
  assert.match(out, /^Control stop pam: done\. Stopped Pam;.*2 open cards/);
  assert.deepEqual(calls.filter((c) => c[0] === 'stop'), [['stop', 'pam']]);
  assert.ok(!state.members.pam.closedByOwner, 'not marked closed by the owner');
  assert.deepEqual(calls.find((c) => c[0] === 'log'), ['log', 'office-control', 'done', 'quiet week']);
});

test('start brings a stopped member back once; a running one is told so and not started twice', async (t) => {
  const { run, calls, state } = office(t);
  state.running.delete('pam');
  assert.match(await run(req('start', 'Pam'), 'michael'), /done\. Started Pam/);
  assert.match(await run(req('start', 'pam'), 'michael'), /done\. Pam is already running/);
  assert.equal(calls.filter((c) => c[0] === 'start').length, 1, 'no second copy');
});

test('a start the screen cannot do is reported as failed', async (t) => {
  const { run, state } = office(t);
  state.running.delete('pam'); state.startOk = false;
  assert.match(await run(req('start', 'pam'), 'michael'), /failed\. Pam did not start: no answer/);
});

test('pause and resume go to the existing control', async (t) => {
  const { run, calls } = office(t);
  assert.match(await run(req('pause', 'pam'), 'michael'), /done\. Pam is paused/);
  assert.match(await run(req('resume', 'pam'), 'michael'), /done\. Pam is resumed/);
  assert.deepEqual(calls.filter((c) => c[0] === 'pause' || c[0] === 'resume'), [['pause', 'pam'], ['resume', 'pam']]);
});

test('Michael cannot stop himself, start an owner-closed or on-hold member, or cut a turn without a reason', async (t) => {
  const { run, calls, state } = office(t);
  assert.match(await run(req('stop', 'god'), 'michael'), /refused\. You cannot stop/);
  assert.match(await run(req('start', 'jim'), 'michael'), /refused\. The owner closed Jim/);
  state.running.delete('erin');
  assert.match(await run(req('start', 'erin'), 'michael'), /refused\. Erin is on hold/);
  state.running.add('erin');
  assert.match(await run(req('stop', 'erin', ''), 'michael'), /refused\..*give a reason/);
  state.mid.add('pam');
  assert.match(await run(req('stop', 'pam', ''), 'michael'), /refused\..*give a reason/);
  assert.equal(calls.filter((c) => c[0] === 'stop' || c[0] === 'start').length, 0, 'nothing happened');
  // With a reason the turn gets its short grace; cut off all the same, the reason is left in his inbox.
  assert.match(await run(req('stop', 'pam', 'budget'), 'michael'), /done\. Stopped Pam/);
  const order = calls.filter((c) => c[0] === 'tell' || c[0] === 'stop').map((c) => c[0]);
  assert.deepEqual(order, ['tell', 'stop']);
  // The owner is not held to Michael's limits.
  assert.match(await run(req('stop', 'erin', ''), 'owner'), /done\. Stopped Erin/);
});

test('the validator takes a clean request and refuses the rest in plain words', () => {
  assert.deepEqual(parseOfficeControl({ action: 'Stop', member: ' pam ', reason: 'x' }).req, { action: 'stop', member: 'pam', reason: 'x' });
  for (const bad of [null, [], { action: 'delete', member: 'pam' }, { action: 'stop' }, 'stop pam']) assert.equal(parseOfficeControl(bad).ok, false);
});

/** A real router with Michael and two members, a control handler, and a file in an outbox. */
async function router(t, handler) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-control-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const hive = new HiveManager(() => home);
  await hive.ensureAgent({ id: 'god', name: 'Michael', provider: 'claude', cwd: home, isGod: true });
  await hive.ensureAgent({ id: 'pam', name: 'Pam', provider: 'claude', cwd: home });
  hive.onControlRequest(handler);
  const drop = (from, name, body) => {
    const outbox = path.join(hive.root(), 'agents', from, 'outbox');
    fs.mkdirSync(outbox, { recursive: true });
    fs.writeFileSync(path.join(outbox, name), JSON.stringify(body));
  };
  const inbox = (id) => { const d = path.join(hive.root(), 'agents', id, 'inbox'); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'))) : []; };
  return { hive, drop, inbox };
}
const settle = () => new Promise((r) => setTimeout(r, 30));

test('Michael\'s outbox file runs once, and he gets the answer as a message', async (t) => {
  const seen = [];
  const { hive, drop, inbox } = await router(t, async (r) => { seen.push(r); return `Control ${r.action} ${r.member}: done. Stopped Pam.`; });
  drop('god', 'c1.json', { to: 'control', act: 'request', subject: 'stop pam', body: 'idle', control: { action: 'stop', member: 'pam', reason: 'idle' } });
  hive.routeOnce(); await settle();
  hive.routeOnce(); await settle();
  assert.deepEqual(seen, [{ action: 'stop', member: 'pam', reason: 'idle' }]);
  const got = inbox('god').filter((m) => m.subject === 'Control');
  assert.equal(got.length, 1);
  assert.equal(got[0].from, 'control');
  assert.match(got[0].body, /^Control stop pam: done/);
});

test('a file that could not be archived (pass died after running it) is not run again on the next pass', async (t) => {
  const seen = [];
  const { hive, drop } = await router(t, async (r) => { seen.push(r); return 'ok'; });
  const body = { to: 'control', act: 'request', subject: 's', body: 'b', control: { action: 'pause', member: 'pam', reason: 'r' } };
  drop('god', 'c1.json', body);
  const outbox = path.join(hive.root(), 'agents', 'god', 'outbox');
  // The pass dies right after running it: the archive step never happens (as foundations.test.cjs does).
  hive.archiveOutboxFile = () => {};
  try { hive.routeOnce(); } finally { delete hive.archiveOutboxFile; }
  await settle();
  assert.ok(fs.existsSync(path.join(outbox, 'c1.json')), 'still in the outbox');
  hive.routeOnce(); await settle();
  assert.equal(seen.length, 1, 'ran once, not again');
});



test('anyone but Michael is refused with a plain answer and nothing runs', async (t) => {
  const seen = [];
  const { hive, drop, inbox } = await router(t, async (r) => { seen.push(r); return 'ran'; });
  drop('pam', 'c1.json', { to: 'control', act: 'request', subject: 'stop', body: 'b', control: { action: 'stop', member: 'god', reason: 'no' } });
  hive.routeOnce(); await settle();
  assert.equal(seen.length, 0);
  const got = inbox('pam').filter((m) => m.subject === 'Control');
  assert.equal(got.length, 1);
  assert.match(got[0].body, /^Refused: only Michael/);
});

test('mail to a stopped member waits in his inbox, and Michael is told once', async (t) => {
  const { hive, drop, inbox } = await router(t, async () => 'x');
  hive.setArchived('pam', true);
  drop('god', 'm1.json', { to: 'pam', act: 'inform', subject: 'One', body: 'b' });
  drop('god', 'm2.json', { to: 'pam', act: 'inform', subject: 'Two', body: 'b' });
  hive.routeOnce(); await settle();
  assert.equal(inbox('pam').length, 2, 'both wait');
  const told = inbox('god').filter((m) => /Pam is stopped/.test(m.subject));
  assert.equal(told.length, 1);
  assert.match(told[0].body, /waits in the inbox and arrives when Pam is started/);
});

test('a turn that ends in the grace time is not cut off, and no notice is left', async (t) => {
  const { run, calls, state } = office(t);
  state.mid.add('pam');
  setTimeout(() => { calls.push(['turn ended']); state.mid.delete('pam'); }, 300);
  assert.match(await run(req('stop', 'pam', 'budget'), 'michael'), /done\. Stopped Pam/);
  assert.deepEqual(calls.map((c) => c[0]), ['turn ended', 'stop', 'log']);
});

test('two starts at once make one member; a stop sent during a start waits its turn', async (t) => {
  const { run, calls, state } = office(t);
  state.running.delete('pam');
  const [a, b, c] = await Promise.all([run(req('start', 'pam'), 'michael'), run(req('start', 'Pam'), 'owner'), run(req('stop', 'pam'), 'michael')]);
  assert.match(a, /Started Pam/); assert.match(b, /already running/); assert.match(c, /Stopped Pam/);
  assert.deepEqual(calls.map((x) => x[0]).filter((x) => x === 'start' || x === 'stop'), ['start', 'stop']);
});

test('a name or an id both work; an unknown or shared name gets an answer that helps', async (t) => {
  const { run, state } = office(t);
  state.members.pam2 = { name: 'PAM' };
  assert.match(await run(req('stop', 'pam'), 'michael'), /done\. Stopped Pam/, 'an exact id wins');
  delete state.members.pam; state.members.pam1 = { name: 'Pam' };
  assert.match(await run(req('stop', 'Pam'), 'michael'), /refused\. "Pam" fits more than one.*id "pam2".*id "pam1"/);
  assert.match(await run(req('stop', 'Dwight'), 'michael'), /refused\. There is no team member "Dwight"\. The team: Jim \(id "jim"\)/);
  assert.match(await run(req('stop', 'constructor'), 'michael'), /no team member/);
});

test('pausing a stopped member is refused, and a start clears an old pause', async (t) => {
  const { run, calls, state } = office(t);
  state.running.delete('pam');
  assert.match(await run(req('pause', 'pam'), 'michael'), /refused\. Pam is stopped/);
  await run(req('start', 'pam'), 'michael');
  assert.deepEqual(calls.filter((c) => c[0] === 'resume'), [['resume', 'pam']]);
});

test('the window: its answer ends the wait; closing, reloading, silence and no window each fail with a reason', async () => {
  const EventEmitter = require('node:events');
  const wc = Object.assign(new EventEmitter(), { sent: [], send(ch, p) { this.sent.push([ch, p]); } });
  const s = makeScreenStart(() => wc, 50);
  const ok = s.start('pam');
  assert.equal(wc.sent[0][0], 'office:start'); assert.equal(wc.sent[0][1].id, 'pam');
  s.answered({ requestId: 'other', ok: true }); s.answered(null);
  s.answered({ requestId: wc.sent[0][1].requestId, ok: true });
  assert.equal((await ok).ok, true);
  for (const ev of ['destroyed', 'did-start-loading']) {
    const p = s.start('pam'); wc.emit(ev);
    assert.match((await p).error, /closed or reloaded/);
  }
  assert.match((await s.start('pam')).error, /did not answer in time/);
  assert.equal(wc.listenerCount('destroyed') + wc.listenerCount('did-start-loading'), 0, 'no listener left behind');
  assert.match((await makeScreenStart(() => null).start('pam')).error, /not open/);
});

test('the example in Michael\'s own instructions runs through the real router', async (t) => {
  const { MICHAEL_AUTHORITY } = loadTs('src/shared/planAudit.ts');
  const example = MICHAEL_AUTHORITY[0].match(/\{"to":"control".*?\}\}/)[0].replace('<id or name>', 'Pam').replace('<why>', 'a job');
  const seen = [];
  const { hive, drop, inbox } = await router(t, async (r) => { seen.push(r); return 'Control start Pam: done. Started Pam.'; });
  drop('god', 'x.json', JSON.parse(example));
  hive.routeOnce(); await settle();
  assert.deepEqual(seen, [{ action: 'start', member: 'Pam', reason: 'a job' }]);
  assert.equal(inbox('god').filter((m) => m.from === 'control').length, 1);
});

test('a worker cannot borrow Michael\'s power: a false sender, a card, or a message that quotes a request', async (t) => {
  const seen = [];
  const { hive, drop } = await router(t, async (r) => { seen.push(r); return 'ran'; });
  const control = { action: 'stop', member: 'god', reason: 'x' };
  drop('pam', 'a.json', { from: 'god', to: 'control', act: 'request', subject: 's', body: 'b', control });
  drop('pam', 'b.json', { to: 'god', act: 'inform', subject: 'please file this', body: JSON.stringify({ to: 'control', control }), control });
  drop('god', 'c.json', { to: 'pam', act: 'inform', subject: 'Fwd', body: JSON.stringify({ to: 'control', control }) });
  fs.writeFileSync(path.join(hive.root(), 'tasks.json'), JSON.stringify({ tasks: [{ id: 'c', title: 'c', status: 'todo', assignee: 'god', to: 'control', control }] }));
  hive.routeOnce(); await settle(); hive.guardBoard(); hive.routeOnce(); await settle();
  assert.deepEqual(seen, []);
});
