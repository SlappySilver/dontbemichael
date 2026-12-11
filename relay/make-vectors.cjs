'use strict';
// Rebuilds test/fixtures/relay-vectors.json from fixed inputs. Run: node relay/make-vectors.cjs
// Both the TypeScript test and the Java test read that file. Hex unless a name says otherwise.
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('../test/load-ts.cjs');
const c = loadTs(path.join(__dirname, '../src/shared/relayCrypto.ts'));

const k = Buffer.alloc(32, 0).map((_, i) => i + 1);
const secret = 'test-secret-for-vectors';
const phoneHello = Buffer.alloc(16).map((_, i) => 0xa0 + i);
const pcHello = Buffer.alloc(16).map((_, i) => 0xb0 + i);
const room = c.roomOf(k);
const keys = c.deriveKeys(k, phoneHello, pcHello);
const msgs = ['{"t":"req","id":"1","method":"GET","path":"/api/state"}', '', 'x'.repeat(100)];
const run = (from, to) => msgs.map((m) => {
  const plain = Buffer.from(m);
  return { plain_utf8: m, locked: from.lock(plain).toString('hex') };
});
const phone = c.channelFor('phone', keys), pc = c.channelFor('pc', keys);
const phoneToPc = run(phone, pc);
const pcToPhone = run(pc, phone);
// self-check: the other side opens what was locked
const p2 = c.channelFor('pc', keys), c2 = c.channelFor('phone', keys);
phoneToPc.forEach((m) => { if (p2.unlock(Buffer.from(m.locked, 'hex')).toString() !== m.plain_utf8) throw new Error('p2c'); });
pcToPhone.forEach((m) => { if (c2.unlock(Buffer.from(m.locked, 'hex')).toString() !== m.plain_utf8) throw new Error('c2p'); });

const out = {
  note: 'made by relay/make-vectors.cjs. locked = ciphertext||16-byte tag, nonce = 4 zero bytes||counter u64 BE from 0, no AAD',
  k_hex: k.toString('hex'), k_base64url: k.toString('base64url'),
  secret, room, ticket: c.ticketOf(secret, room),
  phoneHello: phoneHello.toString('hex'), pcHello: pcHello.toString('hex'),
  key_p2c: keys.p2c.toString('hex'), key_c2p: keys.c2p.toString('hex'),
  homeNumber: 'AAAAAAAAAAAAAAAAAAAAAA', homeProof: c.homeProof(k, 'AAAAAAAAAAAAAAAAAAAAAA'),
  pairToken: 'test-token-for-vectors', pairedKey: c.pairedKey(k, 'test-token-for-vectors').toString('base64url'),
  phoneToPc, pcToPhone
};
fs.writeFileSync(path.join(__dirname, '../test/fixtures/relay-vectors.json'), JSON.stringify(out, null, 2) + '\n');
console.log('ok', room, out.ticket);
