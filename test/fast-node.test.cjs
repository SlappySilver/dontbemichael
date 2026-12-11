'use strict';

// A worker's hook and status line start the PC's own node when it has a new enough one
// (faster per call than the app's exe as Node), and keep the app's launcher otherwise.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const loadTs = require('./load-ts.cjs');

const { fastNode } = loadTs('src/main/fastNode.ts');
const { hookCommand, findGitBash } = loadTs('src/main/hookShell.ts');
const { HiveManager } = loadTs('src/main/hive.ts');

const WIN = process.platform === 'win32';
const deps = (over) => ({ env: { PATH: ['/a', '/b'].join(path.delimiter) }, platform: 'linux', exists: (p) => p === path.join('/b', 'node'), version: () => 'v22.1.0', adminOnly: () => true, ...over });

test('takes the first node on PATH when it is 18 or newer', () => {
  assert.equal(fastNode(deps()), path.join('/b', 'node'));
});

test('an old node, a missing node or a node that will not answer give null', () => {
  assert.equal(fastNode(deps({ version: () => 'v16.20.0', exists: (p) => p === path.join('/b', 'node2') || p === path.join('/a', 'node') })), null);
  assert.equal(fastNode(deps({ exists: () => false })), null);
  assert.equal(fastNode(deps({ exists: (p) => p === path.join('/c', 'node'), env: { PATH: '/c' }, version: () => null })), null);
});

test('a node in a folder a worker can write to, or in a relative folder, is never picked or started', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-plantednode-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, WIN ? 'node.exe' : 'node'), 'planted', { mode: 0o755 });
  const asked = [];
  const version = (p) => { asked.push(p); return 'v22.1.0'; };
  assert.equal(fastNode({ env: { PATH: [dir, '.', path.join('node_modules', '.bin')].join(path.delimiter) }, version }), null);
  assert.equal(fastNode(deps({ env: { PATH: '.' }, exists: () => true })), null, 'relative');
  const picked = fastNode({ env: { PATH: [dir, process.env.PATH].join(path.delimiter) }, version });
  assert.ok(picked === null || !picked.startsWith(dir), String(picked));
  assert.ok(!asked.some((p) => p.startsWith(dir)), 'not even asked its version');
});

for (const shell of WIN ? ['bash', 'powershell'] : ['bash']) {
  test(`${shell}: a hook whose node is gone still runs, on the app's launcher`, (t) => {
    const bin = shell === 'powershell' ? 'powershell.exe' : WIN ? findGitBash() : 'bash';
    if (!bin) return t.skip('no bash here');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "md-gone's-node-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const launcher = path.join(dir, WIN ? 'hive-node.cmd' : 'hive-node');
    fs.writeFileSync(launcher, WIN
      ? `@echo off\r\nset VIA=launcher\r\n"${process.execPath}" %*\r\n`
      : `#!/bin/sh\nVIA=launcher exec "${process.execPath}" "$@"\n`, { mode: 0o755 });
    const shim = path.join(dir, 'shim.cjs');
    fs.writeFileSync(shim, "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.stringify({via:process.env.VIA||'fast',got:s.trim(),opts:process.env.NODE_OPTIONS||'',args:process.argv.slice(2)})))");
    const run = (fast) => {
      const cmd = hookCommand(shell, fast, launcher, shim, '--status');
      const r = spawnSync(bin, shell === 'powershell' ? ['-NoProfile', '-Command', cmd] : ['-c', cmd], {
        input: 'deny?', encoding: 'utf8', env: { ...process.env, VIA: '', NODE_OPTIONS: '--no-warnings' }
      });
      assert.equal(r.status, 0, r.stderr);
      return JSON.parse(r.stdout);
    };
    assert.deepEqual(run(process.execPath), { via: 'fast', got: 'deny?', opts: '', args: ['--status'] });
    assert.deepEqual(run(path.join(dir, 'removed', 'node.exe')), { via: 'launcher', got: 'deny?', opts: '', args: ['--status'] });
  });
}

test('the hook and the status line command use the real node, and name the launcher to fall back to', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-fastnode-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const hive = new HiveManager(() => home);
  hive.ensureHive();
  const shim = path.join(home, 'hive', 'bin', 'cth-hook.cjs');
  const s = hive.hookSettings(shim, undefined, [], undefined, [], 'bash');
  const real = fastNode();
  const cmd = s.hooks.PreToolUse[0].hooks[0].command;
  const status = s.statusLine.command;
  for (const c of [cmd, status]) {
    assert.ok(c.includes('hive-node'), c);
    if (real) assert.ok(c.includes(real), c);
  }
  assert.ok(status.endsWith("--status"));
  // The safety rules ride on the shim, not the launcher: the seal and the sock still come from env.
  assert.ok(fs.readFileSync(shim, 'utf8').includes('HIVE_HOOK_SEAL'));
});
