'use strict';

/**
 * Agents coming back at launch, or starting for the first time, say "clocking
 * in…", not "reconnecting…" or "starting up" (owner, 2026-09-27: "very geeky
 * word").
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');

test('startup captions are office words, and shown translated', () => {
  const store = read('src/renderer/src/store/store.ts');
  assert.match(store, /export const ACTION_CLOCKING_IN = 'clocking in…';/);
  assert.match(store, /action: a\.ptyId \? ACTION_CLOCKING_IN : '',/);
  for (const f of ['src/renderer/src/store/store.ts', 'src/renderer/src/hooks/useHive.ts', 'src/renderer/src/hooks/useRestoreTeam.ts', 'src/renderer/src/components/AddAgentModal.tsx']) {
    assert.doesNotMatch(read(f), /action: '(?:reconnecting…|starting up)'/, f);
  }
  assert.match(read('src/renderer/src/shell/PanelChrome.tsx'), /\? actionText\(action, t\) : '';/);
  assert.match(read('src/renderer/src/scene/studio/StudioStage.tsx'), /const caption = sentence\(\(live \? \(a\.action\?\.trim\(\) \? actionText\(live, t\) : live\) : ''\)/);
  for (const loc of ['en']) {
    assert.ok(JSON.parse(read(`src/renderer/src/i18n/locales/${loc}.json`)).office.activity.clockingIn, loc);
  }
  const { isDurableRole } = loadTs('src/shared/agentRole.ts');
  assert.equal(isDurableRole('clocking in…'), false, 'never mistaken for a job');
});

test('an idle agent says "nothing to do" in the office (owner, 2026-09-27)', () => {
  const store = read('src/renderer/src/store/store.ts');
  assert.match(store, /const plain = action\.trim\(\)\.toLowerCase\(\);\n\s+if \(plain === 'idle'\) return t\('office\.activity\.idle'\);/);
  const en = JSON.parse(read('src/renderer/src/i18n/locales/en.json'));
  assert.equal(en.office.activity.idle, 'nothing to do');
});

test('the member panel stops saying clocking in when the floor does (owner, 2026-12-08)', () => {
  // Value: protects=an idle member's panel never reads Idle with "Clocking in" for good after the app screen reloads; fails_when=the panel shows the marker past the floor's cap, or the panel and floor time it from different moments; why_new=Nick's panel showed Idle and Clocking in long after a reload; seam=pure rule plus source pins
  const { clockingIn, CLOCK_IN_CAP_MS } = loadTs('src/renderer/src/shell/clockingIn.ts');
  const since = new Map();
  const nick = [{ id: 'nick', action: 'clocking in…' }];
  assert.equal(clockingIn(nick, since, 0, 'clocking in…').has('nick'), true, 'just reloaded: clocking in');
  assert.equal(clockingIn(nick, since, CLOCK_IN_CAP_MS, 'clocking in…').has('nick'), false, 'past the cap: not');
  const panel = read('src/renderer/src/shell/PanelChrome.tsx');
  assert.match(panel, /const arriving = useClockingIn\(\[agent\]\);/);
  assert.match(panel, /const raw = action && !\(action === ACTION_CLOCKING_IN && !arriving\.has\(agent\.id\)\) \? actionText\(action, t\) : '';/);
  const hook = read('src/renderer/src/hooks/useClockingIn.ts');
  assert.match(hook, /^export const firstSeen = new Map<string, number>\(\);$/m, 'one first-seen time for the floor, the panel and the opening card');
  const card = read('src/renderer/src/components/TeamClockingIn.tsx');
  assert.match(card, /const arriving = useClockingIn\(agents\);/, 'the opening card keeps no clock of its own');
  assert.match(card, /slowestOut\(agents\.filter\(\(a\) => arriving\.has\(a\.id\) && !stopped\[a\.id\]\), firstSeen\)/);
});
