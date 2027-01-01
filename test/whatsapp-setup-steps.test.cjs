'use strict';

/**
 * WhatsApp's main side, asleep in this build (docs/designs/whatsapp-setup-review.md):
 * who may check it, and key refusals that name the Bird setting.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const shared = loadTs('src/shared/whatsapp.ts');
const { saveWhatsAppKey, BirdError } = loadTs('src/main/whatsapp.ts');

test('the picker lists workers only; Michael only when he is alone', () => {
  // Value: protects=records follow roles and Research holds no office data; fails_when=Research, the assistant or Michael (with a team) is offered; why_new=new picker; seam=none; no_claim=the rendered select
  const god = { id: 'michael', isGod: true };
  const asst = { id: 'prep', isAssistant: true };
  const research = { id: 'research' };
  const dana = { id: 'dana' };
  const ids = (list) => shared.pickableMembers(list).map((a) => a.id);
  assert.deepEqual(ids([god, asst, research, dana]), ['dana']);
  assert.deepEqual(ids([god, asst, research]), ['michael'], 'alone, Michael is offered');
  assert.deepEqual(ids([god]), ['michael']);
  assert.deepEqual(ids([]), []);
});

test('every Bird page is an https page on bird.com', () => {
  // Value: protects=the buttons open Bird and nothing else; fails_when=an address is mistyped or not https; why_new=new constants; seam=none; no_claim=the page exists (checked signed in 2026-12-05)
  for (const k of ['BIRD_SIGNUP_URL', 'BIRD_DASHBOARD_URL', 'BIRD_NUMBERS_URL', 'BIRD_API_KEYS_URL', 'BIRD_BILLING_URL']) {
    assert.match(shared[k], /^https:\/\/bird\.com\/dashboard\//, k);
  }
  assert.equal(new Set([shared.BIRD_SIGNUP_URL, shared.BIRD_NUMBERS_URL, shared.BIRD_API_KEYS_URL, shared.BIRD_BILLING_URL]).size, 4, 'each button opens its own page');
});

test('a refused key names the Bird setting', async () => {
  // Value: protects=the owner learns where to make the right key; fails_when=the words revert to the vague ones; why_new=new strings; seam=a fake Bird client; no_claim=Bird's menu names (live check)
  const deps = (fail) => ({
    getConfig: () => ({}), saveConfig: () => {}, setSecret: () => ({ ok: true }), deleteSecret: () => true,
    client: () => ({ listMessages: async () => { if (fail) throw new BirdError(fail, 'x', 401); return { data: [] }; } }),
    forget: () => {}, cancelSuggestions: () => {}, newId: () => 'id1'
  });
  const bad = await saveWhatsAppKey(deps(), 'sk_live_nope');
  assert.equal(bad.reason, 'That is not a Bird key. Make one in Bird under Platform tools, Developer tools, API keys; it starts with bk_.');
  const refused = await saveWhatsAppKey(deps('auth'), 'bk_us1_abcdef');
  assert.equal(refused.reason, 'Bird refused this key. Make it in the Bird workspace that has your WhatsApp number, under Platform tools, Developer tools, API keys, with the whatsapp scope set to Write.');
  assert.equal((await saveWhatsAppKey(deps(), 'bm_eu1_abcdef')).ok, true, 'bm_ keys are still accepted');
});

test('a new key reads again from setup; the first key has nothing to restart', async () => {
  // Value: protects=a key from another workspace does not reuse the old cursor; fails_when=saveWhatsAppKey keeps the cursor on a key change; why_new=specialist review P2 2026-12-06; seam=fake deps
  let cfg = {};
  let restarts = 0;
  const deps = {
    getConfig: () => cfg, saveConfig: (patch) => { cfg = { ...cfg, ...patch }; }, setSecret: () => ({ ok: true }), deleteSecret: () => true,
    client: () => ({ listMessages: async () => ({ data: [] }) }),
    forget: () => {}, cancelSuggestions: () => {}, newId: () => 'id1', restartReading: () => { restarts++; }
  };
  assert.equal((await saveWhatsAppKey(deps, 'bk_us1_abcdef')).ok, true);
  assert.equal(restarts, 0);
  cfg = { whatsapp: { ...cfg.whatsapp, businessNumber: '+15550001111' } };
  const second = await saveWhatsAppKey(deps, 'bk_eu1_ghijkl');
  assert.equal(second.ok, true);
  assert.equal(restarts, 1);
  assert.equal(second.account.id, 'id1', 'the account and its holder stay');
  assert.equal(second.account.businessNumber, undefined, 'the old number is learned again, never reused');
});
