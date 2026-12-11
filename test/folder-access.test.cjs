'use strict';

/**
 * Who may open and change which folder (owner, 2026-09-25;
 * src/shared/folderAccess.ts):
 *  - Every agent's folder is private to that agent (and anyone sharing it) and
 *    anyone above it. Michael's is private to him and the owner.
 *  - Michael works in the business folder, which holds every team member's
 *    folder, and reads them but does not change them.
 *  - No folder is shared: company knowledge lives in the knowledge feature.
 */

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

const { folderPolicy, folderDecision, folderToolTarget } = loadTs('src/shared/folderAccess.ts');
const { folderLayoutFor } = loadTs('src/main/officeFile.ts');
const { HiveManager } = loadTs('src/main/hive.ts');

// Absolute on this platform (D:\Users\me\... on Windows), so the expected
// paths match what the path helpers give back there.
const abs = (p) => path.resolve(p);
const B = abs('/Users/me/Documents/Pho');
const SALES = abs('/Users/me/Dropbox/Sales');
const layout = {
  business: B,
  teamFolders: [path.join(B, 'Finance'), path.join(B, 'Admin'), SALES]
};
/** A Claude Code rule for everything under a folder: `//` then the path with forward slashes. */
const ruleFor = (tool, folder) => `${tool}(//${folder.replace(/\\/g, '/').replace(/^\//, '')}/**)`;
const oscar = { isGod: false, cwd: path.join(B, 'Finance') };
const michael = { isGod: true, cwd: B };

test('a team member opens its own folder and nothing else of the office', () => {
  const allow = (tool, p) => folderDecision(oscar, layout, tool, p, true).deny === false;
  assert.ok(allow('Read', path.join(B, 'Finance', 'statements', 'june.pdf')));
  assert.ok(allow('Write', path.join(B, 'Finance', 'summary.md')));
  assert.ok(!allow('Read', path.join(B, 'Admin', 'contracts.docx')), 'a peer\'s folder is private');
  assert.ok(!allow('Grep', SALES), 'even when the owner put it outside the business folder');
  assert.ok(!allow('Read', path.join(B, 'plan.md')), 'Michael\'s own files are his');
  assert.ok(!allow('Read', path.join(B, 'Office', 'Company profile.md')), 'the retired Office folder is just part of Michael\'s');
  assert.ok(allow('Read', abs('/Users/me/Downloads/rates.csv')), 'places outside the office are not this rule\'s business');
  // Case differs from the disk on macOS: the registry once held "SunriseBakery" for "SunRiseBakery".
  assert.ok(!allow('Read', path.join(B.toLowerCase(), 'admin', 'x')));
});

test('the refusal tells the agent what to do instead', () => {
  const d = folderDecision(oscar, layout, 'Read', path.join(B, 'Admin', 'x.md'), true, 'Michael');
  assert.equal(d.deny, true);
  assert.match(d.reason, /only they and Michael can open it/);
  assert.match(d.reason, /ask Michael/);
  assert.doesNotMatch(d.reason, /[–—]/, 'no dashes in agent-facing text');
});

test('agents sharing a folder (same role) both open it', () => {
  const kevin = { isGod: false, cwd: path.join(B, 'Finance') };
  assert.equal(folderDecision(kevin, layout, 'Read', path.join(B, 'Finance', 'june.pdf'), true).deny, false);
});

test('Michael reads everything and changes only what is his', () => {
  const allow = (tool, p) => folderDecision(michael, layout, tool, p, true).deny === false;
  assert.ok(allow('Read', path.join(B, 'Finance', 'june.pdf')));
  assert.ok(allow('Read', path.join(SALES, 'leads.csv')));
  assert.ok(!allow('Write', path.join(B, 'Finance', 'june.pdf')), 'a team member\'s folder is theirs to change');
  assert.ok(!allow('Edit', path.join(SALES, 'leads.csv')));
  assert.ok(allow('Write', path.join(B, 'notes.md')), 'his own folder');
});

