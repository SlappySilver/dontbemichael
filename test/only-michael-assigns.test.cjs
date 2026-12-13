'use strict';

/**
 * Only Michael assigns work (owner, 2026-09-27: "never break this promise").
 * src/shared/handoffRule.ts decides; hive.ts routeMessage applies it.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const R = loadTs('src/shared/handoffRule.ts');
const agents = {
  god: { name: 'Michael', isGod: true },
  pam: { name: 'Pam' },
  erin: { name: 'Erin' },
  prep: { name: 'Prep', isAssistant: true }
};
const peer = (act, from = 'pam', to = 'erin') => R.isPeerMessage({ from, to, act }, agents, 'god', to);

test('a message from a teammate to a teammate is a peer message, whatever its kind', () => {
  for (const act of ['request', 'propose', 'query', 'inform', 'done', 'agree', 'refuse']) assert.equal(peer(act), true, act);
  assert.equal(R.isPeerMessage({ from: 'pam', to: 'broadcast', act: 'inform' }, agents, 'god', 'broadcast'), true);
});

test('Michael, the app and messages to Michael are untouched', () => {
  assert.equal(peer('request', 'god', 'erin'), false);
  assert.equal(peer('query', 'god', 'erin'), false);
  assert.equal(peer('request', 'scheduler', 'erin'), false);
  assert.equal(peer('request', 'system', 'erin'), false);
  assert.equal(R.isPeerMessage({ from: 'pam', to: 'michael', act: 'request' }, agents, 'god', 'god'), false);
  assert.equal(peer('request', 'pam', 'pam'), false);
});

test('the refusal tells the sender to ask Michael, with no dashes', () => {
  const t = R.peerRefusal('Michael');
  assert.match(t, /do not message each other\. Ask Michael/);
  assert.doesNotMatch(t, /[–—]| - /);
});

test('a dropped runaway message is reported to Michael, with no dashes', () => {
  const n = R.hopDropNotice({ from: 'pam', to: 'erin', subject: 'Loop', hops: 13 }, agents);
  assert.match(n.body, /Pam to Erin passed between agents 13 times/);
  assert.doesNotMatch(n.subject + n.body, /[–—]| - /);
});

test('the router refuses member to member and tells Michael about hop drops', () => {
  const hive = fs.readFileSync(path.resolve(__dirname, '..', 'src/main/hive.ts'), 'utf8');
  assert.match(hive, /if \(this\.isRefusedPeer\(msg, reg, godId\)\) \{[\s\S]{0,600}peerRefusal\([\s\S]{0,200}return;/);
  assert.match(hive, /private isRefusedPeer\([\s\S]{0,400}isPeerMessage\(msg, reg\.agents, godId, this\.recipientId\(msg\.to, reg, godId\)\)/);
  assert.doesNotMatch(hive, /rerouteToMichael|isPeerAssignment/);
  assert.match(hive, /hopDropNotice\(msg, r\.agents\)/);
});

const os = require('node:os');

async function floor(t) {
  const { HiveManager } = loadTs('src/main/hive.ts');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-fl-route-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const hive = new HiveManager(() => home);
  await hive.ensureAgent({ id: 'god-1', name: 'Michael', provider: 'claude', cwd: home, isGod: true });
  await hive.ensureAgent({ id: 'jim-1', name: 'Jim', provider: 'claude', cwd: home });
  await hive.ensureAgent({ id: 'pam-1', name: 'Pam', provider: 'claude', cwd: home });
  return hive;
}

test('a member to member message, of any kind or to everyone, is refused and the sender is told to ask Michael', async (t) => {
  const hive = await floor(t);
  for (const act of ['request', 'propose', 'query', 'inform']) hive.send({ to: 'pam-1', act, subject: 'S-' + act, body: 'x' }, 'jim-1');
  hive.send({ to: 'broadcast', act: 'inform', subject: 'S-all', body: 'x' }, 'jim-1');
  assert.equal(hive.inbox('pam-1').length, 0, 'nothing reaches the teammate');
  assert.equal(hive.inbox('god-1').length, 0, 'nothing is forwarded to Michael either');
  const told = hive.inbox('jim-1');
  assert.equal(told.length, 5);
  for (const m of told) { assert.match(m.subject, /^Not sent: S-/); assert.match(m.body, /Ask Michael/); }
  assert.equal(hive.logTail(500).filter((e) => e.kind === 'refuse' && e.reason === 'member-to-member').length, 5);
});

test('Michael to a member and a member to Michael still deliver', async (t) => {
  const hive = await floor(t);
  hive.send({ to: 'jim-1', act: 'request', subject: 'job', body: 'go' }, 'god-1');
  hive.send({ to: 'michael', act: 'query', subject: 'which?', body: 'x' }, 'jim-1');
  assert.equal(hive.inbox('jim-1').length, 1);
  assert.equal(hive.inbox('jim-1')[0].subject, 'job');
  assert.equal(hive.inbox('god-1').length, 1);
  assert.equal(hive.inbox('god-1')[0].subject, 'which?');
});

test('probes with a renamed Michael: names in any case, a thread he started, a stranger, the owner and Research', async (t) => {
  // Value: protects=the refusal reads names the way the router does; fails_when=a case variant or a reply slips past, or Michael under his own name is refused; why_new=dbm4 audit probes; seam=real router, no engine; no_claim=what a live member does with the refusal
  const { HiveManager } = loadTs('src/main/hive.ts');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-fl-probe-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const hive = new HiveManager(() => home);
  await hive.ensureAgent({ id: 'god-1', name: 'Mo', provider: 'claude', cwd: home, isGod: true });
  await hive.ensureAgent({ id: 'jim-1', name: 'Jim', provider: 'claude', cwd: home });
  await hive.ensureAgent({ id: 'pam-1', name: 'Pam', provider: 'claude', cwd: home });
  await hive.ensureAgent({ id: 'research', name: 'Pete', provider: 'claude', cwd: home });
  const job = hive.send({ to: 'jim-1', act: 'request', subject: 'job', body: 'with Pam' }, 'god-1');
  assert.equal(hive.inbox('jim-1').length, 1, 'Michael to a member delivers');
  for (const to of ['PAM-1', 'Pam-1', 'pam-1']) hive.send({ to, act: 'query', subject: 'case ' + to, body: 'x' }, 'jim-1');
  hive.send({ to: 'pam-1', act: 'inform', subject: 'thread', body: 'x', in_reply_to: job.id }, 'jim-1');
  assert.equal(hive.inbox('pam-1').length, 0, 'no spelling and no thread of Michael\'s reaches a teammate');
  const told = hive.inbox('jim-1').filter((m) => /^Not sent: /.test(m.subject));
  assert.equal(told.length, 4);
  for (const m of told) assert.match(m.body, /do not message each other\. Ask Mo to pass it on/);
  for (const to of ['Mo', 'mo', 'MO', 'michael', 'god', 'human']) hive.send({ to, act: 'query', subject: 'to ' + to, body: 'x' }, 'jim-1');
  assert.equal(hive.inbox('god-1').filter((m) => /^to /.test(m.subject)).length, 6, 'every name of Michael, and the owner through him, delivers');
  hive.send({ to: 'nobody', act: 'query', subject: 'stranger', body: 'x' }, 'jim-1');
  hive.send({ to: 'research', act: 'query', subject: 'web', body: 'what is the weather' }, 'jim-1');
  const refused = hive.logTail(500).filter((e) => e.kind === 'refuse' && e.reason === 'member-to-member').map((e) => e.to);
  assert.deepEqual(refused.map((x) => x.toLowerCase()), ['pam-1', 'pam-1', 'pam-1', 'pam-1'], 'a stranger and Research are not refused as teammates');
});
