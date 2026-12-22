'use strict';
// The first launch: only Michael, who asks the owner about themself one
// question at a time (owner, 2026-12-21). It replaced the setup form, which
// stays for Add a business.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');
const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');
const setup = read('src/renderer/src/components/MichaelSetup.tsx');
const { cleanOwnerAnswers, ownerAnswersContext } = loadTs('src/shared/ownerAnswers.ts');
const { teamPlanFromRecord } = loadTs('src/shared/officeRecord.ts');

test('the owner\'s answers reach the agents in the owner\'s words, one line each', () => {
  const text = ownerAnswersContext({ name: ' Sam ', kind: 'I write code', uses: ['Build apps', 'keep\nnotes', '', 7] });
  assert.match(text, /^THE OWNER\./);
  assert.match(text, /\nName: Sam\nDescribes themself as: I write code\nWants to use the office for: Build apps; keep notes$/);
});

test('no answers, or junk in the settings, says nothing', () => {
  for (const v of [undefined, null, {}, [], 'x', { name: '  ', uses: [] }, { uses: 'apps' }]) assert.equal(ownerAnswersContext(v), null, JSON.stringify(v));
  assert.equal(cleanOwnerAnswers({ name: 'a'.repeat(999) }).name.length, 300);
  assert.equal(cleanOwnerAnswers({ uses: Array(50).fill('x') }).uses.length, 12);
});

test('every agent reads the answers, and each office keeps its own', () => {
  assert.match(read('src/main/index.ts'), /return \[\n\s*ownerAnswersContext\(cfg\.owner\),\n\s*companyProfileContext\(/);
  assert.ok(loadTs('src/main/officeKeys.ts').BUSINESS_KEYS.includes('owner'));
});

test('a new office opens with nobody but Michael, and nobody else can be picked', () => {
  assert.match(setup, /const plan = rec \? teamPlanFromRecord\(rec\) : teamPlan\(\[\], \{\}, suggested, \{\}\);/);
  assert.match(setup, /<OnboardingStudio picked=\{NOBODY\} unpicked=\{NOBODY\}/);
  assert.match(setup, /research: \{ on: false, notice: false \}/);
});

test('the start asked for in setup survives the page reload onto the new office, once', () => {
  const app = read('src/renderer/src/App.tsx');
  const set = app.indexOf("sessionStorage.setItem(START_MICHAEL, '1')");
  assert.ok(set > 0 && app.indexOf('window.location.reload()', set) > set);
  assert.doesNotMatch(setup, /requestMichaelStart/, 'the window about to reload never starts him: two windows would start two');
  assert.match(app, /if \(!window\.sessionStorage\.getItem\(START_MICHAEL\)\) return;\n\s*window\.sessionStorage\.removeItem\(START_MICHAEL\);\n\s*useStore\.getState\(\)\.requestMichaelStart\(\);/);
});

test('an office with only Michael in it can be continued after a reinstall', () => {
  assert.deepEqual(teamPlanFromRecord({ version: 1, businessFolder: '/o/Office', team: [] }), { ok: true, business: '/o/Office', team: [], folders: ['/o/Office'] });
  assert.deepEqual(teamPlanFromRecord({ version: 1, team: [] }), { ok: false }, 'no folder recorded: nothing to continue');
});

test('a folder that holds an office is never set up as a new one', () => {
  assert.match(setup, /if \(home && look\?\.hasOffice\) return fail\(t\('onboarding\.resume\.folderInUse'\), 'home'\);/);
  assert.match(setup, /if \(!home\) home = look && !look\.hasOffice \? DEFAULT_HOME : await firstFreeHome\(\);/);
});

test('every line Michael says exists, with no dashes and no fixed name', () => {
  const en = JSON.parse(read('src/renderer/src/i18n/locales/en.json'));
  const get = (k) => k.split('.').reduce((o, p) => o?.[p], en);
  for (const [, k] of setup.matchAll(/\bt\('([A-Za-z0-9_.]+)'/g)) assert.equal(typeof get(k), 'string', k);
  const words = en.onboarding.michael;
  const list = (name) => [...setup.match(new RegExp(`const ${name} = \\[([^\\]]+)\\]`))[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
  for (const k of list('KINDS')) assert.equal(typeof words.kinds[k], 'string', k);
  for (const u of list('USES')) assert.equal(typeof words.uses[u], 'string', u);
  for (const s of ['uses', 'businessName', 'businessType']) assert.equal(typeof words.ask[s], 'string', s);
  assert.doesNotMatch(JSON.stringify(words), /[–—]| - |Michael/);
});
