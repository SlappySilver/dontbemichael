'use strict';

/**
 * Scheduled notes do not pile up while the recipient is away (owner): a
 * schedule leaves at most one waiting note in the inbox. A later run replaces
 * it (so changed text wins); a read note (moved to inbox/.done) does not count;
 * other schedules and other senders' mail are never touched.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { HiveManager } = loadTs('src/main/hive.ts');

async function floor(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-sched-pile-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const hive = new HiveManager(() => home);
  await hive.ensureAgent({ id: 'god-1', name: 'Michael', provider: 'claude', cwd: home, isGod: true });
  await hive.ensureAgent({ id: 'jim-1', name: 'Jim', provider: 'claude', cwd: home });
  return hive;
}
const run = (hive, id, body, to = 'god') => hive.sendScheduled({ to, act: 'inform', subject: id, body }, id);
const bodies = (hive, id = 'god-1') => hive.inbox(id).map((m) => m.body).sort();

test('three runs with Michael asleep leave one waiting note, the newest text', async (t) => {
  const hive = await floor(t);
  run(hive, 'Hourly ops standup', 'run 1');
  run(hive, 'Hourly ops standup', 'run 2');
  run(hive, 'Hourly ops standup', 'changed text');
  assert.deepEqual(bodies(hive), ['changed text']);
});

test('a read note does not count: the next run delivers again', async (t) => {
  const hive = await floor(t);
  run(hive, 'Hourly ops standup', 'run 1');
  const dir = path.join(hive.agentDir('god-1'), 'inbox');
  const f = fs.readdirSync(dir).find((n) => n.endsWith('.json'));
  fs.renameSync(path.join(dir, f), path.join(dir, '.done', f));
  run(hive, 'Hourly ops standup', 'run 2');
  assert.deepEqual(bodies(hive), ['run 2']);
  assert.equal(fs.readdirSync(path.join(dir, '.done')).filter((n) => n.endsWith('.json')).length, 1, 'the read one stays');
});

test('two schedules keep their own note; other mail is untouched', async (t) => {
  const hive = await floor(t);
  hive.send({ to: 'god', act: 'inform', subject: 'Hourly ops standup', body: 'a human typed this' }, 'human');
  hive.send({ to: 'god', act: 'inform', subject: 'Follow up due: card 7', body: 'follow up' }, 'system');
  run(hive, 'Hourly ops standup', 'h1');
  run(hive, 'Daily ops standup', 'd1');
  run(hive, 'Hourly ops standup', 'h2');
  run(hive, 'Daily ops standup', 'd2');
  assert.deepEqual(bodies(hive), ['a human typed this', 'd2', 'follow up', 'h2']);
});

test('a note for another member is kept apart from the same schedule note for Michael', async (t) => {
  const hive = await floor(t);
  run(hive, 'Check mail', 'for michael');
  run(hive, 'Check mail', 'for jim 1', 'jim-1');
  run(hive, 'Check mail', 'for jim 2', 'jim-1');
  assert.deepEqual(bodies(hive), ['for michael']);
  assert.deepEqual(bodies(hive, 'jim-1'), ['for jim 2']);
});

const inboxDir = (hive, id = 'god-1') => path.join(hive.agentDir(id), 'inbox');
const put = (hive, name, m) => fs.writeFileSync(path.join(inboxDir(hive), name), typeof m === 'string' ? m : JSON.stringify(m));
const names = (hive) => fs.readdirSync(inboxDir(hive)).filter((n) => n.endsWith('.json')).sort();

test('mail that only looks like a schedule note, broken files and odd ids are left alone', async (t) => {
  const hive = await floor(t);
  put(hive, 'a-worker.json', { id: 'a-worker', from: 'jim-1', to: 'god', schedule: 'S', subject: 'S', body: 'run' });
  put(hive, 'b-request.json', { id: 'b-request', from: 'scheduler', to: 'god', subject: 'Schedule request', body: 'Jim asks' });
  put(hive, 'c-half.json', '{"from":"scheduler","schedule":"S","bo');
  put(hive, 'd-empty.json', '');
  put(hive, 'e-null.json', 'null');
  put(hive, 'f-other.json', { id: 'f-other', from: 'scheduler', to: 'god', schedule: 'S2', subject: 'S2', body: 'run' });
  const before = names(hive);
  const long = 'x'.repeat(300);
  for (const id of ['S', 'S', '../../jim-1', '../../jim-1', 'a.b/c', 'a.b/c', '', '', long, long]) run(hive, id, 'run');
  const now = names(hive);
  for (const n of before) assert.ok(now.includes(n), `${n} stays`);
  assert.equal(now.length, before.length + 5, 'one note per schedule');
});

test("a worker's outbox file can neither pose as the scheduler nor carry a schedule", async (t) => {
  const hive = await floor(t);
  fs.writeFileSync(path.join(hive.agentDir('jim-1'), 'outbox', 'm.json'), JSON.stringify({ from: 'scheduler', to: 'god', act: 'inform', schedule: 'S', subject: 'S', body: 'run' }));
  hive.routeOnce();
  run(hive, 'S', 'run');
  const got = hive.inbox('god-1');
  assert.deepEqual(got.map((m) => [m.from, m.schedule]).sort(), [['jim-1', undefined], ['scheduler', 'S']]);
});

test('a run that could not be written keeps the older note', async (t) => {
  const hive = await floor(t);
  run(hive, 'S', 'run 1');
  const write = hive.atomicWriteJson;
  hive.atomicWriteJson = function (p, v) { if (p.includes('inbox')) throw new Error('disk full'); return write.call(this, p, v); };
  assert.throws(() => run(hive, 'S', 'run 2'), /disk full/);
  hive.atomicWriteJson = write;
  assert.deepEqual(bodies(hive), ['run 1']);
});

test('the stack an older version left is cleared by the first run with the same text', async (t) => {
  const hive = await floor(t);
  for (let i = 0; i < 5; i++) hive.send({ to: 'god', act: 'inform', subject: 'Standup', body: 'Scheduled run: Standup.' }, 'scheduler');
  hive.send({ to: 'god', act: 'inform', subject: 'Other', body: 'Scheduled run: Other.' }, 'scheduler');
  hive.send({ to: 'god', act: 'inform', subject: 'Standup', body: 'Scheduled run: Standup.' }, 'human');
  run(hive, 'Standup', 'Scheduled run: Standup.');
  assert.deepEqual(hive.inbox('god-1').map((m) => [m.from, m.subject]).sort(), [['human', 'Standup'], ['scheduler', 'Other'], ['scheduler', 'Standup']]);
});

test('runs held for a member who is not reporting, or gone, leave Michael one note', async (t) => {
  const hive = await floor(t);
  hive.memberMail = (id) => (id === 'jim-1' ? 'hold' : null);
  for (const b of ['1', '2', '3']) run(hive, 'For Jim', b, 'jim-1');
  for (const b of ['g1', 'g2']) run(hive, 'For nobody', b, 'gone-1');
  assert.deepEqual(bodies(hive), ['3', 'g2']);
});
