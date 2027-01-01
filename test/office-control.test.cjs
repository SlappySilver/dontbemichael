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
    hire: async (spec) => {
      calls.push(['hire', spec.member, spec.role, spec.job, spec.card]);
      await new Promise((r) => setTimeout(r, 20));
      if (state.hireFails) return { ok: false, error: state.hireFails };
      const name = spec.member || 'Dana';
      const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-1';
      state.members[id] = { name };
      if (state.startOk) { state.running.add(id); return { ok: true, id, name }; }
      return { ok: false, id, name, error: 'would not start' };
    },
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

// ── hire ─────────────────────────────────────────────────────────────────────
const hireReq = (o = {}) => ({ action: 'hire', member: '', reason: 'we need one', role: 'Bookkeeper', job: 'Keep the books.', ...o });

test('hire: parse keeps a clean request, cleans text, and refuses a missing role, a name with no letters or an odd card', () => {
  const ok = parseOfficeControl({ action: 'hire', member: ' Dana ', role: 'Bookkeeper', job: 'Keep the books.\nClose monthly.', card: 'office/bookkeeper', reason: 'x' });
  assert.deepEqual(ok.req, { action: 'hire', member: 'Dana', reason: 'x', role: 'Bookkeeper', job: 'Keep the books.\nClose monthly.', card: 'office/bookkeeper' });
  assert.equal(parseOfficeControl({ action: 'hire', role: 'Writer' }).req.member, '', 'no name is fine');
  // Path characters, line breaks and control characters never get through in a name or role.
  const dirty = parseOfficeControl({ action: 'hire', member: '..\\..\\evil/\nname\u0000', role: 'a/b\r\nc:d', job: 'j\u0007k' }).req;
  assert.equal(dirty.member, 'evil name');
  assert.equal(dirty.role, 'a b c d');
  assert.equal(dirty.job, 'jk');
  for (const bad of [{ role: '' }, { role: '   ' }, { role: 5 }, {}, { member: '../..', role: 'x' }, { member: '???', role: 'x' }, { role: 'x', card: '../../etc/passwd' }, { role: 'x', card: 'a b/c' }]) {
    assert.equal(parseOfficeControl({ action: 'hire', ...bad }).ok, false, JSON.stringify(bad));
  }
  assert.equal(parseOfficeControl({ action: 'hire', member: 'x'.repeat(200), role: 'y'.repeat(200), job: 'z'.repeat(9000) }).req.member.length, 40);
  assert.equal(parseOfficeControl({ action: 'hire', member: 'x', role: 'y'.repeat(200), job: 'z'.repeat(9000) }).req.job.length, 3000);
});

test('hire: he is created and started, the answer names his id, nothing is stopped or paused, and the log says office-control', async (t) => {
  const { run, calls, state } = office(t);
  const out = await run(hireReq({ member: 'Dana' }), 'michael');
  assert.match(out, /^Control hire Dana: done\. Hired and started Dana, Bookkeeper\. The id is "dana-1": use it as "assignee"/);
  assert.deepEqual(calls.find((c) => c[0] === 'hire'), ['hire', 'Dana', 'Bookkeeper', 'Keep the books.', undefined]);
  assert.ok(state.running.has('dana-1'));
  assert.deepEqual(calls.find((c) => c[0] === 'resume'), ['resume', 'dana-1'], 'no old pause');
  assert.deepEqual(calls.find((c) => c[0] === 'log'), ['log', 'office-control', 'done', 'we need one']);
});

test('hire without a name works, and the reply has no stray space', async (t) => {
  const { run, calls } = office(t);
  const out = await run(hireReq(), 'michael');
  assert.match(out, /^Control hire: done\. Hired and started Dana,/);
  assert.equal(calls.filter((c) => c[0] === 'hire').length, 1);
});

test('hire: a name on the team, running or stopped or closed by the owner, is refused with start <id> instead', async (t) => {
  const { run, calls } = office(t);
  for (const [name, id] of [['Pam', 'pam'], ['jim', 'jim'], ['ERIN', 'erin'], ['pam', 'pam'], ['Michael', 'god']]) {
    assert.match(await run(hireReq({ member: name }), 'michael'), new RegExp(`refused\\. "${name}" is already on the team \\(id "${id}"\\); use start ${id} instead`));
  }
  assert.equal(calls.filter((c) => c[0] === 'hire').length, 0, 'nobody was created');
});

test('hire: the same request filed twice, also at once, hires one member; a new request after he is gone hires again', async (t) => {
  const { run, calls, state } = office(t);
  const [a, b] = await Promise.all([run(hireReq(), 'michael'), run(hireReq(), 'michael')]);
  assert.match(a, /done\. Hired and started Dana/);
  assert.match(b, /refused\. .*(already on the team|already made)/);
  assert.match(await run(hireReq(), 'michael'), /refused\. This hire was already made: Dana \(id "dana-1"\)\. If they are stopped, use start dana-1\./);
  assert.equal(calls.filter((c) => c[0] === 'hire').length, 1);
  // A different job is a different request.
  assert.match(await run(hireReq({ job: 'Something else.' }), 'michael'), /done\. Hired and started/);
  delete state.members['dana-1'];
  assert.equal(calls.filter((c) => c[0] === 'hire').length, 2);
});

