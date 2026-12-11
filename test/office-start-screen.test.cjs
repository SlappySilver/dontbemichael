'use strict';

// The screen's side of office control (useHive.ts startMember, memberStopped)
// driven with the real store, the real respawn and a fake window.cth.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

const mem = new Map();
const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.localStorage = storage;
globalThis.self = globalThis; // xterm's browser bundles look for it
globalThis.window = { localStorage: storage, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };

const loadTs = require('./load-ts.cjs');
const disposed = [];
const real = Module._load;
Module._load = function (request, ...rest) {
  if (request === '@/components/terminalPool') {
    return {
      acquireTerminal: () => ({ fit: { fit() {} }, term: { cols: 90, rows: 25 } }), resetTerminal() {},
      disposeTerminal: (id) => disposed.push(id), isTerminalAutomationSafe: () => true, hasTerminalDraft: () => false
    };
  }
  if (request.startsWith('@/')) {
    const base = `src/renderer/src/${request.slice(2)}`;
    const ext = ['.ts', '.tsx', '/index.ts'].find((e) => fs.existsSync(path.resolve(__dirname, '..', base + e)));
    return loadTs(base + ext);
  }
  return request.endsWith('.css') ? {} : real.call(this, request, ...rest);
};
const { useStore } = loadTs('src/renderer/src/store/store.ts');
const { startMember, memberStopped } = loadTs('src/renderer/src/hooks/useHive.ts');

const pam = {
  id: 'pam-7', name: 'Pam', character: 'pam', cwd: 'C:/biz/pam', command: 'claude --model sonnet', model: 'sonnet',
  provider: 'claude', status: 'idle', action: '', accent: 'blue', description: 'Sales'
};
function floor(lists, spawn = async () => ({ ok: true })) {
  useStore.setState({ agents: [], archivedAgents: [], restorableAgents: [], ...lists });
  const calls = [];
  disposed.length = 0;
  window.cth = {
    getConfig: async () => ({}), hiveRegistry: async () => ({ agents: {} }), gitIsRepo: async () => true,
    killPty: async (id, o) => { calls.push(['kill', id, o]); return { ok: false, error: 'no pty' }; },
    spawnPty: async (o) => { calls.push(['spawn', o]); return spawn(o); }
  };
  return { spawned: () => calls.filter((c) => c[0] === 'spawn').map((c) => c[1]) };
}
const ids = (k) => useStore.getState()[k].map((a) => a.id);

test('a member nobody started this session starts with his own id, folder, command and model', async () => {
  const f = floor({ restorableAgents: [pam] });
  assert.deepEqual(await startMember('pam-7'), { ok: true });
  assert.equal(f.spawned().length, 1);
  const [s] = f.spawned();
  assert.deepEqual([s.id, s.cwd, s.command, s.args, s.resume, s.isolate], ['pty-pam-7', 'C:/biz/pam', 'claude', ['--model', 'sonnet'], true, false]);
  assert.deepEqual([s.hive.id, s.hive.name, s.hive.cwd], ['pam-7', 'Pam', 'C:/biz/pam']);
  assert.deepEqual([ids('agents'), ids('restorableAgents')], [['pam-7'], []]);
  const card = useStore.getState().agents[0];
  assert.deepEqual([card.ptyId, card.model, card.archived], ['pty-pam-7', 'sonnet', false]);
});

test('he starts in his own worktree', async () => {
  const f = floor({ restorableAgents: [{ ...pam, worktreePath: 'C:/wt/pam' }] });
  await startMember('pam-7');
  assert.equal(f.spawned()[0].cwd, 'C:/wt/pam');
});

test('during the start he is already on the floor, so a reload does not lose him', async () => {
  let during;
  floor({ restorableAgents: [pam] }, async () => { during = [ids('agents'), ids('restorableAgents')]; return { ok: true }; });
  await startMember('pam-7');
  assert.deepEqual(during, [['pam-7'], []]);
});

test('a start that fails or throws says why and leaves him startable', async () => {
  for (const spawn of [async () => ({ ok: false, error: 'folder missing' }), async () => { throw new Error('folder missing'); }]) {
    floor({ restorableAgents: [pam] }, spawn);
    assert.deepEqual(await startMember('pam-7'), { ok: false, error: 'folder missing' });
    assert.deepEqual([ids('agents'), ids('restorableAgents')], [[], ['pam-7']]);
  }
  floor({ archivedAgents: [{ ...pam, archived: true }] }, async () => ({ ok: false, error: 'x' }));
  await startMember('pam-7');
  assert.deepEqual([ids('agents'), ids('restorableAgents'), ids('archivedAgents')], [[], [], ['pam-7']], 'a closed one stays closed');
  assert.equal((await startMember('nobody')).ok, false);
});

test('a stopped member leaves the floor, others stay, and he starts again', async () => {
  const f = floor({ agents: [{ ...pam, ptyId: 'pty-pam-7', status: 'working' }, { ...pam, id: 'jim', name: 'Jim', ptyId: 'pty-jim' }] });
  memberStopped('pam-7');
  assert.deepEqual([ids('agents'), ids('restorableAgents')], [['jim'], ['pam-7']]);
  assert.deepEqual(disposed, ['pty-pam-7']);
  memberStopped('pam-7'); // told twice: nothing more
  assert.deepEqual([ids('agents'), ids('restorableAgents')], [['jim'], ['pam-7']]);
  assert.deepEqual(await startMember('pam-7'), { ok: true });
  assert.equal(f.spawned()[0].id, 'pty-pam-7');
  assert.deepEqual(ids('agents'), ['jim', 'pam-7']);
});
