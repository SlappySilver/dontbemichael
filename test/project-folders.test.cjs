'use strict';

/**
 * Which project folders a member may work in (officeFile.ts projectFoldersFor):
 * only its own projects', and never one wide enough to open something private.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { projectFoldersFor, folderLayoutFor } = loadTs('src/main/officeFile.ts');
const { folderDecision, folderPolicy, windowsShellWallDecision } = loadTs('src/shared/folderAccess.ts');

const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'md-pf-')));
test.after(() => fs.rmSync(home, { recursive: true, force: true }));
const at = (...p) => { const d = path.join(home, ...p); fs.mkdirSync(d, { recursive: true }); return d; };
const app = at('Office');
const biz = at('Documents', 'Biz');
const finance = at('Documents', 'Biz', 'Finance');
const web = at('Documents', 'Biz', 'Web');
const site = at('Work', 'site');
const siteWeb = at('Work', 'site', 'web');
const priv = at('Work', 'site-private');

const agents = {
  god: { cwd: biz, isGod: true },
  oscar: { cwd: finance, role: 'Finance: books' },
  jim: { cwd: web, role: 'Web Builder: sites' },
  andy: { cwd: site, role: 'Software Engineer: code', roleKey: 'makers/engineer' },
  kev: { cwd: siteWeb, role: 'Site person: sites', roleKey: 'makers/webbuilder' },
  nick: { cwd: priv, role: 'Automator: scripts' }
};
const open = (folder, id, members, team = agents) =>
  projectFoldersFor({ projects: [{ id: 'p', name: 'P', folder, goal: 'g', members }], businessFolder: biz, harnessHome: app }, team, id, home);

test('a project opens its folder to the members on it and nobody else', () => {
  assert.deepEqual(open(site, 'andy'), [site]);
  assert.deepEqual(open(site, 'kev'), [site], 'a folder inside the project');
  for (const id of ['jim', 'oscar', 'nick', 'god', 'nobody']) assert.deepEqual(open(site, id), [], id);
  assert.deepEqual(open(site, 'jim', ['jim']), [site], 'put on it by the owner');
  assert.deepEqual(open(path.join(site, '..', 'site') + path.sep, 'andy'), [site], '.. and a trailing slash');
  if (process.platform === 'win32') {
    const odd = site.toUpperCase().replace(/\\/g, '/');
    assert.ok(open(odd, 'andy').includes(site), 'case and slashes');
  }
});

test('a project folder too wide to be one project opens nothing, even to a member put on it', () => {
  const wide = {
    'disk root': path.parse(home).root, home, 'above home': path.dirname(home),
    'the business folder': biz, 'above the business folder': path.join(home, 'Documents'),
    'the app folder': app, 'inside the app folder': at('Office', 'hive'), 'keys': at('.ssh'),
    'back up with ..': path.join(site, '..', '..'), 'raw ..': site + '/../../Documents', relative: 'site'
  };
  for (const [why, folder] of Object.entries(wide)) assert.deepEqual(open(folder, 'jim', ['jim', 'andy', 'oscar', 'nick']), [], why);
});

test('a folder holding a private member folder opens nothing unless that member is on the project', () => {
  const work = path.join(home, 'Work');
  const team = { ...agents, meredith: { cwd: at('Work', 'Finance'), role: 'Finance: books' } };
  assert.deepEqual(open(work, 'andy', undefined, team), []);
  assert.deepEqual(open(work, 'andy', ['meredith'], team), [work]);
});

test('a link is judged by where it goes', () => {
  const link = path.join(home, 'Work', 'link');
  fs.symlinkSync(path.join(home, 'Documents'), link, 'junction');
  assert.deepEqual(open(link, 'jim', ['jim']), [], 'a link to the folder above the business');
  fs.rmSync(link);
  fs.symlinkSync(site, link, 'junction');
  assert.deepEqual(open(link, 'jim', ['jim']), [link, site], 'a link to a plain project opens');
});

test('on a project: its files open, private ones stay closed, in file tools, settings and the Windows shell', () => {
  const projectFolders = open(site, 'jim', ['jim']);
  const layout = folderLayoutFor(biz, Object.values(agents).filter((a) => !a.isGod).map((a) => a.cwd), app);
  const me = { isGod: false, cwd: web, writeFolders: projectFolders, projectFolders };
  const says = (agent, tool, p) => folderDecision(agent, layout, tool, p, true).deny;
  assert.equal(says(me, 'Write', path.join(site, 'index.html')), false);
  assert.equal(says({ ...me, projectFolders: [] }, 'Write', path.join(site, 'index.html')), true, 'without the project: a teammate folder');
  for (const p of [finance, priv, path.join(app, 'private')]) assert.equal(says(me, 'Read', path.join(p, 'x.txt')), true, p);
  const policy = folderPolicy(me, layout, true);
  assert.ok(!policy.sandbox.denyRead.includes(site) && policy.sandbox.denyRead.includes(finance));
  const peers = [finance, site, siteWeb, priv];
  const shell = (p) => windowsShellWallDecision('win32', `dir "${p}"`, peers, [web], projectFolders).deny;
  assert.equal(shell(siteWeb), false);
  assert.equal(shell(finance), true);
  assert.equal(shell(priv), true);
});