test('hire: created but not started says so and that start can be tried again; a hire that fails says nobody was hired', async (t) => {
  const { run, state } = office(t);
  state.startOk = false;
  assert.match(await run(hireReq({ member: 'Fay' }), 'michael'), /failed\. Hired Fay \(id "fay-1"\), but they did not start: would not start\. They are on the team, stopped; send start fay-1 to try again\./);
  state.hireFails = 'the office window is not open';
  const out = await run(hireReq({ member: 'Gus' }), 'michael');
  assert.match(out, /failed\. Nobody was hired: the office window is not open\./);
  state.hireFails = undefined; state.startOk = true;
  assert.match(await run(hireReq({ member: 'Gus' }), 'michael'), /done\. Hired and started Gus/, 'a failed hire can be asked again');
});

test('hire: the window gets the spec and answers with his id; closed, reloaded or silent windows fail with a reason', async () => {
  const EventEmitter = require('node:events');
  const wc = Object.assign(new EventEmitter(), { sent: [], send(ch, p) { this.sent.push([ch, p]); } });
  const s = makeScreenStart(() => wc, 50);
  const p = s.hire({ member: 'Dana', role: 'Bookkeeper', job: 'j' });
  assert.equal(wc.sent[0][0], 'office:hire');
  assert.deepEqual(wc.sent[0][1].spec, { member: 'Dana', role: 'Bookkeeper', job: 'j' });
  s.answered({ requestId: wc.sent[0][1].requestId, ok: true, id: 'dana-1', name: 'Dana' });
  assert.deepEqual(await p, { ok: true, id: 'dana-1', name: 'Dana', error: undefined });
  const q = s.hire({ member: '', role: 'x', job: '' }); wc.emit('destroyed');
  assert.match((await q).error, /closed or reloaded/);
  assert.match((await s.hire({ member: '', role: 'x', job: '' })).error, /did not answer in time/);
  assert.match((await makeScreenStart(() => null).hire({ member: '', role: 'x', job: '' })).error, /not open/);
});

test('hire: Michael\'s outbox file runs once through the real router with cleaned text, and the answer comes back as mail', async (t) => {
  const seen = [];
  const { hive, drop, inbox } = await router(t, async (r) => { seen.push(r); return 'Control hire Dana: done. Hired and started Dana.'; });
  drop('god', 'h1.json', { to: 'control', act: 'inform', subject: 'Control', control: { action: 'hire', member: 'Dana/..', role: 'Book\nkeeper', job: 'Keep books.', reason: 'new' } });
  drop('pam', 'h2.json', { to: 'control', act: 'inform', subject: 'Control', control: { action: 'hire', role: 'Boss' } });
  drop('god', 'h3.json', { to: 'control', act: 'inform', subject: 'Control', control: { action: 'hire', member: 'Zed' } });
  hive.routeOnce(); await settle(); hive.routeOnce(); await settle();
  assert.deepEqual(seen, [{ action: 'hire', member: 'Dana', reason: 'new', role: 'Book keeper', job: 'Keep books.', card: undefined }]);
  const mail = inbox('god').filter((m) => m.from === 'control').map((m) => m.body);
  assert.equal(mail.length, 2);
  assert.ok(mail.some((b) => /^Refused: A hire needs a "role"/.test(b)));
  assert.match(inbox('pam').filter((m) => m.from === 'control')[0].body, /^Refused: only Michael/);
});

// ── hire audit ──────────────────────────────────────────────────────────────
test('hire: no answer in time, but he is on the team: Michael gets his id, and the same request never makes a second one', async (t) => {
  for (const up of [true, false]) {
    const state = { members: { god: { name: 'Michael', isGod: true } }, running: new Set(), hires: 0, log: [] };
    const run = makeOfficeControl({
      agents: () => state.members, godId: () => 'god', running: (id) => state.running.has(id), midTurn: () => false, openCards: () => 0,
      stop() {}, pause() {}, tell() {}, log: (e) => state.log.push(e), start: async () => ({ ok: false, error: 'x' }),
      hire: async () => { state.hires++; state.members['dana-1'] = { name: 'Dana', role: 'Bookkeeper: Keeps the books' }; if (up) state.running.add('dana-1'); return { ok: false, error: 'the office window did not answer in time; ask again' }; }
    });
    const out = await run(hireReq(), 'michael');
    if (up) assert.match(out, /done\. Hired and started Dana, Bookkeeper\. The id is "dana-1"/);
    else assert.match(out, /failed\. Hired Dana \(id "dana-1"\), but they did not start: .*send start dana-1/);
    assert.equal(state.log[0].member, 'Dana', 'the owner\'s log names who was hired');
    assert.equal(state.log[0].reason, 'we need one');
    assert.match(await run(hireReq(), 'michael'), /refused\. This hire was already made: Dana/);
    assert.equal(state.hires, 1);
  }
});

