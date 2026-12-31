'use strict';

/**
 * The floor area toggles between the animated office and the full task board
 * (owner, 2026-09-24): the quickest read of who is doing what, what is blocked
 * and what is done. The choice is remembered on this Mac, the office pauses
 * while the board covers it, and the office whiteboard opens the board.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (rel) => fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8');

test('the office shows by default, and the choice is remembered', () => {
  // freshRun (below) loads the store in its own process, so it really starts
  // from this saved state rather than a module cached by an earlier test.
  const r = freshRun({}, `
    const first = store.getState().floorView;
    store.getState().setFloorView('tasks');
    return { first, now: store.getState().floorView, saved: mem['cth.floorView'] };`);
  assert.deepEqual(r, { first: 'office', now: 'tasks', saved: 'tasks' });
});

// Design v2 (branding/DESIGN.md 7.2): the view switch is the tab group in the
// top bar; the board covers the office and leaves room for the bottom bar.
test('the view tabs sit in the top bar, and the board covers the office above the bottom bar', () => {
  const app = read('src/renderer/src/App.tsx');
  const office = app.indexOf('<StudioStage config={config} bleed={columnShown ? columnW + 10 : 0} />');
  const board = app.indexOf("{floorView !== 'office' && floorView !== 'case-study' && (");
  const bottom = app.indexOf('<BottomBar />');
  assert.ok(office > 0 && board > office && bottom > board, 'office, then the board over it, then the bottom bar over both');
  assert.match(app.slice(board, board + 700), /position: 'absolute', inset: 0, zIndex: 50,[\s\S]*paddingBottom: barHidden \? 0 : 96,[\s\S]*\{floorView === 'tasks' && <TasksKanban \/>\}/);
  assert.match(read('src/renderer/src/shell/TopBar.tsx'), /<ViewTabs \/>/);
  assert.doesNotMatch(app, /<FloorViewToggle \/>/);
});

test('the office pauses while the board covers it, and its whiteboard opens the board', () => {
  const floor = read('src/renderer/src/scene/studio/StudioStage.tsx');
  assert.match(floor, /const paused = docHidden \|\| floorView !== 'office';/);
  assert.match(floor, /onClick=\{\(\) => useStore\.getState\(\)\.setFloorView\('tasks'\)\}/);
});

/**
 * Only Needs you carries a coral count (owner, 2026-10-01): a blocked count on
 * the Tasks tab beside it read as the same thing with a different number
 * (7 blocked, 6 waiting on you). Blocked work shows on the board itself.
 */
test('the Tasks tab carries no count; Needs you is the one number for the owner', () => {
  const src = read('src/renderer/src/shell/TopBar.tsx');
  assert.match(src, /views\.map\(\(v\) => tab\(v, t\(`floorView\.\$\{v\}`\)\)\)/);
  assert.doesNotMatch(src, /useTaskCounts/);
  assert.doesNotMatch(src, /blockedTitle/);
});

/**
 * GRAPH moved from Michael's panel to the floor too (owner, 2026-09-24): who
 * talks to whom and what they remember needs the room. Clicking an agent in it
 * still opens that agent's memory on Michael's Memory tab.
 */
/** Load the store in its own process, so it really starts from `saved`
 *  (the module cache would otherwise hand every test the first load). */
