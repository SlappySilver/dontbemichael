'use strict';

/**
 * A first time owner's Michael exited at once (owner, 2026-10-30): the app
 * added --remote-control-session-name-prefix to every Claude start, and that
 * owner's Claude Code did not know the option. Every symptom hid the cause:
 * Clocking in waited out its cap, Needs you took answers nobody would route,
 * a "Claude connectors are now off" card meant for upgraders came up, and the
 * failure report said only "code-1". These pin each of those.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const { parseCliFlags } = loadTs('src/shared/modelCliFloor.ts');
const { claudeCliFlags } = loadTs('src/main/claudeCliVersion.ts');
const { exitLine, exitCause } = loadTs('src/shared/agentExit.ts');
const { classifyLogEvent, validateReport } = loadTs('src/shared/failureReport.ts');

// What that owner's Michael printed, as the terminal got it.
const TAIL = "\x1b[?25l\x1b[2Kerror: unknown option '--remote-control-session-name-prefix'\r\n";

const skip = process.platform === 'win32' ? 'shell-script fixtures' : false;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'md-cli-flags-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('the naming option is added only when the installed Claude Code lists it', { skip }, async () => {
  // Value: protects=Michael starts on a Claude Code that lacks an option the app adds for its own convenience; fails_when=the option is passed to a CLI whose --help does not list it, an unanswered probe still passes it, or a failed probe is cached; why_new=owner 2026-10-30 (unknown option ended Michael); seam=a shell script standing in for claude; no_claim=which Claude Code version added the option
  const help = '  --remote-control [name]   Start with Remote Control\n  --remote-control-session-name-prefix <prefix>\n  -c, --continue   Continue';
  assert.ok(parseCliFlags(help).has('--remote-control-session-name-prefix'));
  assert.ok(parseCliFlags(help).has('--continue'));
  assert.ok(!parseCliFlags('  --remote-control [name]').has('--remote-control-session-name-prefix'), 'a longer option is never read from a shorter one');

  const fake = (name, body) => { const bin = path.join(tmp, name); fs.writeFileSync(bin, `#!/bin/sh\n${body}\n`, { mode: 0o755 }); return bin; };
  const newer = await claudeCliFlags(fake('claude-new', `printf '%s\\n' '  --remote-control-session-name-prefix <prefix>'`));
  assert.ok(newer.has('--remote-control-session-name-prefix'));
  const older = await claudeCliFlags(fake('claude-old', `printf '%s\\n' '  --model <model>'`));
  assert.ok(!older.has('--remote-control-session-name-prefix'), 'an older Claude Code does not get it');
  const runs = path.join(tmp, 'runs');
  const broken = fake('claude-broken', `echo run >> "${runs}"; exit 3`);
  assert.equal(await claudeCliFlags(broken), null, 'unknown: the caller leaves the option out');
  assert.equal(await claudeCliFlags(broken), null);
  assert.equal(fs.readFileSync(runs, 'utf8').trim().split('\n').length, 2, 'a failure is asked again');

  const main = read('src/main/index.ts');
  assert.match(main, /if \(!args\.includes\('--remote-control-session-name-prefix'\) && \(await cliFlags\)\?\.has\('--remote-control-session-name-prefix'\)\) \{/);
  // The version is read on every Claude start, so a failure report can name it.
  assert.match(main, /const cliFlags = claudeCliFlags\(cliBin\);\s*const cliVersion = await claudeCliVersion\(cliBin\);/);
});

test('a long exit line is cut to its limit, never through an emoji', () => {
  // Value: protects=the line shown on the owner's screen never ends in a broken character; fails_when=the cut is a plain slice and lands between the two halves of an emoji; why_new=an engine's error can quote text with an emoji at the cut; seam=none
  const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
  const cut = exitLine(`error: ${'a'.repeat(191)}😀 tail`);
  assert.ok(!lone.test(cut), 'no half emoji before the ellipsis');
  assert.equal(cut, `error: ${'a'.repeat(191)}…`);
  assert.equal(exitLine(`error: ${'a'.repeat(190)}😀 tail`), `error: ${'a'.repeat(190)}😀…`, 'an emoji that fits is kept whole');
  assert.equal(exitLine(`error: ${'x'.repeat(500)}`), `error: ${'x'.repeat(192)}…`, 'the limit is unchanged');
});

test('an exit says why on screen, and the failure report carries the closed cause', () => {
  // Value: protects=the owner sees the line that explains the stop, and the report tells causes apart; fails_when=the line is lost to colour codes or the app's own "process exited" line, an unknown option reads as another cause, or the report's detail drops or loses the cause; why_new=report #5 said only code-1; seam=none; no_claim=wording of other engines' errors
  assert.equal(exitLine(TAIL), "error: unknown option '--remote-control-session-name-prefix'");
  assert.equal(exitLine(`${TAIL}\r\n─ process exited (code 1) ─\r\n`), "error: unknown option '--remote-control-session-name-prefix'");
  assert.equal(exitLine(''), null);
  assert.equal(exitCause(TAIL), 'unknown-option');
  assert.equal(exitCause('Not logged in · Please run /login'), 'signed-out');
  assert.equal(exitCause('zsh: command not found: claude'), 'not-found');
  assert.equal(exitCause('Segmentation fault'), 'other');

  const c = classifyLogEvent({ kind: 'agent-exit', exitCode: 1, cause: 'unknown-option' });
  assert.deepEqual(c, { kind: 'agent-exit', detail: 'code-1:unknown-option' });
  assert.deepEqual(classifyLogEvent({ kind: 'agent-exit', exitCode: 1, cause: '--remote-control' }), { kind: 'agent-exit', detail: 'code-1' }, 'free text never reaches the report');
  const report = { kind: 'agent-exit', detail: c.detail, errorName: 'Error', frames: [], fingerprint: 'abcdef012345', appVersion: '0.3.2', os: 'darwin', osVersion: '27.0.1', arch: 'arm64', engine: 'claude', engineVersion: '2.1.100', count: 1 };
  assert.equal(validateReport(report), null);
  assert.match(read('src/main/hive.ts'), /cause: exitCause\(tail\),/);
});

test('#771: Claude shutting down on a stop request is reported as stopped, never as a crash', () => {
  // Value: protects=a whole team stopped from outside reads as a clean stop, not a Research crash; fails_when=Claude's goodbye is read as other, spaces drawn by cursor moves hide it, it outranks a real cause, or the report rejects the new cause; why_new=#771 (code-143:other, 12 members in one second); seam=none; no_claim=who sent the stop
  const goodbye = '\x1b[?1049l\x1b[?25h\r\n\x1b]0;\x07\r\nResume this session with:\r\nclaude --resume ea855ddc-1642-484a-a8f4-9db484b66174\r\n';
  assert.equal(exitCause(`Wednesday 10:21 PM\r\n◐ medium · /effort\r\nChecking for updates\r\n${goodbye}`), 'stopped');
  assert.equal(exitCause('\x1b[1GResume\x1b[8Gthis\x1b[13Gsession\x1b[21Gwith:\r\nclaude --resume abc\r\n'), 'stopped', 'words drawn with cursor moves');
  assert.equal(exitCause(`error: unknown option '--x'\r\n${goodbye}`), 'unknown-option', 'a real cause still wins');
  assert.equal(exitCause('I will resume this session with the client tomorrow.\r\n' + 'line\r\n'.repeat(20) + 'Segmentation fault'), 'other', 'the words long before the end are business text');

  const c = classifyLogEvent({ kind: 'agent-exit', exitCode: 143, cause: 'stopped' });
  assert.deepEqual(c, { kind: 'agent-exit', detail: 'code-143:stopped' });
  const report = { kind: 'agent-exit', detail: c.detail, errorName: 'Error', frames: [], fingerprint: 'abcdef012345', appVersion: '0.5.4', os: 'darwin', osVersion: '27.2.1', arch: 'arm64', engine: 'claude', engineVersion: '2.1.339', count: 12 };
  assert.equal(validateReport(report), null);
  const { hiddenErrorClass } = loadTs('src/shared/failureReport.ts');
  assert.equal(hiddenErrorClass('ended without an answer: stopped'), 'session-ended-stopped', 'a background check stopped the same way keeps its own report');
});

test('#791: the engine crashing is reported as engine-crash, never as other', () => {
  // Value: protects=a report tells an engine crash from a plain exit; fails_when=a Bun panic or Node out of memory banner reads as other, loose talk of a crash in the last lines reads as one, the report rejects the cause, or a background check ending this way goes unreported; why_new=#791 arrived as code-3:other from Windows; seam=none; no_claim=the exact banner of every engine version
  const bun = '\x1b[31m============================================================\x1b[0m\r\nBun v1.3.1 (89fa0f34) Windows x64\r\npanic(main thread): Segmentation fault at address 0x18\r\noh no: Bun has crashed. This indicates a bug in Bun, not your code.\r\n\r\nTo send a redacted crash report to Bun\'s team,\r\nplease file a GitHub issue using the link below:\r\n\r\n https://bun.report/1.3.1/wa189fa0f3AggggE+7X\r\n';
  assert.equal(exitCause(bun), 'engine-crash');
  assert.equal(exitCause('panic(thread 7212): integer overflow\r\n'), 'engine-crash', 'a panic off the main thread');
  assert.equal(exitCause('<--- Last few GCs --->\r\nFATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\r\n'), 'engine-crash', 'Node out of memory');
  assert.equal(exitCause('The build server has crashed again, I will retry tomorrow.\r\n'), 'other', 'talk of a crash is business text');
  assert.equal(exitCause('Segmentation fault'), 'other', 'a bare shell line stays other');
  assert.equal(exitCause(`error: unknown option '--x'\r\n${bun}`), 'unknown-option', 'an earlier real cause still wins');
  assert.equal(exitCause('panic(main thread): x\r\n' + 'line\r\n'.repeat(20)), 'other', 'a banner long before the end is not this exit');
  assert.equal(exitCause('FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\r\nnpm ERR! build failed\r\nResume this session with:\r\nclaude --resume 1234\r\n'), 'stopped', 'a member\'s own build running out of memory, then a clean goodbye, is a stop');

  const c = classifyLogEvent({ kind: 'agent-exit', exitCode: 3, cause: 'engine-crash' });
  assert.deepEqual(c, { kind: 'agent-exit', detail: 'code-3:engine-crash' });
  const report = { kind: 'agent-exit', detail: c.detail, errorName: 'Error', frames: [], fingerprint: 'abcdef012345', appVersion: '0.5.8', os: 'win32', osVersion: '10.0.22631', arch: 'x64', engine: 'claude', engineVersion: '2.1.303', count: 1 };
  assert.equal(validateReport(report), null);
  assert.equal(validateReport({ ...report, detail: 'ntstatus-C0000409:engine-crash' }), null, 'with a Windows crash code too (#790)');
  const { hiddenErrorClass } = loadTs('src/shared/failureReport.ts');
  assert.equal(hiddenErrorClass('ended without an answer: engine-crash'), 'session-ended-engine-crash', 'a background check whose engine crashed is still reported');
});

test('main keeps who stopped by itself, and forgets them on their next start or report', () => {
  // Value: protects=the window learns Michael stopped; fails_when=an exit is not recorded, a clean exit of a member is shown as stopped, Michael's clean exit is not, or a member who started again stays stopped; why_new=the floor never learned Michael died; seam=source pins (the exit handler lives in index.ts); no_claim=explicit kills (they never reach the exit handler)
  const main = read('src/main/index.ts');
  assert.match(main, /if \(abnormal \|\| isMichael\) \{\s*stoppedMembers\.set\(dyingAgent, \{/);
  assert.match(main, /line: exitLine\(info\?\.tail\), at: Date\.now\(\)/);
  assert.match(main, /silentWatch\?\.noteHook\(agentId, event\);\s*clearStopped\(agentId\);/);
  assert.match(main, /ptyToAgent\.set\(opts\.id, opts\.hive\.id\);\s*pausedPty\.delete\(opts\.id\);\s*clearStopped\(opts\.hive\.id\);/);
  assert.match(main, /ipcMain\.handle\('agents:stopped', \(\) => \[\.\.\.stoppedMembers\.values\(\)\]\);/);
});

test('the floor stops waiting for a stopped member, says Michael stopped, and Needs you says answers wait', () => {
  // Value: protects=owner 2026-10-30 symptoms 1 to 3; fails_when=Clocking in waits for a dead member, a stopped Michael has no card or no Start again and Work tab, Start again cannot start him a second time, Needs you takes answers silently, or any language lacks the words; why_new=nothing outside the Work tab said Michael was dead; seam=source pins (no render harness for these); no_claim=layout
  const clock = read('src/renderer/src/components/TeamClockingIn.tsx');
  assert.match(clock, /const coming = \[\.\.\.arriving\]\.filter\(\(id\) => !stopped\[id\]\)\.length;/);
  assert.match(clock, /arriving: coming,/);
  assert.match(clock, /if \(!show \|\| michaelStopped \|\| godStatus === 'checking' \|\| planStudio\(agents\)\.compact\) return null;/);
  const card = read('src/renderer/src/components/MichaelStopped.tsx');
  assert.match(card, /requestMichaelStart\(\)/);
  assert.match(card, /openAgentWork\(stopped\.agentId\)/);
  assert.match(read('src/renderer/src/App.tsx'), /<MichaelStopped show=\{floorView === 'office'\} \/>/);
  const hive = read('src/renderer/src/hooks/useHive.ts');
  assert.match(hive, /if \(michaelStartRequest > 0\) godSpawning\.current = false;/);
  assert.match(hive, /\}, \[config\?\.onboardingComplete, config\?\.harnessHome, michaelStartRequest\]\);/);
  assert.match(read('src/renderer/src/store/store.ts'), /ccTabRequest: \{ tab: 'terminal', seq \}/);
  assert.match(read('src/renderer/src/shell/NeedsYouBoard.tsx'), /t\('shell\.michaelStopped', \{ godName \}\)/);
  for (const locale of ['en']) {
    const l = JSON.parse(read(`src/renderer/src/i18n/locales/${locale}.json`));
    for (const k of ['title', 'noLine', 'startAgain', 'seeWork']) assert.equal(typeof l.office.stopped[k], 'string', `${locale}: office.stopped.${k}`);
    assert.match(l.shell.michaelStopped, /\{\{godName\}\}/, `${locale}: shell.michaelStopped`);
  }
});

test('a new office never gets the connectors update card, and the card is a report to read', () => {
  // Value: protects=a first time owner is not told connectors "are now off" that were never on, and the card clears with Got it; fails_when=setup leaves the carry-over to run, or the card waits for an answer Michael must route; why_new=owner 2026-10-30; seam=source pins; no_claim=the carry-over rules themselves (claude-connectors tests)
  assert.match(read('src/renderer/src/components/OnboardingWizard.tsx'), /connectorsMigrated: true,/);
  const main = read('src/main/index.ts');
  const card = main.slice(main.indexOf('function connectorsUpgradeCard('), main.indexOf("console.error('[connectors] ask me card:'"));
  assert.match(card, /status: 'done',/);
  assert.match(card, /kind: 'report'/);
});

test('the exit line reads only the end of the tail, and says nothing it cannot back', () => {
  // Value: protects=business text from a long session never reads as the reason, and the closed cause stays true; fails_when=the whole tail is scanned, the fallback goes, or the cap goes; why_new=ship review; seam=none; no_claim=wording of other engines' errors
  const talk = ['we had an error in the invoice', 'not logged in customers cannot pay', ...Array.from({ length: 12 }, (_, i) => `line ${i}`)].join('\n');
  assert.equal(exitLine(talk), 'line 11', 'the last line, when nothing near the end reads like an error');
  assert.equal(exitCause(talk), 'other');
  assert.equal(exitLine('─ process exited (code 1) ─'), null);
  assert.equal(exitLine(undefined), null);
  assert.equal(exitLine(`error: ${'x'.repeat(300)}`).length, 200);
  assert.ok(parseCliFlags('  --allowedTools <tools>').has('--allowedTools'), 'a camelCase option is read whole');
});
