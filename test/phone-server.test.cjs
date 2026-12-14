'use strict';

// The Phone view server, run for real on a temp office: no token or a wrong
// code is refused, the lockout holds, a foreign Host is refused, disconnecting
// cuts a live phone at once, the snapshot carries no private data, a message
// sent twice with one id arrives once, an answer lands once.

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { PhoneServer, BEAT_MS, CODE_TTL_MS, MAX_BODY, homeAddresses, isHomeAddress, WRONG_CODES_MAX } = loadTs('src/main/phone/phoneServer.ts');
const { buildSnapshot, safeLine } = loadTs('src/main/phone/phoneSnapshot.ts');

const SECRETS = ['sk-ant-AAAAAAAAAAAAAAAAAAAAAAAA', 'C:\\Users\\Sam\\Documents\\taxes.pdf', 'C:/Users/Sam/Mail/inbox'];

function snapshotFor(extra = {}) {
  return buildSnapshot({
    officeName: 'Test Office',
    live: [
      { id: 'god', name: 'Michael', role: 'Boss', character: 'michael', status: 'working', action: 'Reading C:\\Users\\Sam\\secret.txt', isGod: true },
      { id: 'ann', name: 'Ann', role: 'Writer', character: 'ann', status: 'working', action: 'Writing the intro' }
    ],
    registry: [],
    tasks: [
      { id: 't1', title: 'Write intro', status: 'doing', assignee: 'ann', description: 'PRIVATE DESCRIPTION ' + SECRETS[0], result: 'x' },
      { id: 't2', title: 'Pick a colour', status: 'waiting', assignee: 'god', humanQA: [{ q: 'Which colour?', raisedBy: 'ann', options: [{ label: 'Red', recommended: true }, { label: 'Blue' }], logs: SECRETS[1] }] }
    ],
    dock: [{ kind: 'owner', id: 'm1', text: 'hello', at: '2026-12-10T10:00:00Z' }, { kind: 'michael', id: 'm2', text: 'hi back', at: '2026-12-10T10:01:00Z' }],
    ...extra
  });
}

