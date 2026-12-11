'use strict';
// Where the five teams' work meets (round dbm1 merge): the real modules together.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const loadTs = require('./load-ts.cjs');
const root = path.resolve(__dirname, '..');
const office = (scenario) => new Promise((resolve, reject) => {
  execFile(process.execPath, [path.join(__dirname, 'fixtures/quiet-office.cjs'), scenario], { cwd: root, timeout: 60_000 },
    (e, out, err) => (e ? reject(new Error(`${scenario}: ${err || e.message}`)) : resolve(JSON.parse(out))));
});

test('a phone message to a sleeping Michael starts him once and reaches him once', async () => {
  const r = await office('phone');
  assert.deepEqual(r.asleep, { status: 'asleep', spawns: 0 });
  assert.deepEqual(r.spawns, ['pty-god']);
  assert.deepEqual(r.god, ['ORDER from the phone']);
  assert.deepEqual(r.said, [{ id: 'p1', ok: true }, { id: 'p1', ok: true }]);
});

test('a member who was not running starts from the restorable list with its card key; opening starts nobody', async () => {
  const r = await office('members');
  assert.equal(r.atOpen, 0);
  assert.deepEqual(r.res, { ok: true });
  assert.equal(r.hive.roleKey, 'makers/webbuilder');
  assert.equal(r.stillRestorable, false);
});

test('every start path that rebuilds a member passes its card key', () => {
  const src = (f) => fs.readFileSync(path.join(root, 'src/renderer/src', f), 'utf8');
  for (const f of ['hooks/useRestoreTeam.ts', 'hooks/useHive.ts', 'components/CommandCenterPanel.tsx', 'components/AddAgentModal.tsx']) assert.match(src(f), /roleKey: (a\.)?sourceCard/, f);
  // A crew is hired onto the restorable list: it starts nothing.
  assert.match(src('components/CrewPicker.tsx'), /addRestorableAgent\(agent\)/);
  assert.doesNotMatch(src('components/CrewPicker.tsx'), /spawnPty|startMember/);
});

test('plan, dependsOn, audit and project survive the board parser, the guard and the phone; checking shows as checking', () => {
  const { parseTasks } = loadTs('src/renderer/src/components/hiveTasks.ts');
  const { guardCards, emptyGuardState } = loadTs('src/shared/cardGuards.ts');
  const { buildSnapshot } = loadTs('src/main/phone/phoneSnapshot.ts');
  const card = { id: 'c2', title: 'Build the page', status: 'doing', assignee: 'kevin', project: 'My website', plan: 'p1', planGoal: 'Launch', dependsOn: ['c1'], audit: { state: 'checking', by: 'kevin' } };
  const [t] = parseTasks({ tasks: [card] });
  assert.deepEqual([t.project, t.plan, t.planGoal, t.dependsOn, t.audit?.state], ['My website', 'p1', 'Launch', ['c1'], 'checking']);
  const dep = { id: 'c1', title: 'Plan', status: 'done', assignee: 'kevin', audit: { state: 'passed', by: 'kate', reason: 'ok' } };
  const g = guardCards([dep, card], emptyGuardState('h'), undefined, 'god');
  const after = g.fixes.c2 ? { ...card, ...g.fixes.c2 } : card;
  assert.equal(after.project, 'My website'); assert.deepEqual(after.dependsOn, ['c1']); assert.equal(after.plan, 'p1');
  const snap = buildSnapshot({ officeName: 'O', live: [], registry: [], tasks: [dep, card, { ...card, id: 'c3', audit: undefined }], dock: [] });
  assert.deepEqual(snap.tasks.map((x) => x.status), ['done', 'checking', 'doing']);
});

test('Michael is told both his authority and the projects, once each', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'md-merge-'));
  const e = require.resolve('electron');
  require.cache[e] = { id: e, filename: e, loaded: true, exports: { app: { getPath: () => d }, Notification: class { show() {} static isSupported() { return false; } } } };
  try {
    const { HiveManager } = loadTs('src/main/hive.ts');
    const h = new HiveManager(() => d);
    const b = { noBusiness: true, typeName: 'Makers', briefing: 'Makers build things.', projects: [{ id: 's', name: 'My website', folder: 'C:/P/my-site', goal: 'Launch' }] };
    const god = { id: 'god', name: 'Michael', isGod: true, cwd: d };
    const p = h.injectedPrompt(god, path.join(h.root(), 'agents', 'god'), h.root(), false, undefined, 'C:/Docs/My website', undefined, undefined, undefined, b);
    const count = (s) => p.split(s).length - 1;
    assert.equal(count('## Your authority, plans and audits'), 1);
    assert.equal(count('## Projects'), 1);
    assert.equal(count('"project": "<project name>"'), 1);
    assert.equal(count('"audit": {"state":"checking"}'), 1);
    assert.match(p, /nobody is running until you start them/);
    assert.match(p, /My website \(folder C:\/P\/my-site\)/);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('Tailscale: a 100.64/10 address counts only on an adapter named Tailscale', () => {
  const { homeAddresses } = loadTs('src/main/phone/phoneServer.ts');
  const v4 = (address) => ({ family: 'IPv4', internal: false, address });
  assert.deepEqual(homeAddresses({ Tailscale: [v4('100.101.102.103')], Ethernet: [v4('192.168.1.9')] }), ['192.168.1.9', '100.101.102.103']);
  assert.deepEqual(homeAddresses({ Mobile: [v4('100.70.1.1')], Ethernet2: [v4('100.64.0.5')] }), [], 'carrier range on another adapter');
  assert.deepEqual(homeAddresses({ Tailscale: [v4('100.128.0.1'), v4('8.8.8.8'), v4('100.63.255.1'), v4('169.254.1.1')] }), [], 'outside the range, or public, even on Tailscale');
  assert.deepEqual(homeAddresses({ 'Tailscale Tunnel': [{ family: 'IPv6', internal: false, address: 'fd7a:115c::1' }] }), []);
});