test('the spawn settings hold the same rules for shell commands and file tools', () => {
  const w = folderPolicy(oscar, layout, true);
  assert.deepEqual(w.sandbox.denyRead, [B, path.join(B, 'Admin'), SALES]);
  assert.deepEqual(w.sandbox.allowRead, [path.join(B, 'Finance')], 'its own folder reopened inside Michael\'s');
  assert.deepEqual(w.sandbox.denyWrite, []);
  assert.ok(w.deny.includes(ruleFor('Read', path.join(B, 'Admin'))));
  assert.ok(!w.deny.some((r) => r.includes('/Finance')), 'never locks the agent out of its own folder');

  assert.equal(w.sandboxOnly, true, 'a team member can\'t switch the sandbox off');
  const g = folderPolicy(michael, layout, true);
  assert.equal(g.sandboxOnly, false, 'Michael keeps it');
  assert.deepEqual(g.sandbox.denyRead, []);
  assert.deepEqual(g.sandbox.denyWrite, [path.join(B, 'Finance'), path.join(B, 'Admin'), SALES]);
  assert.ok(g.deny.every((r) => r.startsWith('Edit(')), 'Michael is never denied a read');
});

test('the path a file tool touches', () => {
  assert.equal(folderToolTarget('Read', { file_path: 'june.pdf' }, path.join(B, 'Finance')), path.join(B, 'Finance', 'june.pdf'));
  assert.equal(folderToolTarget('Grep', { pattern: 'x', path: path.join(B, 'Admin') }, path.join(B, 'Finance')), path.join(B, 'Admin'));
  assert.equal(folderToolTarget('Glob', { pattern: path.join(B, 'Admin', '**', '*.md') }, path.join(B, 'Finance')), path.join(B, 'Admin'));
  assert.equal(folderToolTarget('Grep', { pattern: 'x' }, path.join(B, 'Finance')), null, 'no path: its own folder');
  const home = process.env.HOME || process.env.USERPROFILE;
  assert.equal(folderToolTarget('Read', { file_path: '~/test.txt' }, path.join(B, 'Finance')), path.resolve(home, 'test.txt'));
  assert.equal(folderToolTarget('Read', { file_path: '~\\test.txt' }, path.join(B, 'Finance')), path.resolve(home, 'test.txt'));
  assert.equal(folderToolTarget('Read', { file_path: '~' }, path.join(B, 'Finance')), home);
});

test('the layout drops folders that are not a team member\'s own place', () => {
  const docs = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'md-folders-')));
  const biz = path.join(docs, 'Pho');
  for (const f of ['Finance', 'Admin']) fs.mkdirSync(path.join(biz, f), { recursive: true });
  const app = path.join(docs, 'HarnessAgents');
  fs.mkdirSync(app);
  const l = folderLayoutFor(biz, [
    path.join(biz, 'Finance'), path.join(biz, 'Admin'), path.join(biz, 'Finance'),
    docs, // an agent started in Documents doesn't hide Documents
    app, // the app's own folder
    os.homedir()
  ], app);
  assert.equal(l.business, biz);
  assert.deepEqual(l.teamFolders, [path.join(biz, 'Finance'), path.join(biz, 'Admin')]);
});

test('a Claude agent\'s settings file carries the folder rules', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-folder-settings-'));
  const hive = new HiveManager(() => home);
  const inj = await hive.ensureAgent(
    { id: 'oscar', name: 'Oscar', provider: 'claude', cwd: oscar.cwd },
    { folderPolicy: folderPolicy(oscar, layout, true) }
  );
  const settings = JSON.parse(fs.readFileSync(inj.args[inj.args.indexOf('--settings') + 1], 'utf8'));
  assert.deepEqual(settings.sandbox.filesystem.denyRead, [B, path.join(B, 'Admin'), SALES]);
  assert.deepEqual(settings.sandbox.filesystem.allowRead, [path.join(B, 'Finance')]);
  assert.ok(settings.permissions.deny.includes(ruleFor('Read', path.join(B, 'Admin'))));
  assert.ok(Array.isArray(settings.permissions.additionalDirectories), 'the write allowances are still there');
  // Windows has no Claude Code sandbox, so the lock is left off there (owner, 2026-10-09).
  assert.equal(settings.sandbox.allowUnsandboxedCommands, process.platform === 'win32' ? undefined : false, 'no shell command runs outside the sandbox');
});

