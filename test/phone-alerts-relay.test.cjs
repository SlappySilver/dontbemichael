'use strict';

// Alerts through the relay, joined (notify + away): the real phoneServer with the real phoneAlerts, the real
// phoneRelay, and a relay (in-process stand-in, and the real Worker run locally when wrangler is installed).
// One phone socket carries an alert stream AND an events stream at once; an alert made on the PC arrives
// over the relay; the alert stream's beat is under the phone's 60 s silence limit; Forget on the PC cuts
// the alert stream and the next ask is a 401.

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { WebSocketServer, WebSocket } = require('ws');
const loadTs = require('./load-ts.cjs');

const { PhoneServer, ALERT_BEAT_MS, BEAT_MS } = loadTs('src/main/phone/phoneServer.ts');
const { PhoneRelay } = loadTs('src/main/phone/phoneRelay.ts');
const { PhoneAlerts } = loadTs('src/main/phone/phoneAlerts.ts');
const c = loadTs('src/shared/relayCrypto.ts');
const { buildSnapshot } = loadTs('src/main/phone/phoneSnapshot.ts');

const SECRET = 'local-test-secret-0123456789';
const until = async (fn, ms = 4000, what = 'condition') => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('timed out: ' + what); await new Promise((r) => setTimeout(r, 15)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A small relay: same rules as the contract (ticket check, one pc and one phone per room, peer up/down, ping/pong). */
async function standIn() {
  const rooms = new Map();
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1', maxPayload: 131072 });
  const seen = { pc: 0 };
  wss.on('connection', (ws, req) => {
    const m = /^\/v1\/([0-9a-f]{32})\?role=(pc|phone)$/.exec(req.url);
    if (!m || req.headers.authorization !== `Bearer ${c.ticketOf(SECRET, m[1])}`) return ws.close(1008);
    const [, room, role] = m;
    const r = rooms.get(room) ?? {}; rooms.set(room, r);
    if (role === 'pc') seen.pc++;
    r[role]?.close(1000); r[role] = ws;
    const other = () => r[role === 'pc' ? 'phone' : 'pc'];
    if (other()) for (const w of [r.pc, r.phone]) w.send(JSON.stringify({ peer: 'up' }));
    ws.on('message', (d, bin) => {
      if (!bin && d.toString() === 'ping') return ws.send('pong');
      if (r[role] === ws) other()?.send(d, { binary: bin });
    });
    ws.on('close', () => { if (r[role] === ws) { r[role] = null; other()?.send(JSON.stringify({ peer: 'down' })); } });
  });
  await new Promise((r) => wss.on('listening', r));
  return { url: `ws://127.0.0.1:${wss.address().port}`, seen, stop: () => { for (const w of wss.clients) w.terminate(); wss.close(); } };
}

/** The phone side: hello, locking, requests and their answers. */
function phoneClient(url, k, { wrongKey } = {}) {
  const room = c.roomOf(k);
  const ws = new WebSocket(`${url}/v1/${room}?role=phone`, { headers: { Authorization: `Bearer ${c.ticketOf(SECRET, room)}` } });
  const st = { ws, ch: null, downs: 0, ups: 0, res: new Map(), sent: [], closed: false, n: 0 };
  ws.on('error', () => {});
  ws.on('close', () => { st.closed = true; });
  ws.on('message', (d, bin) => {
    if (!bin) { const o = JSON.parse(d.toString()); if (o.peer === 'up') { st.ups++; st.ch = null; st.ph = c.newHello(); ws.send(st.ph); } if (o.peer === 'down') { st.downs++; st.ch = null; } return; }
    const b = Buffer.from(d);
    if (!st.ch) { st.ch = c.channelFor('phone', c.deriveKeys(wrongKey ?? k, st.ph, b)); return; }
    let m; try { m = JSON.parse(st.ch.unlock(b).toString()); } catch { return; }
    const r = st.res.get(m.id); if (!r) return;
    if (m.t === 'head') { r.status = m.status; r.type = m.type; } else if (m.t === 'data') r.parts.push(Buffer.from(m.b64, 'base64')); else if (m.t === 'end') r.ended = true;
  });
  st.ready = () => until(() => st.ch, 4000, 'locked channel');
  st.raw = (o) => { const f = st.ch.lock(Buffer.from(JSON.stringify(o))); st.sent.push(f); ws.send(f); return f; };
  st.start = async (m) => { await st.ready(); const id = 'r' + ++st.n + '-xxxxxxxx'; const r = { id, parts: [], ended: false }; st.res.set(id, r); st.raw({ t: 'req', id, ...m }); return r; };
  st.call = async (m) => { const r = await st.start(m); await until(() => r.ended, 5000, 'end of ' + m.path); r.text = Buffer.concat(r.parts).toString(); try { r.json = JSON.parse(r.text); } catch { r.json = null; } return r; };
  st.stop = (r) => st.raw({ t: 'stop', id: r.id });
  st.close = () => ws.terminate();
  return st;
}

function snapshotFor() {
  return buildSnapshot({ officeName: 'Test Office', live: [], registry: [], tasks: [], dock: [] });
}

async function env(relayUrl, { relay = true, addresses = ['127.0.0.1'], dir: given } = {}) {
  const dir = given ?? fs.mkdtempSync(path.join(os.tmpdir(), 'phone-relay-test-'));
  if (!given) { fs.mkdirSync(path.join(dir, 'page')); fs.writeFileSync(path.join(dir, 'page', 'index.html'), '<html>page</html>'); fs.writeFileSync(path.join(dir, 'page', 'app.apk'), 'apk'); }
  const said = [], answered = [], watching = [];
  const w = { tasks: [], registry: [{ id: 'ann', name: 'Ann' }] };
  const alerts = new PhoneAlerts({ path: path.join(dir, 'phone-alerts.json'), registry: () => w.registry, tasks: () => w.tasks, dock: () => [] });
  let pr = null;
  const cfg = relay ? { url: relayUrl, secret: SECRET } : null;
  const server = new PhoneServer({
    storePath: path.join(dir, 'phone.json'), pageDir: path.join(dir, 'page'), addresses: () => addresses,
    snapshot: snapshotFor, say: async (r) => { said.push(r); return { ok: true }; },
    answer: async (r) => { answered.push(r); return { ok: true }; }, watching: (on) => watching.push(on),
    alerts, alertBeatMs: 80, relay: () => cfg, onPhones: () => pr?.sync(), pollMs: 40
  });
  pr = new PhoneRelay(server, () => cfg);
  await server.start(0);
  await pr.start();
  const local = (method, port, p, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: { host: `127.0.0.1:${port}`, ...headers, ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}) } }, (res) => { let t = ''; res.on('data', (x) => (t += x)); res.on('end', () => resolve({ status: res.statusCode, text: t })); });
    req.on('error', reject); req.end(body);
  });
  // Pair as the QR code would: the page URL carries h, k and t; the phone says it took them.
  const pair = async (away = true) => {
    const { code } = server.newCode();
    const url = server.pairUrl(code);
    const frag = new URLSearchParams(url.split('#')[1]);
    const r = await local('POST', server.port, '/api/pair', { body: JSON.stringify({ code, name: 'Phone', ...(away ? { relay: true } : {}) }) });
    const got = JSON.parse(r.text), token = got.token;
    const id = server.phones().at(-1).id;
    const photo = frag.get('k') ? Buffer.from(frag.get('k'), 'base64url') : null; // what a photo of the code gives
    return { token, id, url, frag, code, photo, t: got.t, k: photo && got.t ? c.pairedKey(photo, token) : null };
  };
  const done = () => { pr.stop(); server.stop(); fs.rmSync(dir, { recursive: true, force: true }); };
  return { dir, server, pr, said, answered, watching, local, pair, done, alerts, w };
}


