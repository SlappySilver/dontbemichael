'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { loadBundledPacks } = loadTs('src/main/packs.ts');
const { cardJobs } = loadTs('src/shared/hireTemplates.ts');
const { CREWS, MAKER_SKILLS, skillAllowed, crewPlan, makerRoleId } = loadTs('src/shared/makerCrews.ts');
const ROOT = path.resolve(__dirname, '..');
const res = loadBundledPacks({ packsDir: () => path.join(ROOT, 'resources', 'packs') });
const makers = res.packs.find((p) => p.pack.businessType === 'makers')?.pack;

test('the makers pack loads and validates, with no business questions in its cards', () => {
  // Value: protects=the owner can hire a coder, web builder, designer, automator, game builder or tester; fails_when=the pack is missing or invalid; why_new=owner point 6; seam=none; no_claim=how the cards look on screen
  assert.deepEqual(res.problems, []);
  assert.ok(makers, 'makers pack present');
  const ids = makers.agents.map((a) => a.id);
  for (const id of ['engineer', 'webbuilder', 'designer', 'automator', 'gamebuilder', 'tester']) assert.ok(ids.includes(id), id);
  for (const a of makers.agents.filter((x) => x.id !== 'oscar')) {
    assert.doesNotMatch(a.workStyle, /\{Business\}|\{City\}/, `${a.id} asks for a business`);
    assert.match(a.workStyle, /Hand over|hand-?over|Say what you did not test|Report/i, `${a.id} has no hand-over`);
  }
});

test('the maker cards are hireable into any office, and no hand-made member is touched', () => {
  const core = res.core;
  const jobs = cardJobs(res.packs.map((p) => p.pack).filter((p) => p.businessType !== 'makers'), core, 'saas-consulting', {});
  assert.ok(!jobs.some((j) => j.key.startsWith('card:makers/')), 'sanity: not in the list without the pack');
  const all = cardJobs(res.packs.map((p) => p.pack), core, 'saas-consulting', {});
  assert.ok(all.some((j) => j.key === 'card:makers/engineer'), 'listed for a business office');
  const taken = new Set(['jim', 'angela', 'erin', 'darryl', 'mccool', 'creed']);
  for (const a of makers.agents) assert.ok(!taken.has(a.character), `${a.id} borrows ${a.character}`);
});

test('every crew is a list of roles the pack has', () => {
  const ids = new Set(makers.agents.map((a) => a.id));
  assert.deepEqual(CREWS.map((c) => c.name), ['Build an app', 'Make a website', 'Design something', 'Automate something', 'Make a game or mod']);
  for (const c of CREWS) for (const r of c.roles) assert.ok(ids.has(r), `${c.name}: ${r}`);
});

test('maker skills exist, are short, and go only to the jobs that need them', () => {
  const ids = new Set(makers.agents.map((a) => a.id));
  for (const [skill, roles] of Object.entries(MAKER_SKILLS)) {
    const text = fs.readFileSync(path.join(ROOT, 'resources', 'skills', skill, 'SKILL.md'), 'utf8');
    assert.ok(text.length < 1200, `${skill} is long`);
    for (const r of roles) assert.ok(ids.has(r), `${skill}: no role "${r}"`);
  }
  assert.equal(skillAllowed('check-a-website', 'makers/webbuilder', 'Renamed to something else'), true, 'the card key survives a rename');
  assert.equal(skillAllowed('check-a-website', undefined, 'Web Builder'), true, 'older members: job title');
  assert.equal(skillAllowed('check-a-website', undefined, 'Finance'), false);
  assert.equal(skillAllowed('check-a-website', 'saas-consulting/oscar', 'Web Builder'), false, 'another pack\'s card is not a maker');
  assert.equal(skillAllowed('check-a-website', undefined, undefined), false);
  assert.equal(skillAllowed('today', undefined, 'Finance'), true, 'other skills go to everyone');
  assert.equal(makerRoleId('makers/tester', 'x'), 'tester');
});

test('the makers pack brings no Finance, but Finance can still be hired', () => {
  assert.ok(!makers.agents.some((a) => a.id === 'oscar'));
  assert.ok(!makers.defaultPicks.includes('oscar'));
  const all = cardJobs(res.packs.map((p) => p.pack), res.core, 'makers', {});
  assert.ok(all.some((j) => j.title === 'Finance'), 'the Finance card is still offered');
  for (const a of makers.agents) assert.ok(a.character, `${a.id} needs a face`);
});

test('a crew skips roles the office already fills, by card or by job title', () => {
  const site = CREWS.find((c) => c.id === 'website');
  assert.deepEqual(crewPlan(site, []).map((m) => m.covered), [false, false, false]);
  const plan = crewPlan(site, [{ sourceCard: 'makers/webbuilder', title: 'Anything' }, { title: 'Designer' }]);
  assert.deepEqual(plan.map((m) => [m.role, m.covered]), [['webbuilder', true], ['designer', true], ['tester', false]]);
  assert.equal(crewPlan(site, [{ sourceCard: 'saas-consulting/pam', title: 'Web Builder' }])[0].covered, false, 'a card from another pack is not a maker');
});
