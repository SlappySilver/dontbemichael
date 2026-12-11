'use strict';
// Runs the REAL store, useHive and owner sends against a fake main process, in
// its own process: `node quiet-office.cjs <scenario>` prints what happened.
// Only React's scheduler, the terminal widget and window.cth are stand-ins.
const path = require('node:path');
const Module = require('node:module');
const loadTs = require('../load-ts.cjs');
const scenario = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, ms = 20_000) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await sleep(25); return ok(); };

// The few hooks useHive and zustand use, for one component that never unmounts.
let slots = []; let at = 0; let queued = false; let render = () => {};
const rerender = () => { if (!queued) { queued = true; setImmediate(() => { queued = false; render(); }); } };
const react = {
  useRef: (v) => (slots[at++] ??= { current: v }),
  useEffect(fn, deps) {
    const i = at++; const prev = slots[i];
    if (prev && deps && deps.length === prev.deps.length && deps.every((d, k) => Object.is(d, prev.deps[k]))) return;
    slots[i] = { deps, fn, old: prev, run: true };
  },
  useSyncExternalStore(subscribe, get) { const i = at++; slots[i] ??= { off: subscribe(rerender) }; return get(); },
  useDebugValue() {}, useCallback: (f) => f, useMemo: (f) => f(), useState: (v) => [v, () => {}]
};
const mount = (hook) => {
  render = () => { at = 0; hook(); for (const s of slots) if (s?.run) { s.run = false; s.old?.clean?.(); s.old = undefined; s.clean = s.fn(); } };
  render();
};

const mem = {};
const storage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
const team = Array.from({ length: 15 }, (_, i) => ({ id: `m${i}`, name: `Member ${i}`, ptyId: `pty-m${i}`, command: 'claude', cwd: '/x', status: 'idle' }));
// The story (office-story.cjs): an office folder, and on the second run what the window saved there.
const home = process.argv[3]; const saved = home && path.join(home, 'window.json'); const again = !!saved && require('node:fs').existsSync(saved);
mem['cth.agents'] = JSON.stringify([{ id: 'god', name: 'Michael', isGod: true, ptyId: 'pty-god', command: 'claude', cwd: '/x' }, ...team.map((a) => (home && a.id === 'm3' ? { ...a, command: 'claude --model opus', model: 'opus' } : a))]);
if (again) Object.assign(mem, JSON.parse(require('node:fs').readFileSync(saved, 'utf8')));
let qr = '';

const spawnOpts = []; let saySay = null; const said = []; const spawns = []; const typed = []; const hooks = new Set(); const stoppedFns = new Set();
const ptys = new Map(); let failStart = false; let throwStart = false; let asked = 0;
const line = {};
const cth = {
  listPtys: async () => [...ptys.values()],
  spawnPty: async (o) => {
    spawns.push(o.id); spawnOpts.push(o);
    await sleep(60);
    if (throwStart) throw new Error('main is gone');
    if (failStart) return { ok: false, error: 'no engine here' };
    ptys.set(o.id, { id: o.id, pid: 100 + spawns.length, hasOutput: true, lastOutputAt: Date.now() });
    return { ok: true, cwd: o.cwd };
  },
  writePty: async (id, data) => {
    if (!ptys.has(id)) return { ok: false, error: 'no pty' };
    if (data !== '\r') { line[id] = (line[id] ?? '') + data; return { ok: true }; }
    if (line[id]) {
      typed.push({ id, text: line[id] }); line[id] = '';
      const agentId = id.replace(/^pty-/, '');
      for (const f of hooks) { f({ agentId, event: 'UserPromptSubmit' }); setTimeout(() => f({ agentId, event: 'Stop' }), 50); }
    }
    return { ok: true };
  },
  ownerAsk: async ({ text }) => ({ ok: true, id: `q${++asked}`, workOrder: `ORDER ${text}` }),
  onPhoneSay: (f) => { saySay = f; return () => {}; },
  phoneSaid: (r) => { said.push(r); },
  ownerDelivered: async () => ({ ok: true }),
  onHiveHookEvent: (f) => { hooks.add(f); return () => hooks.delete(f); },
  onAgentsStopped: (f) => { stoppedFns.add(f); return () => stoppedFns.delete(f); },
  agentsStopped: async () => [], hiveRegistry: async () => ({ agents: {} }), hiveInbox: async () => [],
  controlSnapshot: async () => ({}), connectorsPendingRestarts: async () => [], getConfig: async () => config,
  rosterReadSync: () => null, harnessHomeSync: () => null
};
globalThis.localStorage = storage;
globalThis.self = globalThis;
globalThis.CustomEvent ??= class {};
globalThis.window = {
  localStorage: storage, addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, setTimeout, setInterval, clearTimeout, clearInterval,
  cth: new Proxy(cth, { get: (t, k) => t[k] ?? (String(k).startsWith('on') ? () => () => {} : async () => undefined) })
};

