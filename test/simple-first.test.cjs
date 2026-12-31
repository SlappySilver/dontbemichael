// Simple first (owner, 2026-12-31): a new office shows little, and tools open with use.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const loadTs = require('./load-ts.cjs');

const { toolsEarned, cleanTools } = loadTs('src/shared/tools.ts');
const { shortcutFor, viewsOpen } = loadTs('src/renderer/src/shell/shortcuts.ts');
const { rankFound } = loadTs('src/renderer/src/shell/quickFindRank.ts');
const { parseDiff, newFileDiff } = loadTs('src/shared/diff.ts');
const { projectForHire } = loadTs('src/shared/projects.ts');

test('tools open with the work that needs them, and never by themselves', () => {
  assert.deepEqual(toolsEarned({ tasks: 0, done: 0, boards: 0, projects: 0 }), []);
  assert.deepEqual(toolsEarned({ tasks: 1, done: 0, boards: 0, projects: 0 }), ['tasks']);
  assert.deepEqual(toolsEarned({ tasks: 9, done: 4, boards: 1, projects: 1 }), ['tasks', 'changes', 'boards']);
  assert.deepEqual(toolsEarned({ tasks: 9, done: 5, boards: 1, projects: 1 }), ['tasks', 'changes', 'pulse', 'boards']);
  assert.deepEqual(cleanTools(['boards', 'junk', 'tasks', 'tasks', 7]), ['tasks', 'boards']);
  assert.deepEqual(cleanTools('tasks'), []);
  assert.match(fs.readFileSync(path.resolve(__dirname, '../src/main/config.ts'), 'utf8'), /focus: OPS_STANDUP_FOCUS,\s*enabled: false/, 'no hourly job in a new office');
});

test('shortcuts follow the tabs on show and leave terminals alone', () => {
  const press = (key, more = {}) => ({ key, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, ...more });
  const o = { mac: false, inTerminal: false, tools: ['changes'] };
  assert.deepEqual(viewsOpen([]), ['office']);
  assert.deepEqual(shortcutFor(press('2'), o), { do: 'view', view: 'changes' });
  assert.equal(shortcutFor(press('3'), o), null, 'no tab, no shortcut');
  assert.deepEqual(shortcutFor(press('k'), o), { do: 'find' });
  assert.equal(shortcutFor(press('k'), { ...o, inTerminal: true }), null);
  assert.equal(shortcutFor(press('k', { ctrlKey: false }), o), null);
  assert.equal(shortcutFor(press('k', { altKey: true }), o), null, 'AltGr types a letter');
  assert.deepEqual(shortcutFor(press('k', { ctrlKey: false, metaKey: true }), { ...o, mac: true }), { do: 'find' });
});

test('find: every word counts, and a name that starts with it comes first', () => {
  const all = [{ key: 'a', label: 'Settings', rank: 2 }, { key: 'b', label: 'Offsets', rank: 0 }, { key: 'c', label: 'Pam', more: 'Front desk', rank: 0 }, { key: 'd', label: 'José', rank: 0 }];
  assert.deepEqual(rankFound(all, 'set').map((x) => x.key), ['a', 'b']);
  assert.deepEqual(rankFound(all, 'desk pam').map((x) => x.key), ['c']);
  assert.deepEqual(rankFound(all, 'jose').map((x) => x.key), ['d']);
  assert.deepEqual(rankFound(all, 'pam zzz'), []);
});

test('a diff is read by its counts, so odd lines never pass for headers', () => {
  const [f, g, h] = parseDiff([
    'diff --git a/a.sql b/a.sql', 'index 1..2 100644', '--- a/a.sql', '+++ b/a.sql', '@@ -1,3 +1,2 @@ top',
    ' keep', '--- a comment', '-gone', '+++ odd', '\\ No newline at end of file',
    'diff --git "a/caf\\303\\251.txt" "b/caf\\303\\251.txt"', 'new file mode 100644', '--- /dev/null', '+++ "b/caf\\303\\251.txt"', '@@ -0,0 +1 @@', '+hi',
    'diff --git a/x y.png b/x y.png', 'Binary files a/x y.png and b/x y.png differ', ''
  ].join('\n'));
  assert.deepEqual([f.path, f.added, f.removed, f.lines.map((l) => l.kind).join()], ['a.sql', 1, 2, 'hunk,same,del,del,add']);
  assert.deepEqual([g.path, g.state, g.added], ['café.txt', 'new', 1]);
  assert.deepEqual([h.path, h.binary], ['x y.png', true]);
  assert.equal(newFileDiff('n', 'a\r\nb\r\n').added, 2);
  assert.equal(newFileDiff('n', '').added, 0);
});

