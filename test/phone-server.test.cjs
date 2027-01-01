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
const { buildSnapshot, words } = loadTs('src/main/phone/phoneSnapshot.ts');

const SECRETS = ['sk-ant-AAAAAAAAAAAAAAAAAAAAAAAA', 'C:\\Users\\Sam\\Documents\\taxes.pdf', 'C:/Users/Sam/Mail/inbox'];

function snapshotFor(extra = {}) {
  return buildSnapshot({
    officeName: 'Test Office',
    registry: [{ id: 'god', name: 'Michael', isGod: true }, { id: 'ann', name: 'Ann', cwd: SECRETS[1] }],
    tasks: [
      { id: 't1', title: 'Write intro', status: 'doing', assignee: 'ann', description: 'PRIVATE DESCRIPTION ' + SECRETS[0], result: 'x' },
      { id: 't2', title: 'Pick a colour', status: 'waiting', assignee: 'god', humanQA: [{ q: 'Which colour?', raisedBy: 'ann', options: [{ label: 'Red', recommended: true }, { label: 'Blue' }], logs: SECRETS[1] }] }
    ],
    asks: [{ id: 'hr_1_abc', q: 'Can I hire a new Designer?', from: 'Michael', boss: true, why: 'See ' + SECRETS[1], job: SECRETS[0] }],
    ...extra
  });
}

