'use strict';
// The owner's whole story through the merged app (fixtures/office-story.cjs): open, ask from the
// phone, plan, start, check, stop, close, open again. Workers are fakes; no AI and no Electron run.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const loadTs = require('./load-ts.cjs');
const root = path.resolve(__dirname, '..');
const run = (home) => new Promise((resolve, reject) => {
  execFile(process.execPath, [path.join(__dirname, 'fixtures/quiet-office.cjs'), 'story', home], { cwd: root, timeout: 60_000 },
    (e, out, err) => (e ? reject(new Error(err || e.message)) : resolve(JSON.parse(out))));
});

test('the owner\'s story: quiet open, a website asked for on the phone, a plan, two members, checks, stop, close and open again', async (t) => {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'md-story-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const r = await run(home);
  assert.deepEqual(r.open, { spawns: 0, moved: false, done: 40, status: 'asleep', waiting: 15 }, 'a: opening starts nobody and moves no card');
  assert.deepEqual(r.ask, { runningBefore: false, said: [true, true], spawns: ['pty-god'], orders: 1, shown: 1 }, 'b: Michael wakes once, one delivery for a message sent twice');
  assert.deepEqual(r.hired, { spawns: 1, stopped: true }, 'c: a hired crew member is on the team list, stopped; only Michael has started');
  assert.match(r.started[0], /^Control start Andy: done\. Started Andy/);
  assert.match(r.started[1], /^Control start Member 3: done\. Started Member 3/);
  assert.match(r.started[2], /already running/);
  assert.deepEqual(r.spawned.all, ['pty-god', 'pty-crew1', 'pty-m3']);
  assert.deepEqual(r.spawned.crew1, [{ cwd: r.spawned.site, command: 'claude --model sonnet', id: 'crew1', roleKey: 'makers/webbuilder' }]);
  assert.deepEqual(r.spawned.m3, [{ cwd: '/x', command: 'claude --model opus', id: 'm3', roleKey: null }]);
  assert.deepEqual(r.early, { s2: 'todo', told: 1, phone: ['doing', 'todo'] }, 'd: a step that waits goes back');
  assert.deepEqual(r.phoneSteps, ['checking', 'checking', 'doing', 'done', 'doing'], 'e: no verdict, own verdict, sent back, passed, next step');
  assert.equal(r.sentBack, 1, 'told once');
  for (const s of r.stopped) assert.match(s, /: done\. Stopped/);
  assert.deepEqual(r.afterStop, { running: ['pty-god'], restorable: [true, true], floor: ['god'] });
  for (const s of r.restarted) assert.match(s, /: done\. Started/);
  assert.deepEqual(r.afterStart, { same: [true, true], running: ['pty-crew1', 'pty-god', 'pty-m3'] }, 'f: the same id, folder, command and key again');

  const hi = r.hiring;
  assert.deepEqual(hi.stoppedAll, ['pty-god']);
  assert.equal(hi.answers.length, 5, 'one answer for each of five requests in one pass');
  for (const a of hi.answers) assert.match(a, /^Control (start Member [124]|hire|hire PATH & calc): done\. (Started|Hired and started) /);
  assert.equal(new Set(hi.spawned).size, 5); assert.equal(hi.spawned.length, 5); assert.equal(hi.running, 6);
  assert.deepEqual(hi.fresh.map((a) => a.name), [hi.fresh[0].name, 'PATH & calc']);
  for (const a of hi.fresh) assert.deepEqual([a.inBiz, a.dir, a.archived], [true, true, false], 'his own folder right under the business folder');
  assert.equal(hi.fresh[0].role, 'Writer: Writes posts.');
  assert.ok(hi.fresh[1].role.length <= 242, 'a long job does not go into the role line');
  assert.deepEqual(hi.command, [hi.usual, hi.usual], 'nothing from the request is on the command');
  assert.equal(hi.goal, 3000);
  assert.deepEqual(hi.log.map((e) => [e[0], e[2], e[3]]).sort(), [[hi.fresh[0].name, 'the books', 'done'], ['PATH & calc', 'the books', 'done']].sort());

  const g = await run(home);
  assert.deepEqual(g.open, { spawns: 0, moved: false, done: 41, status: 'asleep', waiting: 16 }, 'g: opened again, nobody runs');
  assert.deepEqual(g.phone, { phones: 1, status: 200, michael: false, steps: ['done', 'doing', 'todo'] }, 'the paired phone still gets in');
  assert.deepEqual(g.cards, [['s1', 'done', 'My website', 'Launch it', 'passed'], ['s2', 'doing', 'My website', 'Launch it', null], ['s3', 'todo', 'My website', 'Launch it', null]]);
  assert.deepEqual([g.projects, g.crewFolders], [['My website'], 1]);
  assert.deepEqual(g.restored, { spawns: 16, distinct: 16, god: false, floor: 16, left: 0, crewKey: 'makers/webbuilder' }, 'Restore all starts each member once and leaves Michael asleep');
});

test('a hired member is put on the hive\'s team list, and main passes every field on', () => {
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  assert.match(read('src/renderer/src/hooks/useHive.ts'), /addRestorableAgent\(agent\);[\s\S]{0,200}hiveAddStopped\(\{ id, name, cwd, provider: agent\.provider, role: roleForHiveSpawn\(agent\), roleKey: job\?\.sourceCard \}\)/);
  assert.match(read('src/main/index.ts'), /hive\.addStopped\(\{ id, name, cwd, role: s\('role'\), roleKey: s\('roleKey'\), provider/);
});

test('Windows: the hook refuses a member\'s shell write to Michael\'s outbox or the board in Bash and PowerShell; Michael\'s own passes', { skip: process.platform === 'win32' ? false : 'Windows only' }, async (t) => {
  const e = require.resolve('electron');
  require.cache[e] = { id: e, filename: e, loaded: true, exports: { Notification: class { show() {} static isSupported() { return false; } } } };
  const { HiveManager } = loadTs('src/main/hive.ts');
  const { HookServer } = loadTs('src/main/hooks.ts');
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'md-wall-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const hive = new HiveManager(() => home);
  await hive.ensureAgent({ id: 'god', name: 'Michael', provider: 'claude', cwd: home, isGod: true });
  await hive.ensureAgent({ id: 'pam', name: 'Pam', provider: 'claude', cwd: path.join(home, 'pam') });
  const server = new HookServer(hive, () => null, () => ({ harnessHome: home }));
  const refused = (id, tool, command) => server.handle({ agent_id: id, hook_event_name: 'PreToolUse', tool_name: tool, tool_input: { command }, cwd: path.join(hive.root(), 'agents', 'pam') })?.hookSpecificOutput?.permissionDecision === 'deny';
  for (const tool of ['Bash', 'PowerShell']) {
    assert.ok(refused('pam', tool, 'echo x > ../god/outbox/a.json'), tool);
    assert.ok(refused('pam', tool, 'echo x > "$HIVE_ROOT/tasks.json"'), tool);
    assert.ok(!refused('pam', tool, 'mv inbox/m1.json inbox/.done/m1.json'), tool);
    assert.ok(!refused('pam', tool, 'echo "{}" > "$AGENT_DIR/outbox/a.json"'), tool);
    assert.ok(!refused('god', tool, 'echo x > ../god/outbox/a.json'), tool);
  }
});