test('someone who builds things works in the project folder; everyone else in their own', () => {
  const one = [{ id: 'a', name: 'Shop', folder: '/shop', goal: 'g' }];
  const two = [...one, { id: 'b', name: 'Blog', folder: '/blog', goal: 'g' }];
  assert.equal(projectForHire(one, 'makers/engineer').id, 'a');
  assert.equal(projectForHire(two, 'makers/engineer', 'Fix the blog header').id, 'b');
  assert.equal(projectForHire(two, 'makers/engineer', 'Something'), undefined, 'never a guess between two');
  assert.equal(projectForHire(one, 'core/oscar'), undefined);
});

test('changes: work not committed, new files and commits, on a real folder', async () => {
  const { projectChanges } = loadTs('src/main/projectChanges.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vo-changes-'));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { cwd: dir });
  try {
    assert.deepEqual(await projectChanges(path.join(dir, 'gone')), { ok: false, why: 'no-folder' });
    git('init', '-q');
    fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
    const first = await projectChanges(dir);
    assert.equal(first.ok, true, 'before the first commit');
    assert.deepEqual(first.files.map((f) => [f.path, f.state]), [['a.txt', 'new']]);
    git('add', '.'); git('commit', '-qm', 'start');
    fs.writeFileSync(path.join(dir, 'a.txt'), 'two\n');
    fs.writeFileSync(path.join(dir, 'b.bin'), Buffer.from([1, 0, 2]));
    const now = await projectChanges(dir);
    assert.deepEqual(now.files.map((f) => [f.path, f.state, f.binary, f.added, f.removed]), [['a.txt', 'changed', false, 1, 1], ['b.bin', 'new', true, 0, 0]]);
    assert.deepEqual(now.commits.map((c) => c.subject), ['start']);
    const past = await projectChanges(dir, now.commits[0].hash);
    assert.deepEqual(past.files.map((f) => [f.path, f.state]), [['a.txt', 'new']]);
    assert.equal((await projectChanges(dir, '--output=x')).ok, false, 'only a commit id reaches git');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the floor holds fifteen cubicles, none touching, before the grid takes over', () => {
  const { planStudio, cubicles, PACKED } = loadTs('src/renderer/src/scene/studio/layout.ts');
  const team = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, sourceCard: 'makers/engineer', character: 'andy' }));
  assert.equal(PACKED.length, 15);
  for (const n of [37, 48, 60]) {
    const plan = planStudio([{ id: 'god', isGod: true }, ...team(n)]);
    assert.equal(plan.compact, false, `${n} people`);
    const cubs = cubicles(plan);
    assert.equal(cubs.length, Math.ceil(n / 4));
    assert.equal(new Set(cubs.map((c) => `${c.box.x},${c.box.y}`)).size, cubs.length, 'one place each');
    for (const [i, a] of cubs.entries()) for (const b of cubs.slice(i + 1)) {
      const apart = a.box.x + a.box.w <= b.box.x || b.box.x + b.box.w <= a.box.x || a.box.y + a.box.d <= b.box.y || b.box.y + b.box.d <= a.box.y;
      assert.ok(apart, `${a.spot} and ${b.spot}`);
    }
    // A saved spot in the way of the rows never makes two share a place.
    const moved = cubicles(plan, { [cubs[0].spot]: { x: -3, y: -8 } });
    assert.equal(new Set(moved.map((c) => `${c.box.x},${c.box.y}`)).size, cubs.length);
  }
  assert.equal(planStudio(team(61)).compact, true);
});