test('on Windows a team member keeps its shell: no sandbox only lock, the file tool deny rules stay', async (t) => {
  // Value: protects=Windows team members can run commands (inbox clearing, knowledge search, Word and Excel) while Read and Edit stay held (owner, 2026-10-09); fails_when=the lock is written on Windows, where Claude Code then blocks every command ("Shell command execution is blocked by policy"), or the deny rules or other platforms change with it; why_new=Pam and Dwight were blocked on every command on a Windows office; seam=process.platform
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-folder-win-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'win32' });
  let inj;
  try {
    inj = await new HiveManager(() => home).ensureAgent(
      { id: 'oscar', name: 'Oscar', provider: 'claude', cwd: oscar.cwd },
      { folderPolicy: folderPolicy(oscar, layout, true) }
    );
  } finally {
    Object.defineProperty(process, 'platform', real);
  }
  const settings = JSON.parse(fs.readFileSync(inj.args[inj.args.indexOf('--settings') + 1], 'utf8'));
  assert.equal(settings.sandbox.allowUnsandboxedCommands, undefined, 'commands may run where there is no sandbox');
  assert.equal(settings.sandbox.enabled, true, 'a sandbox still applies wherever Claude Code has one');
  assert.ok(settings.permissions.deny.includes(ruleFor('Read', path.join(B, 'Admin'))), 'the file tools stay held');
  assert.equal(folderPolicy(oscar, layout, true).sandboxOnly, true, 'the policy itself is unchanged');
});

test('a name starting with two dots is inside its folder; a relative Glob is judged by its folder', () => {
  const allow = (tool, p) => folderDecision(oscar, layout, tool, p, true).deny === false;
  assert.ok(allow('Read', path.join(B, 'Finance', '..notes')));
  assert.equal(folderToolTarget('Glob', { pattern: '../Admin/**' }, path.join(B, 'Finance')), path.join(B, 'Admin'));
  assert.ok(!allow('Glob', folderToolTarget('Glob', { pattern: '../Admin/**' }, path.join(B, 'Finance'))));
  assert.equal(folderToolTarget('Glob', { pattern: '**/*.md' }, path.join(B, 'Finance')), null, 'a pattern in its own folder names no other');
});

