'use strict';
// Opening the app starts nobody; Michael starts on the owner's message, once;
// no worker carries Remote Control (owner, 2026-12-10). The first half runs the
// real store, useHive and owner sends (fixtures/quiet-office.cjs).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const loadTs = require('./load-ts.cjs');
const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const office = (scenario) => new Promise((resolve, reject) => {
  execFile(process.execPath, [path.join(__dirname, 'fixtures/quiet-office.cjs'), scenario], { cwd: root, timeout: 60_000 },
    (e, out, err) => (e ? reject(new Error(`${scenario}: ${err || e.message}`)) : resolve(JSON.parse(out))));
});
const ONCE = ['pty-god'];

test('the owner\'s message starts Michael, and nothing else does', { concurrency: 3 }, async (t) => {
  await Promise.all([
    t.test('opening with a saved Michael and 15 members starts nobody, and says so at once', async () => {
      assert.deepEqual(await office('boot'), { first: 'checking', knownSoon: true, spawns: [], status: 'asleep', restorable: 15 });
    }),
    t.test('the message box can send with nobody on the floor', async () => {
      assert.deepEqual(await office('composer'), { found: true, disabled: false });
    }),
    t.test('one message starts him once and reaches him once', async () => {
      assert.deepEqual(await office('one'), { spawns: ONCE, god: ['ORDER hello'], left: 0, status: 'ready' });
    }),
    t.test('a message sent before the app has looked whether he runs still starts him', async () => {
      assert.deepEqual(await office('early'), { spawns: ONCE, god: ['ORDER early'] });
    }),
    t.test('two quick messages start him once and arrive in order', async () => {
      assert.deepEqual(await office('two'), { spawns: ONCE, god: ['ORDER first', 'ORDER second'] });
      assert.deepEqual(await office('slow'), { spawns: ONCE, god: ['ORDER first', 'ORDER second'] });
    }),
    t.test('waking him twice, as two answers do, starts him once', async () => {
      assert.deepEqual(await office('answer'), { spawns: ONCE, status: 'ready' });
    }),
    t.test('a failed start keeps the message, on disk too, says why, and Start again delivers it', async () => {
      assert.deepEqual(await office('fail'), { spawns: ONCE, status: 'failed', error: 'no engine here', queue: 1, disk: 1, then: ['ORDER keep me'] });
      assert.deepEqual(await office('throws'), { status: 'failed', error: 'main is gone', queue: 1 });
    }),
    t.test('a reload while he runs starts nobody and loses nothing', async () => {
      assert.deepEqual(await office('reload'), { spawns: [], god: ['ORDER still here'], status: 'ready', cards: 1 });
      assert.deepEqual(await office('midstart'), { spawns: [], god: ['sent before the reload'] });
    }),
    t.test('a new office opens with nobody; his first start brings its picked team once, the next does not', async () => {
      assert.deepEqual(await office('fresh'), { atOpen: [], spawns: ['pty-god', 'pty-research', 'pty-god'] });
    }),
    t.test('one who died stays down until the next message', async () => {
      assert.deepEqual(await office('died'), { quiet: 1, spawns: ['pty-god', 'pty-god'], god: ['ORDER one', 'ORDER two'] });
    })
  ]);
});

test('every way the owner writes to Michael wakes him', () => {
  for (const [file, n] of [['components/AskMeTab.tsx', 1], ['components/FoundationCard.tsx', 1], ['components/CommandCenterPanel.tsx', 1], ['shell/MichaelDock.tsx', 2], ['shell/ownerSend.ts', 2]]) {
    assert.equal(read(`src/renderer/src/${file}`).split('wakeMichael()').length - 1, n, file);
  }
});

test('the memory tidy makes no AI run while nobody is up', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { MemoryTidy } = loadTs('src/main/memoryTidy.ts');
  const tidy = new MemoryTidy(() => '/x', () => 'claude', () => ({}), () => true, (id) => id, () => {});
  let runs = 0; let up = false;
  tidy.tidyNow = async () => { runs++; return []; };
  tidy.start(() => up);
  t.mock.timers.tick(24 * 60 * 60_000);
  assert.equal(runs, 0);
  up = true; t.mock.timers.tick(30 * 60_000);
  assert.equal(runs, 1);
  tidy.stop();
});

test('nothing is sent to anyone at open', () => {
  assert.doesNotMatch(read('src/renderer/src/hooks/useRestoreTeam.ts'), /AUTO_RESTORE_DELAY_MS|autoStarted/);
  assert.doesNotMatch(read('src/main/index.ts'), /standupOnOfficeOpen/);
});

