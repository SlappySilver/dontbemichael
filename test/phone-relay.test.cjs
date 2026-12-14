'use strict';

// The away connection, PC side, run for real: the real phoneServer and phoneRelay with a phone stand-in
// on the other end of (a) a small in-process relay and (b) the real relay Worker run locally, when
// wrangler is installed (RELAY_TOOLS, as test/relay-local.test.cjs). The phone stand-in locks and
// unlocks with the same relayCrypto code the PC uses.

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { WebSocketServer, WebSocket } = require('ws');
const loadTs = require('./load-ts.cjs');

const { PhoneServer, MAX_BODY, RATE_MAX, readRelayConfig } = loadTs('src/main/phone/phoneServer.ts');
const { PhoneRelay, retryDelay } = loadTs('src/main/phone/phoneRelay.ts');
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
  let pr = null;
  const cfg = relay ? { url: relayUrl, secret: SECRET } : null;
  const server = new PhoneServer({
    storePath: path.join(dir, 'phone.json'), pageDir: path.join(dir, 'page'), addresses: () => addresses,
    snapshot: snapshotFor, say: async (r) => { said.push(r); return { ok: true }; },
    answer: async (r) => { answered.push(r); return { ok: true }; }, moveCubicle: async () => ({ ok: true }), watching: (on) => watching.push(on),
    relay: () => cfg, onPhones: () => pr?.sync(), pollMs: 40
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
  return { dir, server, pr, said, answered, watching, local, pair, done };
}

function suite(label, getUrl) {
  describe(label, () => {
    test('page, state, say (once), answer', async () => {
      const e = await env(getUrl()); const ph = [];
      try {
        const a = await e.pair(); const p = phoneClient(getUrl(), a.k); ph.push(p);
        const page = await p.call({ method: 'GET', path: '/' });
        assert.equal(page.status, 200); assert.match(page.text, /page/);
        const st = await p.call({ method: 'GET', path: '/api/state', auth: a.token });
        assert.equal(st.status, 200); assert.equal(st.json.officeName, 'Test Office');
        assert.equal((await p.call({ method: 'GET', path: '/api/state' })).status, 401, 'no token: the server still says no');
        assert.equal((await p.call({ method: 'GET', path: '/api/state', auth: 'x'.repeat(43) })).status, 401, 'made-up token');
        const say = await p.call({ method: 'POST', path: '/api/say', auth: a.token, body: JSON.stringify({ id: 'msg-12345678', text: 'hello' }) });
        assert.equal(say.status, 200); assert.equal(e.said.length, 1);
        await p.call({ method: 'POST', path: '/api/say', auth: a.token, body: JSON.stringify({ id: 'msg-12345678', text: 'hello' }) });
        assert.equal(e.said.length, 1, 'the same id arrives once');
        const ans = await p.call({ method: 'POST', path: '/api/answer', auth: a.token, body: JSON.stringify({ questionId: 'task#1#abcdef12', pick: 0 }) });
        assert.equal(ans.status, 200); assert.equal(e.answered.length, 1);
        assert.equal((await p.call({ method: 'POST', path: '/api/floor', auth: a.token, body: JSON.stringify({ spot: 'sales-a1', x: 3, y: -2 }) })).status, 200, 'moving a cubicle is on the relay allowlist');
        assert.equal((await p.call({ method: 'GET', path: '/api/alerts', auth: a.token })).status, 404, 'allowed through, and the server (notify owns the route) has none yet');
      } finally { ph.forEach((x) => x.close()); e.done(); }
    });

    test('a live stream is started and stopped; stopping cuts the local one', async () => {
      const e = await env(getUrl());
      try {
        const a = await e.pair(); const p = phoneClient(getUrl(), a.k);
        const s = await p.start({ method: 'GET', path: '/api/events', auth: a.token });
        await until(() => s.parts.length > 0, 4000, 'first snapshot');
        assert.equal(s.status, 200); assert.match(s.type, /event-stream/); assert.match(Buffer.concat(s.parts).toString(), /event: snapshot/);
        await until(() => e.watching.at(-1) === true, 2000, 'server counts a watcher');
        p.stop(s);
        await until(() => e.watching.at(-1) === false, 3000, 'server saw the stream go');
        const n = s.parts.length; await sleep(300); assert.equal(s.parts.length, n, 'nothing more after stop');
        // Closing the phone's socket also cuts a stream.
        const s2 = await p.start({ method: 'GET', path: '/api/events', auth: a.token });
        await until(() => s2.parts.length > 0); await until(() => e.watching.at(-1) === true);
        p.close();
        await until(() => e.watching.at(-1) === false, 3000, 'phone gone cuts the stream');
      } finally { e.done(); }
    });

    test('pairing, the app download and anything else are refused through the relay; an oversized body too', async () => {
      const e = await env(getUrl());
      try {
        const a = await e.pair(); const p = phoneClient(getUrl(), a.k);
        const { code } = e.server.newCode();
        assert.equal((await p.call({ method: 'POST', path: '/api/pair', body: JSON.stringify({ code, name: 'x', relay: true }) })).status, 403);
        assert.equal(e.server.phones().length, 1, 'nobody paired');
        for (const [m, u] of [['GET', '/app.apk'], ['GET', '/phone.json'], ['GET', '/api/pair'], ['DELETE', '/api/state'], ['GET', '/api/state?x=1'], ['GET', '/api/alerts?after=../x'], ['GET', '/../x']]) assert.equal((await p.call({ method: m, path: u, auth: a.token })).status, 403, m + u);
        assert.equal((await p.call({ method: 'POST', path: '/api/say', auth: a.token, body: 'x'.repeat(MAX_BODY + 1) })).status, 413);
        assert.equal(e.said.length, 0);
        p.close();
      } finally { e.done(); }
    });

    test('a wrong key, and a replayed message, close the socket; the PC comes back with fresh keys', async () => {
      const e = await env(getUrl());
      try {
        const a = await e.pair();
        const bad = phoneClient(getUrl(), a.k, { wrongKey: Buffer.alloc(32, 7) });
        await bad.ready();
        bad.raw({ t: 'req', id: 'bad-12345678', method: 'GET', path: '/', auth: '' });
        await until(() => bad.downs > 0, 4000, 'PC closes on a failed check');
        assert.equal(bad.res.size, 0, 'no answer to a message that failed');
        bad.close();
        await sleep(100);
        const p = phoneClient(getUrl(), a.k);
        const ok = await p.call({ method: 'GET', path: '/api/state', auth: a.token });
        assert.equal(ok.status, 200, 'after the PC reconnected, a proper phone works');
        const frame = p.sent.at(-1);
        p.ws.send(frame); // the same locked bytes again
        await until(() => p.downs > 0, 4000, 'a replay closes the PC socket');
        await until(() => p.ch, 5000, 'new hellos, new keys');
        assert.equal((await p.call({ method: 'GET', path: '/api/state', auth: a.token })).status, 200, 'works again after the PC reconnected');
        p.close();
      } finally { e.done(); }
    });

    test('Disconnect closes the room and the PC does not come back for it; the token is dead', async () => {
      const e = await env(getUrl());
      try {
        const a = await e.pair(); const p = phoneClient(getUrl(), a.k);
        assert.equal((await p.call({ method: 'GET', path: '/api/state', auth: a.token })).status, 200);
        assert.equal(e.server.relayKeys().length, 1);
        e.server.disconnect(a.id);
        await until(() => p.downs > 0, 3000, 'phone told the PC left');
        assert.equal(e.server.relayKeys().length, 0);
        assert.ok(!fs.readFileSync(path.join(e.dir, 'phone.json'), 'utf8').includes(a.k.toString('base64url')), 'the key is gone from the file');
        await sleep(1600);
        assert.equal(p.ups, 1, 'the PC never came back');
        p.close();
      } finally { e.done(); }
    });

    test('two phones at once, each in its own room; "leave" drops the key', async () => {
      const e = await env(getUrl());
      try {
        const a = await e.pair(), b = await e.pair();
        assert.notDeepEqual(a.k, b.k);
        const pa = phoneClient(getUrl(), a.k), pb = phoneClient(getUrl(), b.k);
        const [ra, rb] = await Promise.all([pa.call({ method: 'GET', path: '/api/state', auth: a.token }), pb.call({ method: 'GET', path: '/api/state', auth: b.token })]);
        assert.equal(ra.status, 200); assert.equal(rb.status, 200);
        assert.equal((await pa.call({ method: 'GET', path: '/api/state', auth: b.token })).status, 200, 'a token is the server\'s business, not the room\'s');
        assert.equal((await pa.call({ method: 'POST', path: '/api/leave', auth: a.token })).status, 200);
        await until(() => e.server.phones().length === 1);
        assert.equal(e.server.relayKeys().length, 1);
        assert.equal((await pb.call({ method: 'GET', path: '/api/state', auth: b.token })).status, 200, 'the other phone is untouched');
        pa.close(); pb.close();
      } finally { e.done(); }
    });

    test('no home address: the relay still works (loopback door)', async () => {
      const e = await env(getUrl());
      let e2;
      try {
        const a = await e.pair();
        e.pr.stop(); e.server.stop();
        e2 = await env(getUrl(), { dir: e.dir, addresses: [] });
        assert.equal(e2.server.running(), false, 'no home listener');
        const p = phoneClient(getUrl(), a.k);
        assert.equal((await p.call({ method: 'GET', path: '/api/state', auth: a.token })).status, 200);
        p.close();
      } finally { e2?.pr.stop(); e2?.server.stop(); fs.rmSync(e.dir, { recursive: true, force: true }); }
    });
  });
}

describe('locking and the door, no relay needed', () => {
  test('relayed phones have their own rate bucket; nothing from outside can reach or fake the relay door', async () => {
    const e = await env('ws://127.0.0.1:1');
    try {
      const a = await e.pair(); const rp = e.server.relayPort; assert.ok(rp > 0 && rp !== e.server.port);
      const get = (port, peer, headers = {}) => e.local('GET', port, '/api/state', { headers: { authorization: `Bearer ${a.token}`, ...(peer ? { 'x-dbm-peer': peer } : {}), ...headers } });
      for (let i = 0; i < RATE_MAX; i++) assert.equal((await get(rp, 'phoneA')).status, 200);
      assert.equal((await get(rp, 'phoneA')).status, 429, 'phone A used up its own bucket');
      assert.equal((await get(rp, 'phoneB')).status, 200, 'phone B has its own');
      assert.equal((await get(e.server.port)).status, 200, 'a phone at home is not locked out');
      // The header means nothing on the home door: the bucket is the address.
      assert.equal((await get(e.server.port, 'phoneA')).status, 200);
      assert.equal((await get(rp, 'phoneC', { host: '192.168.1.5' + ':' + rp })).status, 421, 'wrong Host');
      assert.equal((await e.local('POST', rp, '/api/pair', { body: '{}' })).status, 403, 'no pairing on the relay door');
      assert.equal((await e.local('GET', rp, '/api/state', { headers: { origin: 'http://evil.example', authorization: `Bearer ${a.token}` } })).status, 403, 'a web page cannot call it');
    } finally { e.done(); }
  });

  test('without phone-relay.json nothing changes: no key, no door, no sockets, home pairing as before', async () => {
    const e = await env('ws://127.0.0.1:1', { relay: false });
    try {
      const { code } = e.server.newCode();
      assert.doesNotMatch(e.server.pairUrl(code), /&k=|&h=|&t=/);
      const a = await e.pair(false); assert.equal(a.k, null);
      assert.equal(e.server.relayPort, 0, 'no loopback door');
      assert.equal(e.server.phones()[0].away, false);
      assert.equal(e.server.relayKeys().length, 0);
      assert.equal((await e.local('GET', e.server.port, '/api/state', { headers: { authorization: `Bearer ${a.token}` } })).status, 200);
    } finally { e.done(); }
  });

  test('typing the address by hand (no away key) is home only; the file keeps the key, readable only by this user, and it is never in the list the Settings screen gets', async () => {
    const e = await env('ws://127.0.0.1:1');
    try {
      const hand = await e.pair(false);
      assert.equal(e.server.phones()[0].away, false);
      assert.equal(e.server.relayKeys().length, 0, 'a typed pairing has no key');
      const scan = await e.pair(true);
      assert.deepEqual(e.server.phones().map((p) => p.away), [false, true]);
      assert.ok(!JSON.stringify(e.server.phones()).includes(scan.k.toString('base64url')));
      const file = fs.readFileSync(path.join(e.dir, 'phone.json'), 'utf8');
      assert.ok(file.includes(scan.k.toString('base64url')) && !file.includes(scan.frag.get('k')) && !file.includes(scan.token) && !file.includes(hand.token));
      if (process.platform === 'win32') {
        const out = spawnSync('icacls', [path.join(e.dir, 'phone.json')], { encoding: 'utf8' }).stdout;
        const who = out.split(/\r?\n/).filter((l) => /:\(/.test(l));
        assert.equal(who.length, 1, 'one entry only: ' + out);
        assert.match(who[0], new RegExp(String(process.env.USERNAME).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
      }
    } finally { e.done(); }
  });

  test('a photo of the code is worth nothing once it was used: other room, other key, no proof', async () => {
    const e = await env('ws://127.0.0.1:1');
    try {
      const a = await e.pair();
      assert.notEqual(c.roomOf(a.photo), c.roomOf(a.k));
      assert.equal(a.t, c.ticketOf(SECRET, c.roomOf(a.k)));
      assert.deepEqual(e.server.relayKeys().map((x) => x.k), [a.k]);
      assert.equal((await e.local('POST', e.server.port, '/api/pair', { body: JSON.stringify({ code: a.code, relay: true }) })).status, 403, 'used once');
      const n = c.newHello().toString('base64url');
      const { p } = JSON.parse((await e.local('GET', e.server.port, '/api/home?n=' + n)).text);
      assert.deepEqual(p, [c.homeProof(a.k, n)]);
    } finally { e.done(); }
  });

  test('the home proof: open at home, for paired phones and the code on show, never on the relay door, limited', async () => {
    const e = await env('ws://127.0.0.1:1');
    try {
      const n = c.newHello().toString('base64url'), ask = (q, port = e.server.port) => e.local('GET', port, '/api/home' + q);
      assert.deepEqual(JSON.parse((await ask('?n=' + n)).text), { p: [] }, 'nobody paired, no code: nothing to prove');
      const { code } = e.server.newCode();
      const k = Buffer.from(new URLSearchParams(e.server.pairUrl(code).split('#')[1]).get('k'), 'base64url');
      const r = await ask('?n=' + n);
      assert.equal(r.status, 200); assert.deepEqual(JSON.parse(r.text), { p: [c.homeProof(k, n)] });
      for (const bad of ['', '?n=', '?n=short', '?n=' + n + 'x', '?n=' + n + '&x=1', '?N=' + n, '?n=dbm-room']) assert.equal((await ask(bad)).status, 400, bad);
      assert.equal((await ask('?n=' + n, e.server.relayPort)).status, 403);
      let last; for (let i = 0; i <= RATE_MAX; i++) last = await ask('?n=' + n);
      assert.equal(last.status, 429);
    } finally { e.done(); }
  });

  test('the QR carries h, k and t; the room and ticket are the contract\'s', async () => {
    const e = await env('wss://relay.example.com');
    try {
      const { code } = e.server.newCode(); const f = new URLSearchParams(e.server.pairUrl(code).split('#')[1]);
      assert.equal(f.get('code'), code); assert.equal(f.get('h'), 'relay.example.com');
      const k = Buffer.from(f.get('k'), 'base64url'); assert.equal(k.length, 32);
      assert.equal(f.get('t'), c.ticketOf(SECRET, c.roomOf(k)));
      assert.notEqual(f.get('k'), new URLSearchParams(e.server.pairUrl(e.server.newCode().code).split('#')[1]).get('k'), 'new for every code');
    } finally { e.done(); }
  });

  test('phone-relay.json: wss host and a long secret only', () => {
    const f = path.join(os.tmpdir(), `relay-cfg-${process.pid}.json`);
    const put = (o) => fs.writeFileSync(f, typeof o === 'string' ? o : JSON.stringify(o));
    try {
      put({ url: 'wss://x.example.com', secret: 's'.repeat(32) }); assert.deepEqual(readRelayConfig(f), { url: 'wss://x.example.com', secret: 's'.repeat(32) });
      for (const bad of [{ url: 'ws://x.example.com', secret: 's'.repeat(32) }, { url: 'https://x.example.com', secret: 's'.repeat(32) }, { url: 'wss://x.example.com', secret: 'short' }, { url: 'wss://x.example.com/path', secret: 's'.repeat(32) }, { url: 'wss://u:p@x.example.com', secret: 's'.repeat(32) }, { secret: 's'.repeat(32) }, 'not json']) { put(bad); assert.equal(readRelayConfig(f), null, JSON.stringify(bad)); }
      fs.writeFileSync(f, '\uFEFF' + JSON.stringify({ url: 'wss://x.example.com', secret: 's'.repeat(32) })); assert.ok(readRelayConfig(f), 'a file written by PowerShell (BOM) counts');
      fs.rmSync(f); assert.equal(readRelayConfig(f), null);
    } finally { fs.rmSync(f, { force: true }); }
  });

  test('switched off while the away link is still starting: the door and the sockets stay closed', async () => {
    let want = 0;
    const server = { relayPort: 0, listenRelay: async () => { await sleep(20); server.relayPort = 1; return 1; }, stopRelay: () => { server.relayPort = 0; }, relayKeys: () => { want++; return []; } };
    const pr = new PhoneRelay(server, () => ({ url: 'wss://x.example.com', secret: SECRET }));
    const starting = pr.start(); pr.stop(); await starting;
    assert.equal(server.relayPort, 0); assert.equal(want, 0);
  });

  test('reconnect waits grow from 1 s to 5 min with some randomness', () => {
    assert.ok(retryDelay(0, () => 1) <= 1000 && retryDelay(0, () => 0) >= 500);
    assert.ok(retryDelay(3, () => 1) === 8000 && retryDelay(30, () => 1) === 300000 && retryDelay(30, () => 0) === 150000);
    assert.notEqual(retryDelay(5), retryDelay(5));
  });
});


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
    real = startRelay(Number(process.env.RELAY_PORT_PC || 8797), SECRET); await real.ready;
  });
  after(async () => { if (real) await real.stop(); });
  suite('real relay', () => `ws://127.0.0.1:${process.env.RELAY_PORT_PC || 8797}`);
});