const card = (id, q) => ({ id, title: 'Card ' + id, status: 'blocked', assignee: 'ann', humanQA: [{ q, raisedBy: 'ann', askedAt: new Date(Date.now() - 60_000).toISOString() }] });

function suite(label, getUrl) {
  describe(label, () => {
    test('an alert stream and an events stream at once on one phone socket; an alert arrives over the relay; Forget cuts it', async () => {
      const e = await env(getUrl());
      const p = [];
      try {
        const a = await e.pair(); const ph = phoneClient(getUrl(), a.k); p.push(ph);
        e.alerts.tick(true); // the PC looks (a phone is paired): nothing yet
        const al = await ph.start({ method: 'GET', path: '/api/alerts', auth: a.token });
        const ev = await ph.start({ method: 'GET', path: '/api/events', auth: a.token });
        await until(() => al.status === 200 && ev.status === 200 && ev.parts.length > 0, 5000, 'both streams answer');
        assert.match(al.type, /event-stream/);
        assert.match(Buffer.concat(ev.parts).toString(), /event: snapshot/);
        // A question for the owner appears on the PC: the alert stream gets it, over the relay, while the events stream stays up.
        e.w.tasks = [card('t1', 'Which colour?')];
        for (let i = 0; i < 3; i++) { e.alerts.tick(true); await sleep(30); }
        await until(() => /event: alert/.test(Buffer.concat(al.parts).toString()), 5000, 'alert over the relay');
        const text = Buffer.concat(al.parts).toString();
        assert.match(text, /"kind":"question"/);
        assert.equal(text.match(/event: alert/g).length, 1, 'once');
        // The alert stream is not silent: its beat (set short here) keeps coming, and the real one is under 60 s.
        const n = al.parts.length; await sleep(300); assert.ok(al.parts.length > n, 'beats arrive on an idle alert stream');
        assert.ok(ALERT_BEAT_MS <= 45_000 && BEAT_MS <= 45_000, 'both beats are under the phone\'s 60 s silence limit');
        // Stopping one stream leaves the other.
        ph.stop(ev); await sleep(200);
        const m = al.parts.length; await sleep(300); assert.ok(al.parts.length > m, 'alert stream still alive after the events stream was stopped');
        // Forget on the PC: the alert stream ends, and asking again is a 401.
        e.server.disconnect(a.id);
        await until(() => al.ended, 5000, 'alert stream cut by Forget');
        const again = await ph.call({ method: 'GET', path: '/api/alerts', auth: a.token });
        assert.equal(again.status, 401);
      } finally { p.forEach((x) => x.close()); e.done(); }
    });
  });
}

let mini;
describe('with an in-process relay', () => {
  before(async () => { mini = await standIn(); });
  after(() => mini.stop());
  suite('stand-in relay', () => mini.url);
});

const tools = process.env.RELAY_TOOLS || path.resolve(__dirname, '..');
const haveReal = fs.existsSync(path.join(tools, 'node_modules/wrangler'));
let real;
describe('with the real relay Worker, run locally', { skip: haveReal ? false : 'wrangler not installed (RELAY_TOOLS)' }, () => {
  before(async () => {
    const { startRelay } = await import(pathToFileURL(path.join(__dirname, '../relay/local.mjs')).href);
    real = startRelay(Number(process.env.RELAY_PORT_ALERTS || 8796), SECRET); await real.ready;
  });
  after(async () => { if (real) await real.stop(); });
  suite('real relay', () => `ws://127.0.0.1:${process.env.RELAY_PORT_ALERTS || 8796}`);
});
