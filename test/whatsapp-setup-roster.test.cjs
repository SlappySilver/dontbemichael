'use strict';

/**
 * Michael knows WhatsApp is not connected (docs/designs/whatsapp-setup-review.md,
 * E1): one roster line, in team and solo offices, once per session and when it
 * changes, a closing line once it gets connected, and one sentence in his rule
 * that ends with the Connect WhatsApp link.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { whatsappSetupLine, whatsappLineDelivery, WHATSAPP_CONNECTED_LINE } = loadTs('src/shared/agentAccess.ts');
const read = (rel) => fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8');

test('the line shows only with no account, and never in a build without WhatsApp', () => {
  // Value: protects=Michael is told "not connected" only when it is true; fails_when=a connected office gets setup steps; why_new=new line; seam=none; no_claim=Michael's behavior (replay)
  assert.match(whatsappSetupLine({}, true), /^WhatsApp: not connected/);
  assert.equal(whatsappSetupLine({ whatsapp: { id: 'w' } }, true), null);
  assert.equal(whatsappSetupLine({}, false), null, 'SHOW_WHATSAPP off');
});

test('delivered once per session, again when it changes, and closed once after connecting', () => {
  // Value: protects=no repeat on every prompt and no stale "not connected" after connecting; fails_when=the record is ignored or the closing line repeats; why_new=OVE-6; seam=none; no_claim=none beyond protects
  const L = whatsappSetupLine({}, true);
  let d = whatsappLineDelivery(undefined, L, 's1', true);
  assert.equal(d.text, L, 'session start');
  d = whatsappLineDelivery(d.next, L, 's1', false);
  assert.equal(d.text, null, 'not again in the same session');
  d = whatsappLineDelivery(d.next, L, 's2', false);
  assert.equal(d.text, L, 'a new session gets it again');
  d = whatsappLineDelivery(d.next, null, 's2', false);
  assert.equal(d.text, WHATSAPP_CONNECTED_LINE, 'connected mid session: one closing line');
  d = whatsappLineDelivery(d.next, null, 's2', false);
  assert.equal(d.text, null, 'the closing line goes once');
  assert.equal(whatsappLineDelivery(undefined, null, 's3', true).text, null, 'connected from the start: nothing');
  assert.equal(whatsappLineDelivery({ sessionId: 's1', line: L }, null, 's9', true).text, null, 'a new session after connecting: nothing');
});

test('the hook appends the line after both the team and solo branches, for Michael only', () => {
  // Value: protects=a solo office gets the line too (OV-5); fails_when=the line rides only the team roster or reaches members; why_new=new delivery; seam=none; no_claim=the hook end to end
  const hooks = read('src/main/hooks.ts');
  const solo = hooks.indexOf('this.soloByAgent.set(agentId!, { sessionId, solo });');
  const wa = hooks.indexOf('whatsappLineDelivery(this.deliveredWhatsAppLineByAgent.get(agentId!), whatsappSetupLine(this.getConfig())');
  assert.ok(solo > 0 && wa > solo, 'after the solo block');
  assert.match(hooks.slice(solo, wa + 400), /if \(wantsRoster && this\.getConfig\(\)\.businessFolder\) \{[\s\S]*if \(d\.text\) roster = roster \? `\$\{roster\}\\n\$\{d\.text\}` : d\.text;/);
});

