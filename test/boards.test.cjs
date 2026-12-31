'use strict';

/**
 * Boards (dbm4): the jobs a manager's helpers post at <manager folder>/boards/<job>/.
 * Main lists them read only; the Boards view opens a file as a file tab, which
 * main reads only inside the office or a member's folder.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { listBoards } = loadTs('src/main/boards.ts');
const { readAskFile } = loadTs('src/main/fs.ts');
const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');

function office() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'boards-test-'));
  const mk = (rel, text = '# x\n') => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
  return { root, mk };
}

test('boards lists every member\'s jobs, newest first, with files in order and the report flag', async () => {
  const { root, mk } = office();
  mk('mccool/boards/old-job/plan.md'); mk('mccool/boards/old-job/scout-1.md'); mk('mccool/boards/old-job/report.md'); mk('mccool/boards/old-job/notes.txt');
  mk('nick/boards/new-job/plan.md'); mk('nick/boards/new-job/builder-1.md'); mk('nick/boards/new-job/scout-2.md'); mk('nick/boards/new-job/scout-1.md');
  const past = new Date(Date.now() - 3_600_000);
  for (const f of ['plan', 'scout-1', 'report']) fs.utimesSync(path.join(root, 'mccool/boards/old-job', `${f}.md`), past, past);
  fs.utimesSync(path.join(root, 'mccool/boards/old-job'), past, past);
  const jobs = await listBoards([{ id: 'mccool', cwd: path.join(root, 'mccool') }, { id: 'nick', cwd: path.join(root, 'nick') }, { id: 'none', cwd: path.join(root, 'none') }]);
  assert.deepEqual(jobs.map((j) => `${j.manager}/${j.slug}`), ['nick/new-job', 'mccool/old-job']);
  assert.deepEqual(jobs[0].files.map((f) => f.name), ['plan.md', 'scout-1.md', 'scout-2.md', 'builder-1.md']);
  assert.equal(jobs[0].hasReport, false);
  assert.equal(jobs[1].hasReport, true);
  assert.deepEqual(jobs[1].files.map((f) => f.name), ['plan.md', 'scout-1.md', 'report.md'], 'notes.txt is not a board file');
  assert.equal(await listBoards([]).then((j) => j.length), 0, 'no members, no boards');
});

test('boards never lists through a link out of the member\'s folder', async (t) => {
  const { root, mk } = office();
  mk('outside/secret/plan.md');
  mk('mccool/boards/real/plan.md');
  try { fs.symlinkSync(path.join(root, 'outside/secret'), path.join(root, 'mccool/boards/linked'), 'junction'); }
  catch { t.diagnostic('no links here'); }
  const jobs = await listBoards([{ id: 'mccool', cwd: path.join(root, 'mccool') }]);
  assert.deepEqual(jobs.map((j) => j.slug), ['real']);
});

test('a board file opens only inside the folders; a path outside them is refused', async () => {
  const { root, mk } = office();
  const inside = mk('mccool/boards/job/plan.md', '# Plan\n');
  const outside = mk('elsewhere/plan.md', '# Not yours\n');
  const roots = [path.join(root, 'mccool')];
  const ok = await readAskFile(inside, roots);
  assert.equal(ok.ok, true);
  assert.equal(ok.kind, 'markdown');
  assert.deepEqual(await readAskFile(outside, roots), { ok: false, error: 'not found' });
  assert.deepEqual(await readAskFile(path.join(root, 'mccool/boards/../../elsewhere/plan.md'), roots), { ok: false, error: 'not found' });
});

test('the Boards view is wired: tab, view, list call, empty line, refresh', () => {
  assert.match(read('src/renderer/src/shell/TopBar.tsx'), /views\.map\(\(v\) => tab\(v, t\(`floorView\.\$\{v\}`\)\)\)/);
  assert.match(read('src/renderer/src/App.tsx'), /floorView === 'boards' && <BoardsView \/>/);
  assert.match(read('src/main/index.ts'), /ipcMain\.handle\('boards:list'/);
  assert.match(read('src/preload/index.ts'), /ipcRenderer\.invoke\('boards:list'\)/);
  const view = read('src/renderer/src/components/BoardsView.tsx');
  assert.match(view, /setInterval\(load, 3000\)/);
  assert.match(view, /openFileTab\(\{ id: f\.path/);
  const en = JSON.parse(read('src/renderer/src/i18n/locales/en.json'));
  assert.equal(en.floorView.boards, 'Boards');
  assert.match(en.boards.empty, /manager uses helpers/);
  assert.equal(en.memoryGraph, undefined);
  assert.equal(en.floorView.graph, undefined);
  for (const gone of ['src/renderer/src/components/MemoryGraphPanel.tsx', 'src/renderer/src/components/memoryGraph']) assert.equal(fs.existsSync(path.resolve(__dirname, '..', gone)), false, gone);
});

test('boards also lists a member\'s boards in the office folder (agents/<id>/boards), once per job', async () => {
  const { root, mk } = office();
  mk('work/mccool/boards/a/plan.md'); mk('office/agents/mccool/boards/b/plan.md');
  const home = path.join(root, 'office/agents/mccool');
  const jobs = await listBoards([{ id: 'mccool', cwd: path.join(root, 'work/mccool'), home }]);
  assert.deepEqual(jobs.map((j) => j.slug).sort(), ['a', 'b']);
  const same = await listBoards([{ id: 'mccool', cwd: home, home }]);
  assert.deepEqual(same.map((j) => j.slug), ['b'], 'the same folder twice lists once');
});