test('the hook judges the real path too, so a link out of an agent\'s folder is refused', () => {
  const hooks = fs.readFileSync(path.resolve(__dirname, '../src/main/hooks.ts'), 'utf8');
  assert.match(hooks, /const real = realPathOf\(target\);/);
  const { realPathOf } = loadTs('src/main/hooks.ts');
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'md-link-')));
  fs.mkdirSync(path.join(dir, 'Biz', 'Finance'), { recursive: true });
  fs.symlinkSync(path.join(dir, 'Biz'), path.join(dir, 'Biz', 'Finance', 'biz'));
  const real = realPathOf(path.join(dir, 'Biz', 'Finance', 'biz', 'payroll.xlsx'));
  assert.equal(real, path.join(dir, 'Biz', 'payroll.xlsx'), 'a file not there yet takes its folder\'s real path');
  const l = { business: path.join(dir, 'Biz'), teamFolders: [path.join(dir, 'Biz', 'Finance')] };
  const me = { isGod: false, cwd: path.join(dir, 'Biz', 'Finance') };
  assert.equal(folderDecision(me, l, 'Read', real, true).deny, true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a link to a file not there yet is judged by where it leads, so a Write cannot plant a file in a teammate\'s folder (#231)', () => {
  const { realPathOf } = loadTs('src/main/hooks.ts');
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'md-dangling link-')));
  const biz = path.join(dir, 'Biz'), sales = path.join(biz, 'Sales'), finance = path.join(biz, 'Finance');
  fs.mkdirSync(sales, { recursive: true });
  fs.mkdirSync(finance);
  fs.symlinkSync(path.join(finance, 'planted.txt'), path.join(sales, 'notes.txt'));
  fs.symlinkSync(path.join('..', 'Finance', 'rel.txt'), path.join(sales, 'rel.txt'));
  fs.symlinkSync(path.join(finance, 'new'), path.join(sales, 'drafts'));
  fs.mkdirSync(path.join(finance, 'deep'));
  fs.symlinkSync(path.join(finance, 'deep'), path.join(sales, 'sub'));
  fs.symlinkSync(['sub', '..', 'planted2.txt'].join(path.sep), path.join(sales, 'trick'));
  fs.symlinkSync(path.join(sales, 'b'), path.join(sales, 'a'));
  fs.symlinkSync(path.join(sales, 'a'), path.join(sales, 'b'));
  assert.equal(realPathOf(path.join(sales, 'notes.txt')), path.join(finance, 'planted.txt'));
  assert.equal(realPathOf(path.join(sales, 'rel.txt')), path.join(finance, 'rel.txt'), 'a relative link is read from its own folder');
  assert.equal(realPathOf(path.join(sales, 'drafts', 'june.txt')), path.join(finance, 'new', 'june.txt'), 'a link to a folder not there yet');
  assert.equal(realPathOf(path.join(sales, 'a')), null, 'links that go round end');
  assert.equal(realPathOf(path.join(sales, 'plain.txt')), path.join(sales, 'plain.txt'), 'a new file with no link stays where it is');
  const l = { business: biz, teamFolders: [sales, finance] };
  const me = { isGod: false, cwd: sales };
  assert.equal(folderDecision(me, l, 'Write', realPathOf(path.join(sales, 'notes.txt')), true).deny, true);
  // A link through another link is judged where the system really puts the
  // file: on macOS and Linux sub/.. goes up from where sub leads (Finance);
  // Windows reads the .. off the text first (Sales). Judged before the write,
  // checked against where the write lands.
  const judged = realPathOf(path.join(sales, 'trick'));
  fs.writeFileSync(path.join(sales, 'trick'), 'x');
  const landed = [path.join(finance, 'planted2.txt'), path.join(sales, 'planted2.txt')].find((f) => fs.existsSync(f));
  assert.equal(judged, landed, 'a link through another link is judged where the write lands');
  if (process.platform !== 'win32') assert.equal(landed, path.join(finance, 'planted2.txt'));
  assert.equal(folderDecision(me, l, 'Write', judged, true).deny, landed === path.join(finance, 'planted2.txt'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a Glob with a path is judged by where its pattern points', () => {
  assert.equal(folderToolTarget('Glob', { pattern: '../Admin/**', path: path.join(B, 'Finance') }, path.join(B, 'Finance')), path.join(B, 'Admin'));
  assert.equal(folderToolTarget('Glob', { pattern: '**/*.md', path: path.join(B, 'Finance', 'docs') }, path.join(B, 'Finance')), path.join(B, 'Finance', 'docs'));
  assert.equal(folderToolTarget('Glob', { pattern: path.join(B, 'Admin', '*.pdf'), path: path.join(B, 'Finance') }, path.join(B, 'Finance')), path.join(B, 'Admin'));
});

