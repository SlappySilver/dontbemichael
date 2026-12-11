'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');
const c = loadTs(path.join(__dirname, '../src/shared/relayCrypto.ts'));
const v = require('./fixtures/relay-vectors.json');
const h = (s) => Buffer.from(s, 'hex');

test('room, ticket, keys match the vectors (and plain node:crypto)', () => {
  const k = h(v.k_hex);
  assert.equal(v.k_base64url, k.toString('base64url'));
  assert.equal(c.roomOf(k), v.room);
  assert.equal(v.room, crypto.createHmac('sha256', k).update('dbm-room').digest('hex').slice(0, 32));
  assert.equal(c.ticketOf(v.secret, v.room), v.ticket);
  const keys = c.deriveKeys(k, h(v.phoneHello), h(v.pcHello));
  assert.equal(keys.p2c.toString('hex'), v.key_p2c);
  assert.equal(keys.c2p.toString('hex'), v.key_c2p);
});

test('locked messages match the vectors both ways; raw GCM agrees with the layout', () => {
  const keys = c.deriveKeys(h(v.k_hex), h(v.phoneHello), h(v.pcHello));
  const phone = c.channelFor('phone', keys), pc = c.channelFor('pc', keys);
  v.phoneToPc.forEach((m, i) => {
    assert.equal(phone.lock(Buffer.from(m.plain_utf8)).toString('hex'), m.locked);
    const n = Buffer.alloc(12); n.writeUInt32BE(i, 8);
    const f = h(m.locked);
    const d = crypto.createDecipheriv('aes-256-gcm', h(v.key_p2c), n);
    d.setAuthTag(f.subarray(-16));
    assert.equal(Buffer.concat([d.update(f.subarray(0, -16)), d.final()]).toString(), m.plain_utf8);
  });
  v.pcToPhone.forEach((m) => assert.equal(pc.lock(Buffer.from(m.plain_utf8)).toString('hex'), m.locked));
  const pc2 = c.channelFor('pc', keys), ph2 = c.channelFor('phone', keys);
  v.phoneToPc.forEach((m) => assert.equal(pc2.unlock(h(m.locked)).toString(), m.plain_utf8));
  v.pcToPhone.forEach((m) => assert.equal(ph2.unlock(h(m.locked)).toString(), m.plain_utf8));
});

test('repeat, gap, reorder, flipped bit, wrong direction, too big: all fail and kill the channel', () => {
  const keys = c.deriveKeys(h(v.k_hex), h(v.phoneHello), h(v.pcHello));
  const mk = () => c.channelFor('pc', keys);
  const [a, b] = v.phoneToPc.map((m) => h(m.locked));
  let ch = mk(); ch.unlock(a);
  assert.throws(() => ch.unlock(a)); assert.equal(ch.failed, true);
  assert.throws(() => ch.unlock(b), /closed/);
  assert.throws(() => mk().unlock(b));
  const bad = Buffer.from(a); bad[0] ^= 1;
  assert.throws(() => mk().unlock(bad));
  assert.throws(() => mk().unlock(h(v.pcToPhone[0].locked)));
  assert.throws(() => mk().unlock(Buffer.alloc(3)));
  const big = c.channelFor('phone', keys);
  assert.throws(() => big.lock(Buffer.alloc(c.MAX_PLAIN + 1)));
  assert.equal(big.lock(Buffer.alloc(c.MAX_PLAIN)).length, c.MAX_FRAME);
});

test('new hellos give new keys', () => {
  const k = h(v.k_hex);
  assert.notEqual(c.deriveKeys(k, c.newHello(), c.newHello()).p2c.toString('hex'), v.key_p2c);
  assert.ok(c.sameTicket('abc', 'abc') && !c.sameTicket('abc', 'abd') && !c.sameTicket('abc', 'ab'));
});
