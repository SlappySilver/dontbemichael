'use strict';

/**
 * The agent-facing text the hive injects has to be runnable BY THE AGENT, on the
 * platform the agent is running on. Two habits were silently Windows-only breakage:
 *
 *  - POSIX `$VAR` references (`"$HIVE_NODE" "$KG_CLI" search …`, the Slack reply
 *    command). Under cmd.exe `$FOO` expands to nothing and under PowerShell to an
 *    undefined variable, so those instructions were dead on every Windows floor.
 *  - String-concatenated separators (`${dir}/inbox/`), which told a Windows agent
 *    to read `C:\Users\x\hive\agents\god-1/inbox/`.
 *
 * And the prompt itself must survive the spawn: it is passed on argv, is multi-line
 * and paren/quote-heavy, and on Windows now rides node-pty's CRT escaping rather
 * than cmd.exe's parser (see win-cmd-shim.test.cjs for that half).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { HiveManager, claudePromptArgs } = loadTs('src/main/hive.ts');
const { argsToCommandLine } = require('node-pty/lib/windowsPtyAgent.js');

const KG_CLI = path.join('/Applications', 'Munder Difflin.app', 'Contents', 'Resources', 'kg.cjs');

async function floor(t, opts = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-winprompt-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const hive = new HiveManager(() => home);
  const inj = await hive.ensureAgent(
    { id: 'god-1', name: 'Michael', provider: opts.provider ?? 'claude', cwd: home, isGod: true },
    { knowledgeGraph: true, kgCliPath: KG_CLI, ...(opts.injectOpts ?? {}) }
  );
  return { home, hive, inj, dir: path.join(home, 'hive', 'agents', 'god-1'), root: path.join(home, 'hive') };
}

/** The injected system prompt, whichever flag this provider carries it on. */
function promptOf(inj) {
  const prompt = require('./prompt-of.cjs')(inj);
  assert.ok(typeof prompt === 'string' && prompt.length > 0, 'the hive protocol must reach the agent');
  return prompt;
}

test('no POSIX shell variables survive into agent-facing text', async (t) => {
  const { inj } = await floor(t);
  const prompt = promptOf(inj);
  for (const dead of ['$HIVE_NODE', '$KG_CLI', '$KG_ROOT', '$MEMPALACE_PALACE_PATH']) {
    assert.ok(!prompt.includes(dead), `${dead} expands to nothing under cmd.exe/PowerShell`);
  }
});

test('the knowledge-graph command carries absolute paths, not variables', async (t) => {
  const { inj, hive } = await floor(t);
  const prompt = promptOf(inj);
  assert.ok(prompt.includes(`"${hive.nodeCommand()}" "${KG_CLI}" search`), 'runnable as written');
  assert.ok(path.isAbsolute(hive.nodeCommand()), 'the bundled-node launcher is baked absolute');
});

test('the KG line degrades to the env-var spelling when no path is supplied', async (t) => {
  // Never emit a broken command: with no resolved CLI path we fall back to the
  // old spelling rather than interpolating `undefined` into the instruction.
  const { inj } = await floor(t, { injectOpts: { kgCliPath: undefined } });
  const prompt = promptOf(inj);
  assert.ok(!prompt.includes('undefined'));
  assert.ok(prompt.includes(process.platform === 'win32' ? '%KG_CLI%' : '$KG_CLI'));
});

test('protocol paths use native separators the agent can actually use', async (t) => {
  const { inj, dir, root } = await floor(t);
  const prompt = promptOf(inj);
  for (const p of [
    path.join(dir, 'memory', 'inbox.md'),
    path.join(dir, 'inbox'),
    path.join(dir, 'inbox', '.done'),
    path.join(dir, 'outbox'),
    path.join(root, 'PROTOCOL.md'),
    path.join(root, 'fleet.json'),
    path.join(root, 'registry.json')
  ]) {
    assert.ok(prompt.includes(p), `missing native-separator path: ${p}`);
  }
  // The old form concatenated literal `/` onto a native dir, which on win32 read
  // `C:\…\god-1/inbox/`. Pin the exact old spellings so a regression fails HERE,
  // on macOS, where this code is actually written — they differ from the new text
  // on POSIX too (the trailing slash is gone).
  for (const old of ['/inbox/ (messages', '/inbox/.done/.', '/outbox/ (schema']) {
    assert.ok(!prompt.includes(old), `old mixed-separator form leaked back in: ${old}`);
  }
  if (path.sep === '\\') {
    assert.ok(!prompt.includes(`${dir}/`), 'mixed-separator path leaked back in');
    assert.ok(!prompt.includes(`${root}/`), 'mixed-separator path leaked back in');
  }
});