test('every worker\'s real settings file, and every hidden check, has Remote Control off', async (t) => {
  const { hiddenSettings } = loadTs('src/main/hiddenClaude.ts');
  assert.equal(JSON.parse(hiddenSettings()).remoteControlAtStartup, false);
  assert.equal(JSON.parse(hiddenSettings()).disableRemoteControl, true);
  const callerOn = JSON.parse(hiddenSettings('{"remoteControlAtStartup":true,"disableRemoteControl":false}'));
  assert.equal(callerOn.remoteControlAtStartup, false, 'caller settings cannot turn it on');
  assert.equal(callerOn.disableRemoteControl, true, 'nor turn its reconnect back on');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-quiet-rc-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const { HiveManager } = loadTs('src/main/hive.ts');
  const hive = new HiveManager(() => home);
  for (const who of [{ id: 'god', name: 'Michael', isGod: true }, { id: 'pam', name: 'Pam' }, { id: 'research', name: 'Pete', isResearch: true }, { id: 'prep', name: 'Prep', isAssistant: true }]) {
    const { args } = await hive.ensureAgent({ provider: 'claude', cwd: home, ...who });
    const s = JSON.parse(fs.readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
    assert.equal(s.remoteControlAtStartup, false, who.id);
    assert.equal(s.disableRemoteControl, true, who.id);
  }
  const main = read('src/main/index.ts');
  assert.doesNotMatch(main, /--remote-control-session-name-prefix/);
  // Every Claude start passes through withNoRemoteControl, right before its terminal opens.
  assert.match(main, /if \(claudeProvider\) \{\s*try \{\s*opts\.args = withNoRemoteControl\([\s\S]{0,600}?const res = ptyManager\.spawn\(opts, owner\);/);
  // Nor is the owner or Michael offered the command that would open one.
  const { COMMAND_GROUPS } = loadTs('src/shared/claudeCommands.ts');
  assert.ok(!COMMAND_GROUPS.some((g) => g.items.some((c) => c.cmd.startsWith('/remote-control'))));
});

test('a --settings of the owner\'s own in a start command gets both keys, in a copy', (t) => {
  const { withNoRemoteControl } = loadTs('src/main/noRemoteControl.ts');
  const keys = { remoteControlAtStartup: false, disableRemoteControl: true };
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'md-quiet-set-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const run = (...args) => withNoRemoteControl(args, cwd, path.join(cwd, 'app', 'pam.json'));
  const given = (out) => out.flatMap((a, i) => (a === '--settings' ? [JSON.parse(fs.readFileSync(out[i + 1], 'utf8'))] : []));
  assert.deepEqual(run('--model', 'x'), ['--settings', JSON.stringify(keys), '--model', 'x']);

  const big = { env: { TOKEN: 'secret-value' }, pad: 'x'.repeat(40_000), remoteControlAtStartup: true };
  const file = path.join(cwd, 'own.json');
  fs.writeFileSync(file, '\uFEFF' + JSON.stringify(big));
  const before = fs.readFileSync(file);
  for (const form of [['--settings', 'own.json'], ['--settings=own.json'], ['--settings', file], ['--settings', JSON.stringify(big)]]) {
    const out = run(...form, '--resume', 'abc');
    assert.deepEqual(given(out), [{ ...big, ...keys }], form[0]);
    assert.deepEqual(out.slice(-2), ['--resume', 'abc']);
    assert.ok(out.join(' ').length < 1000 && !out.join(' ').includes('secret-value'), 'nothing of it on the command line');
  }
  assert.deepEqual(fs.readFileSync(file), before, 'the owner\'s file is not written');

  // Beside the app's own file, which has the keys and stays as it is.
  fs.writeFileSync(path.join(cwd, 'member.json'), JSON.stringify({ hooks: {}, ...keys }));
  const two = run('--settings={"a":1}', '--settings', '{"b":2}', '--settings', path.join(cwd, 'member.json'));
  assert.deepEqual(given(two), [{ a: 1, ...keys }, { b: 2, ...keys }, { hooks: {}, ...keys }]);
  assert.equal(two.at(-1), path.join(cwd, 'member.json'));

  for (const bad of [['--settings', 'gone.json'], ['--settings', '{oops'], ['--settings']]) assert.throws(() => run(...bad), undefined, bad.join(' '));
});

test('the Windows login entry is removed at boot by its own name, and nothing can set one', () => {
  const main = read('src/main/index.ts');
  assert.deepEqual(main.match(/app\.setLoginItemSettings\([^)]*\)/g), ['app.setLoginItemSettings({ openAtLogin: false, name: `electron.app.${APP_NAME}` })']);
  assert.equal(`electron.app.${loadTs('src/shared/appName.ts').APP_NAME}`, "electron.app.Don't Be Michael");
  for (const f of ['src/preload/index.ts', 'src/renderer/src/components/OnboardingWizard.tsx', 'src/main/index.ts']) assert.doesNotMatch(read(f), /setLoginItem\b/, f);
});

test('updates are off: every update action refuses and nothing is fetched', async (t) => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'md-quiet-up-'));
  t.after(() => fs.rmSync(userData, { recursive: true, force: true }));
  const handlers = new Map(); const opened = []; let native = 0;
  const fake = (name, exports) => { const id = require.resolve(name); require.cache[id] = { id, filename: id, loaded: true, exports }; };
  fake('electron', { app: { isPackaged: true, getVersion: () => '0.5.8', getPath: () => userData }, ipcMain: { handle: (c, f) => handlers.set(c, f) }, shell: { openExternal: (u) => opened.push(u) } });
  const touch = () => { native++; return Promise.resolve(null); };
  fake('electron-updater', { autoUpdater: { checkForUpdates: touch, downloadUpdate: touch, quitAndInstall: touch, on: touch } });
  fs.writeFileSync(path.join(userData, 'last-run-version'), '0.5.8\n');
  const timers = []; const real = [globalThis.setTimeout, globalThis.setInterval];
  globalThis.setTimeout = (f, ms, ...a) => { timers.push(ms); return real[0](f, ms, ...a); };
  globalThis.setInterval = (f, ms, ...a) => { timers.push(ms); return real[1](f, ms, ...a); };
  try {
    loadTs('src/main/updater.ts').initAutoUpdater(() => null);
    await new Promise((r) => setImmediate(r));
  } finally { [globalThis.setTimeout, globalThis.setInterval] = real; }
  assert.deepEqual(timers, [], 'no check is scheduled');
  for (const c of ['update:checkNow', 'update:download', 'update:restartAndInstall']) assert.equal((await handlers.get(c)()).ok, false, c);
  const { REPO } = loadTs('src/shared/updateState.ts');
  assert.equal(handlers.get('update:openRelease')(null, `https://github.com/${REPO}/releases/download/v9.9.9/x-setup.exe`).ok, false);
  assert.deepEqual([native, opened], [0, []]);
});
