'use strict';
// Platform seams on Windows (docs/designs/windows-11-installer.md, item 3): the
// one Mac only launcher gets a Windows path, and the five seams that already
// branch for Windows keep doing so.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');
const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');

test('the five already branched seams keep their Windows paths', async () => {
  // Value: protects=Windows keeps working where it already did; fails_when=a refactor drops a win32 branch; why_new=CEO review audit (spec review corrected); seam=none
  const procKill = read('src/main/procKill.ts');
  assert.match(procKill, /if \(process\.platform === 'win32'\) \{\n\s+if \(known\) hardKillTree\(pid\);\n\s+close\(\);/, 'kill uses taskkill on Windows, never ps');
  assert.match(procKill, /taskkill/);
  assert.match(read('src/main/memory.ts'), /spawnSync\('where', \['mempalace'\]/, 'mempalace lookup uses where on Windows');
  assert.match(read('src/main/docText.ts'), /if \(process\.platform !== 'darwin'\) \{\n\s+return \{\n\s+kind: 'unreadable',\n\s+reason: `\.\$\{ext\} files can only be read on a Mac for now/);
  const { macOcr } = loadTs('src/main/macOcr.ts');
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'win32' });
  try {
    assert.deepEqual(await macOcr('C:\\x.png', 'image'), { ok: false, reason: 'unsupported' });
  } finally {
    Object.defineProperty(process, 'platform', real);
  }
  const hive = read('src/main/hive.ts');
  // Antigravity's hook command carried this seam until it was removed (owner,
  // 2026-11-11); Gemini's carries the same branch.
  assert.match(hive, /command: process\.platform === 'win32'\n\s+\? this\.nodeRunUnquoted\(shim\)/, 'hook commands run the shim through node on Windows');
});

test('every stop of a terminal ends what it started too', () => {
  // Value: protects=a stopped member or hidden run leaves no server behind; fails_when=a stop closes only the terminal
  for (const [file, stops] of [['src/main/pty.ts', 2], ['src/main/hiddenClaude.ts', 1]]) {
    const src = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    assert.equal((src.match(/\.kill\(\)/g) ?? []).length, stops, file);
    assert.equal((src.match(/endTree\([\w.]+\.pid, \(\) => [\w.]+\.kill\(\)\)/g) ?? []).length, stops, file);
  }
});
