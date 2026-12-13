'use strict';

/**
 * Edges of the only-Michael-assigns rule (src/shared/handoffRule.ts) that
 * only-michael-assigns.test.cjs leaves out: unknown targets, broadcast wording,
 * names missing from the roster, and a long subject on a dropped message.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');

const R = loadTs('src/shared/handoffRule.ts');
const agents = {
  god: { name: 'Michael', isGod: true },
  pam: { name: 'Pam' },
  erin: { name: '  ' },
  prep: { name: 'Prep', isAssistant: true }
};

test('a message to someone not on the roster is left for the router to bounce', () => {
  assert.equal(R.isPeerMessage({ from: 'pam', to: 'scheduler', act: 'request' }, agents, 'god', 'scheduler'), false);
  assert.equal(R.isPeerMessage({ from: 'pam', to: 'ghost', act: 'query' }, agents, 'god', 'ghost'), false);
});

test('Michael under another id, or a sender missing from the roster, is never refused', () => {
  assert.equal(R.isPeerMessage({ from: 'boss', to: 'pam', act: 'request' }, { ...agents, boss: { name: 'Boss', isGod: true } }, 'god', 'pam'), false);
  assert.equal(R.isPeerMessage({ from: 'god', to: 'broadcast', act: 'request' }, agents, 'god', 'broadcast'), false);
  assert.equal(R.isPeerMessage({ from: 'nobody', to: 'broadcast', act: 'request' }, agents, 'god', 'broadcast'), false);
});

test('a message that resolves to Michael (by name) goes through as sent', () => {
  assert.equal(R.isPeerMessage({ from: 'pam', to: 'Michael', act: 'query' }, agents, 'god', 'god'), false);
});

test('a dropped message with a long subject keeps the notice subject short', () => {
  const n = R.hopDropNotice({ from: 'ghost', to: 'pam', subject: 'S'.repeat(400), hops: 13 }, agents);
  assert.equal(n.subject.length, 200);
  assert.match(n.body, /^A message from ghost to Pam passed between agents 13 times/);
});
