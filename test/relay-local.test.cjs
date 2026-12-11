'use strict';
// Runs the real relay Worker locally (wrangler dev --local, from this project or RELAY_TOOLS) and talks to it with ws.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const WebSocket = require('ws');
const loadTs = require('./load-ts.cjs');
const c = loadTs(path.join(__dirname, '../src/shared/relayCrypto.ts'));

const tools = process.env.RELAY_TOOLS || path.resolve(__dirname, '..');
const have = fs.existsSync(path.join(tools, 'node_modules/wrangler'));
const PORT = Number(process.env.RELAY_PORT || 8798);
const SECRET = 'local-test-secret';
const base = `127.0.0.1:${PORT}`;
const roomOf = (n) => c.roomOf(Buffer.alloc(32, n));
const ticket = (room) => c.ticketOf(SECRET, room);

let relay;
test.before(async () => {
  if (!have) return;
  const { startRelay } = await import(pathToFileURL(path.join(__dirname, '../relay/local.mjs')).href);
  relay = startRelay(PORT, SECRET);
  await relay.ready;
});
test.after(async () => { if (relay) await relay.stop(); });

const skip = have ? false : 'wrangler not installed (RELAY_TOOLS)';

function open(room, role, tk = ticket(room)) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://${base}/v1/${room}?role=${role}`, { headers: { Authorization: `Bearer ${tk}` } });
    ws.log = [];
    ws.on('message', (d, bin) => ws.log.push(bin ? Buffer.from(d) : d.toString()));
    ws.once('open', () => resolve(ws));
    ws.once('unexpected-response', (_q, res) => { let n = 0; res.on('data', (b) => (n += b.length)); res.on('end', () => reject(Object.assign(new Error('refused'), { status: res.statusCode, bytes: n }))); });
    ws.once('error', () => {});
  });
}
const raw = (p, method, headers) => new Promise((resolve, reject) => {
  const q = require('node:http').request({ host: '127.0.0.1', port: PORT, path: p, method, headers }, (res) => { let bytes = 0; res.on('data', (b) => (bytes += b.length)); res.on('end', () => resolve({ status: res.statusCode, bytes })); });
  q.on('error', reject); q.end();
});
const until = async (f, ms = 4000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 20)); } };
const closed = (ws) => new Promise((r) => (ws.readyState === 3 ? r({ code: ws.closeCode }) : ws.once('close', (code) => r({ code }))));
const text = (ws, s) => ws.log.filter((m) => m === s).length;

