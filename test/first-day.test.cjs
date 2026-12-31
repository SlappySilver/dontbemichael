'use strict';

/**
 * A new office's first launch (docs/designs/first-launch-setup.md): the
 * opening holds while the starter team starts, a setup card checks off what
 * the office really does, main records each step once and sends Michael one
 * request, and a three step tour ends it, once per office.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createElement } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const loadTs = require('./load-ts.cjs');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const shared = loadTs('src/shared/firstDay.ts');
const main = loadTs('src/main/firstDay.ts');
const day = loadTs('src/renderer/src/shell/firstDay.ts');
const opening = loadTs('src/renderer/src/shell/clockingIn.ts');
const MARK = read('src/renderer/src/store/store.ts').match(/export const ACTION_CLOCKING_IN = '([^']+)';/)[1];

test('the opening holds while the starter team starts, so it never ends with only Michael on the floor', () => {
  // Value: protects=the first launch race (0A item 1): the render right after Michael is ready no longer ends the opening; fails_when=the hold input is dropped from nextOpening; why_new=T1, the bug every new owner saw; seam=pure nextOpening
  const o = { kind: 'opening', since: 0 };
  const michael = [{ id: 'god', name: 'Michael', action: 'running the floor', isGod: true }];
  const input = { team: michael, arriving: 0, michaelStarting: false, restoring: false, marker: MARK };
  const now = opening.OPENING_SETTLE_MS + 1;
  assert.equal(opening.nextOpening(o, input, now).kind, 'over', 'today, with no hold: the bug');
  assert.equal(opening.nextOpening(o, { ...input, teamStarting: true }, now), o, 'held between ready and the first member added');
  const pam = { id: 'pam', name: 'Pam', action: MARK };
  assert.equal(opening.nextOpening(o, { ...input, team: [...michael, pam], arriving: 1, teamStarting: false }, now), o, 'then the member clocking in holds it, as before');
  // A start that never settles holds it only so long (ship review).
  assert.equal(opening.nextOpening(o, { ...input, teamStarting: true }, opening.TEAM_HOLD_MS).kind, 'over', 'past the hold limit the opening ends');
});

test('the hold is only for a launch that adds someone; an office with no team keeps its quiet end', () => {
  // Value: protects=eng E2 (the no team contract in office-opening-card.test.cjs) and X3 (Research only office); fails_when=the hold is set for an office with nobody to start, or after the first run with nobody to retry; why_new=ET4; seam=pure teamWillStart
  const w = day.teamWillStart;
  assert.equal(w({}), false, 'no team, no Research');
  assert.equal(w({ research: { on: false } }), false);
  assert.equal(w({ research: { on: true } }), true, 'Research only is a team to wait for');
  assert.equal(w({ businessTeam: [{ agentId: 'pam' }] }), true, 'the first run');
  assert.equal(w({ businessTeam: [{ agentId: 'pam' }], businessTeamStarted: true }), false, 'a later launch');
  assert.equal(w({ businessTeam: [{ agentId: 'pam' }], businessTeamStarted: true, businessTeamRetry: ['pam'] }), true, 'a member to retry');
  const hive = read('src/renderer/src/hooks/useHive.ts');
  assert.match(hive, /const hold = !fresh\.businessTeamStarted && teamWillStart\(fresh\);\s*if \(hold\) useStore\.getState\(\)\.setTeamStarting\(true\);/);
  // A reload while Michael runs starts nobody (owner, 2026-12-10).
  const live = hive.slice(hive.indexOf("if (live.some((p) => p.id === GOD_PTY))"), hive.indexOf('// His terminal is gone'));
  assert.ok(live.length > 0);
  assert.doesNotMatch(live, /runTeamStart|spawnPty/);
  const card = read('src/renderer/src/components/TeamClockingIn.tsx');
  assert.match(card, /restoring: restoreInFlight\(\), teamStarting, marker: ACTION_CLOCKING_IN/);
});

const base = (over = {}) => ({
  godReady: true, expected: ['pam', 'oscar'], openingOver: true, starting: false, failed: [], retrying: false,
  floor: [{ id: 'pam', name: 'Pam', clockingIn: false }, { id: 'oscar', name: 'Oscar', clockingIn: false }],
  schedules: 3, schedulesFailed: false,
  firstTasks: [{ id: 'pam', name: 'Pam', assignee: 'pam' }, { id: 'oscar', name: 'Oscar', assignee: 'oscar' }],
  teamInAt: 0, now: 1000, ...over
});
const states = (v) => Object.fromEntries(v.rows.map((r) => [r.key, r.state]));

test('the setup card: rows from real state, one active row, handed out by the assignee', () => {
  // Value: protects=R1 milestones, R5 (assignee is the hand off), rows in any order with one pulse; fails_when=a card with no assignee counts as handed out, two rows pulse, or the card ends early; why_new=T4, ET3; seam=pure setupView
  const start = day.setupView(base({ godReady: false, openingOver: false, starting: true, floor: [], schedules: null, firstTasks: [] }));
  assert.deepEqual(states(start), { michael: 'active', team: 'coming', schedules: 'coming', tasks: 'coming' });
  assert.equal(start.allDone, false);

  const clocking = day.setupView(base({ openingOver: false, starting: true, floor: [{ id: 'pam', name: 'Pam', clockingIn: false }, { id: 'oscar', name: 'Oscar', clockingIn: true }], schedules: null }));
  assert.deepEqual(states(clocking), { michael: 'done', team: 'active', schedules: 'coming', tasks: 'coming' });
  const team = clocking.rows.find((r) => r.key === 'team');
  assert.deepEqual(team.count, { n: 1, total: 2 });
  assert.deepEqual(team.coming, ['Oscar']);

  // Schedules can finish while the team still clocks in: any order, one pulse.
  const order = day.setupView(base({ openingOver: false, firstTasks: [{ id: 'pam', name: 'Pam' }] }));
  assert.equal(order.rows.filter((r) => r.state === 'active').length, 1);
  assert.equal(states(order).schedules, 'done');

  // A parked card with no assignee is not handed out (R5); the assignee is.
  const parked = day.setupView(base({ firstTasks: [{ id: 'pam', name: 'Pam', assignee: 'pam' }, { id: 'oscar', name: 'Oscar', assignee: undefined }] }));
  assert.equal(parked.allDone, false);
  const tasks = parked.rows.find((r) => r.key === 'tasks');
  assert.equal(tasks.state, 'active');
  assert.deepEqual(tasks.count, { n: 1, total: 2 });
  assert.equal(tasks.handedLast, 'Pam');
  assert.equal(tasks.next, 'Oscar');

  const done = day.setupView(base());
  assert.equal(done.allDone, true);
  assert.equal(done.handedOut, true);
});

test('the 90 s hand out cap ends the card amber; a member who did not start does not hold it', () => {
  // Value: protects=R3 cap (Michael forgets the assignee), the whole card cap (a read that keeps failing), the member failure row with Try again; fails_when=the card waits forever, or a failed member blocks the end; why_new=T4, Section 2; seam=pure setupView
  const forgot = { firstTasks: [{ id: 'pam', name: 'Pam', assignee: undefined }] };
  const before = day.setupView(base({ ...forgot, teamInAt: 0, now: day.HAND_OUT_CAP_MS - 1 }));
  assert.equal(before.capped, false);
  const after = day.setupView(base({ ...forgot, teamInAt: 0, now: day.HAND_OUT_CAP_MS }));
  assert.equal(after.capped, true);
  assert.equal(states(after).tasks, 'amber');
  assert.equal(after.allDone, false, 'the cap ends it, not All set');

  // A read that keeps failing (the schedules, the task board) never keeps the card up for good.
  const stuck = { schedules: null };
  assert.equal(day.setupView(base({ ...stuck, shownFor: day.CARD_CAP_MS - 1 })).capped, false);
  const stalled = day.setupView(base({ ...stuck, shownFor: day.CARD_CAP_MS }));
  assert.equal(stalled.capped, true, 'the whole card cap ends it');
  assert.equal(stalled.allDone, false);
  const boardUnread = day.setupView(base({ starting: true, teamInAt: null, shownFor: day.CARD_CAP_MS }));
  assert.equal(boardUnread.capped, true, 'a board never read still ends');
  assert.equal(day.setupView(base({ shownFor: day.CARD_CAP_MS * 2 })).capped, false, 'a card that is all set is never capped');
  assert.match(read('src/renderer/src/components/FirstDayCard.tsx'), /shownFor: now - started\.current/);

  // A first task card that could not be made: amber, never "handed out" as if whole, and the card still ends.
  const oneNotMade = day.setupView(base({ firstTasks: [{ id: 'pam', name: 'Pam', assignee: 'pam' }], notMade: 1 }));
  assert.equal(states(oneNotMade).tasks, 'amber');
  assert.equal(oneNotMade.allDone, false, 'never a green All set over a task not set');
  assert.equal(oneNotMade.endsAmber, true, 'nothing more to wait for: it ends amber, rows showing');
  assert.equal(day.setupView(base({ schedulesFailed: true })).endsAmber, true, 'a schedule not saved ends amber too');
  const noneMade = day.setupView(base({ firstTasks: [], notMade: 2 }));
  assert.equal(states(noneMade).tasks, 'amber', 'every card failing still shows the row');
  const cardSrc = read('src/renderer/src/components/FirstDayCard.tsx');
  assert.match(cardSrc, /notMade: teamStart\?\.firstTaskFailed\.length \?\? 0/);
  // A start that threw part way names nobody: anyone expected who never reached the floor did not start.
  assert.match(cardSrc, /if \(!starting && openingOver\) for \(const id of expected\) if \(!onFloor\(id\) && !failedIds\.has\(id\)\) failedIds\.set\(id, nameOf\(id\)\);/);

  const failed = day.setupView(base({ failed: ['Oscar'], floor: [{ id: 'pam', name: 'Pam', clockingIn: false }] }));
  const row = failed.rows.find((r) => r.key === 'team');
  assert.equal(row.state, 'amber');
  assert.deepEqual(row.failed, ['Oscar']);
  assert.equal(failed.allDone, false);
  assert.equal(failed.endsAmber, false, 'a member who did not start holds the card, with Try again');
  assert.equal(day.setupView(base({ failed: ['Oscar'], floor: [{ id: 'pam', name: 'Pam', clockingIn: false }], shownFor: day.CARD_CAP_MS })).capped, true, 'until the whole card cap');
  assert.match(cardSrc, /else if \(!end && view\.endsAmber\) setEnd\(\{ kind: 'amber', at: now \}\);/);
  assert.match(cardSrc, /archived\.some\(\(a\) => a\.id === id\) \|\| restorable\.some\(\(a\) => a\.id === id\)/);
  const retry = day.setupView(base({ failed: ['Oscar'], retrying: true, starting: true }));
  assert.equal(retry.rows.find((r) => r.key === 'team').state, 'active', 'the row turns active while retrying');
});

test('no team: Michael\'s row only; a team with no first tasks has no hand out row', () => {
  // Value: protects=the nil and empty cases of Section 4; fails_when=a no team office waits on rows it can never finish; why_new=T4; seam=pure setupView
  const none = day.setupView(base({ expected: [], floor: [], firstTasks: [] }));
  assert.deepEqual(none.rows.map((r) => r.key), ['michael']);
  assert.equal(none.allDone, true);
  const research = day.setupView(base({ expected: ['research'], floor: [{ id: 'research', name: 'Pete', clockingIn: false }], firstTasks: [] }));
  assert.deepEqual(research.rows.map((r) => r.key), ['michael', 'team', 'schedules']);
  assert.equal(research.allDone, true);
});

test('main owns the record: each step logged once, Michael asked once, nothing sent when the write fails', () => {
  // Value: protects=O5 (at most once: the record is written before the send), X1 (one owner), Section 8 rows; fails_when=a reload or a second window sends Michael a second request, or a failed write still sends; why_new=ET1, T6, T8; seam=injected deps
  let stored = { started: true };
  const sent = [];
  const logged = [];
  const deps = (over = {}) => ({
    read: () => stored, write: (n) => { stored = n; }, log: (s, d) => logged.push([s, d.reason]), send: () => sent.push(1), now: () => 5, ...over
  });
  assert.equal(main.recordFirstDayStep(deps(), 'michael-in', { ms: 10 }).ok, true);
  assert.equal(main.recordFirstDayStep(deps(), 'michael-in', { ms: 20 }).ok, true);
  assert.deepEqual(logged, [['michael-in', undefined]], 'one row per step');
  main.recordFirstDayStep(deps(), 'card-end', { reason: 'done' });
  main.recordFirstDayStep(deps(), 'card-end', { reason: 'done' });
  assert.equal(sent.length, 1, 'twice, and after a reload: one request');
  assert.equal(stored.narrationSent, true);

  let other = { started: true };
  const none = [];
  const res = main.recordFirstDayStep({ read: () => other, write: () => { throw new Error('disk'); }, log: () => {}, send: () => none.push(1), now: () => 1 }, 'card-end', {});
  assert.equal(res.ok, false);
  assert.equal(none.length, 0, 'at most once wins over at least once');

  main.recordFirstDayStep(deps(), 'tour-at', { tourAt: 1 });
  assert.equal(stored.tourAt, 1);
  assert.equal(logged.some(([s]) => s === 'tour-at'), false, 'where the tour is is not a row');
  main.recordFirstDayStep(deps(), 'tour-skipped', {});
  assert.equal(stored.done, true);
  assert.equal(main.recordFirstDayStep(deps(), 'card-end', {}).ok, false, 'over for good');

  // An office set up before this has no record: never a first day.
  assert.equal(shared.applyFirstDayStep(undefined, 'card-end', {}, 1), null);
  assert.equal(shared.applyFirstDayStep({}, 'card-end', {}, 1), null);
  assert.equal(shared.setupCardOn({ started: true }), true);
  assert.equal(shared.setupCardOn({ started: true, steps: { 'card-end': 1 } }), false);
  assert.equal(shared.tourOn({ started: true, steps: { 'card-end': 1 } }), true);
  assert.equal(shared.tourOn({ started: true, steps: { 'card-end': 1 }, done: true }), false);
  assert.deepEqual(shared.cleanDetail({ reason: 'later', ms: -1, tourAt: 99, x: 1 }), {}, 'only what a step may carry');
});

test('the first day is per office, written by setup, and main sends from the app', () => {
  // Value: protects=E1 (a second business has its own first day), Section 9 (existing offices never see it), E4 (sender system), R8 (a Report card, not the dock); fails_when=firstDay is saved install wide, setup stops writing started, or the request is sent as the owner; why_new=ET1, ET2, DT3; seam=source pins
  const keys = loadTs('src/main/officeKeys.ts');
  assert.ok(keys.BUSINESS_KEYS.includes('firstDay'));
  assert.match(read('src/renderer/src/components/MichaelSetup.tsx'), /onboardingComplete: true,[\s\S]{0,300}firstDay: \{ started: true \},/);
  const idx = read('src/main/index.ts');
  const h = idx.slice(idx.indexOf("ipcMain.handle('firstDay:step'"), idx.indexOf('/** The digest an answer is recorded by'));
  assert.match(h, /if \(!isFirstDayStep\(step\)\) return \{ ok: false \};/);
  assert.match(h, /hive\.send\(\{ to: MICHAEL_ID, act: 'request', subject: req\.subject, body: req\.body \}, 'system'\);/);
  assert.match(h, /kind: 'first-day'/);
  assert.match(read('src/main/telemetryStore.ts'), /\| 'first-day';/);
  const req = shared.firstMinuteRequest([{ name: 'Pam', role: 'front desk' }, { name: 'Oscar' }]);
  assert.equal(req.subject, 'Your first minute');
  assert.match(req.body, /report card on Needs you titled "Your first minute"/);
  assert.match(req.body, /"kind": "report"/);
  assert.match(req.body, /The team: Pam \(front desk\), Oscar\./);
  assert.doesNotMatch(req.body, /[–—]| - |\b(he|she|his|her)\b/i, 'no dashes, no pronouns for members');
});

test('the card: a checklist with an opaque fill, every word in the language file with no dash', () => {
  // Value: protects=D8 checklist, Pass 5 marks and the opaque card, R10 copy; fails_when=rows lose their states, the dark card shows the art through, or a string gains a dash; why_new=DT1; seam=server render of the pure card
  loadTs('src/renderer/src/i18n/index.ts');
  const { OpeningCard } = loadTs('src/renderer/src/components/OpeningCard.tsx');
  const html = renderToStaticMarkup(createElement(OpeningCard, {
    tone: 'indigo', title: 'Setting up your office', say: 'Setting up your office',
    rows: [
      { key: 'michael', state: 'done', text: 'Michael is in' },
      { key: 'team', state: 'active', text: 'Team is clocking in', count: '1 of 2', sub: 'Still coming: Oscar' },
      { key: 'tasks', state: 'coming', text: 'First tasks', sub: 'hidden under a row still to come' }
    ]
  }));
  assert.match(html, /data-row="michael" data-state="done"/);
  assert.match(html, /data-row="team" data-state="active"/);
  assert.match(html, /Still coming: Oscar/);
  assert.doesNotMatch(html, /hidden under a row still to come/, 'sub lines only under the active or amber row');
  assert.doesNotMatch(html, /role="progressbar"/, 'no bar: the rows carry the progress');
  assert.match(html, /linear-gradient\(var\(--cth-indigo-soft\), var\(--cth-indigo-soft\)\), var\(--cth-card\)/);

  const en = JSON.parse(read('src/renderer/src/i18n/locales/en.json'));
  const strings = [...Object.values(en.office.firstDay), ...Object.values(en.office.tour), en.shell.settingUp, en.office.stopped.notStarted];
  for (const s of strings) assert.doesNotMatch(s, /[–—]| - /, s);
  assert.equal(en.office.firstDay.title, 'Setting up your office');
  assert.equal(en.office.firstDay.tasksNext, '{{name}} has a task. {{next}} is next.');
  assert.equal(en.office.tour.teamBody, "Each desk is one person at work. Click a desk to see what they're doing.");
  assert.equal(en.shell.settingUp, 'Setting up');
});

test('one card on the floor: setup mode replaces Michael\'s start card, and a Michael who never started gets Start again', () => {
  // Value: protects=X6 (two cards at once), DT5 (one surface for Michael failing, never "Your office is empty"); fails_when=MichaelBooting shows under the setup card, or a failed spawn shows the Hire card; why_new=ET6, DT5; seam=source pins
  const app = read('src/renderer/src/App.tsx');
  assert.match(app, /\{agentCount === 0 && godStatus === 'booting' && !setupOn && <MichaelBooting \/>\}/);
  assert.match(app, /\{setupOn && <FirstDayCard show=\{floorView === 'office'\} config=\{config\} \/>\}/);
  assert.doesNotMatch(app, /noAgentTitle|shell\.hire'/, 'no Hire card: Michael does the hiring');
  const stopped = read('src/renderer/src/components/MichaelStopped.tsx');
  assert.match(stopped, /if \(!show \|\| \(!stopped && !failed && !asleep\) \|\| starting\) return null;/);
  const hive = read('src/renderer/src/hooks/useHive.ts');
  assert.match(hive, /useStore\.getState\(\)\.setGodStartError\(res\.error \?\? null\);\s*useStore\.getState\(\)\.setGodStatus\('failed'\);/);
  const card = read('src/renderer/src/components/FirstDayCard.tsx');
  assert.match(card, /if \(!show \|\| michaelDown\) return null;/, 'the card steps aside for his card');
});

test('the tour: three steps in order, paused off the office, never takes a field\'s focus or its Esc', () => {
  // Value: protects=R9 order, Pass 6 focus and pointer rules, the pause off the office view (subagent finding 2); fails_when=the tour runs unseen on Tasks, steals the message box's focus, or Esc in a field skips it; why_new=DT4; seam=pure helpers and source pins
  assert.deepEqual(day.tourSteps(true), ['team', 'talk', 'needs']);
  assert.deepEqual(day.tourSteps(false), ['talk', 'needs']);
  assert.equal(day.needsLine(0, 0), 'empty');
  assert.equal(day.needsLine(0, 1), 'note');
  assert.equal(day.needsLine(1, 1), 'question');
  assert.equal(day.needsLine(3, 0), 'questions');
  const view = { width: 1280, height: 800 };
  const size = { width: 260, height: 140 };
  assert.equal(day.placeBubble({ left: 500, top: 700, width: 400, height: 50 }, size, view, 'above').side, 'above');
  assert.equal(day.placeBubble({ left: 500, top: 20, width: 100, height: 30 }, size, view, 'above').side, 'below', 'flips when it would leave the window');
  const left = day.placeBubble({ left: 900, top: 60, width: 360, height: 700 }, size, view, 'left');
  assert.equal(left.side, 'left');
  assert.ok(left.left + size.width <= 900);
  const edge = day.placeBubble({ left: 1250, top: 300, width: 30, height: 30 }, size, view, 'below');
  assert.ok(edge.left + size.width <= view.width - 8, 'kept inside the window');

  const app = read('src/renderer/src/App.tsx');
  assert.match(app, /paused=\{floorView !== 'office' \|\| wide \|\| dockWide \|\| settingsOpen \|\| findOpen \|\| addAgentOpen \|\| !!addBusiness \|\| closingOpen \|\| launchLock\}/);
  const tour = read('src/renderer/src/components/FirstDayTour.tsx');
  assert.match(tour, /if \(!isEditable\(document\.activeElement\)\) nextRef\.current\?\.focus\(\{ preventScroll: true \}\);/);
  assert.match(tour, /if \(e\.key !== 'Escape' \|\| isComposingKey\(e\) \|\| e\.defaultPrevented\) return;/);
  assert.match(tour, /if \(active && active !== document\.body && !bubbleRef\.current\?\.contains\(active\)\) return;/);
  assert.match(tour, /role="dialog" aria-modal="false" aria-labelledby="cth-tour-title"/);
  assert.match(read('src/renderer/src/scene/studio/StudioStage.tsx'), /data-pod=\{members\.map\(\(a\) => a\.id\)\.join\(' '\)\}/);
});

test('the top bar never lets the pill cover a tab: the tabs give way first', () => {
  // Value: protects=R11 at the 1280 x 800 minimum; fails_when=tabs stop shrinking and the pill overlaps them again; why_new=DT6; seam=source pins
  const bar = read('src/renderer/src/shell/TopBar.tsx');
  assert.match(bar, /flex: `0 \$\{label\.length > 8 \? 1 : 0\} auto`, minWidth: 0, overflow: 'hidden', whiteSpace: 'nowrap',/);
  assert.match(bar, /setupCardOn\(s\.firstDay\) && s\.godStatus !== 'failed'/);
  assert.match(bar, /marginInlineStart: 26, flex: '0 1 auto', minWidth: 0, overflow: 'clip', overflowClipMargin: 4 \}\}>/);
  assert.match(bar, /<span style=\{\{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' \}\}>\{label\}<\/span>/);
});