test('start: the window answered too late but he is up, so the answer is done', async () => {
  const running = new Set();
  const run = makeOfficeControl({ agents: () => ({ pam: { name: 'Pam' } }), godId: () => 'god', running: (id) => running.has(id), midTurn: () => false, openCards: () => 0,
    stop() {}, pause() {}, tell() {}, log() {}, hire: async () => ({ ok: false }), start: async (id) => { running.add(id); return { ok: false, error: 'the office window did not answer in time; ask again' }; } });
  assert.match(await run(req('start', 'pam'), 'michael'), /done\. Started Pam/);
});

test('hire: after the owner closed the one first hired, the same request hires again; by his name Michael is told to pick another', async (t) => {
  const { run, calls, state } = office(t);
  await run(hireReq(), 'michael');
  state.members['dana-1'].closedByOwner = true;
  assert.match(await run(hireReq(), 'michael'), /done\. Hired and started/);
  assert.equal(calls.filter((c) => c[0] === 'hire').length, 2);
  assert.match(await run(hireReq({ member: 'Jim' }), 'michael'), /The owner closed that member, so only the owner can bring them back; hire under another name\./);
});

test('hire: invisible characters never make a second Pam, a role fits a job title, and a cut never halves an emoji', () => {
  const p = (o) => parseOfficeControl({ action: 'hire', role: 'x', ...o }).req;
  assert.equal(p({ member: 'P\u200bam\u202e' }).member, 'Pam');
  assert.equal(p({ member: 'A\u0085B\u2028C' }).member, 'A B C');
  assert.equal(p({ member: '%PATH% Lee' }).member, 'PATH Lee', 'cmd.exe would fill in %PATH% even inside quotes');
  assert.equal(p({ role: 'y'.repeat(200) }).role.length, 40);
  assert.equal(p({ member: 'x'.repeat(39) + '\ud83d\ude00' }).member, 'x'.repeat(39));
});

test('a start that put no terminal up leaves nobody counted as running; one whose terminal is up is left alone', () => {
  const src = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../src/main/index.ts'), 'utf8');
  // Both ways a start fails after the member was marked as running go through it.
  assert.match(src, /startFailed\(opts\);\s*return \{ ok: false, error: 'The settings in the start command/);
  assert.match(src, /const res = ptyManager\.spawn\(opts, owner\);\s*if \(!res\.ok\) startFailed\(opts\);/);
  const body = /function startFailed\(opts: AgentSpawnOptions\): void (\{[\s\S]*?\n\})/.exec(src)[1];
  const down = [];
  const startFailed = (live, id) => new Function('ptyManager', 'teardownPty', 'opts', body)({ list: () => live.map((x) => ({ id: x })) }, (x) => down.push(x), { id });
  startFailed(['pty-jim'], 'pty-pam');
  startFailed(['pty-pam'], 'pty-pam');
  assert.deepEqual(down, ['pty-pam']);
});

test('one stop for Michael, the owner and the safety watch: the terminal ends and the window hears it', () => {
  // Value: protects=a member the safety watch stopped leaves the floor; fails_when=a stop ends the terminal without telling the window
  const src = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n');
  const body = /\nfunction stopMember\(id: string\): void (\{[\s\S]*?\n\})\n/.exec(src)[1];
  const did = [];
  const note = (n) => (...a) => { did.push([n, ...a]); return { ok: true }; };
  new Function('ptyForAgent', 'ptyManager', 'teardownPty', 'claudeBlocked', 'control', 'liveWebContents', 'id', body)(
    (id) => `pty-${id}`, { kill: note('kill') }, note('teardown'), { delete: note('unblock') }, { resume: note('resume') }, () => ({ send: note('send') }), 'pam');
  assert.deepEqual(did, [['kill', 'pty-pam'], ['teardown', 'pty-pam'], ['unblock', 'pty-pam'], ['resume', 'pam'], ['send', 'office:stopped', { id: 'pam' }]]);
  assert.match(src, /\n  stop: stopMember,/);
  assert.match(src, /d\.action === 'stop'\) \{\n\s+try \{ stopMember\(d\.state\.agentId\); \}/);
});

test('a member stopped while its engine installs does not start by itself later; a start that fails after one says so', () => {
  // Value: protects=a stop stays a stop; fails_when=the planned start outlives the terminal, or its error is dropped
  const src = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../src/main/index.ts'), 'utf8').replace(/\r\n/g, '\n');
  const down = /\nfunction teardownPty\(id: string\): void (\{[\s\S]*?\n\})\n/.exec(src)[1];
  assert.match(down, /pendingInstallRelaunch\.delete\(id\);/);
  assert.match(src, /noAutoInstall: true \}, pending\.owner\)\n\s+\.then\(\(r\) => \{ if \(!r\.ok\) failed\(r\.error\); \}/);
});