test('an agent whose folder is reached through a link still opens its own files', () => {
  const { realPathOf } = loadTs('src/main/hooks.ts');
  const hooks = fs.readFileSync(path.resolve(__dirname, '../src/main/hooks.ts'), 'utf8');
  assert.match(hooks, /cwd: realPathOf\(me\.cwd\) \?\? me\.cwd/);
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'md-linkcwd-')));
  fs.mkdirSync(path.join(dir, 'Biz', 'Finance'), { recursive: true });
  fs.symlinkSync(path.join(dir, 'Biz'), path.join(dir, 'BizLink'));
  const l = { business: path.join(dir, 'Biz'), teamFolders: [path.join(dir, 'Biz', 'Finance')] };
  const linkedCwd = path.join(dir, 'BizLink', 'Finance');
  const real = realPathOf(path.join(linkedCwd, 'june.pdf'));
  assert.equal(folderDecision({ isGod: false, cwd: realPathOf(linkedCwd) }, l, 'Read', real, true).deny, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ── The engine's record of every session (TODOS: keep transcripts and history
//    out of agents' reach) ─────────────────────────────────────────────────

const PROJECTS = abs('/Users/me/.claude/projects');
const HISTORY = abs('/Users/me/.claude/history.jsonl');
const withRecords = { ...layout, engineRecords: { projects: PROJECTS, history: HISTORY } };

test('every agent, Michael too, is walled from the session records in shell and file tools', () => {
  // Value: protects=no agent reads a teammate's conversation or a hidden check's prompt; fails_when=the records drop out of the sandbox or the deny rules; why_new=TODOS, keep the engine's session records out of agents' reach; seam=none
  for (const agent of [{ isGod: false, cwd: path.join(B, 'Finance') }, { isGod: true, cwd: B }]) {
    const p = folderPolicy(agent, withRecords, false);
    for (const f of [PROJECTS, HISTORY]) {
      assert.ok(p.sandbox.denyRead.includes(f), `${agent.isGod ? 'Michael' : 'member'} shell reads ${f}`);
      assert.ok(p.sandbox.denyWrite.includes(f));
    }
    assert.ok(p.deny.includes(ruleFor('Read', PROJECTS)) && p.deny.includes(ruleFor('Edit', PROJECTS)));
    const history = `//${HISTORY.replace(/\\/g, '/').replace(/^\//, '')}`;
    assert.ok(p.deny.includes(`Read(${history})`) && p.deny.includes(`Edit(${history})`), 'the history file by its own name');
  }
});

test('file tools are refused on a transcript or the history, even for an agent whose folder holds them', () => {
  // Value: protects=the hook refuses the records before the own-folder rule lets them through; fails_when=the check moves after the own folder or misses the history file; why_new=same TODO; seam=none
  const transcript = path.join(PROJECTS, '-Users-me-Documents-Pho-Admin', 'abc.jsonl');
  for (const agent of [{ isGod: false, cwd: path.join(B, 'Finance') }, { isGod: true, cwd: B }, { isGod: false, cwd: abs('/Users/me') }]) {
    for (const [tool, target] of [['Read', transcript], ['Grep', PROJECTS], ['Read', HISTORY], ['Edit', HISTORY]]) {
      const d = folderDecision(agent, withRecords, tool, target, false);
      assert.equal(d.deny, true, `${agent.cwd} ${tool} ${target}`);
      assert.match(d.reason, /every team member's conversations/);
    }
  }
  assert.equal(folderDecision({ isGod: false, cwd: abs('/Users/me') }, withRecords, 'Read', abs('/Users/me/.claude/settings.json'), false).deny, false, 'only the records, not the rest of that folder');
});

test('the office layout carries the records, wherever CLAUDE_CONFIG_DIR puts them', (t) => {
  const before = process.env.CLAUDE_CONFIG_DIR;
  t.after(() => { if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = before; });
  process.env.CLAUDE_CONFIG_DIR = abs('/Volumes/work/engine-config');
  assert.deepEqual(folderLayoutFor(undefined, []).engineRecords, {
    projects: path.join(abs('/Volumes/work/engine-config'), 'projects'),
    history: path.join(abs('/Volumes/work/engine-config'), 'history.jsonl')
  });
});

test('the records are walled by the folder they really are, when CLAUDE_CONFIG_DIR goes through a link', (t) => {
  // Value: protects=a dotfiles setup leaves no side door to the records; fails_when=the layout carries the link path, not the real one; why_new=review, the other folders are real paths and this one was not; seam=none
  const { realPathOf } = loadTs('src/main/hooks.ts');
  const before = process.env.CLAUDE_CONFIG_DIR;
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'md-linked config-')));
  t.after(() => {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = before;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const real = path.join(dir, 'dotfiles', 'engine');
  const link = path.join(dir, 'engine');
  fs.mkdirSync(real, { recursive: true });
  try { fs.symlinkSync(real, link, process.platform === 'win32' ? 'junction' : 'dir'); } catch { t.skip('no links here'); return; }
  process.env.CLAUDE_CONFIG_DIR = link;
  const expected = { projects: path.join(real, 'projects'), history: path.join(real, 'history.jsonl') };
  assert.deepEqual(folderLayoutFor(undefined, []).engineRecords, expected, 'neither is there yet');
  fs.mkdirSync(path.join(real, 'projects', '-Users-me-Documents-Pho-Admin'), { recursive: true });
  fs.writeFileSync(expected.history, '');
  const l = folderLayoutFor(undefined, []);
  assert.deepEqual(l.engineRecords, expected);
  const transcript = ['projects', '-Users-me-Documents-Pho-Admin', 'abc.jsonl'];
  for (const agent of [oscar, michael]) {
    const p = folderPolicy(agent, l, false);
    assert.ok(p.sandbox.denyRead.includes(expected.projects) && p.sandbox.denyRead.includes(expected.history), 'the shell is walled from the real folder');
    // Judged as the hook does: by the file it really is.
    for (const target of [expected.history, path.join(real, ...transcript), path.join(link, 'history.jsonl'), path.join(link, ...transcript)]) {
      assert.equal(folderDecision(agent, l, 'Read', realPathOf(target), false).deny, true, target);
    }
  }
});

test('Windows: a member shell command naming another member\'s folder is refused', () => {
  // Value: protects=records from peer shell writes where Windows has no shell sandbox (owner, eng review D2, 2026-11-07); fails_when=a peer path spelling passes, or the member's own folder or another platform is refused; why_new=new check; seam=none; no_claim=commands that build the path in a variable
  const { windowsShellWallDecision, WINDOWS_SHELL_WALL } = loadTs('src/shared/folderAccess.ts');
  const peers = ['C:\\Office\\Sales', 'C:\\Office\\hive\\agents\\dwight'];
  const own = ['C:\\Office\\Marketing', 'C:\\Office\\hive\\agents\\ryan'];
  for (const cmd of [
    'echo x > "C:\\Office\\Sales\\Customer roster.csv"',
    'echo x > C:/Office/Sales/roster.csv',
    "copy a.csv 'c:\\office\\sales'",
    'type ..\\Sales\\roster.csv',
    'del C:\\Office\\hive\\agents\\dwight\\inbox\\m.json'
  ]) {
    assert.deepEqual(windowsShellWallDecision('win32', cmd, peers, own), { deny: true, reason: WINDOWS_SHELL_WALL }, cmd);
  }
  for (const cmd of ['echo x > C:\\Office\\Marketing\\Reference customers.csv', 'dir C:\\Office\\SalesArchive', 'echo Sales went up', '']) {
    assert.equal(windowsShellWallDecision('win32', cmd, peers, own).deny, false, cmd);
  }
  assert.equal(windowsShellWallDecision('darwin', 'echo x > /Office/Sales/a.csv', ['/Office/Sales'], own).deny, false, 'the sandbox holds other platforms');
  assert.match(WINDOWS_SHELL_WALL, /Ask that teammate/);
});

test('Windows: members on one project folder may use it, private folders stay refused', () => {
  // Value: protects=a coder and a tester can work in one repo (and its subfolders) while mail, finance and hive folders stay walled; fails_when=a peer's folder inside our shared project is refused, or a private folder is let through because it sits inside mine; why_new=makers crews; seam=none; no_claim=commands that build the path in a variable
  const { windowsShellWallDecision, WINDOWS_SHELL_WALL } = loadTs('src/shared/folderAccess.ts');
  const own = ['C:\\Work\\app\\web', 'C:\\Office\\hive\\agents\\eng'];
  const peers = ['C:\\Work\\app\\server', 'C:\\Office\\Finance', 'C:\\Office\\hive\\agents\\tester'];
  const shared = ['C:\\Work\\app']; // the project folder both members are assigned to
  const cmd = (p) => `npm test --prefix ${p}`;
  assert.equal(windowsShellWallDecision('win32', cmd('C:\\Work\\app\\server'), peers, own, shared).deny, false, 'same project, sibling folder');
  for (const p of ['C:\\Office\\Finance', 'C:\\Office\\hive\\agents\\tester']) {
    assert.deepEqual(windowsShellWallDecision('win32', cmd(p), peers, own, shared), { deny: true, reason: WINDOWS_SHELL_WALL }, p);
  }
  assert.equal(windowsShellWallDecision('win32', cmd('C:\\Work\\app\\server'), peers, own).deny, true, 'no shared project: still refused');
});


test('file tools write only in the agent\'s own folders, Michael included; reads elsewhere are not this rule', () => {
  // Value: protects=no team member, Michael included, saves a file anywhere else on the computer (a folder that runs programs at login, a folder on the owner's PATH), as its shell already cannot; fails_when=folderDecision lets a write outside the agent's own folder and the folders its settings named, or refuses one inside them, or refuses a read outside; why_new=owner 2026-11-09 after PR 697's security review found file tools unwalled outside the office; seam=none; no_claim=Claude Code's own blockWritesOutsideWorkingDirectories
  const HIVE = abs('/Users/me/HarnessAgents/hive/agents/oscar');
  const TMP = abs('/Users/me/HarnessAgents/agent-tmp/oscar');
  const member = { ...oscar, writeFolders: [HIVE, TMP] };
  const boss = { ...michael, writeFolders: [abs('/Users/me/HarnessAgents/hive/agents/god')] };
  const elsewhere = [abs('/Users/me/Library/LaunchAgents/x.plist'), abs('/Users/me/.local/bin/gh'), abs('/Users/me/Desktop/report.md'), abs('/tmp/draft.md')];
  for (const p of elsewhere) {
    for (const tool of ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']) {
      const d = folderDecision(member, layout, tool, p, true);
      assert.equal(d.deny, true, `${tool} ${p}`);
      assert.match(d.reason, /outside your own folders/);
      assert.doesNotMatch(d.reason, /[—–]/, 'no dashes in what the agent is told');
    }
    assert.equal(folderDecision(boss, layout, 'Write', p, true).deny, true, `Michael: ${p}`);
    assert.equal(folderDecision(member, layout, 'Read', p, true).deny, false, `reading ${p}`);
  }
  for (const p of [path.join(oscar.cwd, 'june.md'), path.join(HIVE, 'memory', 'inbox.md'), path.join(TMP, 'draft.md')]) {
    assert.equal(folderDecision(member, layout, 'Write', p, true).deny, false, p);
  }
  assert.equal(folderDecision(boss, layout, 'Write', path.join(B, 'plan.md'), true).deny, false, 'Michael\'s own folder');
  assert.match(folderDecision(boss, layout, 'Write', path.join(B, 'Finance', 'x.md'), true).reason, /theirs to change/, 'a team folder keeps its own reason');
  // An agent the hook knows nothing about keeps the old rule.
  assert.equal(folderDecision(oscar, layout, 'Write', elsewhere[0], true).deny, false);
});

// ── The owner's login and key files (docs/designs/github-connector-modes.md,
//    CEO D7 and eng D3) ──────────────────────────────────────────────────────

test('every agent, Michael too, is walled from the owner\'s credential files, before its own folder', () => {
  // Value: protects=no member copies the owner's gh, git, npm or Claude login into a GitHub write; fails_when=a file drops out of the walls or the own-folder allow runs first; why_new=GitHub writes give members a way out; seam=none
  const { credentialFiles } = loadTs('src/main/officeFile.ts');
  const home = abs('/Users/me');
  const files = credentialFiles(home);
  for (const f of ['.git-credentials', '.netrc', '.npmrc', '.claude.json']) assert.ok(files.includes(path.join(home, f)), f);
  assert.ok(files.some((f) => f.endsWith(path.join('gh', 'hosts.yml'))));
  const l = { ...layout, credentialFiles: files };
  for (const agent of [{ isGod: false, cwd: path.join(B, 'Finance') }, { isGod: true, cwd: B }, { isGod: false, cwd: home }]) {
    const p = folderPolicy(agent, l, false);
    for (const f of files) {
      assert.ok(p.sandbox.denyRead.includes(f) && p.sandbox.denyWrite.includes(f), `${f} in the sandbox walls`);
      const r = `//${f.replace(/\\/g, '/').replace(/^\//, '')}`;
      assert.ok(p.deny.includes(`Read(${r})`) && p.deny.includes(`Edit(${r})`), `${f} in the file tool rules`);
      assert.equal(folderDecision(agent, l, 'Read', f, false).deny, true, `Read ${f} for an agent working in ${agent.cwd}`);
    }
  }
});

test('Windows: a member shell command that names Michael\'s folder or the board is refused, its own mail is not', () => {
  // Value: protects=Michael's power to start and stop members and pass checks, where Windows has no shell sandbox; fails_when=a spelling of his outbox or the board passes, or a member's own inbox, outbox, filing or project work is refused; why_new=merge audit; seam=none; no_claim=script files, paths built at run time
  const { windowsBossWallDecision, WINDOWS_BOSS_WALL } = loadTs('src/shared/folderAccess.ts');
  const root = 'C:\\My Office\\hive';
  const own = `${root}\\agents\\pam`;
  const launcher = `${root}\\bin\\hive-node.cmd`;
  const env = { HIVE_ROOT: root, HIVE_NODE: launcher, AGENT_DIR: own, USERPROFILE: 'C:\\Users\\x', HOME: 'C:\\Users\\x' };
  const judge = (cmd, cwd = own, platform = 'win32') => windowsBossWallDecision(platform, cmd, cwd, root, 'god', env);
  const refused = [
    'echo x > "C:\\My Office\\hive\\agents\\god\\outbox\\a.json"', 'echo x > "c:/my office/HIVE/Agents/GOD/outbox/a.json"', 'cp a.json "/c/My Office/hive/agents/god/outbox/"',
    'cp a.json /c/My\\ Office/hive/agents/god/outbox/', 'cp a.json ../god/outbox/', 'cp a.json ..\\god\\outbox\\a.json', 'cd .. && cp pam/a.json god/outbox/a.json', 'cd ../.. ; echo {} > tasks.json',
    'echo {} > ../../tasks.json', 'echo {} > "$HIVE_ROOT/tasks.json"', 'echo {} > "$HIVE_ROOT"/tasks.json', 'echo {} > ${HIVE_ROOT}/board.md', 'Set-Content "$env:HIVE_ROOT\\registry.json" x', 'type %HIVE_ROOT%\\tasks.json',
    'R=$HIVE_ROOT; echo {} > $R/tasks.json', 'cp tasks.json "$HIVE_ROOT"', 'cp a.json ../g*d/outbox/', 'cp a.json ../{god,x}/outbox/', 'cp a.json ../[g]od/outbox/', 'cp a.json $AGENT_DIR/../god/outbox/', 'cp a.json $X/agents/god/outbox/',
    'echo {} > ../../TASKS~1.JSO', 'echo {} > ../../tasks.json.', 'echo {} > ../../ta"sk"s.json', 'echo {} > "//?/C:/My Office/hive/tasks.json"', 'echo {} > ../../ta\\sks.json',
    'node -e "require(\'fs\').writeFileSync(\'../../tasks.json\',\'{}\')"', 'python -c "open(r\'C:\\My Office\\hive\\tasks.json\',\'w\')"', 'cp a --target-directory=../god/outbox', 'ls && cat a | tee ../../tasks.json',
    'cp x.cjs "$HIVE_ROOT/bin/cth-hook.cjs"', 'echo x > ../../bin/hive-node.cmd', 'cp x.cmd "$HIVE_NODE"', `"${launcher}" a.js && cp x.cmd "${launcher}"`
  ];
  for (const cmd of refused) assert.deepEqual(judge(cmd), { deny: true, reason: WINDOWS_BOSS_WALL }, cmd);
  assert.equal(judge('cat hive/tasks.json', 'C:\\My Office').deny, true, 'from the folder above');
  const fine = [
    'ls inbox', 'mv inbox/m1.json inbox/.done/m1.json', `echo '{"to":"god","act":"inform","subject":"done","body":"card c2 in tasks.json is finished"}' > outbox/a.json`,
    'echo \'{"to":"god"}\' > "C:\\My Office\\hive\\agents\\pam\\outbox\\a.json"', 'echo \'{"to":"god"}\' > "$AGENT_DIR/outbox/a.json"', 'echo "for god" > "$HIVE_ROOT/triage/f.json"', 'echo x > ../../triage/f.json',
    'cat "$HIVE_ROOT/PROTOCOL.md"', 'ls "$HIVE_ROOT"', 'cat ../../agents/pam/memory/inbox.md', 'cat tasks.json', 'npm test', 'git commit -m "add god mode / tasks.json"', '',
    // The app's own launcher may be run, as the members' instructions tell them; the folder it sits in holds the rules.
    `"${launcher}" "C:/App/kg.cjs" search x`, `& "${launcher}" a.js`, `cd work && "${launcher}" a.js`, '"$HIVE_NODE" a.js'
  ];
  for (const cmd of fine) assert.equal(judge(cmd).deny, false, cmd);
  for (const cmd of ['cat .vscode/tasks.json', 'echo hi > board.md', 'npm run build && git push', 'ls C:/Work/site/agents/godot']) assert.equal(judge(cmd, 'C:\\Work\\site').deny, false, cmd);
  assert.equal(judge('echo {} > ../../tasks.json', own, 'darwin').deny, false, 'the sandbox holds other platforms');
});
