'use strict';

/**
 * The studio lab (tools/studio-lab) stays buildable and self-contained
 * (owner, 2026-10-01: it is the demo and video tool, and must not be lost or
 * break silently when the studio changes).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

test('the studio lab builds into one self-contained HTML file', { timeout: 120_000 }, async () => {
  const { buildLab } = await import(pathToFileURL(path.resolve(__dirname, '../tools/studio-lab/build.mjs')).href);
  const html = await buildLab(null);
  assert.match(html, /<title>Don't Be Michael · Studio lab<\/title>/);
  assert.match(html, /Studio lab/);
  // Nothing loads from the network: no external scripts, styles or fonts.
  assert.doesNotMatch(html, /<script[^>]+src=/i);
  assert.doesNotMatch(html, /<link[^>]+href=["']?https?:/i);
  assert.doesNotMatch(html, /url\(["']?https?:/i);
  // A fictional office only (MoblizeIT is a reference office, never sample data).
  assert.doesNotMatch(html, /moblize/i);
  assert.ok(html.length < 8 * 1024 * 1024, `the lab is ${(html.length / 1048576).toFixed(1)} MB`);
});

test('the committed docs/demo/studio-lab.html is the built lab: self-contained, a fictional office only', () => {
  // Value: protects=the shipped demo page loads nothing from the network and holds no real office; fails_when=a rebuild commits a page with external scripts or reference office data; why_new=the build test checks a fresh build, not the committed file; seam=none; no_claim=that the committed page matches the current source
  const fs = require('node:fs');
  const html = fs.readFileSync(path.resolve(__dirname, '../docs/demo/studio-lab.html'), 'utf8');
  assert.match(html, /<title>Don't Be Michael · Studio lab<\/title>/);
  assert.doesNotMatch(html, /<script[^>]+src=/i);
  assert.doesNotMatch(html, /<link[^>]+href=["']?https?:/i);
  assert.doesNotMatch(html, /moblize/i);
});

test('in the lab every card stays folded until hovered or spotlit, one at a time (owner, 2026-10-01)', () => {
  const fs = require('node:fs');
  const lab = fs.readFileSync(path.resolve(__dirname, '../tools/studio-lab/lab.tsx'), 'utf8');
  assert.match(lab, /<StudioStage config=\{config\} quietCards \/>/);
  assert.match(lab, /new CustomEvent\('cth:demo-spotlight', \{ detail: agentId \}\)/);
  const stage = fs.readFileSync(path.resolve(__dirname, '../src/renderer/src/scene/studio/StudioStage.tsx'), 'utf8');
  // Quiet cards: work alone no longer opens a card; selection, hover and a spotlight do.
  assert.doesNotMatch(stage, /const working = /);
  assert.match(stage, /window\.addEventListener\('cth:demo-spotlight', onSpot\);/);
});

test('autoplay tells the day: closed from the first frame, the opening, then random events (owner, 2026-10-01)', () => {
  const fs = require('node:fs');
  const lab = fs.readFileSync(path.resolve(__dirname, '../tools/studio-lab/lab.tsx'), 'utf8');
  assert.match(lab, /if \(params\.has\('autoplay'\)\) closeOffice\(\);/, 'dark before the first paint');
  assert.match(lab, /const allIn = openOffice\(1800, timers\);/);
  assert.match(lab, /timers\.push\(at\(allIn \+ 1200, \(\) => \{/, 'events start once everyone is in');
  assert.match(lab, /if \(k === last\) k = \(k \+ 1\) % steps\.length;/, 'never the same event twice running');
});

test('the lab plays a new office first launch with the setup card the app draws', () => {
  // Value: protects=the demo shows the first launch checklist as the app draws it; fails_when=the play is dropped or stops using setupView and OpeningCard rows; why_new=the setup card (first-launch-setup.md) came after the lab; seam=source pins; no_claim=the timing matches a real launch
  const fs = require('node:fs');
  const lab = fs.readFileSync(path.resolve(__dirname, '../tools/studio-lab/lab.tsx'), 'utf8');
  const card = fs.readFileSync(path.resolve(__dirname, '../tools/studio-lab/setupCard.tsx'), 'utf8');
  assert.match(lab, /label: 'First launch: the setup card', run: \(\) => runSetup\(\)/);
  assert.match(lab, /<SetupCard s=\{setup\}/);
  assert.match(card, /const view = setupView\(\{/, 'rows come from the app logic');
  assert.match(card, /<OpeningCard tone="indigo" title=\{t\('office\.firstDay\.title'\)\} rows=\{view\.rows\.map\(rowText\)\}/);
  assert.match(card, /t\('office\.firstDay\.allSet'\)/);
});

test('the office demo builds into one self-contained HTML file, a fictional office only', { timeout: 120_000 }, async () => {
  // Value: protects=the self playing demo (docs/demo/office-demo.html) keeps building from the app's real screens and loads nothing from the network; fails_when=a screen it drives stops bundling, or the page pulls an outside script or holds reference office data; why_new=the demo is a second entry beside the lab; seam=esbuild bundle; no_claim=that the scripted clicks still land (that needs a browser)
  const fs = require('node:fs');
  const { buildDemo } = await import(pathToFileURL(path.resolve(__dirname, '../tools/studio-lab/build.mjs')).href);
  for (const html of [await buildDemo(null), fs.readFileSync(path.resolve(__dirname, '../docs/demo/office-demo.html'), 'utf8')]) {
    assert.match(html, /<title>Don't Be Michael · Office demo<\/title>/);
    assert.match(html, /Juniper Financial Planners/);
    assert.doesNotMatch(html, /<script[^>]+src=/i);
    assert.doesNotMatch(html, /<link[^>]+href=["']?https?:/i);
    assert.doesNotMatch(html, /url\(["']?https?:/i);
    assert.doesNotMatch(html, /moblize/i);
    // dontbemichael.com serves it, and refuses any en or em dash it serves.
    assert.doesNotMatch(html, /[\u2013\u2014]/, 'no en or em dash, even inside a regex');
  }
});

test('the office demo pauses for a presenter and can stop after every scene', () => {
  // Value: protects=a presenter can hold the demo to talk (click, Space, the controls) and step it scene by scene; fails_when=the pause stops holding the script clock, a scene loses its stop, or clicks reach the app; why_new=owner asked to pause the demo to talk longer (2026-12-07); seam=source pins; no_claim=how it looks (checked by a playthrough)
  const fs = require('node:fs');
  const demo = fs.readFileSync(path.resolve(__dirname, '../tools/studio-lab/demo.tsx'), 'utf8');
  assert.match(demo, /if \(!paused\) left -= now - last;/, 'every wait counts only playing time');
  assert.equal((demo.match(/await sceneEnd\(\);/g) ?? []).length, 10, 'each of the ten scenes ends in a stop');
  assert.match(demo, /let stepping = params\.has\('step'\);/);
  assert.match(demo, /data-demo-shield="1" onClick=\{toggle\}/, 'a click pauses and never reaches the app');
  assert.match(demo, /if \(key === ' '\) setPaused\(!paused\);/);
  assert.doesNotMatch(demo, /e\.target instanceof HTMLInputElement/, 'Space pauses even while setup has a field focused');
});

test('the office demo fills the address at once, skips Manager and Permissions, and holds longest on Pulse', () => {
  // Value: protects=the owner's cut of the demo (2026-12-07): the address reads at once, the Manager and Permissions steps stay off screen, Pulse holds for talking; fails_when=the address is typed key by key again, a skipped step is shown, or the Pulse hold shrinks; why_new=owner review of the first cut; seam=source pins; no_claim=exact timings (checked by a playthrough)
  const fs = require('node:fs');
  const demo = fs.readFileSync(path.resolve(__dirname, '../tools/studio-lab/demo.tsx'), 'utf8');
  assert.match(demo, /for \(const \[label, value\] of rest\) \{ fill\(/, 'the rest of the address fills at once');
  assert.match(demo, /setOverlay\(\{ curtain: 1, cursor: \{ \.\.\.overlay\.cursor, shown: false \} \}\);\n  await wait\(450\);\n  await nextUnseen\(\);\n  await nextUnseen\(\);/, 'Manager and Permissions pass under the curtain');
  assert.match(demo, /setOverlay\(\{ caption: null \}\);\n  await wait\(12000\);/, 'Pulse holds 12 s, caption gone');
});

test('the office demo fit page shows the demo at 1440 x 900 scaled to the window, from the same folder', () => {
  // Value: protects=the page hosted at dontbemichael.com/demo and put on slides keeps the demo's layout and finds it at /demo with or without a slash; fails_when=the fit page loads the demo from elsewhere, from the network, or stops scaling; why_new=owner asked to host the demo for slides (2026-12-08); seam=source pins; no_claim=how it looks (checked in a browser at three sizes)
  const fs = require('node:fs');
  const fit = fs.readFileSync(path.resolve(__dirname, '../docs/demo/office-demo-fit.html'), 'utf8');
  assert.equal(fit, fs.readFileSync(path.resolve(__dirname, '../tools/studio-lab/demo-fit.html'), 'utf8'), 'the committed copy is the source');
  assert.match(fit, /const W = 1440, H = 900;/);
  assert.match(fit, /scale\(\$\{Math\.min\(innerWidth \/ W, innerHeight \/ H\)\}\)/);
  assert.match(fit, /const src = frame\.dataset\.src \?\? dir \+ 'office-demo\.html';/);
  assert.match(fit, /frame\.src = src \+ \(opts \? \(src\.includes\('\?'\) \? '&' : '\?'\) \+ opts : ''\) \+ location\.hash;/, 'options join a ?v= with &');
  assert.match(fit, /<iframe id="demo" sandbox="allow-scripts"/, 'framed as the site serves it');
  assert.match(fit, /frame\.contentWindow\.postMessage\(\{ demoKey: e\.key \}, '\*'\)/, 'keys reach a sandboxed demo');
  assert.match(fit, /p\.replace\(\/\\\/\?\$\/, '\/'\)/, 'at /demo with no slash it still finds the folder');
  assert.doesNotMatch(fit, /<script[^>]+src=|https?:\/\//i);
});

test('the reference screens do not shoot the Meet step setup no longer has', () => {
  // Value: protects=`npm run shoot` keeps working after the Meet step went; fails_when=tools/studio-lab/shoot.mjs or tools/studio-lab/reference.tsx still names it; why_new=owner 2026-10-30; seam=source pins; no_claim=the shots themselves
  const fs = require('node:fs');
  const path = require('node:path');
  for (const f of ['tools/studio-lab/shoot.mjs', 'tools/studio-lab/reference.tsx']) {
    assert.doesNotMatch(fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8'), /onboarding-meet/, f);
  }
});


test('the lab WhatsApp play shows Kelly checking and suggesting, and the Needs you count rises by one only (site CEO review D5, 2026-12-06)', () => {
  // Value: protects=the site studio shows WhatsApp work and Needs you counts it once; fails_when=the play adds to the proposals instead of assigning, stops skipping while a card shows, or the mock loses listMailProposals; why_new=no lab test covered proposals; seam=source pins; no_claim=visual timing or the app's own Needs you rendering
  const fs = require('node:fs');
  const lab = fs.readFileSync(path.resolve(__dirname, '../tools/studio-lab/lab.tsx'), 'utf8');
  const mock = fs.readFileSync(path.resolve(__dirname, '../tools/studio-lab/mock.ts'), 'utf8');
  assert.match(mock, /listMailProposals: async \(\) => w\.__proposals \?\? \[\],/);
  assert.match(mock, /channel: 'whatsapp', mailbox: 'whatsapp'/);
  const play = lab.slice(lab.indexOf("label: 'WhatsApp: a customer writes'"));
  assert.ok(play.length > 0, 'the play exists');
  const body = play.slice(0, play.indexOf('} },'));
  assert.match(body, /loop: true/, 'joins autoplay');
  assert.match(body, /if \(w\.__proposals\?\.length\) return;/, 'skips while one shows');
  assert.match(body, /using\('mcp__md-whatsapp__read_chat'\)/);
  assert.match(body, /using\('mcp__md-whatsapp__suggest_reply'\)/);
  // The card line comes from the action, as useHive sets it; then Kelly goes back to her day.
  assert.match(body, /action: `using \$\{t\}`/);
  assert.match(lab.slice(0), /updateAgent\('kelly', \(normal\.get\('kelly'\)/);
  const hive = fs.readFileSync(path.resolve(__dirname, '../src/renderer/src/hooks/useHive.ts'), 'utf8');
  assert.match(hive, /action: `using \$\{e\.tool\}`/);
  assert.match(body, /w\.__proposals = \[\{ \.\.\.WA_PROPOSAL/, 'assigned, one card');
  assert.match(body, /w\.__proposals = \[\];/, 'the card closes');
  assert.doesNotMatch(body, /__proposals\.push|\.\.\.\(w\.__proposals/, 'never added to');
  assert.equal((body.match(/fire\('onMailProposalsUpdated', null\)/g) ?? []).length, 2);
  // The chip words the play relies on (store.ts maps these tools to them).
  const store = fs.readFileSync(path.resolve(__dirname, '../src/renderer/src/store/store.ts'), 'utf8');
  assert.match(store, /wa\[1\] === 'suggest_reply' \? k\('suggestingWhatsApp'\) : k\('checkingWhatsApp'\)/);
});

test('the /whatsapp social card comes from the real whatsapp reference screen, 1200 x 630 (site eng review D17, 2026-12-06)', () => {
  // Value: protects=the /whatsapp link preview the site copies; fails_when=the shot, the build.py step or the PNG goes missing or changes size; why_new=build.py made one fixed card; seam=source pins and the PNG header; no_claim=how the picture looks
  const fs = require('node:fs');
  const root = path.resolve(__dirname, '..');
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  assert.match(read('tools/studio-lab/shoot.mjs'), /\['whatsapp', '\?shot=whatsapp'\]/);
  const ref = read('tools/studio-lab/reference.tsx');
  assert.match(ref, /if \(shot === 'whatsapp'\) .*w\.__proposals = \[WA_PROPOSAL\];/);
  assert.match(ref, /launchLock: false,\n  opening: \{ kind: 'over' \},\n  \.\.\.SHOTS\[shot\]/, 'the office is open in every shot, this one included');
  const build = read('branding/source/build.py');
  assert.match(build, /"social-whatsapp": build_social_whatsapp/);
  assert.match(build, /social_card\("og-card-whatsapp\.png", "whatsapp\.png"/);
  for (const [f, w, h] of [['branding/reference/studio/whatsapp.png', 1440, 900], ['branding/social/og-card-whatsapp.png', 1200, 630]]) {
    const png = fs.readFileSync(path.join(root, f));
    assert.equal(png.readUInt32BE(16), w, `${f} width`);
    assert.equal(png.readUInt32BE(20), h, `${f} height`);
  }
});
