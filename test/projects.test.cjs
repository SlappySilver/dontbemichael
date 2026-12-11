'use strict';

/**
 * Projects (owner, 2026-12: coding and websites, not just office work): an
 * office can work on projects with no business. Covers the project list, the
 * config, the instruction text and the setup's no-business path.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'md-projects-'));
const electron = require.resolve('electron');
require.cache[electron] = { id: electron, filename: electron, loaded: true, exports: { app: { getPath: () => userData }, Notification: class { show() {} static isSupported() { return false; } } } };
const projects = loadTs('src/shared/projects.ts');
const config = loadTs('src/main/config.ts');
const { HiveManager } = loadTs('src/main/hive.ts');
test.after(() => fs.rmSync(userData, { recursive: true, force: true }));

const site = { id: 'site', name: 'My website', folder: path.join(userData, 'site'), goal: 'Launch a landing page for my app' };
const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');

async function prompts(t, business) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-projects-hive-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const hive = new HiveManager(() => home);
  await hive.ensureAgent({ id: 'god', name: 'Michael', provider: 'claude', cwd: home, isGod: true });
  await hive.ensureAgent({ id: 'pam', name: 'Pam', provider: 'claude', cwd: home, role: 'Coder: builds things' });
  const make = (id, name, extra) => hive['injectedPrompt']({ id, name, cwd: home, ...extra }, path.join(hive.root(), 'agents', id), hive.root(), false, undefined, '/w/Office', undefined, undefined, undefined, business);
  return { michael: make('god', 'Michael', { isGod: true }), pam: make('pam', 'Pam', { role: 'Coder: builds things' }) };
}

test('projects are cleaned: whole ones only, trimmed, unique ids', () => {
  const list = projects.cleanProjects([site, { ...site }, { id: 'x', name: ' ', folder: '/a', goal: 'g' }, null, 'junk', { ...site, id: 'two', goal: '  one\n line ' }]);
  assert.deepEqual(list.map((p) => p.id), ['site', 'two']);
  assert.equal(list[1].goal, 'one line');
  assert.deepEqual(projects.cleanProjects(undefined), []);
  assert.deepEqual(projects.missingProjectFields({ name: 'a', folder: ' ', goal: '' }), ['folder', 'goal']);
  assert.equal(projects.newProjectId('My Website!', [site]), 'my-website');
  assert.equal(projects.newProjectId('Site', [{ ...site, id: 'site' }]), 'site-2');
});

test('the projects block is empty with no projects and is its own block with some', () => {
  assert.equal(projects.projectsBlock(undefined), '');
  assert.equal(projects.projectsBlock([]), '');
  const block = projects.projectsBlock([site]);
  assert.match(block, /^## Projects\n/);
  assert.ok(block.includes(site.folder) && block.includes(site.goal) && block.includes('My website'));
});

test('Michael and the members get the projects block only when there are projects', async (t) => {
  const withP = await prompts(t, { name: 'Harbor Pizza', projects: [site] });
  for (const p of [withP.michael, withP.pam]) { assert.match(p, /^## Projects$/m); assert.ok(p.includes(site.folder)); assert.ok(p.includes(site.goal)); }
  const without = await prompts(t, { name: 'Harbor Pizza' });
  for (const p of [without.michael, without.pam]) assert.doesNotMatch(p, /## Projects/);
  assert.match(without.michael, /office manager for Harbor Pizza/);
});

test('with no business the instructions never say "the business"', async (t) => {
  const none = await prompts(t, { noBusiness: true, projects: [site] });
  for (const p of [none.michael, none.pam]) {
    assert.deepEqual(p.match(/.{0,50}\b[Tt]he business.{0,30}/g) ?? [], []);
    assert.match(p, /the office/);
  }
  assert.match(none.michael, /office manager for the office\./);
  // A business office keeps its wording.
  const biz = await prompts(t, {});
  assert.match(biz.michael, /the business/);
});

test('an office set up for projects only saves no business fields, and project folders are writable to members', () => {
  config.writeConfig({ onboardingComplete: true, harnessHome: path.join(userData, 'home'), officePurpose: 'projects', projects: [site] });
  const c = config.readConfig();
  assert.equal(c.onboardingComplete, true);
  assert.equal(c.officePurpose, 'projects');
  assert.deepEqual(c.projects, [site]);
  for (const k of ['businessType', 'businessName', 'businessCity', 'companyProfile']) assert.equal(c[k], undefined, k);
  assert.equal(projects.officeHasBusiness(c), false);
  const idx = read('src/main/index.ts');
  assert.match(idx, /extraWritableDirs: \[[^\]]*projectFolders/);
  assert.match(idx, /noBusiness: !officeHasBusiness\(cfg\)/);
});

test('the setup path for projects only skips every business question', () => {
  const w = read('src/renderer/src/components/OnboardingWizard.tsx');
  const patch = w.slice(w.indexOf('onboardingComplete: true,'), w.indexOf('harnessHome, // the same trimmed'));
  for (const k of ['businessType', 'businessName', 'businessCity', 'companyProfile']) assert.match(patch, new RegExp(`${k}: [^\\n]*noBusiness`), `${k} is dropped for projects only`);
  assert.match(w, /const businessGaps = noBusiness \? \[\]/);
  assert.match(w, /s === 'business' \? \(noBusiness \? 'team' : 'details'\)/);
  assert.match(w, /!\(noBusiness && s === 'details'\)/);
  assert.match(w, /\{noBusiness \? null : \(<>/);
});

test('an old business config loads unchanged and gains no projects', () => {
  const old = path.join(userData, 'old');
  fs.mkdirSync(old, { recursive: true });
  const before = config.readConfig();
  config.writeConfig({ officePurpose: undefined, projects: undefined });
  config.writeConfig({ businessType: 'restaurant-food', businessName: 'Harbor Pizza', businessCity: 'Austin' });
  const c = config.readConfig();
  assert.equal(c.businessName, 'Harbor Pizza');
  assert.equal(c.businessType, 'restaurant-food');
  assert.equal(c.officePurpose, undefined);
  assert.equal(projects.officeHasBusiness(c), true);
  assert.equal(before.registeredRepos.length, c.registeredRepos.length);
});

test('removing a project leaves its folder and files alone', () => {
  fs.mkdirSync(site.folder, { recursive: true });
  const f = path.join(site.folder, 'index.html');
  fs.writeFileSync(f, '<h1>hi</h1>');
  config.writeConfig({ projects: [site] });
  config.writeConfig({ projects: projects.removeProject(config.readConfig().projects, 'site') });
  assert.deepEqual(config.readConfig().projects, []);
  assert.equal(fs.readFileSync(f, 'utf8'), '<h1>hi</h1>');
  const ui = read('src/renderer/src/components/ProjectsEditor.tsx');
  assert.doesNotMatch(ui, /rmSync|unlink|rm\(|trash|deleteFolder/i);
});

test('projects-only setup offers the makers pack, whose roles are the maker roles', () => {
  const w = read('src/renderer/src/components/OnboardingWizard.tsx');
  assert.match(w, /noBusiness\s*\? \(packs\?\.find\(\(p\) => p\.businessType === 'makers'\)/);
  const pack = JSON.parse(read('resources/packs/makers.json'));
  assert.equal(pack.businessType, 'makers');
  const ids = pack.agents.map((a) => a.id);
  for (const id of ['engineer', 'webbuilder', 'designer', 'automator']) assert.ok(ids.includes(id), id);
});

test('a card names its project: kept trimmed and cut at 80, dropped when not text, shown on the card and in its detail', () => {
  const { parseTasks } = loadTs('src/renderer/src/components/hiveTasks.ts');
  const parsed = parseTasks({ tasks: [{ id: 'a', title: 'A', status: 'todo', project: '  My website ' }, { id: 'b', title: 'B', status: 'todo', project: 7 }, { id: 'c', title: 'C', status: 'todo', project: 'x'.repeat(200) }] });
  assert.deepEqual(parsed.map((t) => t.project?.length ?? null), [10, null, 80]);
  assert.equal(parsed[0].project, 'My website');
  const k = read('src/renderer/src/components/TasksKanban.tsx');
  assert.equal((k.match(/data-project/g) ?? []).length, 2);
});

test('no-business wording leaves names, folders and the owner\'s own words alone', async (t) => {
  const own = { id: 'b', name: 'Mind the business', folder: '/w/the business/site', goal: 'Tell the business story' };
  const p = await prompts(t, { noBusiness: true, projects: [own] });
  for (const text of [p.michael, p.pam]) {
    assert.ok(text.includes(`- ${own.name} (folder ${own.folder}). Goal: ${own.goal}`));
    assert.doesNotMatch(text.split(own.name).join('').split(own.folder).join('').split(own.goal).join(''), /\b([Tt]he|[Tt]his) business\b/);
  }
  assert.equal(projects.noBusinessWording('the business. the business plan', ['the business plan']), 'the office. the business plan');
});

test('adding projects to a business office only adds the projects block to its prompts', async (t) => {
  const b = { name: 'Harbor Pizza', city: 'Austin', typeName: 'Restaurant', briefing: 'Feeds people at {Business}.' };
  const strip = (s) => s.replace(/md-projects-hive-\w+/g, 'H');
  const before = await prompts(t, b);
  const after = await prompts(t, { ...b, noBusiness: false, projects: [site] });
  for (const who of ['michael', 'pam']) assert.equal(strip(after[who]).replace(projects.projectsBlock([site]) + '\n', ''), strip(before[who]), who);
});

test('an existing office keeps its six hand-made members and their config; crews count them as already there', () => {
  const { crewPlan, CREWS, skillAllowed } = loadTs('src/shared/makerCrews.ts');
  const team = [['jim', 'Web Builder'], ['angela', 'Sheets Builder'], ['erin', 'Designer'], ['darryl', 'Automator'],
    ['mccool', 'Software Engineer and build team lead'], ['creed', 'Quality Control']];
  const keys = { businessType: 'restaurant-food', businessName: 'Harbor Pizza', businessCity: 'Austin', onboardingComplete: true, businessTeam: team.map(([agentId]) => ({ agentId, folder: path.join(userData, 'Biz', agentId) })) };
  config.writeConfig({ ...keys, officePurpose: undefined, projects: undefined });
  const c = config.readConfig();
  for (const k of Object.keys(keys)) assert.deepEqual(c[k], keys[k], k);
  assert.equal(projects.officeHasBusiness(c), true);
  const left = (id) => crewPlan(CREWS.find((x) => x.id === id), team.map(([, title]) => ({ title }))).filter((r) => !r.covered).map((r) => r.role);
  assert.deepEqual(CREWS.map((x) => left(x.id)), [[], [], [], [], ['gamebuilder']]);
  assert.equal(skillAllowed('check-a-website', undefined, 'Sheets Builder'), false);
  assert.equal(skillAllowed('check-a-website', undefined, 'Web Builder'), true);
});

test('members put on a project are kept, and junk in the list is dropped', () => {
  assert.deepEqual(projects.cleanProjects([{ ...site, members: ['jim', 'jim', 3, ''] }])[0].members, ['jim']);
  assert.equal('members' in projects.cleanProjects([site])[0], false);
});