async function setup(opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-test-'));
  fs.mkdirSync(path.join(dir, 'page'));
  fs.writeFileSync(path.join(dir, 'page', 'index.html'), '<html>page</html>');
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'nope');
  const answered = [];
  let clock = Date.now();
  let snap = snapshotFor();
  const server = new PhoneServer({
    storePath: path.join(dir, 'phone.json'), pageDir: path.join(dir, 'page'),
    addresses: () => ['127.0.0.1'],
    snapshot: () => snap,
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
  return { server, dir, call, pair, answered, tick: (ms) => { clock += ms; }, setSnap: (s) => { snap = s; }, done: () => { server.stop(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('home addresses only: private ranges count; public, carrier (100.64/10) and loopback do not', () => {
  for (const ok of ['192.168.1.5', '10.0.0.2', '172.16.0.1', '172.31.9.9']) assert.ok(isHomeAddress(ok), ok);
  for (const no of ['8.8.8.8', '127.0.0.1', '172.32.0.1', '100.64.0.1', '100.127.255.1', '100.128.0.1', '169.254.1.1', '0.0.0.0', 'fe80::1']) assert.ok(!isHomeAddress(no), no);
});

test('no token is refused on every call, before any body is read', async () => {
  const t = await setup();
  try {
    for (const [m, u] of [['GET', '/api/state'], ['GET', '/api/events'], ['POST', '/api/answer'], ['POST', '/api/leave']]) assert.equal((await t.call(m, u)).status, 401, u);
    assert.equal((await t.call('GET', '/api/state', { token: 'x'.repeat(43) })).status, 401, 'a made up token');
    assert.equal((await t.call('POST', '/api/answer', { raw: 'x'.repeat(MAX_BODY * 2) })).status, 401, 'a huge body from an unpaired caller');
    assert.equal(t.answered.length, 0);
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

test('a quiet office still sends a beat', async () => {
  const t = await setup();
  try {
    const token = await t.pair();
    const got = [];
    const req = http.request({ host: '127.0.0.1', port: t.server.port, path: '/api/events', headers: { host: `127.0.0.1:${t.server.port}`, authorization: `Bearer ${token}` } }, (res) => { res.on('data', (c) => got.push(String(c))); });
    req.on('error', () => {}); req.end();
    await new Promise((r) => setTimeout(r, 150));
    t.tick(BEAT_MS);
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual(got.slice(1), [': beat\n\n']);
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
  const title = (v) => words(v, 120);
  for (const [v, want] of [
    ['Read C:\\Users\\Pat\\My Files\\tax return.pdf now', 'Read [file] now'], ['Use ghp_abcdefABCDEF1234567890', 'Use [hidden]'],
    ['password: hunter2!', 'password: [hidden]'], ['Write to pat@example.com', 'Write to [email address]'], ['See /home/pat/keys.pem', 'See [file]']
  ]) { assert.equal(title(v), want); }
  for (const v of ['Fix login/signup page', 'Q1/Q2 report', 'Reset password page', 'Token: fix refresh', '2026-12-10-fix-the-login-page-for-all-new-customers', 'Ratio 3:1 / cost']) { assert.equal(title(v), v); }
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
    const big = await t.call('POST', '/api/answer', { token, raw: JSON.stringify({ id: 'abcdefgh', text: 'x'.repeat(MAX_BODY * 2) }) }).catch((e) => ({ status: 'closed:' + e.code }));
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

test('live updates: a snapshot only when it changed, and nothing is read once the phone is gone', async () => {
    const t = await setup();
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
    req.destroy();
    await new Promise((r) => setTimeout(r, 100));
  } finally { t.done(); }
});

test('the snapshot carries none of the forbidden data', () => {
  const s = JSON.stringify(snapshotFor());
  for (const bad of ['PRIVATE DESCRIPTION', 'sk-ant', 'Users', 'taxes', 'secret.txt', 'logs', 'Documents', 'description']) assert.ok(!s.includes(bad), bad);
  const snap = snapshotFor();
  assert.deepEqual(Object.keys(snap).sort(), ['officeName', 'questions', 'rev'], 'only the questions leave the PC');
  assert.deepEqual(snap.questions.map((q) => [q.id.replace(/#[0-9a-f]{8}$/, ''), q.q, q.from, q.boss, q.about, q.yesNo, q.options?.map((o) => o.label)]), [
    ['ask:hr_1_abc', 'Can I hire a new Designer?', 'Michael', true, 'See [file]', true, undefined],
    ['t2#0', 'Which colour?', 'Ann', undefined, 'Pick a colour', undefined, ['Red', 'Blue']]
  ]);
  assert.notEqual(snapshotFor({ officeName: 'x' }).rev, snap.rev);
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

test('a yes or no goes through as one; the calls the phone no longer has are gone', async () => {
  const t = await setup();
  try {
    const token = await t.pair();
    assert.deepEqual((await t.call('POST', '/api/answer', { token, body: { questionId: 'ask:hr_1_abc', yes: false } })).json, { ok: true });
    assert.deepEqual(t.answered, [{ questionId: 'ask:hr_1_abc', yes: false }]);
    assert.equal((await t.call('POST', '/api/answer', { token, body: { questionId: 'ask:../x', yes: true } })).status, 400);
    for (const url of ['/api/say', '/api/floor']) assert.equal((await t.call('POST', url, { token, body: {} })).status, 404, url);
  } finally { t.done(); }
});

test('a damaged pairing file is kept beside the new one, not written over', async () => {
  // Value: protects=the owner's pairings after a half written file; fails_when=the first save replaces what could not be read
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-test-'));
  const file = path.join(dir, 'phone.json');
  fs.writeFileSync(file, '{"phones":[{"id":"1","ha');
  const s = new PhoneServer({ storePath: file, pageDir: dir, addresses: () => ['127.0.0.1'], snapshot: () => snapshotFor(), answer: async () => ({ ok: true }) });
  await s.start(0); s.stop();
  assert.equal(fs.readFileSync(`${file}.damaged`, 'utf8'), '{"phones":[{"id":"1","ha');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).phones, []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a phone whose removal could not be saved is removed from the file at the next check', async () => {
  // Value: protects=a disconnected phone stays out after a restart; fails_when=a failed save is only logged
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-test-'));
  const file = path.join(dir, 'sub', 'phone.json');
  fs.mkdirSync(path.dirname(file));
  const row = { id: '1', name: 'P', hash: 'x'.repeat(64), pairedAt: '', lastSeen: null };
  fs.writeFileSync(file, JSON.stringify({ phones: [row] }));
  const s = new PhoneServer({ storePath: file, pageDir: dir, addresses: () => ['127.0.0.1'], snapshot: () => snapshotFor(), answer: async () => ({ ok: true }) });
  await s.start(0);
  // The folder is a file for a moment, so nothing can be saved in it.
  fs.renameSync(path.dirname(file), path.join(dir, 'away')); fs.writeFileSync(path.dirname(file), '');
  s.disconnect('1');
  assert.equal(s.unsaved, true, 'the owner is told');
  fs.rmSync(path.dirname(file)); fs.renameSync(path.join(dir, 'away'), path.dirname(file));
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).phones.length, 1);
  await s.start(0);
  assert.equal(s.unsaved, false);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).phones.length, 0);
  s.stop(); fs.rmSync(dir, { recursive: true, force: true });
});

test('a long answer to a card of several parts gets through', async () => {
  // Value: protects=an owner's long answer in any alphabet; fails_when=the body limit is below what the page lets them type
  const w = await setup();
  const token = await w.pair();
  const r = await w.call('POST', '/api/answer', { token, body: { questionId: 't2#0#0123abcd', parts: Array.from({ length: 5 }, () => ({ text: 'Я'.repeat(2000) })) } });
  assert.equal(r.status, 200, r.text);
  w.done();
});