test('refusals: wrong path, method, role, room shape, ticket all 4xx with empty body', { skip }, async () => {
  const room = roomOf(1), good = ticket(room);
  const cases = [
    [`/v1/${room}?role=pc`, 'bad-ticket'], [`/v1/${room}?role=pc`, ticket(roomOf(2))], [`/v1/${room}?role=pc`, undefined],
    [`/v1/${room}?role=admin`, good], [`/v1/${room}`, good], [`/v1/${room}?role=pc&x=1`, good],
    [`/v1/${room.slice(1)}?role=pc`, good], [`/v1/${room.toUpperCase()}?role=pc`, good], [`/v2/${room}?role=pc`, good], ['/', good], [`/v1/${room}/x?role=pc`, good]
  ];
  for (const [p, tk] of cases) {
    const res = await raw(p, 'GET', { Upgrade: 'websocket', Connection: 'Upgrade', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', ...(tk ? { Authorization: `Bearer ${tk}` } : {}) });
    assert.ok(res.status >= 400 && res.status < 500, `${p} ${tk} -> ${res.status}`);
    assert.equal(res.bytes, 0, p);
  }
  for (const method of ['POST', 'PUT', 'DELETE']) {
    const res = await raw(`/v1/${room}?role=pc`, method, { Authorization: `Bearer ${good}` });
    assert.ok(res.status >= 400 && res.status < 500); assert.equal(res.bytes, 0);
  }
  const plain = await raw(`/v1/${room}?role=pc`, 'GET', { Authorization: `Bearer ${good}` });
  assert.ok(plain.status >= 400 && plain.status < 500); assert.equal(plain.bytes, 0);
  const e = await open(room, 'pc', 'x'.repeat(43)).catch((x) => x);
  assert.equal(e.status, 401); assert.equal(e.bytes, 0);
});

test('both ways, peer notices, binary untouched, locked messages end to end', { skip }, async () => {
  const room = roomOf(10);
  const pc = await open(room, 'pc');
  const phone = await open(room, 'phone');
  await until(() => text(pc, '{"peer":"up"}') === 1 && text(phone, '{"peer":"up"}') === 1);
  const keys = c.deriveKeys(Buffer.alloc(32, 7), c.newHello(), c.newHello());
  const a = c.channelFor('phone', keys), b = c.channelFor('pc', keys);
  phone.send(a.lock(Buffer.from('hello pc')));
  await until(() => pc.log.some(Buffer.isBuffer));
  assert.equal(b.unlock(pc.log.find(Buffer.isBuffer)).toString(), 'hello pc');
  pc.send(b.lock(Buffer.from('hello phone')));
  await until(() => phone.log.some(Buffer.isBuffer));
  assert.equal(a.unlock(phone.log.find(Buffer.isBuffer)).toString(), 'hello phone');
  const raw = Buffer.from([0, 255, 1, 2]); pc.send(raw);
  await until(() => phone.log.filter(Buffer.isBuffer).length === 2);
  assert.deepEqual(phone.log.filter(Buffer.isBuffer)[1], raw);
  phone.close();
  await until(() => text(pc, '{"peer":"down"}') === 1);
  pc.close();
});

test('exactly 128 KB goes through; over it closes the sender and the peer is told', { skip }, async () => {
  const room = roomOf(11);
  const pc = await open(room, 'pc'), phone = await open(room, 'phone');
  await until(() => text(pc, '{"peer":"up"}') === 1);
  phone.send(Buffer.alloc(128 * 1024, 1));
  await until(() => pc.log.some((m) => Buffer.isBuffer(m) && m.length === 128 * 1024));
  phone.send(Buffer.alloc(128 * 1024 + 1, 1));
  assert.equal((await closed(phone)).code, 1009);
  await until(() => text(pc, '{"peer":"down"}') === 1);
  assert.equal(pc.log.filter(Buffer.isBuffer).length, 1);
  pc.close();
});

test('a newer one replaces the older; the peer is not told "down"', { skip }, async () => {
  const room = roomOf(12);
  const pc1 = await open(room, 'pc'), phone = await open(room, 'phone');
  await until(() => text(phone, '{"peer":"up"}') === 1);
  const pc2 = await open(room, 'pc');
  assert.equal((await closed(pc1)).code, 4000);
  await until(() => text(phone, '{"peer":"up"}') === 2);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(text(phone, '{"peer":"down"}'), 0);
  pc2.send(Buffer.from('x')); await until(() => phone.log.some(Buffer.isBuffer));
  phone.send(Buffer.from('y')); await until(() => pc2.log.some(Buffer.isBuffer));
  assert.equal(pc1.log.filter(Buffer.isBuffer).length, 0);
  pc2.close(); phone.close();
});

test('another room cannot be reached; other text is refused; ping answers pong', { skip }, async () => {
  const pcA = await open(roomOf(20), 'pc'), phoneB = await open(roomOf(21), 'phone'), phoneA = await open(roomOf(20), 'phone');
  await until(() => text(pcA, '{"peer":"up"}') === 1);
  assert.equal(text(phoneB, '{"peer":"up"}'), 0);
  pcA.send(Buffer.from('for A only'));
  await until(() => phoneA.log.some(Buffer.isBuffer));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(phoneB.log.length, 0);
  pcA.send('ping'); await until(() => text(pcA, 'pong') === 1);
  assert.equal(text(phoneA, 'pong'), 0);
  phoneA.send('hello'); assert.equal((await closed(phoneA)).code, 1003);
  pcA.close(); phoneB.close();
});

test('after the object has been idle (hibernation), messages, ping and reconnect still work', { skip, timeout: 60000 }, async () => {
  const room = roomOf(30);
  const pc = await open(room, 'pc'), phone = await open(room, 'phone');
  await until(() => text(pc, '{"peer":"up"}') === 1);
  await new Promise((r) => setTimeout(r, 15000)); // the object is evicted after about 10 s without events
  pc.send('ping'); await until(() => text(pc, 'pong') === 1);
  pc.send(Buffer.from('after sleep')); await until(() => phone.log.some(Buffer.isBuffer));
  phone.send(Buffer.from('back')); await until(() => pc.log.some(Buffer.isBuffer));
  await new Promise((r) => setTimeout(r, 15000));
  phone.close();
  await until(() => text(pc, '{"peer":"down"}') === 1);
  const phone2 = await open(room, 'phone');
  await until(() => text(pc, '{"peer":"up"}') === 2 && text(phone2, '{"peer":"up"}') === 1);
  pc.close(); phone2.close();
});
