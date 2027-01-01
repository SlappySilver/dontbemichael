'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');

const { IntegrationBroker } = loadTs('src/main/broker.ts');
const { firstSentence } = loadTs('src/renderer/src/shell/replyTargets.ts');

const call = (url, token, method) => fetch(url, { method, headers: { 'content-type': 'application/json', 'x-md-broker-token': token }, body: method === 'POST' ? '{}' : undefined });

test('broker /google route: a GET is refused and never reaches Google; no Google handler means 404 even for a member', async (t) => {
  // Value: protects=the /google route only relays POSTs from a team member to the Google handler; fails_when=the method check or the missing-handler guard is dropped, so a GET calls Google or a build without Google throws; why_new=google.test.cjs covers only the worker-token 404 and the happy relay; seam=real IntegrationBroker over HTTP; no_claim=tool semantics or access levels
  const calls = [];
  const broker = new IntegrationBroker({ google: async (agentId, op) => { calls.push(op); return { status: 200, body: {} }; } });
  await broker.start();
  t.after(() => broker.stop());
  const token = broker.grant('pty-ana', 'ana');
  assert.equal((await call(`${broker.url()}/google/list_accounts`, token, 'GET')).status, 405);
  assert.equal((await call(`${broker.url()}/google/Bad-Tool`, token, 'POST')).status !== 200, true, 'a tool name outside [a-z_] is not relayed');
  assert.deepEqual(calls, [], 'Google is never called for a refused request');

  const bare = new IntegrationBroker({});
  await bare.start();
  t.after(() => bare.stop());
  const tok = bare.grant('pty-ana', 'ana');
  assert.equal((await call(`${bare.url()}/google/list_accounts`, tok, 'POST')).status, 404);
});

test('firstSentence: the Replying to line is the plain first sentence, capped', () => {
  // Value: protects=the Replying to line shows Michael's question plainly and briefly; fails_when=markdown leaks, the whole reply shows, or a long sentence is not capped; why_new=michael-replies.test.cjs only pins that firstSentence is called; seam=pure helper; no_claim=dock layout
  assert.equal(firstSentence('**Which** room?  I can book\nthe big one.'), 'Which room?');
  assert.equal(firstSentence('No ending punctuation here'), 'No ending punctuation here');
  assert.equal(firstSentence('Version 1.5 is out. Next'), 'Version 1.5 is out.');
  assert.equal(firstSentence('x'.repeat(400)).length, 160);
});