function freshRun(saved, body) {
  const { execFileSync } = require('node:child_process');
  const script = `
    const mem = ${JSON.stringify(saved)};
    const storage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
    globalThis.window = { localStorage: storage, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
    globalThis.localStorage = storage;
    const store = require(${JSON.stringify(path.join(__dirname, 'load-ts.cjs'))})('src/renderer/src/store/store.ts').useStore;
    const out = (() => { ${body} })();
    process.stdout.write(JSON.stringify(out));`;
  return JSON.parse(execFileSync(process.execPath, ['-e', script], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' }));
}

test('the floor has a BOARDS view, remembered like the others; a saved graph view falls back to the office', () => {
  const r = freshRun({ 'cth.floorView': 'boards' }, `
    const first = store.getState().floorView;
    store.getState().setFloorView('office');
    return { first, saved: mem['cth.floorView'] };`);
  assert.deepEqual(r, { first: 'boards', saved: 'office' });
  const old = freshRun({ 'cth.floorView': 'graph' }, `return { first: store.getState().floorView, last: store.getState().lastFixedView };`);
  assert.deepEqual(old, { first: 'office', last: 'office' }, 'Who talks to whom is gone; its saved view opens the office');
  assert.match(read('src/renderer/src/App.tsx'), /\{floorView === 'boards' && <BoardsView \/>\}/);
  assert.match(read('src/renderer/src/shell/TopBar.tsx'), /views\.map\(\(v\) => tab\(v, t\(`floorView\.\$\{v\}`\)\)\)/);
  assert.doesNotMatch(read('src/renderer/src/App.tsx'), /MemoryGraphPanel|'graph'/);
  assert.doesNotMatch(read('src/renderer/src/components/CommandCenterPanel.tsx'), /'graph'/);
});

// Design v2: the explanation sits behind an info icon in each view's header
// (fields first, DESIGN.md 2.6), not in a line above it.
test('TASKS explains itself behind an info icon', () => {
  assert.match(read('src/renderer/src/components/TasksKanban.tsx'), /<InfoTip text=\{t\('floorView\.tasksIntro'\)\} \/>/);
  for (const l of ['en']) {
    const j = JSON.parse(read(`src/renderer/src/i18n/locales/${l}.json`));
    for (const k of ['tasksIntro']) assert.ok(j.floorView[k], `${l} ${k}`);
  }
});

test('Tasks and Boards take the whole window: the right column hides there and opening it goes back to the office', () => {
  // Value: protects=the owner's 2026-10-03 ask (no side column on Tasks or Boards) without losing a person's terminal or a half written reply, and a click that opens the column still shows what was clicked; fails_when=the column shows on Tasks or Boards, is unmounted there, or select, openNeedsYou, openAgentMemory or a Michael tab request leaves the view on Tasks or Boards; why_new=owner ask; seam=source pins
  const fs = require('node:fs');
  const path = require('node:path');
  const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');
  const app = read('src/renderer/src/App.tsx');
  // A file tab keeps the column beside it (open-file-tab.md, F1); Tasks and Boards still hide it.
  // Pulse hides it like Tasks (owner, 2026-10-15).
  assert.match(app, /const columnView = floorView === 'office' \|\| floorView === 'file';\s*const columnShown = columnOpen && columnView;/);
  assert.match(app, /\{columnFull && \(\n\s+<SidebarSplitter/);
  assert.match(app, /display: columnView && !minimized \? 'flex' : 'none', flexDirection: 'column'/);
  assert.match(app, /\{\(columnOpen \|\| exiting\) && \(/, 'the column stays mounted while hidden');
  const store = read('src/renderer/src/store/store.ts');
  assert.match(store, /function officeView\(view: FloorView\): \{ floorView\?: FloorView \} \{\n\s+if \(view === 'office' \|\| view === 'file'\) return \{\};\n\s+try \{ window\.localStorage\.setItem\(LS_FLOOR_VIEW, 'office'\); \}/);
  assert.equal((store.match(/\.\.\.officeView\(s\.floorView\)/g) || []).length, 8, 'select, openAgentMemory, openAgentProfile (Pulse), openAgentWork (a stopped Michael), openAgentEmail (a member link in agent text), openNeedsYou and both Michael tab requests');
  // Each also claims the center from the wide 1:1 (wide-dock.test.cjs, 8A).
  assert.match(store, /rightColumn: 'person', centerClaim: 'column', columnMinimized: false, \.\.\.officeView\(s\.floorView\) \};/);
  assert.match(store, /rightColumn: 'board',\n\s+centerClaim: 'column', columnMinimized: false,\n\s+\.\.\.officeView\(s\.floorView\),/);
});

test('the program mark is a link on the platform\'s right side, over the pods, opening the chamber\'s site in the browser', () => {
  // Value: protects=GAACC AI Labs shows small on the platform's right side in every install, never cut by a pod, and opens austinasianchamber.org outside the app; fails_when=it goes under the pods, leaves the side, flips in Arabic, or navigates the app window; why_new=owner 2026-10-22, docs/designs/floor-business-name.md; seam=source pins (the scene needs React); no_claim=its look and the click on a real window (dev app)
  const loadTs = require('./load-ts.cjs');
  const app = loadTs('src/shared/appName.ts');
  assert.equal(app.PROGRAM_MARK, 'GAACC AI Labs');
  assert.equal(app.PROGRAM_URL, 'https://austinasianchamber.org/');
  const stage = read('src/renderer/src/scene/studio/StudioStage.tsx');
  const at = stage.indexOf('className="cth-st-mark"');
  assert.ok(at > 0);
  assert.ok(at > stage.indexOf('<Platform T={T} />') && at < stage.indexOf('<DayLight hour={hour} dark={dark} />'), 'over the scene SVG, under the day\'s light');
  assert.ok(at > stage.indexOf('if (plan.compact) {'), 'not in the compact grid');
  const link = stage.slice(stage.lastIndexOf('{(() => {', at), at + 700);
  assert.match(link, /const \[x, y\] = P\(FLOOR_A, FLOOR_A - 0\.4, -13\);/, 'from near the front corner of the right side, low in its band');
  assert.match(link, /<a href=\{PROGRAM_URL\} target="_blank" rel="noreferrer" className="cth-st-mark"[\s\S]{0,120}<title>\{PROGRAM_TITLE\}<\/title>/, 'opens in the browser through the window open handler');
  assert.match(link, /<text direction="ltr"/, 'set on its baseline in SVG, never reversed in Arabic');
  assert.match(link, /matrix\(1 -0\.5 0 1 \$\{x\} \$\{y\}\)/, 'along the side\'s 2:1 slope');
  assert.match(link, /pointerEvents: 'auto', \['--mark-op' as string\]: T\.markOp/);
  assert.match(link, /fill=\{T\.markFill\}/);
  assert.match(stage, /const MARK_SIZE = 7;/, 'small enough for the side band, its tops 8 px below the edge');
  assert.match(read('src/main/index.ts'), /setWindowOpenHandler\(\(\{ url \}\) => \{\s*if \(\/\^https\?:\\\/\\\/\/i\.test\(url\)\) shell\.openExternal\(url\);/, 'a new window link opens in the browser');
  assert.match(read('src/renderer/src/design/global.css'), /\.cth-st-mark:hover, \.cth-st-mark:focus-visible \{ opacity: 1; text-decoration: underline; \}/);
  assert.doesNotMatch(read('src/renderer/src/scene/studio/StudioArt.tsx'), /FloorMark/, 'no second copy in the SVG');
});

test('the author mark mirrors the program mark on the platform\'s left side, opening vivekkumar.ai in the browser', () => {
  // Value: protects=By Vivek shows small on the platform's left side, mirroring GAACC AI Labs across the front corner, and opens vivekkumar.ai outside the app; fails_when=it leaves the left side, runs off the slope, flips in Arabic, or navigates the app window; why_new=owner 2026-12-06; seam=source pins (the scene needs React); no_claim=its look and the click on a real window (dev app)
  const loadTs = require('./load-ts.cjs');
  const app = loadTs('src/shared/appName.ts');
  assert.equal(app.AUTHOR_MARK, 'By Vivek');
  assert.equal(app.AUTHOR_URL, 'https://vivekkumar.ai');
  const stage = read('src/renderer/src/scene/studio/StudioStage.tsx');
  const at = stage.indexOf('<a href={AUTHOR_URL}');
  assert.ok(at > stage.indexOf('<a href={PROGRAM_URL}') && at < stage.indexOf('<DayLight hour={hour} dark={dark} />'), 'in the mark SVG, under the day\'s light');
  const link = stage.slice(stage.lastIndexOf('{(() => {', at), at + 700);
  assert.match(link, /const \[x, y\] = P\(FLOOR_A - 0\.4, FLOOR_A, -13\);/, 'ends near the front corner of the left side, at the program mark\'s height');
  assert.match(link, /<a href=\{AUTHOR_URL\} target="_blank" rel="noreferrer" className="cth-st-mark"[\s\S]{0,120}<title>\{AUTHOR_TITLE\}<\/title>/);
  assert.match(link, /matrix\(1 0\.5 0 1 \$\{x\} \$\{y\}\)/, 'along the left side\'s 2:1 slope');
  assert.match(link, /<text direction="ltr" textAnchor="end"/, 'set on its baseline, ending at the corner, never reversed in Arabic');
  assert.match(link, /fill=\{T\.markFill\}>\{AUTHOR_MARK\}/);
  // Value: protects=the author mark can be hovered and clicked, names Vivek Kumar on hover, and reads on the left side's own colour in light and dark; fails_when=its link loses pointerEvents auto under the marks' pointer-less SVG (no hover, no click), its hover title names someone else, or platL drifts until the mark falls under 4.5:1 (the program mark's contrast check only reads platR); why_new=the lines above pin neither the link's style nor its title text, and ship-review-2026-10-23 checks markFill on the right side only; seam=none; no_claim=the rendered pixels, the band line and real browser opening (dev app)
  assert.equal(app.AUTHOR_TITLE, 'Vivek Kumar');
  assert.match(link, /className="cth-st-mark"\s+style=\{\{ pointerEvents: 'auto', \['--mark-op' as string\]: T\.markOp \}\}>\s*<title>\{AUTHOR_TITLE\}/, 'hoverable and clickable over the pointer-less SVG');
  assert.match(read('src/renderer/src/scene/studio/StudioArt.tsx'), /<Poly ps=\{\[P\(-A, A, 0\), P\(A, A, 0\), P\(A, A, -TH\), P\(-A, A, -TH\)\]\} fill=\{T\.platL\} \/>/, 'the side at y = A, where P(4.6, 5, -13) sits, is platL');
  const lum = (h) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const fills = [...read('src/renderer/src/scene/studio/theme.ts').matchAll(/platL: '(#[0-9A-Fa-f]{6})'[\s\S]*?markFill: '(#[0-9A-Fa-f]{6})', markOp: 1,/g)];
  assert.equal(fills.length, 2, 'light and dark, at full opacity');
  for (const [, plat, mark] of fills) assert.ok(ratio(plat, mark) >= 4.5, `${mark} on ${plat}: ${ratio(plat, mark).toFixed(2)}`);
});

test('the case study opens as one tab, is never saved, waits while sending, and closes back to the last view', () => {
  // Value: protects=the case study is a tab, not an overlay (case-study-tab.md, D1); fails_when=a second open makes another tab, the tab is saved as the start view, the X closes mid send, or closing leaves the owner on an empty view; why_new=owner 2026-11-04; seam=the real store in its own process
  const r = freshRun({ 'cth.floorView': 'pulse' }, `
    const s = () => store.getState();
    s().setCaseStudyOpen(true);
    const opened = [s().floorView, s().caseStudyOpen, mem['cth.floorView']];
    s().setFloorView('tasks');
    s().setCaseStudyOpen(true);
    const again = s().floorView;
    s().setCaseStudyBusy(true);
    s().setCaseStudyOpen(false);
    const busy = s().caseStudyOpen;
    s().setCaseStudyBusy(false);
    s().setCaseStudyOpen(false);
    return { opened, again, busy, closed: [s().floorView, s().caseStudyOpen] };`);
  assert.deepEqual(r.opened, ['case-study', true, 'pulse'], 'shown, and the saved start view is still Pulse');
  assert.equal(r.again, 'case-study', 'a second open selects the same tab');
  assert.equal(r.busy, true, 'the X waits while a send or save runs');
  assert.deepEqual(r.closed, ['tasks', false], 'closing goes back to the last view');
  const app = read('src/renderer/src/App.tsx');
  assert.match(app, /\{caseStudyOpen && \([\s\S]{0,300}display: floorView === 'case-study' \? 'flex' : 'none'[\s\S]{0,120}<CaseStudyScreen \/>/, 'mounted while open, shown on its tab');
  assert.match(app, /const barHidden = floorView === 'pulse' \|\| floorView === 'changes' \|\| floorView === 'file' \|\| floorView === 'case-study';/);
  const bar = read('src/renderer/src/shell/TopBar.tsx');
  assert.match(bar, /\{caseStudyOpen && \(\(\) => \{[\s\S]{0,200}const on = view === 'case-study';/);
  assert.match(bar, /onClick=\{closeCaseStudy\}\s*disabled=\{caseStudyBusy\}/);
  assert.doesNotMatch(read('src/renderer/src/components/pulse/CaseStudyScreen.tsx'), /<Dialog|from '@\/shell\/Dialog'/, 'no overlay');
  assert.doesNotMatch(read('src/renderer/src/components/pulse/PulseView.tsx'), /<CaseStudyScreen/);
});

test('a member card never says Nothing right now under a busy chip (owner 2026-12-07)', () => {
  // Value: protects=the card line agreeing with its status chip; fails_when=Working sits above Nothing right now again; why_new=owner, 2026-12-07 (Pete: Working, Nothing right now); seam=source pin
  const src = read('src/renderer/src/scene/studio/StudioStage.tsx');
  assert.match(src, /caption \|\| t\(QUIET\.has\(status\) \? 'studio\.nothingNow' : 'studio\.noDetailsYet'\)/);
  const quiet = src.match(/const QUIET = new Set<StatusKind>\(\[([^\]]*)\]\)/);
  assert.ok(quiet, 'the quiet chips are listed');
  for (const busy of ['thinking', 'working', 'blocked', 'waiting', 'compacting', 'looping', 'typing']) assert.doesNotMatch(quiet[1], new RegExp(`'${busy}'`), `${busy} is not quiet`);
  assert.match(quiet[1], /'idle'/);
  const en = JSON.parse(read('src/renderer/src/i18n/locales/en.json'));
  assert.equal(en.studio.noDetailsYet, 'No details yet');
});
