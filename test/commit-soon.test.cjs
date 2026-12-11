'use strict';
// routeOnce used to run git add + git commit (two blocking process starts) inside every tick that
// routed a message. It now schedules ONE commit later; the change must still land in git.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const loadTs = require('./load-ts.cjs');
const { HiveManager } = loadTs('src/main/hive.ts');

const gitCount = (root) => Number(spawnSync('git', ['rev-list', '--count', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim());

test('commit coalesces several calls into one later commit that holds the change', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-csoon-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const hive = new HiveManager(() => home);
  await hive.ensureAgent({ id: 'a1', name: 'A', provider: 'claude', cwd: home });
  const root = path.join(home, 'hive');
  await hive.flushCommits();
  const before = gitCount(root);
  fs.writeFileSync(path.join(root, 'marker.txt'), 'x');
  hive.commit('first', 50);
  hive.commit('second', 50);
  assert.equal(gitCount(root), before, 'nothing is committed synchronously');
  await hive.flushCommits();
  assert.equal(gitCount(root), before + 1, 'one commit for both calls');
  assert.match(spawnSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).stdout, /marker\.txt/);
});

const office = async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-csoon-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const hive = new HiveManager(() => home);
  await hive.ensureAgent({ id: 'a1', name: 'A', provider: 'claude', cwd: home });
  await hive.flushCommits();
  const root = path.join(home, 'hive');
  return { hive, root, git: (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' }).stdout };
};

test('a commit names everything that was folded into it', async (t) => {
  const { hive, root, git } = await office(t);
  fs.writeFileSync(path.join(root, 'm.txt'), 'x');
  hive.commit('first', 20);
  hive.commit('second', 20);
  await hive.flushCommits();
  assert.equal(git('log', '-1', '--format=%B').trim(), 'first (+1 more)\n\nsecond');
});

test('private files stay out when the ignore rules go missing between the request and the commit', async (t) => {
  for (const atExit of [false, true]) {
    const { hive, root, git } = await office(t);
    const before = gitCount(root);
    const rules = fs.readFileSync(path.join(root, '.gitignore'), 'utf8');
    hive.commit('asked while the rules were there', 30);
    fs.writeFileSync(path.join(root, '.gitignore'), 'fleet.json\n');
    fs.mkdirSync(path.join(root, 'agents', 'human'), { recursive: true });
    fs.writeFileSync(path.join(root, 'agents', 'human', 'private.md'), 'the owner');
    if (atExit) hive.commitOnExit(); else await hive.flushCommits();
    assert.equal(gitCount(root), before, 'skipped');
    fs.writeFileSync(path.join(root, '.gitignore'), rules);
    fs.writeFileSync(path.join(root, 'ok.txt'), 'x');
    await hive.flushCommits();
    hive.commit('rules are back', 20);
    await hive.flushCommits();
    assert.match(git('ls-files'), /ok\.txt/, 'the next commit takes in what was skipped');
    assert.equal(git('log', '--all', '--format=%h', '--', 'agents/human', 'agents/a1/memory.md').trim(), '', 'never in history');
  }
});

test('a held lock is waited for, and a commit cut off half way is finished at exit', async (t) => {
  const { hive, root, git } = await office(t);
  const lock = path.join(root, '.git', 'index.lock');
  fs.writeFileSync(path.join(root, 'locked.txt'), 'x');
  fs.writeFileSync(lock, '');
  setTimeout(() => fs.rmSync(lock, { force: true }), 150);
  hive.commit('while locked', 10);
  await hive.flushCommits();
  assert.match(git('ls-files'), /locked\.txt/);

  fs.writeFileSync(path.join(root, 'half.txt'), 'x');
  fs.writeFileSync(lock, '');
  hive.commit('half way', 10);
  await new Promise((r) => setTimeout(r, 60)); // running, held by the lock
  fs.rmSync(lock, { force: true });
  hive.commitOnExit();
  assert.match(git('log', '-1', '--format=%s', '--', 'half.txt'), /half way/);
  await hive.flushCommits();
  assert.equal(git('status', '--porcelain').trim(), '');
});

test('an app that quits right after a change still has it in history', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-csoon-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const r = spawnSync(process.execPath, ['-e', `
    const { HiveManager } = require('./test/load-ts.cjs')('src/main/hive.ts');
    const hive = new HiveManager(() => process.env.OFFICE);
    hive.ensureHive();
    require('node:fs').writeFileSync(require('node:path').join(process.env.OFFICE, 'hive', 'last.txt'), 'x');
    hive.commit('last words');
    process.exit(0);`], { cwd: path.join(__dirname, '..'), encoding: 'utf8', env: { ...process.env, OFFICE: home } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(spawnSync('git', ['ls-files'], { cwd: path.join(home, 'hive'), encoding: 'utf8' }).stdout, /last\.txt/);
});

test('commits run in order and a later change is not lost', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-csoon-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const hive = new HiveManager(() => home);
  await hive.ensureAgent({ id: 'a1', name: 'A', provider: 'claude', cwd: home });
  const root = path.join(home, 'hive');
  fs.writeFileSync(path.join(root, 'one.txt'), '1');
  hive.commit('one', 20);
  await new Promise((r) => setTimeout(r, 200)); // first commit is running or done
  fs.writeFileSync(path.join(root, 'two.txt'), '2');
  hive.commit('two', 20);
  await hive.flushCommits();
  const status = spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).stdout;
  assert.equal(status.trim(), '', 'everything is committed');
});
