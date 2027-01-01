'use strict';
// The phone page's link (src/phone/api.ts) inside the Android app: every call goes through the app's bridge,
// and what the owner sends when the line breaks goes again with the same id before he is told it failed.
const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');

const w = { setTimeout, clearTimeout }; // one window: the page's code is loaded once

function page({ hash = '', token = 't'.repeat(32), answer }) {
  const store = new Map(token ? [['dbm.phone.token', token]] : []), calls = [], tokens = [];
  const def = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  def('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) });
  def('location', { hash, pathname: '/', search: '' });
  def('history', { replaceState() {} });
  def('document', { visibilityState: 'visible', addEventListener() {} });
  def('addEventListener', () => {});
  def('fetch', () => { throw new Error('the page called the address itself'); });
  w.DbmApp = { relay: () => true, token: (t) => tokens.push(t), stop() {}, call(id, method, path, body) {
    calls.push({ method, path, body: body && JSON.parse(body) });
    const a = answer(path, calls.filter((c) => c.path === path).length);
    setTimeout(() => {
      if (!a) return w.__dbmNative(Number(id), 'e', '');
      w.__dbmNative(Number(id), 'h', String(a.status ?? 200));
      w.__dbmNative(Number(id), 'd', Buffer.from(JSON.stringify(a.body)).toString('base64'));
      w.__dbmNative(Number(id), 'x', '');
    }, 1);
  } };
  def('window', w);
  const { PhoneLink } = loadTs('src/phone/api.ts');
  return { link: new PhoneLink(), calls, tokens };
}

test('an answer whose line broke goes again, and is then sent', async () => {
  const p = page({ answer: (path, n) => (path === '/api/answer' ? (n === 1 ? null : { body: { ok: true } }) : null) });
  assert.equal((await p.link.answer({ questionId: 'ask:h1', yes: true })).ok, true);
  assert.deepEqual(p.calls.filter((c) => c.path === '/api/answer').map((c) => c.body), [{ questionId: 'ask:h1', yes: true }, { questionId: 'ask:h1', yes: true }]);
});

test('a refusal by the PC is not sent again', async () => {
  const p = page({ answer: () => ({ status: 503, body: { ok: false, error: 'no window' } }) });
  assert.deepEqual(await p.link.answer({ questionId: 'ask:h1', yes: true }), { ok: false, error: 'no window' });
  assert.equal(p.calls.filter((c) => c.path === '/api/answer').length, 1);
});

test('pairing goes through the app, and an old token is not handed over before it', async () => {
  const p = page({ hash: '#code=abcDEF123', token: 'o'.repeat(32), answer: (path) => (path === '/api/pair' ? { body: { ok: true, token: 'n'.repeat(32) } } : { status: 401, body: {} }) });
  await p.link.start();
  assert.equal(p.calls[0].path, '/api/pair');
  assert.equal(p.calls[0].body.relay, true);
  assert.equal(p.tokens[0], 'n'.repeat(32));
});
