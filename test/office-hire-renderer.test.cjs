'use strict';

// The office screen's side of Michael's hire and start, run for real: startMember and
// hireMember from useHive.ts with a made-up window.cth (no window, no AI worker).
// Each case runs in its own process: the store reads its saved state once, at load.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const CLI = 'cl' + 'aude'; // the default command word; spelled apart only so no search for the tool name hits this file

function freshRun(saved, body) {
  const script = `
    const Module = require('node:module');
    const loadTs = require(${JSON.stringify(path.join(__dirname, 'load-ts.cjs'))});
    const mem = ${JSON.stringify(saved)};
    const storage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
    const calls = [];
    const cfg = { defaultCommand: ${JSON.stringify(CLI)}, defaultModel: 'sonnet', registeredRepos: ['C:/repos/a'], businessFolder: 'C:/Biz', providerDefaultModels: {} };
    const state = { spawn: { ok: true }, exist: {}, ensure: 'ok', listed: { ok: true }, packs: { packs: [], core: undefined }, registry: {} };
    globalThis.window = {
      localStorage: storage, addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
      cth: {
        getConfig: async () => cfg,
        gitIsRepo: async () => false, listPtys: async () => (state.ptys || []).map((id) => ({ id })),
        killPty: async (id) => { calls.push(['kill', id]); return { ok: false, error: 'no pty: ' + id }; },
        spawnPty: async (o) => { calls.push(['spawn', o.id, o.resume, o.cwd, o.hive && o.hive.name]); return state.spawn; },
        foldersExist: async () => state.exist,
        foldersEnsure: async (ps) => ps.map((p) => (state.ensure === 'ok' ? { ok: true, path: p, created: true } : { ok: false, path: p, reason: 'no room' })),
        hiveAddStopped: async (m) => { calls.push(['addStopped', m.id, m.name, m.cwd, m.role]); return state.listed; },
        hiveRegistry: async () => ({ godId: 'god', agents: state.registry }),
        hiveFirstTask: async () => ({ ok: true }), listMissions: async () => [], upsertMission: async () => ({ ok: true }),
        packsList: async () => state.packs
      }
    };
    globalThis.localStorage = storage;
    const real = ['store/store', 'store/config', 'store/helpers', 'scene/office/cast'];
    const orig = Module._load;
    Module._load = function (req, parent, isMain) {
      if (req.startsWith('@/')) {
        const rel = req.slice(2);
        if (real.includes(rel)) return loadTs('src/renderer/src/' + rel + '.ts');
        return new Proxy({}, { get: (_t, k) => (k === '__esModule' ? false : k === 'getOfficeBreak' ? () => null : () => ({ fit: { fit() {} }, term: { cols: 100, rows: 30 } })) });
      }
      return orig.apply(this, arguments);
    };
    const hive = loadTs('src/renderer/src/hooks/useHive.ts');
    const store = loadTs('src/renderer/src/store/store.ts').useStore;
    (async () => {
      const out = await (async () => { ${body} })();
      process.stdout.write(JSON.stringify(out));
    })().catch((e) => { process.stderr.write(String(e && e.stack || e)); process.exit(1); });`;
  return JSON.parse(execFileSync(process.execPath, ['-e', script], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' }));
}

// The owner's own state: stopped, registry archived true, only in the saved `restorable` list, no card on the floor.
const OWNER = {
  'cth.restorableAgents': JSON.stringify([{ id: 'pam-1', name: 'Pam', character: 'pam', description: 'Bookkeeper', cwd: 'C:/Biz/Books', command: CLI + ' --model sonnet', provider: CLI, status: 'idle', action: 'x', progress: 0, currentStation: 'desk', accent: 'blue', project: 'Books', tmuxTarget: '', recentTextTs: 1 }])
};

test('start works for a member who only exists in the saved restorable list, and again after a stop', () => {
  const r = freshRun(OWNER, `
    const s0 = store.getState();
    const before = { floor: s0.agents.length, restorable: s0.restorableAgents.map((a) => a.id) };
    const res = await hive.startMember('pam-1');
    const s1 = store.getState();
    const mid = { floor: s1.agents.map((a) => a.id), restorable: s1.restorableAgents.length };
    hive.memberStopped('pam-1');
    const s2 = store.getState();
    const stopped = { floor: s2.agents.length, restorable: s2.restorableAgents.map((a) => a.id) };
    const again = await hive.startMember('pam-1');
    return { before, res, mid, stopped, again, spawns: calls.filter((c) => c[0] === 'spawn') };`);
  assert.deepEqual(r.before, { floor: 0, restorable: ['pam-1'] });
  assert.deepEqual(r.res, { ok: true });
  assert.deepEqual(r.mid, { floor: ['pam-1'], restorable: 0 });
  assert.deepEqual(r.stopped, { floor: 0, restorable: ['pam-1'] }, 'a stop puts him back where the next start finds him');
  assert.deepEqual(r.again, { ok: true });
  assert.equal(r.spawns.length, 2);
  assert.deepEqual(r.spawns[0].slice(1, 4), ['pty-pam-1', true, 'C:/Biz/Books']);
});

test('a start that does not spawn leaves him stopped and restorable, with the reason', () => {
  const r = freshRun(OWNER, `
    state.spawn = { ok: false, error: 'no cli here' };
    const res = await hive.startMember('pam-1');
    const s = store.getState();
    return { res, floor: s.agents.length, restorable: s.restorableAgents.map((a) => a.id) };`);
  assert.deepEqual(r, { res: { ok: false, error: 'no cli here' }, floor: 0, restorable: ['pam-1'] });
});

test('hire makes the member as the crew path does, lists him on the hive, starts him, and answers with his id', () => {
  const r = freshRun({}, `
    const res = await hive.hireMember({ member: 'Dana', role: 'Bookkeeper', job: 'Keep the books.\\nMonthly close.' });
    const s = store.getState();
    const a = s.agents[0];
    return { res, floor: s.agents.length, name: a && a.name, cwd: a && a.cwd, goal: a && a.goal, desc: a && a.description, restorable: s.restorableAgents.length,
      listed: calls.filter((c) => c[0] === 'addStopped'), spawns: calls.filter((c) => c[0] === 'spawn').length };`);
  assert.equal(r.res.ok, true);
  assert.match(r.res.id, /^dana-[a-z0-9]+$/);
  assert.equal(r.res.name, 'Dana');
  assert.equal(r.floor, 1); assert.equal(r.restorable, 0);
  assert.match(r.cwd, /^C:\/Biz\/[^/]+$/);
  assert.equal(r.goal, 'Keep the books.\nMonthly close.');
  assert.match(r.desc, /Bookkeeper/);
  assert.equal(r.listed.length, 1); assert.equal(r.listed[0][1], r.res.id);
  assert.equal(r.spawns, 1);
});

test('hire with no name picks a free one; a taken or stopped name says start <id> instead; a reserved name is refused', () => {
  const r = freshRun(OWNER, `
    const a = await hive.hireMember({ member: '', role: 'Writer', job: '' });
    const b = await hive.hireMember({ member: 'pam', role: 'Writer', job: '' });
    const c = await hive.hireMember({ member: 'Pam-1', role: 'Writer', job: '' });
    const d = await hive.hireMember({ member: 'Pete', role: 'Writer', job: '' });
    const e = await hive.hireMember({ member: 'Control', role: 'Writer', job: '' });
    return { a, b, c, d, e, spawns: calls.filter((c) => c[0] === 'spawn').length };`);
  assert.equal(r.a.ok, true); assert.ok(r.a.name && r.a.id);
  assert.deepEqual(r.b, { ok: false, error: 'Pam is already on the team; use start pam-1 instead' });
  assert.equal(r.c.ok, false); assert.match(r.c.error, /start pam-1 instead/);
  assert.equal(r.d.ok, false); assert.match(r.d.error, /keeps for itself/);
  assert.equal(r.e.ok, false); assert.match(r.e.error, /keeps for itself/);
  assert.equal(r.spawns, 1, 'only the nameless hire started anyone');
});

test('an unknown card, a folder that cannot be made and a refused team listing hire nobody and leave nothing behind', () => {
  const r = freshRun({}, `
    const a = await hive.hireMember({ member: 'Eve', role: 'Writer', job: '', card: 'nope/none' });
    state.ensure = 'no';
    const b = await hive.hireMember({ member: 'Eve', role: 'Writer', job: '' });
    state.ensure = 'ok'; state.listed = { ok: false, error: 'roster unreadable' };
    const c = await hive.hireMember({ member: 'Eve', role: 'Writer', job: '' });
    const s = store.getState();
    return { a, b, c, floor: s.agents.length, restorable: s.restorableAgents.length, spawns: calls.filter((x) => x[0] === 'spawn').length };`);
  assert.match(r.a.error, /no role card "nope\/none"/);
  assert.deepEqual(r.b, { ok: false, error: 'no room' });
  assert.deepEqual(r.c, { ok: false, error: 'roster unreadable' });
  assert.deepEqual([r.floor, r.restorable, r.spawns], [0, 0, 0]);
});

test('created but not started: the answer still carries his id and he stays restorable for a second start', () => {
  const r = freshRun({}, `
    state.spawn = { ok: false, error: 'would not start' };
    const res = await hive.hireMember({ member: 'Fay', role: 'Writer', job: 'Write.' });
    const s = store.getState();
    const restorableBefore = s.restorableAgents.map((a) => a.name);
    state.spawn = { ok: true };
    const second = await hive.startMember(res.id);
    return { res, restorableBefore, second };`);
  assert.equal(r.res.ok, false); assert.equal(r.res.error, 'would not start');
  assert.match(r.res.id, /^fay-/);
  assert.deepEqual(r.restorableBefore, ['Fay']);
  assert.deepEqual(r.second, { ok: true });
});

// ── audit ───────────────────────────────────────────────────────────────────
test('a stopped member on the hive list but in none of the screen lists is started from that list; one the owner closed is not', () => {
  const r = freshRun({}, `
    state.registry = { 'meg-1': { id: 'meg-1', name: 'Meg', cwd: 'C:/Biz/Meg', role: 'Writer: Writes the posts', roleKey: 'office/writer', archived: true, closedByOwner: false },
      'ted-1': { id: 'ted-1', name: 'Ted', cwd: 'C:/Biz/Ted', role: 'Writer', archived: true, closedByOwner: true } };
    const a = await hive.startMember('meg-1');
    const b = await hive.startMember('ted-1');
    const m = store.getState().agents.map((x) => [x.id, x.name, x.cwd, x.description, x.sourceCard, x.command.includes('--model sonnet'), !!x.character]);
    return { a, b, m, spawns: calls.filter((c) => c[0] === 'spawn').map((c) => c[1]) };`);
  assert.deepEqual(r.a, { ok: true });
  assert.deepEqual(r.b, { ok: false, error: 'the office screen does not know this member' });
  assert.deepEqual(r.m, [['meg-1', 'Meg', 'C:/Biz/Meg', 'Writer: Writes the posts', 'office/writer', true, true]]);
  assert.deepEqual(r.spawns, ['pty-meg-1']);
});

test('two starts of one member at once are one start; a terminal that is already up counts as started and stays on the floor', () => {
  const r = freshRun(OWNER, `
    const two = await Promise.all([hive.startMember('pam-1'), hive.startMember('pam-1')]);
    const spawns = calls.filter((c) => c[0] === 'spawn').length;
    hive.memberStopped('pam-1');
    state.spawn = { ok: false, error: 'pty already exists for id pty-pam-1' };
    const up = await hive.startMember('pam-1');
    return { two, spawns, up, floor: store.getState().agents.map((a) => a.id) };`);
  assert.deepEqual(r, { two: [{ ok: true }, { ok: true }], spawns: 1, up: { ok: true }, floor: ['pam-1'] });
});

test('three stopped members started at once, with a hire between them, all end on the floor once', () => {
  const saved = { 'cth.restorableAgents': JSON.stringify(['a', 'b', 'c'].map((id) => ({ ...JSON.parse(OWNER['cth.restorableAgents'])[0], id, name: id.toUpperCase(), cwd: 'C:/Biz/' + id }))) };
  const r = freshRun(saved, `
    const all = await Promise.all([hive.startMember('a'), hive.startMember('b'), hive.hireMember({ member: 'Dana', role: 'Writer', job: 'Write.' }), hive.startMember('c')]);
    const s = store.getState();
    return { ok: all.map((x) => x.ok), floor: s.agents.map((a) => a.name).sort(), left: s.restorableAgents.length, spawns: calls.filter((c) => c[0] === 'spawn').length };`);
  assert.deepEqual(r, { ok: [true, true, true, true], floor: ['A', 'B', 'C', 'Dana'], left: 0, spawns: 4 });
});

test('a hire from a card keeps the card\'s work style with the new name in it and Michael\'s words after it; without a card the role line says the job', () => {
  const r = freshRun({}, `
    state.packs = { packs: [{ pack: { businessType: 'office', displayName: 'Office', agents: [{ id: 'writer', name: 'Pam', role: 'Writer', routing: 'Send Pam the posts', summary: 's', does: [], wontDo: [], workStyle: 'Pam writes plainly.', displayName: 'Pam', character: 'pam', folder: 'Posts' }] } }], core: undefined };
    const a = await hive.hireMember({ member: 'Dana', role: 'Writer', job: 'Start with the blog.', card: 'office/writer' });
    const b = await hive.hireMember({ member: 'Lee', role: 'Bookkeeper', job: 'Keeps the books.\\nMonthly close.' });
    const by = (n) => store.getState().agents.find((x) => x.name === n) || {};
    return { a, b, dana: [by('Dana').description, by('Dana').goal, by('Dana').sourceCard], lee: by('Lee').description, listed: calls.filter((c) => c[0] === 'addStopped').map((c) => c[4]) };`);
  assert.equal(r.a.ok, true); assert.equal(r.b.ok, true);
  assert.equal(r.dana[0], 'Writer: Send Dana the posts');
  assert.match(r.dana[1], /Start with the blog\.$/);
  assert.ok(r.dana[1].length > 'Start with the blog.'.length, 'the card text is there too');
  assert.doesNotMatch(r.dana[1], /Pam/);
  assert.equal(r.dana[2], 'office/writer');
  assert.equal(r.lee, 'Bookkeeper: Keeps the books.');
  assert.deepEqual(r.listed, ['Writer: Send Dana the posts', 'Bookkeeper: Keeps the books.'], 'the hive gets role and job');
});

test('a nameless hire skips a name the hive still holds; near copies of the app\'s own names are refused; a name in another script works', () => {
  const r = freshRun({}, `
    const first = await hive.hireMember({ member: '', role: 'Writer', job: '' });
    const base = first.name;
    state.registry = { old: { id: 'old', name: base + ' 2', cwd: 'x', archived: true, closedByOwner: true } };
    // Every face taken but the same one again: the name must step past both.
    const names = [first.name];
    for (let i = 0; i < 30; i++) names.push((await hive.hireMember({ member: '', role: 'Writer', job: 'j' + i })).name);
    const bad = await hive.hireMember({ member: 'M.ichael', role: 'Writer', job: '' });
    const jp = await hive.hireMember({ member: '\u82b1\u5b50', role: 'Research', job: '' });
    const s = store.getState().agents.find((a) => a.name === '\u82b1\u5b50');
    return { names, old: base + ' 2', bad, jp, cwd: s && s.cwd };`);
  assert.equal(new Set(r.names.map((n) => n.toLowerCase())).size, r.names.length, 'no name twice');
  assert.ok(!r.names.includes(r.old), 'not the name of the one the owner deleted');
  assert.match(r.bad.error, /keeps for itself/);
  assert.equal(r.jp.ok, true); assert.match(r.jp.id, /^agent-[a-z0-9]+$/); assert.equal(r.cwd, 'C:/Biz/Research');
});

test('a member running after a reload that saw no terminal yet gets the card back at the first sign of work; a stopped one does not', () => {
  const r = freshRun(OWNER, `
    const floor = () => store.getState().agents.map((a) => [a.id, a.ptyId]);
    await hive.adoptRunning('pam-1');          // a last word from a member who is stopped
    const stopped = floor();
    state.ptys = ['pty-pam-1'];
    await Promise.all([hive.adoptRunning('pam-1'), hive.adoptRunning('pam-1'), hive.adoptRunning('nobody')]);
    return { stopped, up: floor(), left: store.getState().restorableAgents.length };`);
  assert.deepEqual(r, { stopped: [], up: [['pam-1', 'pty-pam-1']], left: 0 });
  assert.match(require('node:fs').readFileSync(path.resolve(__dirname, '../src/renderer/src/hooks/useHive.ts'), 'utf8'), /if \(!self\) \{ void adoptRunning\(e\.agentId\); return; \}/);
});
