'use strict';
// Automatic failure reports: the points that used to fail silently now report,
// and still behave as before (docs/designs/auto-report-failures.md, T3).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');
const { breakerArm } = loadTs('src/shared/failureReport.ts');
const { HiveManager } = loadTs('src/main/hive.ts');
const { PtyManager } = loadTs('src/main/pty.ts');
const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('a breaker loop is reported; the owner\'s own caps are not', () => {
  assert.equal(breakerArm('looping: 8× identical tool call (Bash)'), 'repeat');
  assert.equal(breakerArm('error storm: 12 consecutive api errors/retries'), 'error-storm');
  assert.equal(breakerArm('token velocity 90000/min > 50000/min'), 'velocity');
  assert.equal(breakerArm('no-progress: generating tokens without coordinating (stale log/files)'), 'no-progress');
  for (const cap of ['token limit: 1,000 work tokens over the agent cap of 900 (x)', 'cost cap: floor total over $5 (top spender $2.00)', 'token cap: floor total over 100 tokens (top spender 50)']) {
    assert.equal(breakerArm(cap), null, cap);
  }
  // The breaker's own words, so a reworded reason fails here, not silently.
  const breaker = read('src/main/breaker.ts');
  for (const w of ['`looping: ', '`error storm: ', '`token velocity ', "'no-progress: "]) assert.ok(breaker.includes(w), w);
});

test('the router keeps ticking after a throw and reports it', async (t) => {
  // Value: protects=a throwing router tick never stops routing and is no longer silent (eng E-R5); fails_when=the catch rethrows or drops the report; why_new=hive.ts:3644 swallowed it; seam=none; no_claim=a real routing bug
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-router-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const hive = new HiveManager(() => home);
  let ticks = 0;
  const seen = [];
  hive.routeOnce = () => { ticks++; throw new Error('boom'); };
  hive.failureObserver = (kind, e) => seen.push([kind, e.message]);
  t.mock.timers.enable({ apis: ['setInterval'] });
  hive.startRouter(5);
  for (let i = 0; i < 3; i++) t.mock.timers.tick(5);
  clearInterval(hive.routerTimer);
  assert.equal(ticks, 3, 'the router kept ticking after each throw');
  assert.deepEqual(seen, [['router-throw', 'boom'], ['router-throw', 'boom'], ['router-throw', 'boom']]);
});

test('a reporter that throws never stops the router', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-router-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const hive = new HiveManager(() => home);
  let ticks = 0;
  hive.routeOnce = () => { ticks++; throw new Error('boom'); };
  hive.failureObserver = () => { throw new Error('reporter broke'); };
  t.mock.timers.enable({ apis: ['setInterval'] });
  hive.startRouter(5);
  t.mock.timers.tick(5);
  t.mock.timers.tick(5);
  clearInterval(hive.routerTimer);
  assert.equal(ticks, 2);
});

