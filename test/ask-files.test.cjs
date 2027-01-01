'use strict';

/**
 * Ask me cards open the files a question names (docs/designs/ask-me-open-file.md;
 * owner, 2026-10-04). The path is agent written, so main opens it in the default
 * app only when it is an allowlisted document whose CANONICAL path sits inside
 * the office or a team member's folder; anything else is shown in Finder, and
 * revealing never launches an app bundle.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { isFileSpan, kindOf, fileTitle, OPEN_EXTENSIONS } = loadTs('src/shared/askFiles.ts');
const { askFileVerdict, askFileRootsFor, resolveAskFileRoots } = loadTs('src/main/fs.ts');
const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');

test('only code spans with a known file ending are files; money, emails and domains never are', () => {
  // Value: protects=cards show rows only for real files; fails_when=detection goes back to any dot ending; why_new=37 of 54 spans in a real ledger were not files; seam=none
  for (const s of ['Sales/Weekly summary 2026-09-26.md', 'Draft blog post.md', 'HR/Team list.xlsx', 'notes.TXT', '~/Reports/q3.pdf', 'export.csv', 'data.json', 'Old sheet.xls']) {
    assert.equal(isFileSpan(s), true, s);
  }
  for (const s of ['$1,234.50', '$23.59', '29', 'ops@example.com', 'from:billing@example.com', 'example.com', 'enrichment.ai', 'Example.IT', 'v0.1.0', 'npm run build', '']) {
    assert.equal(isFileSpan(s), false, s);
  }
  const q = '**Review the checklist.** It is `Quality/Cleanup checklist.md`: `29` merges, `$1,687.50` paid, mail `ops@example.com`.\n\n```\ncat `skip.md`\n```\nAgain: `Quality/Cleanup checklist.md` and `Sales/Forecast.xlsx`.';
  assert.equal(kindOf('a.MD'), 'markdown');
  assert.equal(kindOf('a.xls'), 'excel');
  assert.equal(kindOf('a.zip'), 'file');
  assert.equal(fileTitle('Quality/Cleanup checklist for owner.md'), 'Cleanup checklist for owner');
  assert.equal(OPEN_EXTENSIONS.has('xls'), false, 'old Excel can carry macros: shown, never opened (eng R2)');
});

test('main opens only allowlisted documents inside the roots, judged on the canonical path', async (t) => {
  // Value: protects=an agent named path opens only a safe document inside the office folders; fails_when=safeResolve, the canonical extension check or the allowlist is dropped; why_new=no code opened agent paths before; seam=none
  // .native, like main: on Windows it spells the temp folder out in full, not as RUNNER~1.
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'md-askfiles-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const office = path.join(base, 'office');
  const team = path.join(office, 'Marketing');
  const outside = path.join(base, 'outside');
  fs.mkdirSync(team, { recursive: true });
  fs.mkdirSync(outside);
  fs.mkdirSync(path.join(office, 'Tool.app'));
  fs.mkdirSync(path.join(office, 'Folder.pdf'));
  fs.writeFileSync(path.join(office, 'Plan.md'), '# plan');
  fs.writeFileSync(path.join(office, 'Old.xls'), 'x');
  fs.writeFileSync(path.join(office, 'run.command'), 'echo hi');
  fs.writeFileSync(path.join(team, 'Draft blog.md'), 'draft');
  fs.writeFileSync(path.join(outside, 'secret.pdf'), 'x');
  fs.symlinkSync(path.join(office, 'Tool.app'), path.join(office, 'notes.md'));
  fs.symlinkSync(path.join(outside, 'secret.pdf'), path.join(office, 'leak.pdf'));
  fs.symlinkSync(path.join(office, 'gone.md'), path.join(office, 'dangling.md'));
  const roots = [office, team];
  const v = async (p) => (await askFileVerdict(p, roots)).verdict;

  assert.equal(await v('Plan.md'), 'open');
  assert.equal(await v(path.join(office, 'Plan.md')), 'open', 'an absolute path inside the office folder');
  assert.equal(await v('Draft blog.md'), 'open', 'found in the raising team member folder');
  assert.equal((await askFileVerdict('Draft blog.md', roots)).path, path.join(team, 'Draft blog.md'));
  assert.equal(await v('Old.xls'), 'reveal', 'xls is shown, not opened (eng R2)');
  assert.equal(await v('run.command'), 'reveal');
  assert.equal(await v('Tool.app'), 'reveal');
  assert.equal(await v('Folder.pdf'), 'reveal', 'a folder named like a document is not a regular file');
  assert.equal(await v('notes.md'), 'reveal', 'a link named notes.md that lands on an app is judged as the app');
  assert.equal(await v('leak.pdf'), 'missing', 'a link leaving the office folder is neither opened nor shown');
  assert.equal(await v(path.join(outside, 'secret.pdf')), 'missing', 'an absolute path outside every root is neither opened nor shown');
  assert.equal(await v('../outside/secret.pdf'), 'missing', 'a .. escape is neither opened nor shown');
  assert.equal(await v('dangling.md'), 'missing');
  assert.equal(await v('Moved away.md'), 'missing');
  assert.equal(await v('Plan.md\0x'), 'missing');
  assert.equal(await askFileVerdict('Plan.md', []).then((r) => r.verdict), 'missing', 'no roots, nothing opens');
  // An office reached through a link: its real path names the same file.
  const linked = path.join(base, 'office-link');
  fs.symlinkSync(office, linked);
  assert.equal((await askFileVerdict(path.join(office, 'Plan.md'), [linked])).verdict, 'open', 'the real path of a linked office');

  // A card's batch resolves each root once and must judge every path the same way.
  const batch = await resolveAskFileRoots(roots);
  for (const p of ['Plan.md', 'Draft blog.md', 'Old.xls', 'notes.md', 'leak.pdf', '../outside/secret.pdf', 'dangling.md', 'Moved away.md']) {
    assert.deepEqual(await askFileVerdict(p, batch), await askFileVerdict(p, roots), p);
  }
  assert.equal((await askFileVerdict('Plan.md', await resolveAskFileRoots([path.join(base, 'no such folder'), office]))).verdict, 'open', 'a missing root is skipped');
});

test('a file or folder whose name starts with two dots is inside the office, not outside it', async (t) => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'md-askfiles-dots-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const office = path.join(base, 'office');
  fs.mkdirSync(path.join(office, '..archive'), { recursive: true });
  fs.writeFileSync(path.join(office, '..archive', 'Plan.md'), '# plan');
  fs.writeFileSync(path.join(office, '..draft.md'), 'draft');
  fs.writeFileSync(path.join(base, 'secret.md'), 'x');
  const v = async (p) => (await askFileVerdict(p, [office])).verdict;

  assert.equal(await v('..archive/Plan.md'), 'open');
  assert.equal(await v(path.join(office, '..archive', 'Plan.md')), 'open', 'named by its absolute path');
  assert.equal(await v('..draft.md'), 'open');
  assert.equal(await v('../secret.md'), 'missing', 'a real step out of the office is still refused');
  assert.equal(await v(path.join(base, 'secret.md')), 'missing');
});

test('files are looked for in the office, then the raiser, the assignee and the rest of the team', () => {
  // Value: protects=Open looks in the right folders first and never in Michael's or his assistant's; fails_when=root order, the unknown id filter or the god and assistant rule changes; why_new=roots moved into a pure helper; seam=none
  const P = (p) => path.resolve(p); // an absolute path on this platform
  const agents = {
    michael: { cwd: P('/w/hive'), isGod: true },
    helper: { cwd: P('/w/assistant'), isAssistant: true },
    ada: { cwd: P('/w/office/Sales') },
    ben: { cwd: P('/w/office/Marketing') },
    cy: { cwd: P('/w/office/Ops') },
    twin: { cwd: P('/w/office/Sales') },
    blank: { cwd: '  ' }
  };
  assert.deepEqual(askFileRootsFor(P('/w/office'), agents, { raisedBy: 'cy', assignee: 'ben' }),
    [P('/w/office'), P('/w/office/Ops'), P('/w/office/Marketing'), P('/w/office/Sales')], 'office, raiser, assignee, then the others, each once');
  assert.deepEqual(askFileRootsFor(P('/w/office'), agents, { raisedBy: 'nobody', assignee: 42 }),
    [P('/w/office'), P('/w/office/Sales'), P('/w/office/Marketing'), P('/w/office/Ops')], 'unknown ids are dropped');
  assert.deepEqual(askFileRootsFor(P('/w/office'), agents, { raisedBy: 'michael', assignee: 'helper' }),
    [P('/w/office'), P('/w/office/Sales'), P('/w/office/Marketing'), P('/w/office/Ops')], 'Michael and his assistant never add a folder');
  assert.deepEqual(askFileRootsFor(undefined, { ada: { cwd: P('/w/office') }, ben: { cwd: P('/w/office') } }, null), [P('/w/office')]);
  // Research's desk holds raw web pages: it never widens Open (red team, third ship).
  assert.deepEqual(askFileRootsFor(P('/w/office'), { ada: { cwd: P('/w/office/Sales') }, research: { cwd: P('/w/research-desk') } }, { raisedBy: 'research', assignee: 'research' }),
    [P('/w/office'), P('/w/office/Sales')], 'never Research\'s desk');
  assert.deepEqual(askFileRootsFor(P('/w/office'), {}, undefined), [P('/w/office')]);
});

test('revealing a path never opens it, and the IPC re-checks an Ask me file before opening', () => {
  // Value: protects=an agent printed Tool.app is shown in Finder, not launched; fails_when=revealPath opens anything again; why_new=fs:revealPath had no directory rule (eng R4), then never opens (owner D12); seam=none
  const main = read('src/main/index.ts');
  assert.match(main, /shell\.showItemInFolder\(st\.path\);\n\s+return \{ ok: true \};/, 'test/reveal-target.test.cjs');
  // Open runs the check again in main; a document that will not open is shown instead.
  assert.match(main, /ipcMain\.handle\('fs:openAskFile'[\s\S]*?const r = await askFileVerdict\(p, askFileRoots\(who\)\);[\s\S]*?if \(r\.verdict === 'open' && !\(await shell\.openPath\(r\.path\)\)\)[\s\S]*?shell\.showItemInFolder\(r\.path\);/);
  assert.match(main, /function askFileRoots\(who: unknown\): string\[\] \{\n\s+const cfg = readConfig\(\);\n\s+const office = cfg\.businessFolder \?\? legacyBusinessFolder\(cfg\.officeFolder\);\n\s+\/\/ gstack-shortcut\(dec-150d1c26[\s\S]*?return askFileRootsFor\(office, agents, who\);/);
  assert.match(main, /ipcMain\.handle\('fs:askFiles'[\s\S]*?const roots = await resolveAskFileRoots\(askFileRoots\(who\)\);/, 'one realpath per root per card');
});

test('the open card, Task detail and Michael\'s replies show chips in place of paths; strings exist in every language', () => {
  // Value: protects=a named file opens from where it is mentioned, on every card; fails_when=a surface goes back to rows or drops the chip; why_new=rows were replaced by chips (open-file-tab.md, R2); seam=none
  const tab = read('src/renderer/src/components/AskMeTab.tsx');
  assert.match(tab, /<FileText source=\{open\.q\} who=\{\{ raisedBy: open\.raisedBy, assignee:/, 'the open card');
  const kanban = read('src/renderer/src/components/TasksKanban.tsx');
  assert.match(kanban, /<FileText source=\{qaShown\?\.\[i\]\?\.q \?\? e\.q\} who=\{\{ raisedBy: e\.raisedBy, assignee: qaAssignee \}\} checks=\{qaFiles\[e\.raisedBy \?\? ''\] \?\? \{\}\} \/>/, 'Task detail, one check per card');
  // The check runs over the text the card shows, options and parts included (ask-me-options.md).
  assert.match(kanban, /const qaShown = useMemo\(\(\) => task\.humanQA\?\.map\(\(e\) => \(\{ \.\.\.e, q: askAsText\(e\.q, readAskShape\(e\)\) \}\)\), \[task\.humanQA\]\);\s*const qaFiles = useAskFileChecks\(qaShown, qaAssignee\);/);
  const dock = read('src/renderer/src/shell/MichaelDock.tsx');
  assert.match(dock, /<FileText source=\{boldFirst\(text\)\} who=\{\{ raisedBy: 'god' \}\} \/>/, 'replies, notes included');
  assert.equal(fs.existsSync(path.resolve(__dirname, '..', 'src/renderer/src/components/AskFileRows.tsx')), false, 'no rows left');
  const chip = read('src/renderer/src/components/FileChip.tsx');
  assert.match(chip, /background: 'var\(--cth-neutral-soft\)'/, 'soft chip (DD1)');
  assert.match(chip, /if \(missing\) \{\n\s+return \(\n\s+<span/, 'Not found is text, not a button');
  for (const file of ['FileChip.tsx', 'FileTabView.tsx']) {
    // Value: protects=Linux and Windows never read "Finder", the Mac's file manager; fails_when=the folder wording is keyed to Windows alone again, so Linux reads "Show in Finder"; why_new=Linux showed the Mac wording; seam=source pin
    assert.match(read(`src/renderer/src/components/${file}`), /const win = window\.cth\.platform !== 'darwin';/, `${file}: only a Mac says Finder`);
  }
  assert.match(chip, /catch \{\n\s+for \(const p of chunk\) out\[p\] = \{ verdict: 'reveal', tab: false, path: p \};/, 'a failed check leaves a working chip');
  for (const loc of ['en']) {
    const a = JSON.parse(read(`src/renderer/src/i18n/locales/${loc}.json`)).askMe;
    for (const k of ['fileOpen', 'fileReveal', 'fileRevealWindows', 'fileNotFound']) assert.ok(a[k], `${loc} ${k}`);
    for (const k of ['fileOpenLabel', 'fileRevealLabel', 'fileRevealLabelWindows']) assert.match(a[k], /\{\{name\}\}/, `${loc} ${k}`);
    assert.doesNotMatch(JSON.stringify(a), /[–—]/, `${loc}: no dashes`);
  }
});

test('a file named without its ending opens from its chip when the office holds it (owner, 2026-10-19)', async (t) => {
  // Value: protects=the Open chip for an ask that names a file by its title, like Dwight's `First contact follow up draft 2026-10-19` for the .md in Sales; fails_when=a name with no ending stays plain text although the file is there, an amount, address or name with no file becomes a chip, or a name reaches outside the office's folders; why_new=the chip needed a file ending before; seam=none; no_claim=the rendered chip (FileText pins and a live look)
  const A = loadTs('src/shared/askFiles.ts');
  const { askFileByName } = loadTs('src/main/fs.ts');
  const q = '**Dwight needs two decisions.** The follow up draft is in the Sales folder as `First contact follow up draft 2026-10-19`. It costs `$1,200` for `IQM`; write to `ann@example.com`.\n```\n`not a file`\n```';
  assert.deepEqual(A.askFileNames(q), ['First contact follow up draft 2026-10-19', 'IQM'], 'amounts, addresses and fenced code are never looked up');

  // The real path: Windows CI's temp folder comes back in its short 8.3 form (RUNNER~1).
  const office = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ask-names-')));
  t.after(() => fs.rmSync(office, { recursive: true, force: true }));
  const sales = path.join(office, 'Sales');
  fs.mkdirSync(sales);
  fs.writeFileSync(path.join(sales, 'First contact follow up draft 2026-10-19.md'), '# Draft\n');
  fs.writeFileSync(path.join(sales, 'Plan.docx'), 'x');
  fs.writeFileSync(path.join(sales, 'Plan.md'), 'x');
  const outside = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ask-names-out-')));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.writeFileSync(path.join(outside, 'Secret.md'), 'x');
  const roots = await resolveAskFileRoots([office, sales]);

  const found = await askFileByName('First contact follow up draft 2026-10-19', roots);
  assert.equal(found.path, fs.realpathSync(path.join(sales, 'First contact follow up draft 2026-10-19.md')), "found in the raiser's folder");
  assert.equal(found.verdict, 'open');
  assert.equal(found.tab, true, 'Markdown opens in an office tab');
  assert.equal((await askFileByName('Sales/First contact follow up draft 2026-10-19', roots)).verdict, 'open', 'a folder before the name works too');
  assert.equal((await askFileByName('Plan', roots)).path.endsWith('Plan.md'), true, 'Markdown is tried first');
  assert.equal(await askFileByName('IQM', roots), null, 'no file: the name stays plain text');
  assert.equal(await askFileByName(`../${path.basename(outside)}/Secret`, roots), null, 'never outside the office');
  assert.equal(await askFileByName(path.join(outside, 'Secret'), roots), null, 'a full path outside the office is not opened either');

  const shown = A.withNamedFiles(q, { 'First contact follow up draft 2026-10-19': found.path, 'not a file': '/nope' });
  assert.match(shown, /```\n`not a file`\n```/, 'fenced code is left as written');
});

test('a code span named like an object built-in stays as written next to a found file', () => {
  // Value: protects=the words of a reply that names a file and also a code word such as `constructor`; fails_when=a span is looked up on the found table's prototype and shows "function Object() { [native code] }"; why_new=bug fix; seam=none; no_claim=the lookup in main
  const A = loadTs('src/shared/askFiles.ts');
  const reply = 'Nick changed the `constructor` and its `toString`, wrote it up in `Release notes`, and checked `__proto__` and `valueOf`.';
  assert.deepEqual(A.askFileNames(reply), ['constructor', 'toString', 'Release notes', '__proto__', 'valueOf'], 'each span is a name to look up');
  // FileText builds the found table this way from main's answer: only the file that is there.
  const found = Object.fromEntries([['Release notes', '/o/Release notes.md']]);
  assert.equal(
    A.withNamedFiles(reply, found),
    'Nick changed the `constructor` and its `toString`, wrote it up in `/o/Release notes.md`, and checked `__proto__` and `valueOf`.'
  );
});

test('FileText looks names up and Michael names files by full path with their ending', () => {
  // Value: protects=the wiring of the name lookup into every place questions show, and the owner-approved rule change (D1, 2026-10-19); fails_when=FileText stops looking names up or rendering the swapped text, or the rule drops back to "file names"; why_new=new behavior; seam=none; no_claim=Michael following the rule (prompt, not evaluated)
  const chip = fs.readFileSync(path.resolve(__dirname, '../src/renderer/src/components/FileChip.tsx'), 'utf8');
  assert.match(chip, /const lookup = window\.cth\.askFileNames as typeof window\.cth\.askFileNames \| undefined;\n    if \(!names\.length \|\| !lookup\) return;/, 'a window without the lookup keeps the names as text, never crashes');
  assert.match(chip, /void lookup\(names, \{ raisedBy, assignee \}\)/);
  assert.match(chip, /<MarkdownPreview source=\{shown\}/);
  const main = fs.readFileSync(path.resolve(__dirname, '../src/main/index.ts'), 'utf8');
  assert.match(main, /ipcMain\.handle\('fs:askFileNames'[\s\S]{0,600}askFileByName\(n, roots\)/);
  const hive = fs.readFileSync(path.resolve(__dirname, '../src/main/hive.ts'), 'utf8');
  assert.match(hive, /put only a file in backticks, by its full path with its file ending, so the owner can open it/);
});

test('a full folder path in a code span is a chip that shows the folder, and stays text when the office does not hold it', async (t) => {
  // Value: protects=an ask that says where to save a file gives the owner a button to the folder, not a path to copy; fails_when=only spans with a file ending become chips, a slash command or amount becomes a chip, or a folder outside the office shows Not found instead of its path; why_new=Oscar's October statements card listed four folders as raw paths (owner, 2026-11-02); seam=none; no_claim=the rendered chip (source pins and a live look)
  const { isFolderSpan, folderTitle } = loadTs('src/shared/askFiles.ts');
  for (const s of ['/Users/me/Biz/Finance/2026/wise', '~/Biz/Finance', 'C:\\Biz\\Finance', '/Users/me/Harbor & Pine/Sales/']) assert.equal(isFolderSpan(s), true, s);
  for (const s of ['/compact', '/', '~/', 'apple', 'Finance/2026/wise', '/Users/me/report.md', '$1,234.50', 'ops@example.com', 'https://example.com/a', '']) assert.equal(isFolderSpan(s), false, s);
  assert.equal(folderTitle('/Users/me/Biz/Finance/2026/wise'), 'wise');
  assert.equal(folderTitle('/Users/me/Clients/acme.com/'), 'acme.com', 'a dot in a folder name is not an ending');
  const { chipPaths } = loadTs('src/renderer/src/markdown/chipPaths.ts');
  const card = 'Save them in the same folders as September:\n\n- Wise, now: `/Users/me/Biz/Finance/2026/wise`\n- Wells Fargo: `/Users/me/Biz/Finance/2026/wellsfargo`\n- If you have them, in `apple` and `interactiveBrokers` beside those. Run `/compact` first.';
  assert.deepEqual(chipPaths(card), ['/Users/me/Biz/Finance/2026/wise', '/Users/me/Biz/Finance/2026/wellsfargo']);
  // Main already shows a folder inside the office in Finder, and only there.
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'md-askfolders-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const office = path.join(base, 'office');
  fs.mkdirSync(path.join(office, 'Finance', '2026', 'wise'), { recursive: true });
  fs.mkdirSync(path.join(base, 'outside'));
  assert.equal((await askFileVerdict(path.join(office, 'Finance', '2026', 'wise'), [office])).verdict, 'reveal');
  assert.equal((await askFileVerdict(path.join(base, 'outside'), [office])).verdict, 'missing');
  const chip = read('src/renderer/src/components/FileChip.tsx');
  assert.match(chip, /if \(folder && checks\[p\]\?\.verdict === 'missing' && !gone\[p\]\) return <code>\{p\}<\/code>;/, 'a folder the office does not hold keeps its path as text');
  assert.match(chip, /const icon = folder \? 'folder' :/);
});

test('a link to a full path with spaces and no angle brackets still opens the file', () => {
  // Value: protects=the owner's Salesforce card, whose form link showed as raw text; fails_when=a spaced path link stays text, or a code span, a web link or a non-file target is changed; why_new=owner, 2026-11-12; seam=pure function plus the renderer pin; no_claim=paths holding brackets
  const { bracketSpacedPathLinks } = loadTs('src/shared/askFiles.ts');
  const card = 'Fill in the [certificate form](/Users/me/Dropbox/Admin_Erin/Email attachments/Compliance Certification.pdf) with Moblize.it LLC.';
  assert.equal(bracketSpacedPathLinks(card), 'Fill in the [certificate form](</Users/me/Dropbox/Admin_Erin/Email attachments/Compliance Certification.pdf>) with Moblize.it LLC.');
  assert.equal(bracketSpacedPathLinks('[r](C:\\Shared Files\\Q3 report.xlsx)'), '[r](<C:\\Shared Files\\Q3 report.xlsx>)');
  // A home path, as agents often print it, and two links on one line each get their own brackets.
  assert.equal(bracketSpacedPathLinks('[plan](~/Documents/Q3 notes/plan v2.md) and [r](/Users/me/Q3 report.pdf)'), '[plan](<~/Documents/Q3 notes/plan v2.md>) and [r](</Users/me/Q3 report.pdf>)');
  for (const same of [
    '[r](/Users/me/report.md)',                          // no space: already a link
    '[r](</Users/me/Q3 report.md>)',                     // already bracketed
    '`[r](/Users/me/Q3 report.md)`',                     // code stays as written
    '```\n[r](/Users/me/Q3 report.md)\n```',
    '[r](https://example.com/a b.pdf)',                  // not a path
    '[r](/Users/me/Q3 notes)',                           // no file ending
    'see [r](/Users/me/Q3 report.md "title")'            // a title: not ours to guess
  ]) assert.equal(bracketSpacedPathLinks(same), same, same);
  assert.match(read('src/renderer/src/markdown/MarkdownPreview.tsx'), /\{bracketSpacedPathLinks\(source\)\}/);
});

test('a long agent line that opens a path link and never closes it does not stall the preview', () => {
  // Value: protects=the Markdown preview stays responsive on agent text with "](/" and no ")"; fails_when=the spaced link pattern backtracks quadratically again (two lazy runs around the space took 1.9 s on 120,000 characters); why_new=ship review 2026-11-13, the specialist and the adversarial pass both found it; seam=none; no_claim=the renderer's own frame budget
  const { bracketSpacedPathLinks } = loadTs('src/shared/askFiles.ts');
  const line = '[a](/' + 'ab '.repeat(100_000);
  const started = process.hrtime.bigint();
  assert.equal(bracketSpacedPathLinks(line), line, 'nothing to bracket: no closing ")"');
  // gstack-timing-ok: the quadratic pattern needed seconds here; a linear one needs about a millisecond, so 500 ms has a wide margin on a slow runner
  assert.ok(Number(process.hrtime.bigint() - started) / 1e6 < 500, 'linear in the line length');
  assert.equal(bracketSpacedPathLinks('see [a](/My Files/a.pdf) and [b](/x/b.pdf)'), 'see [a](</My Files/a.pdf>) and [b](/x/b.pdf)', 'a path with no space is left as written');
});