const stubs = {
  ...(home ? { electron: { app: { getPath: () => home }, Notification: class { show() {} static isSupported() { return false; } } }, 'qrcode-generator': () => ({ addData: (u) => { qr = u; }, make() {}, createSvgTag: () => '' }) } : {}),
  ...(scenario === 'composer' ? {} : { react }),
  '@/components/terminalPool': { acquireTerminal: () => ({ fit: { fit() {} }, term: { cols: 100, rows: 30 } }), resetTerminal() {}, disposeTerminal() {}, isTerminalAutomationSafe: () => true, hasTerminalDraft: () => false },
  '@/i18n': { __esModule: true, default: { t: (k) => k } },
  '@/components/OfficeBreakNotice': { getOfficeBreak: () => null },
  '@/shell/useNeedsYou': { ENGINE_READY_EVENT: 'ready' },
  '@/shell/seedStarterJobs': { seedStarterJobs: async () => ({}) }
};
const load = Module._load;
Module._load = function (request, ...rest) {
  if (stubs[request]) return stubs[request];
  if (request.endsWith('.css')) return {};
  if (request.startsWith('@/')) {
    const fs = require('node:fs');
    const base = `src/renderer/src/${request.slice(2)}`;
    return loadTs([`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((f) => fs.existsSync(path.resolve(__dirname, '../..', f))) ?? base);
  }
  return load.call(this, request, ...rest);
};

const config = { onboardingComplete: true, harnessHome: '/x', businessTeamStarted: true, businessTeam: [{ id: 'm0' }], businessTeamRetry: ['m1'], research: { on: true } };
const { useStore } = loadTs('src/renderer/src/store/store.ts');
const useHive = (c) => loadTs('src/renderer/src/hooks/useHive.ts').useHive(c);
const { sendToMichael } = loadTs('src/renderer/src/shell/ownerSend.ts');
const st = () => useStore.getState();
const god = () => typed.filter((x) => x.id === 'pty-god').map((x) => x.text);
const open = async () => { // App.tsx does both at open
  mount(() => useHive(config));
  st().reconcileWithLivePtys((await cth.listPtys()).map((p) => p.id));
  await until(() => st().godStatus !== 'checking', 1000);
};

const run = {
  // The bottom bar with nobody on the floor and a note typed: can it be sent?
  async composer() {
    console.error = () => {};
    globalThis.document = { getElementById: () => null, documentElement: { getAttribute: () => null }, addEventListener() {}, body: {} };
    window.matchMedia = () => ({ matches: false, addEventListener() {} });
    Object.assign(useStore.getInitialState(), { agents: [], drafts: { god: 'hello' } }); // what a server render reads
    const { BottomBar } = loadTs('src/renderer/src/shell/BottomBar.tsx');
    const html = require('react-dom/server').renderToStaticMarkup(require('react').createElement(BottomBar));
    const send = html.match(/<button[^>]*>(?:Send|shell\.send)/)?.[0] ?? null;
    return { found: !!send, disabled: / disabled/.test(send ?? '') };
  },
  async boot() {
    const first = st().godStatus;
    const t0 = Date.now(); await open(); const knownAfter = Date.now() - t0;
    await sleep(6000); // longer than every boot timer and the 5 s restart poll
    return { first, knownSoon: knownAfter < 500, spawns, status: st().godStatus, restorable: st().restorableAgents.length };
  },
  async one() { await open(); await sendToMichael('god', 'hello', []); await until(() => god().length > 0); await sleep(5500); return { spawns, god: god(), left: st().messageQueues.god?.length ?? 0, status: st().godStatus }; },
  async early() { mount(() => useHive(config)); await sendToMichael('god', 'early', []); await until(() => god().length > 0); return { spawns, god: god() }; },
  async two() { await open(); await Promise.all([sendToMichael('god', 'first', []), sendToMichael('god', 'second', [])]); await until(() => god().length > 1); await sleep(1500); return { spawns, god: god() }; },
  async slow() { await open(); await sendToMichael('god', 'first', []); await until(() => spawns.length > 0); await sendToMichael('god', 'second', []); await until(() => god().length > 1); return { spawns, god: god() }; },
  async answer() { await open(); st().wakeMichael(); st().wakeMichael(); await until(() => st().godStatus === 'ready'); await sleep(1500); return { spawns, status: st().godStatus }; },
  async fail() {
    failStart = true; await open(); await sendToMichael('god', 'keep me', []); await until(() => st().godStatus === 'failed');
    const r = { spawns: [...spawns], status: st().godStatus, error: st().godStartError, queue: st().messageQueues.god?.length ?? 0, disk: JSON.parse(mem['cth.messageQueues']).god?.length ?? 0 };
    failStart = false; st().requestMichaelStart(); await until(() => god().length > 0);
    return { ...r, then: god() };
  },
  async throws() { throwStart = true; await open(); await sendToMichael('god', 'keep me', []); await until(() => st().godStatus === 'failed', 4000); return { status: st().godStatus, error: st().godStartError, queue: st().messageQueues.god?.length ?? 0 }; },
  async reload() { ptys.set('pty-god', { id: 'pty-god', pid: 7, hasOutput: true, lastOutputAt: 1 }); await open(); await sendToMichael('god', 'still here', []); await until(() => god().length > 0); await sleep(1500); return { spawns, god: god(), status: st().godStatus, cards: st().agents.filter((a) => a.isGod).length }; },
  // Reloaded between his start and his card being saved.
  async midstart() {
    mem['cth.agents'] = undefined; useStore.setState({ agents: [] });
    ptys.set('pty-god', { id: 'pty-god', pid: 7, hasOutput: true, lastOutputAt: 1 });
    st().enqueueMessage('god', 'sent before the reload'); await open(); await until(() => god().length > 0);
    return { spawns, god: god() };
  },
  // A new office with a team picked in setup: opened, it starts nobody; his
  // first start brings the team once, his next one does not.
  async fresh() {
    Object.assign(config, { businessTeamStarted: undefined, businessTeam: [], businessTeamRetry: undefined });
    cth.updateConfig = async (p) => Object.assign(config, p);
    cth.researchPrepare = async () => ({ ok: true, cwd: '/r' });
    mem['cth.agents'] = undefined; useStore.setState({ agents: [] });
    const boot = { ...config }; // the window's own copy stays as it was at open
    cth.getConfig = async () => config;
    mount(() => useHive(boot)); await sleep(2500); const atOpen = [...spawns];
    st().wakeMichael(); await until(() => spawns.length > 1); await sleep(300);
    for (const id of [...ptys.keys()]) ptys.delete(id);
    useStore.setState({ agents: [], godStatus: 'asleep' });
    st().wakeMichael(); await until(() => spawns.length > 2); await sleep(1500);
    return { atOpen, spawns };
  },
  // The phone's message while Michael sleeps: the real bridge, the real send; he starts once and gets it once.
  async phone() {
    const { usePhoneBridge } = loadTs('src/renderer/src/hooks/usePhoneBridge.ts');
    mount(() => { useHive(config); usePhoneBridge(); });
    st().reconcileWithLivePtys([]); await until(() => st().godStatus !== 'checking', 1000);
    const asleep = { status: st().godStatus, spawns: spawns.length };
    saySay({ id: 'p1', text: 'from the phone' }); saySay({ id: 'p1', text: 'from the phone' }); // a resend is one message
    await until(() => god().length > 0); await sleep(1500);
    return { asleep, spawns, god: god(), said };
  },
  // Members started the ways that exist: each passes its card; opening starts none.
  async members() {
    await open(); const atOpen = spawns.length;
    const a = { id: 'crew1', name: 'Crew One', command: 'claude', cwd: '/x', sourceCard: 'makers/webbuilder', status: 'idle' };
    st().addRestorableAgent(a);
    const { startMember } = loadTs('src/renderer/src/hooks/useHive.ts');
    const res = await startMember('crew1');
    return { atOpen, res, hive: spawnOpts.find((o) => o.id === 'pty-crew1')?.hive ?? null, stillRestorable: st().restorableAgents.some((x) => x.id === 'crew1') };
  },
  async story() { return require('./office-story.cjs')({ cth, ptys, spawns, spawnOpts, typed, mem, config, st, sleep, until, mount, home, again, qr: () => qr }); },
  async died() {
    await open(); await sendToMichael('god', 'one', []); await until(() => god().length > 0);
    ptys.delete('pty-god'); for (const f of stoppedFns) f([{ agentId: 'god', isMichael: true, exitCode: 1, signal: null, at: Date.now() }]);
    await sleep(1500); const quiet = spawns.length;
    const s = sendToMichael('god', 'two', []); await until(() => spawns.length > 1); for (const f of stoppedFns) f([]); await s;
    await until(() => god().length > 1); return { quiet, spawns, god: god() };
  }
};
console.warn = console.log = () => {};
run[scenario]().then((r) => { process.stdout.write(JSON.stringify(r)); process.exit(0); }, (e) => { process.stderr.write(String(e?.stack ?? e)); process.exit(1); });