test('a hook handler that throws, a bridge that fails and the lossy cmd fallback all report', () => {
  const hooks = read('src/main/hooks.ts');
  assert.match(hooks, /try \{ res = this\.handle\(payload\); \} catch \(e\) \{\n\s+try \{ this\.hive\.failureObserver\?\.\('hook-server', e\); \}/);
  const hive = read('src/main/hive.ts');
  assert.match(hive, /bridge failed:`, e\);\n\s+try \{ this\.failureObserver\?\.\('bridge-install', e\); \}/);
  const pty = read('src/main/pty.ts');
  assert.match(pty, /if \(multiline\) \{ try \{ this\.onFailure\?\.\('cmd-fallback', `multiline:\$\{why\}`\); \}/);
  const index = read('src/main/index.ts');
  assert.match(index, /ptyManager\.onFailure = \(kind, detail\) => failures\.reportFailure\(kind, undefined, \{ detail \}\);/);
  assert.match(index, /hive\.failureObserver = \(kind, e\) => failures\.reportFailure\(kind, e\);/);
  assert.match(index, /ipcMain\.on\('failure:report', \(_evt, f: unknown\) => \{ failures\.reportRenderer\(f\); \}\);/);
});

test('screen crashes and renderer errors send only a name, a stack and the crashing component', () => {
  const boundary = read('src/renderer/src/components/ErrorBoundary.tsx');
  assert.match(boundary, /reportRendererFailure\('screen-crash', error, componentFromStack\(info\.componentStack\)\)/);
  assert.match(boundary, /window\.cth\.reportFailure\?\.\(\{ kind, name: e\?\.name \?\? 'Error', stack: \(e\?\.stack \?\? ''\)\.slice\(0, 8192\), \.\.\.\(component \? \{ component \} : \{\}\) \}\)/);
  assert.doesNotMatch(boundary, /message/);
  const entry = read('src/renderer/src/main.tsx');
  assert.match(entry, /addEventListener\('error', \(e\) => reportRendererFailure\('renderer-error', e\.error\)\)/);
  assert.match(entry, /addEventListener\('unhandledrejection', \(e\) => reportRendererFailure\('renderer-error', e\.reason\)\)/);
});

// POSIX only: it spawns /bin/sh through a real PtyManager, as agent-exit-signal-e2e does.
test('an agent the app stops itself never reaches the exit report', { skip: process.platform === 'win32' ? 'spawns /bin/sh' : false }, async () => {
  // Value: protects=owner stop, respawn, quit and breaker stop are never filed as crashes; fails_when=a late exit of a killed session reaches the exit handler; why_new=pty.ts:720 guard untested for this; seam=none; no_claim=Windows ConPTY exit timing
  const mgr = new PtyManager();
  const exits = [];
  mgr.setExitHandler((id, code, info) => exits.push([id, code, info]));
  const res = mgr.spawn({ id: 'p1', cwd: os.tmpdir(), command: '/bin/sh', args: ['-c', 'sleep 30'] });
  assert.equal(res.ok, true, res.error);
  // gstack-timing-ok: a real child process; the wait lets it start before the kill
  await wait(150);
  assert.equal(mgr.kill('p1').ok, true);
  // gstack-timing-ok: the contract is that no exit arrives; the wait outlasts a killed sh's exit (tens of ms)
  await wait(400);
  assert.deepEqual(exits, []);
});

test('release builds carry the reports key into the app, and only a keyed build sends', () => {
  // Value: protects=official releases can file reports at all; fails_when=the release Compile step loses FAILURE_REPORT_KEY, the main bundle stops defining __REPORT_KEY__, or the sender starts without the key; why_new=the canary posts with the CI secret directly, so it stays green while a release ships with an empty key; seam=none; no_claim=the secret's value or GitHub Actions runtime
  const vite = read('electron.vite.config.ts');
  assert.match(vite, /const defineMain = \{[\s\S]*?__REPORT_KEY__: JSON\.stringify\(process\.env\.FAILURE_REPORT_KEY \?\? ''\)[\s\S]*?\};/);
  assert.match(vite, /main: \{[\s\S]*?define: defineMain/);
  const release = read('.github/workflows/release.yml');
  const compile = release.slice(release.indexOf('run: npm run build'), release.indexOf('\n      - ', release.indexOf('run: npm run build')));
  assert.ok(compile.length > 0, 'the release Compile step exists');
  assert.match(compile, /FAILURE_REPORT_KEY: \$\{\{ secrets\.FAILURE_REPORT_KEY \}\}/);
  const index = read('src/main/index.ts');
  assert.match(index, /createFailureSender\(\{\n\s+key: __REPORT_KEY__,/);
  assert.match(index, /if \(AUTO_FAILURE_REPORTS && __REPORT_KEY__\) \{\n\s+(?:\/\/.*\n\s+)?setTimeout\(\(\) => \{ void failureSender\.tick\(\); \}, 60_000 \+ Math\.floor\(Math\.random\(\) \* 4 \* 60_000\)\)\.unref\(\);\n\s+setInterval\(\(\) => \{ void failureSender\.tick\(\); \}, SEND_EVERY_MS\)\.unref\(\);/);
});

test('the breaker beat reports a loop on constrain and stop, as a valid report, and never a steer or an owner cap', () => {
  // Value: protects=a member stuck in a loop reaches the ledger as loop-agent, and the owner's own spending or token caps never do (D11); fails_when=the detail wording drifts from the schema (validateReport refuses it and the report is silently dropped), a steer starts reporting, or a cap reason is reported; why_new=only breakerArm was tested, not runBreakerBeat's guard and detail; seam=none (the real breaker decides; loopAgentDetail is what runBreakerBeat calls); no_claim=the beat's timing and its other actions
  const crypto = require('node:crypto');
  const { CircuitBreaker } = loadTs('src/main/breaker.ts');
  const { createFailureReporter } = loadTs('src/main/failureReport.ts');
  const { loopAgentDetail } = loadTs('src/shared/failureReport.ts');
  // runBreakerBeat reports exactly what loopAgentDetail returns.
  assert.match(read('src/main/index.ts'), /const loop = loopAgentDetail\(d\.action, reason\);\n\s+const arm = breakerArm\(reason\);[\s\S]{0,300}?if \(loop && arm\) \{\n\s+failures\.reportFailure\('loop-agent', undefined, \{\n\s+detail: loop, agentId: d\.state\.agentId, context: loopAgentContext\(arm, breaker\.diagnosis\(d\.state\.agentId, arm\), now\)/);

  const warnings = [];
  const reporter = createFailureReporter({
    enabled: true, ledgerPath: '/ud/failures.jsonl', appVersion: '0.2.9', platform: 'darwin', osVersion: '15.1.0', arch: 'arm64',
    now: () => 1_700_000_000_000, sha256: (s) => crypto.createHash('sha256').update(s).digest('hex'),
    engineFor: () => 'claude', officeBreakActive: () => false, doNotTrack: () => false, signalName: () => undefined,
    readFile: () => null, writeFile: () => {}, warn: (w, e) => warnings.push([w, e])
  });
  const feed = (d) => {
    const detail = loopAgentDetail(d.action, d.state.reason);
    if (detail) reporter.reportFailure('loop-agent', undefined, { detail, agentId: d.state.agentId });
  };

  // The real breaker, with hard stop on, climbs steer -> constrain -> stop on a loop and on an error storm.
  const T0 = 1_000_000_000_000;
  const actions = [];
  for (const [id, trip] of [['loopy', (b, now) => { for (let i = 0; i < 8; i++) b.recordToolUse('loopy', 'Bash', { command: 'ls' }, now); }],
    ['stormy', (b) => { for (let i = 0; i < 5; i++) b.recordError('stormy'); }]]) {
    const b = new CircuitBreaker(() => ({ enabled: true, hardStop: true, repeatedToolLimit: 8, errorStormLimit: 5, tokenVelocityPerMin: 60000 }));
    trip(b, T0);
    for (let i = 0; i < 3; i++) {
      const [d] = b.tick([{ agentId: id, sample: null, progressing: true }], T0 + i * 30_000);
      actions.push(`${id}:${d.action}`);
      feed(d);
    }
  }
  assert.deepEqual(actions, ['loopy:steer', 'loopy:constrain', 'loopy:stop', 'stormy:steer', 'stormy:constrain', 'stormy:stop']);
  // Velocity and no-progress need usage samples over time; their reasons are the breaker's own words (checked above).
  for (const reason of ['token velocity 90000/min > 60000/min', 'no-progress: generating tokens without coordinating (stale log/files)']) {
    for (const action of ['steer', 'constrain', 'stop']) feed({ state: { agentId: 'm', reason }, action });
  }
  // The owner's caps, from the real breaker's cost cap and in its words for the others.
  const capped = new CircuitBreaker(() => ({ enabled: true, hardStop: true, costCapUsd: 1, repeatedToolLimit: 8, errorStormLimit: 5, tokenVelocityPerMin: 60000 }));
  const sample = { agentId: 'spender', sessionId: 's', ts: T0, input: 1, output: 1, cacheRead: 0, cacheCreation: 0, model: 'm', usd: 5 };
  for (let i = 0; i < 3; i++) {
    const [d] = capped.tick([{ agentId: 'spender', sample: { ...sample, ts: T0 + i * 30_000 }, progressing: true }], T0 + i * 30_000);
    assert.match(d.state.reason, /^cost cap: /);
    feed(d);
  }
  for (const reason of ['token limit: 1,000 work tokens over the agent cap of 900 (1,000 total incl. cache reads)', 'token cap: floor total over 100 tokens (top spender 50)']) {
    for (const action of ['constrain', 'stop']) feed({ state: { agentId: 'm', reason }, action });
  }

  assert.deepEqual(warnings, [], 'every detail the beat builds passes the schema');
  const details = reporter.pending().map((r) => `${r.kind} ${r.detail}`).sort();
  assert.deepEqual(details, [
    'loop-agent error-storm:constrained', 'loop-agent error-storm:stopped',
    'loop-agent no-progress:constrained', 'loop-agent no-progress:stopped',
    'loop-agent repeat:constrained', 'loop-agent repeat:stopped',
    'loop-agent velocity:constrained', 'loop-agent velocity:stopped'
  ]);
});

test('kept failures reach the file every 30 seconds and at quit', () => {
  // Value: protects=failures noticed in the last moments before a quit are not lost, and the file is written at most every 30 s (E3); fails_when=the flush timer or the before-quit flush is removed, the timer keeps the app from quitting, or the quit flush moves behind an early return; why_new=index.ts flush wiring had no test; seam=none; no_claim=Electron's real quit sequence
  const { FLUSH_MS } = loadTs('src/main/failureReport.ts');
  assert.equal(FLUSH_MS, 30_000);
  const index = read('src/main/index.ts');
  const made = index.indexOf('const failures = createFailureReporter({');
  const timer = index.indexOf('setInterval(() => failures.flush(), FLUSH_MS).unref();');
  assert.ok(made > 0 && timer > made, 'the timer starts once the reporter exists, and is unref\'d');
  assert.equal(index.split('failures.flush(), FLUSH_MS').length, 2, 'one timer only');
  const quit = index.indexOf("app.on('before-quit', (e) => {");
  assert.ok(quit > 0);
  assert.match(index.slice(quit), /^app\.on\('before-quit', \(e\) => \{\n  failures\.flush\(true\);\n  if \(allowQuit\) return;/, 'the flush runs before any early return');
});

test('DO_NOT_TRACK set in the login shell counts, fails closed, and is read away from crash handlers', () => {
  // Value: protects=a Mac app opened from the Dock honours an export in ~/.zshrc or fish config, and a shell that cannot be read holds sending (SR4; security review, pass 2); fails_when=doNotTrack reads process.env only, a failed read counts as unset, or the blocking read runs in a crash handler or in builds that cannot send; why_new=security review and pass 2 red team; seam=none; no_claim=every shell's rc behaviour
  const index = read('src/main/index.ts');
  assert.match(index, /doNotTrack: \(\) => dntSet\(\) \|\| shellDnt === true,/);
  assert.match(index, /holdSending: \(\) => shellDnt === null,/);
  assert.match(index, /if \(AUTO_FAILURE_REPORTS && __REPORT_KEY__ && !dntSet\(\)\) \{/);
  assert.match(index, /const retryMs = \[10 \* 60_000, 30 \* 60_000, 2 \* 3600_000, 6 \* 3600_000\];/, 'failed reads back off');
  assert.match(index, /shellDnt = userShellDoNotTrack\(\);\n    if \(shellDnt !== null\) return;\n    if \(tries === 0\) \{ try \{ hive\.appendLog\(\{ kind: 'failure-report-held', reason: 'shell-unread' \}\);/, 'the hold is said once in the log');
  assert.match(index, /setTimeout\(readShellDnt, retryMs\[Math\.min\(tries\+\+, retryMs\.length - 1\)\]\)\.unref\(\);/);
  assert.ok(index.indexOf('let shellDnt: boolean | null = null;') < index.indexOf('const failures = createFailureReporter({'), 'declared before the reporter can call it');
  const shell = read('src/main/shellEnv.ts');
  assert.match(shell, /captureFromLoginShell\('printenv DO_NOT_TRACK'\)/);
  assert.match(shell, /if \(out === null\) return null;/, 'a failed read is not cached as unset');
});

test('#793: one member outbox that cannot be read skips only that member, and names itself', async (t) => {
  // Value: protects=a member folder that cannot be read never stops routing for the members listed after it, and the report says which read failed; fails_when=the outbox read throws out of routeOnce again, the failure is not reported, or the read is folded back into routeOnce so the frame says only routeOnce; why_new=#793 (router-throw UNKNOWN on Windows, placed only by rebuilding 0.5.5); seam=an outbox that is a file, so the read fails on every platform; no_claim=why Windows refused the read
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-router-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const hive = new HiveManager(() => home);
  await hive.ensureAgent({ id: 'god-1', name: 'Michael', provider: 'claude', cwd: home, isGod: true });
  await hive.ensureAgent({ id: 'aa-1', name: 'Ann', provider: 'claude', cwd: home });
  await hive.ensureAgent({ id: 'zz-1', name: 'Zoe', provider: 'claude', cwd: home });
  const agents = path.join(hive.root(), 'agents');
  // Ann's outbox is a file: it exists, and reading it as a folder fails.
  fs.rmSync(path.join(agents, 'aa-1', 'outbox'), { recursive: true, force: true });
  fs.writeFileSync(path.join(agents, 'aa-1', 'outbox'), 'not a folder');
  const zoe = path.join(agents, 'zz-1', 'outbox');
  fs.mkdirSync(zoe, { recursive: true });
  fs.writeFileSync(path.join(zoe, 'm1.json'), JSON.stringify({ to: 'god-1', act: 'inform', subject: 'Done', body: 'The list is sent' }));
  const seen = [];
  hive.failureObserver = (kind, e) => seen.push([kind, String(e && e.stack)]);
  assert.equal(hive.routeOnce(), 1, 'Zoe was routed although Ann came first');
  assert.deepEqual(hive.inbox('god-1').map((m) => [m.from, m.subject]), [['zz-1', 'Done']]);
  assert.equal(seen.length, 1, 'the failed read was reported once');
  assert.equal(seen[0][0], 'router-throw');
  assert.match(seen[0][1], /\bat HiveManager\.outboxNames\b/, 'the frame names the read that failed');
  assert.match(read('src/main/hive.ts'), /for \(const id of this\.agentFolders\(agentsDir\)\)/, 'the agents folder read names itself too');
  // Extended by the /ship coverage audit (2026-12-10). Value: protects=a failure
  // reporter that throws never ends the tick, so members after the unreadable one
  // are still routed; fails_when=the guard around failureObserver in the outbox
  // read catch is removed; why_new=the case above uses a reporter that never
  // throws; seam=none; no_claim=none beyond protects
  fs.writeFileSync(path.join(zoe, 'm2.json'), JSON.stringify({ to: 'god-1', act: 'inform', subject: 'Again', body: 'The second list is sent' }));
  hive.failureObserver = () => { throw new Error('reporter down'); };
  assert.equal(hive.routeOnce(), 1, 'Zoe was routed although the reporter threw');
  assert.deepEqual(hive.inbox('god-1').map((m) => m.subject).sort(), ['Again', 'Done']);
});

test('#794: while the hive .gitignore lacks a rule, nothing is committed, so private files never reach history', async (t) => {
  // Value: protects=an office that started although setup could not write its .gitignore never commits the owner's messages, crash output or Research's notes into the history every agent reads; fails_when=commit() runs git add -A without the ignore rules in place, or the guard stops lifting once the rules are back; why_new=the #794 launch guard lets the router start after a failed setup, and its commits would take every file the missing rule names; seam=none (a .gitignore with a rule removed stands in for one that could not be written); no_claim=which file Windows held
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-ignore-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const hive = new HiveManager(() => home);
  await hive.ensureAgent({ id: 'god-1', name: 'Michael', provider: 'claude', cwd: home, isGod: true });
  const root = hive.root();
  const tracked = () => require('node:child_process').execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' });
  const ignore = path.join(root, '.gitignore');
  fs.writeFileSync(ignore, fs.readFileSync(ignore, 'utf8').split('\n').filter((l) => l !== 'agents/human/').join('\n'));
  fs.mkdirSync(path.join(root, 'agents', 'human'), { recursive: true });
  fs.writeFileSync(path.join(root, 'agents', 'human', 'note.md'), 'the owner\'s own words');
  fs.writeFileSync(path.join(root, 'shared-note.md'), 'office notes');
  hive.commit('while the rule is missing');
  await hive.flushCommits();
  assert.doesNotMatch(tracked(), /agents\/human\/note\.md/, 'the owner\'s file stayed out of history');
  assert.doesNotMatch(tracked(), /shared-note\.md/, 'nothing was committed while a rule was missing');
  hive.ensureHive();
  hive.commit('rules back');
  await hive.flushCommits();
  assert.match(tracked(), /shared-note\.md/, 'once the rules are back, commits go on');
  assert.doesNotMatch(tracked(), /agents\/human\/note\.md/, 'and the owner\'s file is still ignored');
});

test('#794: an office setup that throws at launch still opens the window, and is reported', () => {
  // Value: protects=a file the office cannot write at launch never leaves the app running with no window, and the office still starts; fails_when=any bootstrapHiveServices call or the ensureHive call inside it is unguarded again, or the failure goes unreported; why_new=#794 (EPERM in ensureHive at launch, reported as an unhandled rejection; createWindow came after it); seam=source pins (the launch callback is Electron only); no_claim=why Windows refused the write
  const index = read('src/main/index.ts');
  const calls = index.split('\n').filter((l) => /\bbootstrapHiveServices\(\);/.test(l));
  assert.ok(calls.length >= 3, 'every caller is found');
  for (const l of calls) assert.match(l, /try \{ bootstrapHiveServices\(\); \} catch \((e2?)\) \{ console\.error\([^)]*\); failures\.reportFailure\('hive-setup', \1\); \}/, l.trim());
  assert.match(index, /try \{ hive\.ensureHive\(\); \} catch \(e\) \{ console\.error\('\[hive\] setup:', e\); failures\.reportFailure\('hive-setup', e\); \}/, 'one held file does not stop the rest of the office starting');
  // The launch call comes before the window, inside the same callback.
  const launch = index.indexOf("try { bootstrapHiveServices(); } catch (e) { console.error('[hive] bootstrap:', e);");
  assert.ok(launch > 0 && launch < index.indexOf('  createWindow();\n  app.on(\'activate\''), 'the guarded launch call is the one before createWindow');
  const S = loadTs('src/shared/failureReport.ts');
  assert.ok(S.FAILURE_KINDS.includes('hive-setup'));
  assert.equal(S.KIND_CLASS['hive-setup'], 'repo');
  assert.equal(S.validateReport({ kind: 'hive-setup', detail: 'EPERM', errorName: 'Error', frames: ['out/main/index.js:writeFileAtomic:2538'], fingerprint: '0123456789ab', appVersion: '0.5.8', os: 'win32', osVersion: '10.0.26300', arch: 'x64', engine: 'claude', engineVersion: 'unknown', count: 1 }), null);
});
