'use strict';

/** Plans and audits: Michael's plan steps wait for each other, and finished work is checked before it is done. */

const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');

const { guardCards, emptyGuardState } = loadTs('src/shared/cardGuards.ts');
const { readAudit, stepState, MICHAEL_AUTHORITY } = loadTs('src/shared/planAudit.ts');
const card = (id, extra = {}) => ({ id, title: id, status: 'todo', dependsOn: [], priority: 3, createdAt: '2026-12-01T00:00:00Z', ...extra });
/** A board the plan and audit rules have seen before. */
const known = { ...emptyGuardState('h'), audits: true };
const tick = (cards, before = known) => guardCards(cards, before, '2026-12-01T10:00:00.000Z', 'god');
const fixed = (r, id) => ({ ...r.fixes[id] });

test('a plan step handed out before its earlier step is done goes back to To do', () => {
  const plan = { plan: 'p1', planGoal: 'Ship the flyer' };
  const r = tick([card('s1', { ...plan, status: 'doing', assignee: 'ann' }), card('s2', { ...plan, status: 'doing', assignee: 'bob', dependsOn: ['s1'] })]);
  assert.deepEqual(fixed(r, 's2'), { status: 'todo' });
  assert.equal(r.fixes.s1, undefined);
  assert.deepEqual(r.notReady.map((n) => [n.card.id, n.waits]), [['s2', ['s1']]]);
  // Once the earlier step is done the same step is left alone; a card of no plan with dependsOn is never touched.
  const ok = tick([card('s1', { ...plan, status: 'done' }), card('s2', { ...plan, status: 'doing', assignee: 'bob', dependsOn: ['s1'] }), card('x', { status: 'doing', dependsOn: ['y'] }), card('y')]);
  assert.deepEqual(ok.fixes, {});
});

test('a worker card moved to Done without a verdict waits for one', () => {
  const r = tick([card('c', { status: 'done', assignee: 'ann', result: 'made it' })]);
  assert.deepEqual(fixed(r, 'c'), { status: 'doing', audit: { state: 'checking' } });
  assert.equal(r.unchecked.length, 1);
  // Michael's own card, a card without a worker, and the owner's close need none.
  const free = tick([card('m', { status: 'done', assignee: 'god' }), card('n', { status: 'done' }), card('o', { status: 'done', assignee: 'ann', closedBy: 'owner' })]);
  assert.deepEqual(free.fixes, {});
});

test('a passed verdict from someone else lets the card be Done; a worker cannot pass his own work', () => {
  const passed = (by) => card('c', { status: 'done', assignee: 'ann', audit: { state: 'passed', by, reason: 'matches the brief' } });
  assert.deepEqual(tick([passed('god')]).fixes, {});
  assert.deepEqual(tick([passed('bob')]).fixes, {});
  assert.deepEqual(fixed(tick([passed('ann')]), 'c'), { status: 'doing', audit: { state: 'checking' } });
  // A verdict with no checker named is no verdict.
  assert.equal(readAudit({ state: 'passed', reason: 'ok' }), undefined);
});

test('a sent back card returns to the worker once, with the reason; a send back needs a reason', () => {
  const back = card('c', { status: 'doing', assignee: 'ann', audit: { state: 'sent-back', by: 'god', reason: 'the price is wrong' } });
  const r = tick([back]);
  assert.deepEqual(r.sentBack.map((s) => [s.card.id, s.reason]), [['c', 'the price is wrong']]);
  assert.equal(tick([back], r.state).sentBack.length, 0, 'told once');
  // Marked Done while sent back: back to Doing, still sent back, worker told.
  const done = tick([{ ...back, status: 'done' }]);
  assert.deepEqual(fixed(done, 'c'), { status: 'doing' });
  assert.equal(done.sentBack.length, 1);
  assert.equal(readAudit({ state: 'sent-back', by: 'god' }), undefined);
  assert.equal(stepState({ ...back }, [back]), 'sent-back');
});

test('older boards keep working: Done cards stay Done and cards without the new fields are untouched', () => {
  const old = card('d', { status: 'done', assignee: 'ann', result: 'done long ago' });
  const first = tick([old]);
  const seen = { ...known, done: { d: old } };
  assert.deepEqual(tick([old], seen).fixes, {}, 'a card the app saw Done is never judged again');
  assert.equal(first.unchecked.length, 1, 'only a card new to the app is judged');
  assert.deepEqual(tick([card('t', { status: 'doing', assignee: 'ann' }), card('u')]).fixes, {});
  assert.equal(stepState(card('t'), [card('t')]), 'todo');
});

test('Michael is told he can start and stop members, in the format the app reads', () => {
  const text = MICHAEL_AUTHORITY.join('\n');
  assert.match(text, /"to":"control"/);
  assert.match(text, /"action":"start"[\s\S]*start, stop, pause or resume/);
  assert.match(text, /wait up to 5 minutes/);
  assert.match(text, /nobody is running until you start them/);
  assert.match(text, /"state":"sent-back"/);
  const src = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../src/main/hive.ts'), 'utf8');
  assert.equal(src.split('MICHAEL_AUTHORITY').length - 1, 3, 'both prompts carry it');
});

