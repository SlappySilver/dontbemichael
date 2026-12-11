'use strict';
// Measures the app's background work: one routeOnce() and one refreshOwnerRequests()
// on a fake 16-member office in a temp folder. Run: node tools/measure-app.cjs
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('../test/load-ts.cjs');
const { HiveManager } = loadTs('src/main/hive.ts');

const names = ['readdirSync', 'existsSync', 'readFileSync', 'statSync', 'lstatSync', 'rmSync', 'readdir', 'stat', 'openSync', 'writeFileSync'];
const counts = {};
for (const n of names) {
  const orig = fs[n];
  if (typeof orig !== 'function') continue;
  fs[n] = function (...a) { counts[n] = (counts[n] || 0) + 1; return orig.apply(this, a); };
}
const total = () => Object.values(counts).reduce((a, b) => a + b, 0);
const reset = () => { for (const k of Object.keys(counts)) delete counts[k]; };

function msg(i, from, to, god) {
  return JSON.stringify({ id: `m${i}-${from}`, from, to, act: 'inform', subject: `s${i}`, body: 'x'.repeat(200), created_at: new Date(Date.UTC(2026, 10, 1) + i * 60000).toISOString(), conversation: `c${i % 40}` });
}

(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-measure-'));
  const hive = new HiveManager(() => home);
  const ids = ['god'];
  for (let i = 1; i < 16; i++) ids.push('w' + i);
  for (const id of ids) await hive.ensureAgent({ id, name: id, provider: 'claude', cwd: home });
  const root = path.join(home, 'hive');
  // history: a few hundred filed messages per busy member, god's mail from the owner
  for (const id of ids) {
    const busy = id === 'god' || id <= 'w5';
    const n = busy ? 300 : 20;
    for (const [d, from, to] of [['inbox/.done', 'god', id], ['outbox/.sent', id, 'god']]) {
      const dir = path.join(root, 'agents', id, d);
      fs.mkdirSync(dir, { recursive: true });
      for (let i = 0; i < n; i++) fs.writeFileSync(path.join(dir, `${1000 + i}-m${i}.json`), msg(i, from, to));
    }
  }
  const godDone = path.join(root, 'agents', 'god', 'inbox', '.done');
  for (let i = 0; i < 300; i++) fs.writeFileSync(path.join(godDone, `h${i}.json`), msg(i + 9000, 'human', 'god'));
  const logLines = Array.from({ length: 550 }, (_, i) => JSON.stringify({ at: new Date().toISOString(), kind: 'route', n: i })).join('\n') + '\n';
  fs.appendFileSync(path.join(root, 'log.jsonl'), logLines);

  const time = (label, fn, reps = 20) => {
    fn(); // warm
    reset();
    const t0 = process.hrtime.bigint();
    for (let i = 0; i < reps; i++) fn();
    const ms = Number(process.hrtime.bigint() - t0) / 1e6 / reps;
    console.log(`${label.padEnd(34)} ${ms.toFixed(2)} ms   ${(total() / reps).toFixed(1)} fs calls  ${JSON.stringify(Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, +(v / reps).toFixed(1)])))}`);
  };
  console.log('members:', ids.length);
  time('routeOnce idle', () => hive.routeOnce());
  time('refreshOwnerRequests idle', () => hive.refreshOwnerRequests());
  time('registry() x1', () => hive.registry(), 200);
  // the 8 s fleet beat (index.ts writeFleetSnapshot): inbox backlog per member + one fleet.json write
  time('fleet beat (16 backlog + write)', () => { const agents = ids.map((id) => ({ id, name: id, inboxBacklog: hive.inboxBacklog(id) })); hive.writeFleetSnapshot({ ts: Date.now(), agents }); });
  // busy: a message in each of 5 outboxes per tick
  let k = 0;
  time('routeOnce busy (5 msgs)', () => {
    for (const id of ids.slice(1, 6)) fs.writeFileSync(path.join(root, 'agents', id, 'outbox', `b${k++}.json`), msg(k, id, 'god'));
    hive.routeOnce();
  }, 10);
  time('refreshOwnerRequests after busy', () => hive.refreshOwnerRequests());
  fs.rmSync(home, { recursive: true, force: true });
})();