async function setup(opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-test-'));
  fs.mkdirSync(path.join(dir, 'page'));
  fs.writeFileSync(path.join(dir, 'page', 'index.html'), '<html>page</html>');
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'nope');
  const said = [], answered = [], moved = [];
  let clock = Date.now();
  let snap = snapshotFor();
  const server = new PhoneServer({
    storePath: path.join(dir, 'phone.json'), pageDir: path.join(dir, 'page'),
    addresses: () => ['127.0.0.1'],
    snapshot: () => snap,
    say: async (r) => { said.push(r); return { ok: true }; },
    moveCubicle: async (r) => { moved.push(r); return r.x === 99 ? { ok: false, error: 'on another cubicle' } : { ok: true }; },
    answer: async (r) => { if (answered.some((a) => a.questionId === r.questionId)) return { ok: true, already: true }; answered.push(r); return { ok: true }; },
    now: () => clock, pollMs: 30, ...opts
  });
  const r = await server.start(0);
  assert.ok(r.ok, r.error);
  const call = (method, url, { token, body, host, raw } = {}) => new Promise((resolve, reject) => {
    const data = raw ?? (body === undefined ? undefined : JSON.stringify(body));
    const req = http.request({ host: '127.0.0.1', port: server.port, method, path: url, headers: { host: host ?? `127.0.0.1:${server.port}`, ...(token ? { authorization: `Bearer ${token}` } : {}), ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}) } }, (res) => {
      let t = ''; res.on('data', (c) => (t += c)); res.on('end', () => resolve({ status: res.statusCode, text: t, json: (() => { try { return JSON.parse(t); } catch { return null; } })() }));
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
  const pair = async (name = 'My phone') => { const { code } = server.newCode(); const r = await call('POST', '/api/pair', { body: { code, name } }); return r.json?.token; };
  return { server, dir, call, pair, said, answered, moved, tick: (ms) => { clock += ms; }, setSnap: (s) => { snap = s; }, done: () => { server.stop(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('home addresses only: private ranges count; public, carrier (100.64/10) and loopback do not', () => {
  for (const ok of ['192.168.1.5', '10.0.0.2', '172.16.0.1', '172.31.9.9']) assert.ok(isHomeAddress(ok), ok);
  for (const no of ['8.8.8.8', '127.0.0.1', '172.32.0.1', '100.64.0.1', '100.127.255.1', '100.128.0.1', '169.254.1.1', '0.0.0.0', 'fe80::1']) assert.ok(!isHomeAddress(no), no);
});

test('no token is refused on every call, before any body is read', async () => {
  const t = await setup();
  try {
    for (const [m, u] of [['GET', '/api/state'], ['GET', '/api/events'], ['POST', '/api/say'], ['POST', '/api/answer'], ['POST', '/api/leave']]) assert.equal((await t.call(m, u)).status, 401, u);
    assert.equal((await t.call('GET', '/api/state', { token: 'x'.repeat(43) })).status, 401, 'a made up token');
    assert.equal((await t.call('POST', '/api/say', { raw: 'x'.repeat(MAX_BODY * 2) })).status, 401, 'a huge body from an unpaired caller');
    assert.equal(t.said.length, 0);
  } finally { t.done(); }
});

test('the page is served; nothing outside the page folder is', async () => {
  const t = await setup();
  try {
    assert.match((await t.call('GET', '/')).text, /page/);
    for (const u of ['/../secret.txt', '/..%2Fsecret.txt', '/%2e%2e/secret.txt', '/nothing.js']) assert.notEqual((await t.call('GET', u)).text, 'nope', u);
    assert.equal((await t.call('GET', '/..%2Fsecret.txt')).status, 404);
  } finally { t.done(); }
});

test('the Android app is handed out without pairing, as a download; nothing else beside the page is', async () => {
  const t = await setup();
  try {
    assert.equal((await t.call('GET', '/app.apk')).status, 404, 'not built: no such file');
    fs.writeFileSync(path.join(t.dir, 'page', 'app.apk'), 'apk');
    const r = await fetch(`http://127.0.0.1:${t.server.port}/app.apk`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'application/vnd.android.package-archive');
    assert.match(r.headers.get('content-disposition'), /^attachment/);
    assert.equal(t.server.appUrl(), `http://127.0.0.1:${t.server.port}/app.apk`);
    assert.equal((await t.call('GET', '/phone.json')).status, 404);
  } finally { t.done(); }
});

test('wrong, expired and reused codes are refused; a good code works once', async () => {
  const t = await setup();
  try {
    assert.equal((await t.call('POST', '/api/pair', { body: { code: 'nothing', name: 'x' } })).status, 403, 'no code made yet');
    const { code } = t.server.newCode();
    assert.equal((await t.call('POST', '/api/pair', { body: { code: code + 'x', name: 'x' } })).status, 403, 'wrong');
    assert.equal((await t.call('POST', '/api/pair', { body: { code, name: 'x' } })).status, 200, 'a wrong guess from elsewhere does not spoil the code on the PC');
    const c2 = t.server.newCode().code;
    t.tick(CODE_TTL_MS + 1000);
    assert.equal((await t.call('POST', '/api/pair', { body: { code: c2, name: 'x' } })).status, 403, 'expired');
    const c3 = t.server.newCode().code;
    const ok = await t.call('POST', '/api/pair', { body: { code: c3, name: 'Pat\'s <b>phone</b>' } });
    assert.equal(ok.status, 200);
    assert.ok(ok.json.token.length >= 40);
    assert.equal((await t.call('POST', '/api/pair', { body: { code: c3, name: 'again' } })).status, 403, 'reused');
    assert.equal(t.server.phones().length, 2);
    assert.doesNotMatch(t.server.phones()[1].name, /[<>]/);
    assert.equal((await t.call('GET', '/api/state', { token: ok.json.token })).status, 200);
  } finally { t.done(); }
});

test('the token is kept hashed on the PC, and survives a restart of the server', async () => {
  const t = await setup();
  try {
    const token = await t.pair();
    const file = fs.readFileSync(path.join(t.dir, 'phone.json'), 'utf8');
    assert.ok(!file.includes(token), 'the token itself is not stored');
    const again = new PhoneServer({ storePath: path.join(t.dir, 'phone.json'), pageDir: t.dir, addresses: () => ['127.0.0.1'], snapshot: snapshotFor, say: async () => ({ ok: true }), answer: async () => ({ ok: true }) });
    assert.equal(again.phones().length, 1);
  } finally { t.done(); }
});

test('lockout: wrong codes lock that address for a while; a new code made on the PC lifts it', async () => {
  const t = await setup();
  try {
    const { code } = t.server.newCode();
    const wrong = async () => { for (let i = 0; i < WRONG_CODES_MAX; i++) await t.call('POST', '/api/pair', { body: { code: 'bad', name: 'x' } }); };
    await wrong();
    assert.equal((await t.call('POST', '/api/pair', { body: { code, name: 'x' } })).status, 429);
    assert.equal(t.server.phones().length, 0);
    const c2 = t.server.newCode().code;
    assert.equal((await t.call('POST', '/api/pair', { body: { code: c2, name: 'x' } })).status, 200, 'the owner is never locked out for good');
    await wrong();
    t.tick(11 * 60_000);
    assert.equal((await t.call('POST', '/api/pair', { body: { code: 'bad', name: 'x' } })).status, 403, 'the lock ends by itself');
  } finally { t.done(); }
});

test('the page may run its own script and nothing else; another site may not call in', async () => {
  const t = await setup();
  try {
    const js = 'console.log("page")';
    fs.writeFileSync(path.join(t.dir, 'page', 'index.html'), `<style>a{}</style><script>${js}</script>`);
    const r = await fetch(`http://127.0.0.1:${t.server.port}/`);
    const csp = r.headers.get('content-security-policy');
    assert.ok(csp.includes(`'sha256-${require('node:crypto').createHash('sha256').update(js).digest('base64')}'`), csp);
    assert.match(csp, /font-src 'self' data:/);
    assert.doesNotMatch(csp.split(';').find((d) => d.includes('script-src')), /unsafe/);
    assert.equal((await fetch(`http://127.0.0.1:${t.server.port}/api/state`, { headers: { origin: 'http://evil.example' } })).status, 403);
  } finally { t.done(); }
});

test('a quiet office still sends a beat, and asks the window again for its live state', async () => {
  const flips = [];
  const t = await setup({ watching: (on) => flips.push(on) });
  try {
    const token = await t.pair();
    const got = [];
    const req = http.request({ host: '127.0.0.1', port: t.server.port, path: '/api/events', headers: { host: `127.0.0.1:${t.server.port}`, authorization: `Bearer ${token}` } }, (res) => { res.on('data', (c) => got.push(String(c))); });
    req.on('error', () => {}); req.end();
    await new Promise((r) => setTimeout(r, 150));
    t.tick(BEAT_MS);
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual(got.slice(1), [': beat\n\n']);
    assert.deepEqual(flips, [true, true]);
    req.destroy();
  } finally { t.done(); }
});

test('a phone that comes back leaves no old live stream behind; another phone keeps its own', async () => {
  const t = await setup();
  try {
    const open = (token) => new Promise((ok) => {
      const s = { closed: false };
      const req = http.request({ host: '127.0.0.1', port: t.server.port, path: '/api/events', headers: { host: `127.0.0.1:${t.server.port}`, authorization: `Bearer ${token}` } }, (res) => { res.on('data', () => ok(s)); res.on('error', () => {}); res.on('close', () => { s.closed = true; }); s.req = req; });
      req.on('error', () => {}); req.end();
    });
    const a = await t.pair(), b = await t.pair();
    const old = await open(a), other = await open(b), now = await open(a);
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual([old.closed, other.closed, now.closed], [true, false, false]);
    now.req.destroy(); other.req.destroy();
  } finally { t.done(); }
});

test('the port is kept over a restart, and a network change moves the server', async () => {
  let addrs = ['127.0.0.1'];
  const t = await setup({ addresses: () => addrs });
  try {
    const port = t.server.port, token = await t.pair();
    t.server.stop();
    assert.equal(t.server.running(), false);
    await t.server.start();
    assert.equal(t.server.port, port, 'the phone finds it at the same address');
    assert.equal((await t.call('GET', '/api/state', { token })).status, 200);
    addrs = [];
    assert.equal((await t.server.start()).ok, false);
    assert.equal(t.server.running(), false, 'no home network: closed');
    addrs = ['127.0.0.1'];
    assert.equal((await t.server.start()).port, port);
  } finally { t.done(); }
});

test('the QR code gets the real network, not a virtual one; carrier and public addresses never', () => {
  const v4 = (address) => ({ family: 'IPv4', internal: false, address });
  assert.deepEqual(homeAddresses({ 'vEthernet (WSL)': [v4('172.18.0.1')], Mobile: [v4('100.70.1.1')], Other: [v4('8.8.4.4')], Ethernet: [v4('192.168.1.9')] }), ['192.168.1.9', '172.18.0.1']);
});

test('keys, paths and mail addresses are blanked; ordinary titles are left whole', () => {
  const title = (v) => buildSnapshot({ officeName: '', live: [], registry: [], tasks: [{ id: 't', title: v, status: 'todo' }], dock: [] }).tasks[0].title;
  for (const [v, want] of [
    ['Read C:\\Users\\Pat\\My Files\\tax return.pdf now', 'Read [file] now'], ['Use ghp_abcdefABCDEF1234567890', 'Use [hidden]'],
    ['password: hunter2!', 'password: [hidden]'], ['Write to pat@example.com', 'Write to [email address]'], ['See /home/pat/keys.pem', 'See [file]']
  ]) { assert.equal(title(v), want); assert.equal(safeLine(v), ''); }
  for (const v of ['Fix login/signup page', 'Q1/Q2 report', 'Reset password page', 'Token: fix refresh', '2026-12-10-fix-the-login-page-for-all-new-customers', 'Ratio 3:1 / cost']) { assert.equal(title(v), v); assert.equal(safeLine(v), v); }
});

test('a foreign Host is refused, even with a good token and on the page', async () => {
  const t = await setup();
  try {
    const token = await t.pair();
    for (const host of ['evil.example.com', 'evil.example.com:' + t.server.port, '192.168.9.9:' + t.server.port, `127.0.0.1:${t.server.port + 1}`, 'localhost']) {
      assert.equal((await t.call('GET', '/api/state', { token, host })).status, 421, host);
      assert.equal((await t.call('GET', '/', { host })).status, 421, host);
    }
    assert.equal((await t.call('GET', '/api/state', { token })).status, 200);
  } finally { t.done(); }
});

test('the body cap and the request rate cap hold for a paired phone', async () => {
  const t = await setup();
  try {
    const token = await t.pair();
    const big = await t.call('POST', '/api/say', { token, raw: JSON.stringify({ id: 'abcdefgh', text: 'x'.repeat(MAX_BODY * 2) }) }).catch((e) => ({ status: 'closed:' + e.code }));
    assert.ok(big.status === 413 || String(big.status).startsWith('closed'), String(big.status));
    let limited = 0;
    for (let i = 0; i < 300; i++) if ((await t.call('GET', '/api/state', { token })).status === 429) limited++;
    assert.ok(limited > 0, 'the rate cap kicked in');
  } finally { t.done(); }
});

test('disconnect cuts a live phone at once and its token stops working', async () => {
  const t = await setup({ pollMs: 100000 }); // the poll must not be what cuts it
  try {
    const token = await t.pair();
    const id = t.server.phones()[0].id;
    const other = await t.pair('Other');
    const live = await new Promise((resolve) => {
      const req = http.request({ host: '127.0.0.1', port: t.server.port, path: '/api/events', headers: { host: `127.0.0.1:${t.server.port}`, authorization: `Bearer ${token}` } }, (res) => {
        let got = ''; res.on('data', (c) => { got += c; }); const out = { closed: false, get got() { return got; } };
        res.on('close', () => { out.closed = true; }); res.on('end', () => { out.closed = true; }); resolve(out);
      });
      req.on('error', () => {}); req.end();
    });
    await new Promise((r) => setTimeout(r, 100));
    assert.match(live.got, /event: snapshot/);
    assert.equal(live.closed, false);
    assert.ok(t.server.disconnect(id));
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(live.closed, true, 'the open connection was cut');
    assert.equal((await t.call('GET', '/api/state', { token })).status, 401);
    assert.equal((await t.call('GET', '/api/state', { token: other })).status, 200, 'the other phone is untouched');
  } finally { t.done(); }
});

test('live updates: a snapshot only when it changed, and the watch runs only while a phone is connected', async () => {
  const flips = [];
  const t = await setup({ watching: (on) => flips.push(on) });
  try {
    const token = await t.pair();
    const events = [];
    const req = http.request({ host: '127.0.0.1', port: t.server.port, path: '/api/events', headers: { host: `127.0.0.1:${t.server.port}`, authorization: `Bearer ${token}` } }, (res) => { res.on('data', (c) => events.push(String(c))); });
    req.on('error', () => {}); req.end();
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(events.length, 1, 'one at the start, none while nothing changed');
    t.setSnap(snapshotFor({ officeName: 'Renamed' }));
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(events.length, 2);
    assert.match(events[1], /Renamed/);
    assert.deepEqual(flips, [true]);
    req.destroy();
    await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(flips, [true, false]);
  } finally { t.done(); }
});

test('the snapshot carries none of the forbidden data', () => {
  const s = JSON.stringify(snapshotFor());
  for (const bad of ['PRIVATE DESCRIPTION', 'sk-ant', 'Users', 'taxes', 'secret.txt', 'logs', 'Documents', 'description']) assert.ok(!s.includes(bad), bad);
  const snap = snapshotFor();
  assert.deepEqual(snap.questions.map((q) => [q.id.replace(/#[0-9a-f]{8}$/, ''), q.q, q.from, q.options.map((o) => o.label)]), [['t2#0', 'Which colour?', 'Ann', ['Red', 'Blue']]]);
  assert.equal(snap.members.find((m) => m.id === 'god').doing, '', 'a line with a path is not shown');
  assert.equal(snap.members.find((m) => m.id === 'ann').doing, 'Writing the intro');
  assert.equal(snap.members.find((m) => m.id === 'ann').taskTitle, 'Write intro');
  assert.deepEqual(snap.messages.map((m) => m.from), ['you', 'michael']);
  assert.ok(snap.rev);
  assert.notEqual(snapshotFor({ officeName: 'x' }).rev, snap.rev);
  const keys = new Set(); for (const m of snap.members) Object.keys(m).forEach((k) => keys.add(k));
  assert.deepEqual([...keys].sort(), ['boss', 'doing', 'id', 'live', 'look', 'name', 'role', 'taskId', 'taskTitle']);
});

test('a message sent twice with one id arrives once, even at the same moment', async () => {
  const t = await setup({ say: async (r) => { await new Promise((x) => setTimeout(x, 80)); t0.said.push(r); return { ok: true }; } });
  const t0 = t;
  try {
    const token = await t.pair();
    const body = { id: 'msg-0001-abcd', text: 'Please start the report' };
    const [a, b] = await Promise.all([t.call('POST', '/api/say', { token, body }), t.call('POST', '/api/say', { token, body })]);
    assert.equal(a.status, 200); assert.equal(b.status, 200);
    const again = await t.call('POST', '/api/say', { token, body });
    assert.equal(again.json.duplicate, true);
    assert.equal(t.said.length, 1);
    assert.equal((await t.call('POST', '/api/say', { token, body: { id: 'bad id!', text: 'x' } })).status, 400);
    assert.equal((await t.call('POST', '/api/say', { token, body: { id: 'msg-0002-abcd', text: '  ' } })).status, 400);
    assert.equal(t.said.length, 1);
  } finally { t.done(); }
});

test('a message that could not be delivered is not marked sent, so a resend is tried again', async () => {
  let fail = true; const got = [];
  const t = await setup({ say: async (r) => { if (fail) return { ok: false, error: 'window closed' }; got.push(r); return { ok: true }; } });
  try {
    const token = await t.pair();
    const body = { id: 'msg-0003-abcd', text: 'hello' };
    assert.equal((await t.call('POST', '/api/say', { token, body })).status, 503);
    fail = false;
    assert.equal((await t.call('POST', '/api/say', { token, body })).status, 200);
    assert.equal(got.length, 1);
  } finally { t.done(); }
});

test('an answer lands once; an answered question says so', async () => {
  const t = await setup();
  try {
    const token = await t.pair();
    const body = { questionId: 't2#0#abcdef01', pick: 0 };
    const first = await t.call('POST', '/api/answer', { token, body });
    assert.deepEqual(first.json, { ok: true });
    const second = await t.call('POST', '/api/answer', { token, body });
    assert.equal(second.json.already, true);
    assert.equal(t.answered.length, 1);
    assert.equal((await t.call('POST', '/api/answer', { token, body: { questionId: '../x#1' } })).status, 400);
  } finally { t.done(); }
});

test('the snapshot carries the office\'s cubicle spots, and drops a damaged map', () => {
  assert.deepEqual(snapshotFor({ floorSpots: { 'sales-a1': { x: 3, y: -2 } } }).floorSpots, { 'sales-a1': { x: 3, y: -2 } });
  assert.deepEqual(snapshotFor().floorSpots, {});
  assert.deepEqual(snapshotFor({ floorSpots: { a: { x: 1.5, y: 0 } } }).floorSpots, {}, 'a map with a bad entry is not half kept');
  assert.notEqual(snapshotFor().rev, snapshotFor({ floorSpots: { a: { x: 1, y: 1 } } }).rev, 'a move changes rev, so the phone redraws');
});

test('moving a cubicle from the phone: needs a pairing, bad bodies are refused, a good one is saved, a PC refusal comes back', async () => {
  const t = await setup();
  try {
    assert.equal((await t.call('POST', '/api/floor', { body: { spot: 'a', x: 1, y: 1 } })).status, 401);
    const token = await t.pair();
    for (const body of [{}, { spot: 'a' }, { spot: 'a', x: 1.5, y: 1 }, { spot: 'a', x: '1', y: 1 }, { spot: 'a', x: 1e9, y: 1 }, { spot: '', x: 1, y: 1 }, { spot: 'x'.repeat(200), x: 1, y: 1 }, { spot: 7, x: 1, y: 1 }]) {
      assert.equal((await t.call('POST', '/api/floor', { token, body })).status, 400, JSON.stringify(body).slice(0, 60));
    }
    assert.equal((await t.call('POST', '/api/floor', { token, raw: 'x'.repeat(MAX_BODY + 1) })).status, 413);
    assert.equal(t.moved.length, 0, 'nothing bad reached the save');
    const ok = await t.call('POST', '/api/floor', { token, body: { spot: 'sales-a1', x: 3, y: -2, extra: 'ignored' } });
    assert.equal(ok.status, 200);
    assert.deepEqual(t.moved, [{ spot: 'sales-a1', x: 3, y: -2 }]);
    const no = await t.call('POST', '/api/floor', { token, body: { spot: 'sales-a1', x: 99, y: 0 } });
    assert.equal(no.status, 400);
    assert.equal(no.json.error, 'on another cubicle');
  } finally { t.done(); }
});