test('a circle of steps, a step that waits for itself, and a missing step never lock a plan', () => {
  const p = (id, dependsOn) => card(id, { plan: 'p', status: 'doing', assignee: 'ann', dependsOn });
  assert.deepEqual(tick([p('a', ['b']), p('b', ['c']), p('c', ['a'])]).fixes, {});
  assert.deepEqual(tick([p('a', ['a']), p('b', ['gone'])]).fixes, {});
  // A step after the circle still waits for it.
  assert.deepEqual(Object.keys(tick([p('a', ['b']), p('b', ['a']), p('z', ['a'])]).fixes), ['z']);
});

test('a second send back with a new reason is told too', () => {
  const back = (reason) => card('c', { status: 'doing', assignee: 'ann', audit: { state: 'sent-back', by: 'god', reason } });
  const first = tick([back('price')]);
  assert.equal(tick([back('price')], first.state).sentBack.length, 0);
  assert.deepEqual(tick([back('date')], first.state).sentBack.map((s) => s.reason), ['date']);
});

// ── The real board guard on a fake office ──
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const electron = require.resolve('electron');
require.cache[electron] = { id: electron, filename: electron, loaded: true, exports: { Notification: class { show() {} static isSupported() { return false; } } } };
const { HiveManager } = loadTs('src/main/hive.ts');
async function fakeOffice(t, tasks) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-plan-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const open = async () => {
    const hive = new HiveManager(() => home);
    await hive.ensureAgent({ id: 'god', name: 'Michael', provider: 'claude', cwd: home, isGod: true });
    await hive.ensureAgent({ id: 'ann', name: 'Ann', provider: 'claude', cwd: home });
    return hive;
  };
  const hive = await open();
  const file = path.join(hive.root(), 'tasks.json');
  const write = (x) => fs.writeFileSync(file, JSON.stringify({ tasks: x }));
  write(tasks);
  const box = (id) => path.join(hive.root(), 'agents', id, 'inbox');
  const inbox = (id) => fs.readdirSync(box(id)).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(box(id), f), 'utf8')));
  return { hive, open, inbox, write, read: () => JSON.parse(fs.readFileSync(file, 'utf8')).tasks };
}

test('an office from before: not one finished card moves, on first open or the next, with or without a guard record', async (t) => {
  const old = Array.from({ length: 40 }, (_, i) => card('old' + i, { status: 'done', assignee: i % 3 ? 'ann' : 'god', result: 'r' + i, dependsOn: i % 5 ? [] : ['old' + (i + 1)] }));
  for (const record of ['none', 'older']) {
    const o = await fakeOffice(t, old);
    // An older save: it lacks the new mark and has not seen the last cards Done.
    if (record === 'older') o.hive.guard = { ...emptyGuardState(o.hive.hiveIdentity()), done: Object.fromEntries(old.slice(0, 30).map((c) => [c.id, c])) };
    o.hive.guardBoard(); o.hive.guardBoard();
    assert.deepEqual(o.read(), old, record + ': first open');
    const again = await o.open();
    again.guardBoard(); again.guardBoard();
    assert.deepEqual(o.read(), old, record + ': next open');
    assert.deepEqual(o.inbox('god').filter((m) => /without a check/.test(m.subject)), []);
    // New work is still checked.
    o.write([...old, card('new', { status: 'done', assignee: 'ann' })]);
    again.guardBoard();
    assert.deepEqual(o.read().filter((c) => c.status !== 'done').map((c) => [c.id, c.status, c.audit.state]), [['new', 'doing', 'checking']]);
  }
});

test('an app write between an agent and the guard hides neither an unchecked Done nor a send back; a stopped worker is named to Michael', async (t) => {
  const o = await fakeOffice(t, [card('a', { status: 'doing', assignee: 'ann' }), card('b', { status: 'doing', assignee: 'ann' }), card('x')]);
  o.hive.guardBoard();
  o.hive.setArchived('ann', true);
  o.write([card('a', { status: 'done', assignee: 'ann' }), card('b', { status: 'doing', assignee: 'ann', audit: { state: 'sent-back', by: 'god', reason: 'wrong price' } }), card('x')]);
  o.hive.patchTask('x', { title: 'renamed by the app' });
  o.hive.guardBoard(); o.hive.guardBoard();
  assert.equal(o.read().find((c) => c.id === 'a').audit?.state, 'checking');
  assert.equal(o.inbox('ann').filter((m) => /wrong price/.test(m.body)).length, 1, 'told once');
  assert.equal(o.inbox('god').filter((m) => m.subject === 'Ann is stopped').length, 1);
});

test('work the owner reopens is checked again: the old verdict goes', async (t) => {
  const o = await fakeOffice(t, [card('a', { status: 'done', assignee: 'ann', audit: { state: 'passed', by: 'god', reason: 'ok' } })]);
  o.hive.guardBoard();
  o.hive.patchTask('a', { status: 'todo' });
  assert.equal(o.read()[0].audit, undefined);
});