test('the injected prompt survives the Windows ARRAY argv path byte for byte', async (t) => {
  const { inj } = await floor(t);
  const prompt = promptOf(inj);
  // Sanity: this really is the hostile shape (cmd.exe truncates at the first
  // newline and reads the parens as block delimiters).
  assert.ok(prompt.split('\n').length > 5, 'multi-line');
  assert.ok(prompt.includes('(') && prompt.includes('"'), 'paren- and quote-bearing');

  const node = 'C:\\Program Files\\nodejs\\node.exe';
  const script = 'C:\\Users\\Tester\\AppData\\Roaming\\npm\\node_modules\\@google\\gemini-cli\\dist\\index.js';
  const line = argsToCommandLine(node, [script, '-i', prompt]);
  // Newlines ride through CreateProcess as literal characters inside one quoted
  // CRT argument; nothing is truncated and nothing needs a shell.
  assert.ok(line.includes('\n'));
  assert.ok(line.includes('HIVE PROTOCOL'));
  const quotedArg = line.slice(line.indexOf(' -i ') + ' -i '.length);
  assert.equal(
    quotedArg.slice(1, -1).replace(/\\"/g, '"'),
    prompt,
    'the child CRT un-escapes back to exactly the prompt we injected'
  );
});

// Value: protects=Michael starts on Windows: his prompt goes by file, so the command line stays under CreateProcess's 32,767 characters; fails_when=the prompt goes back on argv on Windows, the file lands in the agent's own workspace, or its text differs from the prompt; why_new=issue 768, error 206 on Windows 0.5.3 and 0.5.4; seam=promptViaFile set by hand, since CI on macOS cannot be Windows
test('on Windows the prompt goes by file beside the settings, and the command line fits', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-winprompt-file-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const hive = new HiveManager(() => home);
  hive.promptViaFile = true;
  const inj = await hive.ensureAgent(
    { id: 'god-1', name: 'Michael', provider: 'claude', cwd: home, isGod: true },
    { knowledgeGraph: true, kgCliPath: KG_CLI, businessFolder: home, business: { name: 'Northwind Cafe', city: 'Austin' } }
  );
  assert.equal(inj.args.indexOf('--append-system-prompt'), -1, 'no prompt text on the command line');
  const i = inj.args.indexOf('--append-system-prompt-file');
  assert.ok(i >= 0);
  const file = inj.args[i + 1];
  assert.equal(path.dirname(file), path.join(home, 'agent-settings'), 'the app\'s own folder, beside the settings');
  assert.equal(path.basename(file), 'god-1.prompt.md');
  assert.ok(!file.startsWith(path.join(home, 'hive') + path.sep), 'never inside the hive the agents write');
  const prompt = fs.readFileSync(file, 'utf8');
  assert.ok(prompt.length > 32767, 'Michael\'s prompt alone is past the Windows limit');
  assert.match(prompt, /Business dictionary/);
  const line = argsToCommandLine('C:\\Users\\me\\.local\\bin\\claude.exe', inj.args);
  assert.ok(line.length < 32767, `the whole command line fits: ${line.length}`);
});

test('elsewhere the prompt stays on the command line, and the default follows the platform', async (t) => {
  const { inj, hive } = await floor(t);
  assert.equal(hive.promptViaFile, process.platform === 'win32');
  if (process.platform !== 'win32') {
    assert.equal(inj.args.indexOf('--append-system-prompt-file'), -1);
    assert.ok(inj.args.indexOf('--append-system-prompt') >= 0);
  }
  assert.deepEqual(claudePromptArgs('P', null), ['--append-system-prompt', 'P']);
  assert.deepEqual(claudePromptArgs('P', '/x/god.prompt.md'), ['--append-system-prompt-file', '/x/god.prompt.md']);
});

test('the prompt file is written whole or not at all', () => {
  // A start overlapping a restart must never read half a prompt (ship review, 2026-12-08).
  const src = fs.readFileSync(require('node:path').join(__dirname, '..', 'src/main/hive.ts'), 'utf8');
  const block = src.slice(src.indexOf('const promptFile = this.promptViaFile'), src.indexOf('args.push(...claudePromptArgs('));
  assert.match(block, /this\.atomicWriteText\(promptFile, claudePrompt\)/);
  assert.doesNotMatch(block, /writeFileSync\(promptFile/);
});
