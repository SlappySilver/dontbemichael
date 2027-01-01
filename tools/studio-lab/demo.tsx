/**
 * The office demo (docs/demo/office-demo-script.md): a self playing tour of the
 * app for a fictional financial planning firm, from setup to three weeks in.
 * The screens are the app's own (setup, the office floor, Needs you, Tasks,
 * Pulse); a pointer moves to and clicks their real controls, and a caption
 * names each scene. This page stands in for the app's background process
 * (window.cth), so answering a question sends nothing. Built into one
 * self-contained file by `npm run demo`.
 *
 *   Space or a click  pause and resume    S  stop after each scene
 *   R  start over                         C  captions on and off
 *   Moving the mouse shows the controls (bottom right); they hide again when
 *   it rests, so a recording stays clean.
 *   ?step        stop after each scene (Space or a click goes on)
 *   ?once        play once and stay on the end card
 *   ?nocaptions  start with the captions off
 *   #dark        the dark theme
 */
import './demoDay';
import './clock';
import './mock';
import '@/design/global.css';
import '@/i18n';
import { Component, useEffect, useState, type CSSProperties, type ReactNode, type WheelEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { useStore } from '@/store/store';
import { StudioStage } from '@/scene/studio/StudioStage';
import { TopBar } from '@/shell/TopBar';
import { BottomBar } from '@/shell/BottomBar';
import { NeedsYouBoard } from '@/shell/NeedsYouBoard';
import { refreshNeedsYou } from '@/shell/useNeedsYou';
import { SidebarSplitter } from '@/components/SidebarSplitter';
import { TasksKanban } from '@/components/TasksKanban';
import { TaskDetailOverlay } from '@/components/TaskDetailOverlay';
import { PulseView } from '@/components/pulse/PulseView';
import { OnboardingWizard } from '@/components/OnboardingWizard';
import { ALL_SET_MS } from '@/shell/firstDay';
import { SetupCard, setupStart, type SetupScript } from './setupCard';
import {
  ADDRESS, AT_WORK, ANSWERED_ID, BUSINESS, DETAIL_ID, FIRST_TASKS, HOME, MISSIONS, NOTE, OPTION, QUESTIONS, SETUP_FIELDS, TEAM,
  config as officeConfig, firstTaskCard, pulse, roster, tasks
} from './demoData';
import pro from '../../resources/packs/pro-services.json';
import core from '../../resources/packs/core.json';

const params = new URLSearchParams(location.search);
if (location.hash.includes('dark')) document.documentElement.dataset.cthTheme = 'dark';
document.body.style.margin = '0';
document.body.style.overflow = 'hidden';
// Pulse opens on This month: three weeks of the firm's work.
try { localStorage.setItem('cth.pulsePeriod', 'this-month'); } catch { /* private window */ }

const config = officeConfig as never;
const SIDEBAR = 400;
const w = window as unknown as Record<string, any>;

/* ── The app's background process, as this demo plays it ──────────────────── */

const fire = (k: string, e: unknown) => (w.__L?.[k] ?? []).forEach((cb: (e: unknown) => void) => cb(e));
const msg = (from: string, to: string, act: string, subject = '', extra: Record<string, unknown> = {}) =>
  fire('onHiveMessage', { id: String(Math.random()), from, to, act, subject, targets: [to], ...extra });
const tool = (agentId: string, name: string) => fire('onHiveHookEvent', { agentId, event: 'PreToolUse', tool: name });

let board = tasks.map((t) => ({ ...t }));
let pulseLive = false;
/** Resolves when the owner's answer reaches Michael. */
let answered: () => void = () => {};
const answeredOnce = new Promise<void>((r) => { answered = r; });

Object.assign(w.cth, {
  packsList: async () => ({ packs: [{ pack: pro }], core, problems: [] }),
  getConfig: async () => config,
  officeFind: async () => ({ hasOffice: false }),
  foldersSuggest: async (_name: string, folders: string[]) => ({ root: HOME, byFolder: Object.fromEntries(folders.map((f) => [f, `${HOME}/${f}`])) }),
  toolsStatus: async () => [{ id: 'engine:claude', label: 'Claude Code', found: true, path: '/usr/local/bin/claude', installCommand: '' }],
  engineSetupStatus: async () => ({ applies: true, installed: true, signedIn: true, needed: false, email: 'dana@juniperplanners.com' }),
  hiveTasks: async () => ({ tasks: board }),
  hivePatchTask: async (id: string, patch: Record<string, unknown>) => {
    board = board.map((t) => (t.id === id ? { ...t, ...patch } : t));
    return { ok: true, landed: true };
  },
  hiveRememberOwnerAnswer: async () => ({ ok: true }),
  hiveSend: async (m: { to: string; act: string; subject?: string }) => {
    msg('human', m.to, m.act, m.subject ?? '');
    answered();
    return { ok: true };
  },
  listScheduleRequests: async () => [],
  listMissions: async () => (useStore.getState().godStatus === 'ready' ? MISSIONS : []),
  // The three weeks behind Pulse belong to the last scenes: on the first
  // morning, Needs you's day summary has nothing to sum yet.
  pulseSnapshot: async (period: Parameters<typeof pulse>[0]) => pulse(period, pulseLive),
  pulseHeld: async () => [],
  pulseLearned: async () => [],
  pulseChecked: async () => ({ rows: [], total: 0 }),
  pulseOrganized: async () => ({ rows: [], total: 0 }),
  runCompareSuggestions: async () => [],
  caseStudyStatus: async () => null,
  kgList: async () => []
});

/* ── Time that pauses ─────────────────────────────────────────────────────── */

let paused = false;
/** Stop after each scene, for a presenter who talks over it. */
let stepping = params.has('step');
const setPaused = (on: boolean) => { paused = on; setOverlay({ paused: on }); };
const setStepping = (on: boolean) => { stepping = on; setOverlay({ stepping: on }); };
/** The end of a scene: with stepping on, the demo holds here until resumed. */
async function sceneEnd() {
  if (!stepping) return;
  setPaused(true);
  await wait(1);
}
/** Waits `ms` of playing time: a pause holds the clock. */
const wait = (ms: number) => new Promise<void>((resolve) => {
  let left = ms;
  let last = performance.now();
  const step = () => {
    const now = performance.now();
    if (!paused) left -= now - last;
    last = now;
    if (left <= 0) resolve(); else window.setTimeout(step, Math.min(50, Math.max(1, left)));
  };
  window.setTimeout(step, Math.min(50, ms));
});

/* ── The pointer, captions and the curtain ────────────────────────────────── */

/** Where a caption sits: in the empty part of that scene's screen. Setup's
 *  card moves between steps (centered, full width, on the left), and on the
 *  office floor the caption centers on the floor, clear of Needs you. */
type Place = 'left' | 'center' | 'right' | 'floor' | 'view';
type Overlay = { cursor: { x: number; y: number; press: number; shown: boolean }; caption: { n: number; text: string; place: Place } | null; curtain: number; end: boolean; paused: boolean; stepping: boolean };
let overlay: Overlay = { cursor: { x: 720, y: 520, press: 0, shown: false }, caption: null, curtain: 0, end: false, paused: false, stepping: params.has('step') };
const listeners = new Set<() => void>();
const setOverlay = (patch: Partial<Overlay>) => { overlay = { ...overlay, ...patch }; listeners.forEach((l) => l()); };
const useOverlay = () => { const [, bump] = useState(0); useEffect(() => { const l = () => bump((n) => n + 1); listeners.add(l); return () => { listeners.delete(l); }; }, []); return overlay; };

const caption = (n: number, text: string, place: Place) => setOverlay({ caption: { n, text, place } });

const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
/** Waits for an element to show (up to 8 s), then hands it over. */
async function find<T extends Element>(get: () => T | null | undefined, what: string): Promise<T> {
  for (let i = 0; i < 160; i++) {
    const el = get();
    if (el && visible(el)) return el;
    await wait(50);
  }
  throw new Error(`demo: ${what} never showed`);
}
const words = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
/** The innermost button or label whose words start with `text`. */
const control = (text: string, sel = 'button, [role="button"], label') =>
  find(() => [...document.querySelectorAll<HTMLElement>(sel)].filter((e) => visible(e) && words(e).startsWith(text)).pop(), `"${text}"`);
/** A setup field by its label. */
const field = (label: string) =>
  find(() => [...document.querySelectorAll('label')].find((l) => words(l).startsWith(label))?.querySelector<HTMLInputElement>('input, textarea'), `field ${label}`);

/** Scrolls the nearest scrolling box just enough to show `el` clear of a
 *  sticky footer (setup's Back and Next), as a person scrolls: no further. */
function scrollToSee(el: Element) {
  let box = el.parentElement;
  while (box && !(box.scrollHeight > box.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  if (!box) return false;
  const r = el.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  const low = Math.min(b.bottom, innerHeight) - 110;
  const high = Math.max(b.top, 0) + 60;
  const by = r.bottom > low ? r.bottom - low : r.top < high ? r.top - high : 0;
  if (!by) return false;
  box.scrollBy({ top: by, behavior: 'smooth' });
  return true;
}

async function pointAt(el: Element) {
  if (scrollToSee(el)) await wait(450);
  const r = el.getBoundingClientRect();
  setOverlay({ cursor: { ...overlay.cursor, x: r.left + Math.min(r.width / 2, 60), y: r.top + r.height / 2, shown: true } });
  await wait(750);
}
async function click(el: HTMLElement, really = true) {
  await pointAt(el);
  setOverlay({ cursor: { ...overlay.cursor, press: overlay.cursor.press + 1 } });
  await wait(160);
  if (really) el.click();
  await wait(300);
}
/** Types into a React field the way a person does: one key at a time. */
async function typeInto(el: HTMLInputElement | HTMLTextAreaElement, text: string, perKey = 45) {
  await click(el);
  el.focus();
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const set = Object.getOwnPropertyDescriptor(proto, 'value')!.set!;
  for (let i = 1; i <= text.length; i++) {
    set.call(el, text.slice(0, i));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(perKey);
  }
  await wait(200);
}

/** Sets a field at once, as a browser's address autofill does. */
function fill(el: HTMLInputElement, text: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Moves on a step under the curtain: no pointer, nothing to watch. */
async function nextUnseen() {
  const before = document.body.innerText;
  (await control('Next', 'button')).click();
  for (let i = 0; i < 40 && document.body.innerText === before; i++) await wait(50);
  await wait(150);
}

/* ── The office ───────────────────────────────────────────────────────────── */

const store = () => useStore.getState();
let setPhase: (p: 'setup' | 'office') => void = () => {};
let setSetup: (s: SetupScript | null) => void = () => {};

/** The everyday office behind the story: small work in random order. */
let hum: number | undefined;
function officeHum() {
  const beats = [
    () => tool('pam', 'mcp__md-google__gmail_search'),
    () => tool('dwight', 'mcp__md-google__gmail_save_draft'),
    () => tool('oscar', 'Read'),
    () => msg('pam', 'oscar', 'inform', 'Statement copies for the Hendersons'),
    () => msg('dwight', 'god', 'query', 'Referral source for Sam Reyes'),
    () => tool('god', 'Read'),
    () => window.dispatchEvent(new Event('cth:demo-banter'))
  ];
  let last = -1;
  hum = window.setInterval(() => {
    if (paused) return;
    let k = Math.floor(Math.random() * beats.length);
    if (k === last) k = (k + 1) % beats.length;
    last = k;
    beats[k]();
  }, 2400);
}

async function openTheOffice() {
  const team = TEAM;
  useStore.setState({
    agents: roster() as never, selectedId: null, needsYouOpen: true, floorView: 'office', godStatus: 'booting',
    opening: { kind: 'opening', since: Date.now() }, launchLock: true, firstDay: { started: true, steps: {} }
  } as never);
  const s = setupStart();
  const show = () => setSetup({ ...s });
  show();
  await wait(1400);
  useStore.setState({ godStatus: 'ready' } as never);
  store().updateAgent('god', AT_WORK.god as never);
  await wait(900);
  for (const id of team) { store().updateAgent(id, AT_WORK[id] as never); await wait(650); }
  await wait(500);
  s.over = true; s.teamInAt = Date.now(); show();
  store().setOpening({ kind: 'over' });
  store().endLaunchLock();
  fire('onMissionsUpdated', null);
  await wait(1100);
  s.scheduled = true; show();
  for (const [i, f] of FIRST_TASKS.entries()) {
    await wait(1200);
    msg('god', f.id, 'request', f.title);
    board = [...board, firstTaskCard(f.id, f.title, i)];
    s.handed = i + 1;
    if (s.handed === FIRST_TASKS.length) s.allSetAt = Date.now();
    show();
  }
  refreshNeedsYou();
  await wait(ALL_SET_MS);
  setSetup(null);
  store().setFirstDay({ started: true, done: true, steps: { 'card-end': Date.now() } });
}

async function play() {
  const captions = !params.has('nocaptions');
  if (!captions) setOverlay({ caption: null });

  // 1. Your business.
  caption(1, 'Tell Michael about your business.', 'left');
  await wait(1600);
  await typeInto(await field('Business name'), BUSINESS, 40);
  await click(await find(() => [...document.querySelectorAll<HTMLElement>('button')].find((b) => visible(b) && words(b).includes('Pro Services')), 'Pro Services'));
  for (const [label, value] of SETUP_FIELDS.slice(0, 2)) await typeInto(await field(label), value, label === 'CEO or owner' ? 45 : 32);
  // The address: a few keys of the street, then the whole of it at once, as
  // autofill does, so it reads right away instead of being typed out.
  const [street, ...rest] = ADDRESS;
  await typeInto(await field(street[0]), street[1].slice(0, 5), 55);
  fill(await field(street[0]) as HTMLInputElement, street[1]);
  for (const [label, value] of rest) { fill(await field(label) as HTMLInputElement, value); await wait(70); }
  scrollToSee(await field(rest[rest.length - 1][0]));
  await wait(2200);
  await sceneEnd();
  await click(await control('Next', 'button'));
  await wait(2400);
  await click(await control('Next', 'button'));

  // 2. Your team.
  caption(2, 'Pick your team. Michael suggests one for a planning office.', 'center');
  await wait(2600);
  const ryan = await find(() => [...document.querySelectorAll<HTMLElement>('label')].find((l) => words(l).startsWith('Ryan')), 'Ryan');
  await click(ryan);
  await wait(1600);
  await sceneEnd();
  await click(await control('Next', 'button'));

  // 3. Michael gets ready. The Manager and Permissions steps pass behind the
  // curtain (their defaults stand); the demo cuts to Ready.
  setOverlay({ curtain: 1, cursor: { ...overlay.cursor, shown: false } });
  await wait(450);
  await nextUnseen();
  await nextUnseen();
  caption(3, 'Michael runs the office on your own Claude account.', 'right');
  setOverlay({ curtain: 0 });
  await wait(3400);
  await sceneEnd();
  await click(await control('Open the office', 'button'), false);
  setOverlay({ curtain: 1 });
  await wait(450);

  // 4. The office opens.
  setPhase('office');
  setOverlay({ cursor: { ...overlay.cursor, shown: false } });
  caption(4, 'The office opens and sets itself up.', 'floor');
  await wait(300);
  setOverlay({ curtain: 0 });
  await openTheOffice();
  officeHum();
  await sceneEnd();

  // 5. The team asks you.
  caption(5, "The team asks you only what they can't decide.", 'floor');
  await wait(800);
  for (const q of QUESTIONS) {
    msg('god', 'human', 'query', q.title, { needsHuman: true });
    await wait(700);
    board = [...board, { ...q, humanQA: (q.humanQA as Array<Record<string, unknown>>).map((x) => ({ ...x, askedAt: new Date().toISOString() })) }];
    refreshNeedsYou();
    await wait(1700);
  }
  await wait(1200);

  await sceneEnd();

  // 6. You answer once.
  caption(6, 'Answer once. Michael hands it to the right person.', 'floor');
  await wait(900);
  const card = await find(() => document.querySelector<HTMLElement>('[data-right-column]') ?? document.body, 'Needs you');
  const option = await find(() => [...card.querySelectorAll<HTMLElement>('button, label, [role="radio"]')].filter((e) => visible(e) && words(e).includes(OPTION)).pop(), 'the option');
  await click(option);
  const box = await find(() => [...card.querySelectorAll<HTMLTextAreaElement>('textarea')].find(visible), 'the answer box');
  await typeInto(box, NOTE, 32);
  await click(await control('Send option 1', 'button'));
  await Promise.race([answeredOnce, wait(4000)]);
  setOverlay({ cursor: { ...overlay.cursor, shown: false } });
  await wait(1500);
  msg('god', 'kelly', 'request', 'Margaret Chen, IRA beneficiary');
  await wait(1100);

  await sceneEnd();

  // 7. The work goes out.
  caption(7, 'Kelly writes to Margaret and sends it from clients@.', 'floor');
  board = board.map((t) => (t.id === ANSWERED_ID ? { ...t, status: 'doing' } : t));
  const kelly = (action: string) => store().updateAgent('kelly', { status: 'working', action } as never);
  kelly("Reading Margaret Chen's email");
  tool('kelly', 'mcp__md-google__gmail_search');
  await wait(2400);
  kelly("Finding the custodian's beneficiary form");
  tool('kelly', 'Read');
  await wait(2400);
  kelly('Writing to Margaret Chen');
  await wait(2200);
  kelly('Sending from clients@');
  tool('kelly', 'mcp__md-google__gmail_save_draft');
  await wait(2400);
  board = board.map((t) => (t.id === ANSWERED_ID ? { ...t, status: 'done' } : t));
  msg('kelly', 'god', 'done', 'Margaret Chen, IRA beneficiary');
  store().updateAgent('kelly', { status: 'idle', action: '' } as never);
  refreshNeedsYou();
  await wait(1800);

  await sceneEnd();

  // 8. Tasks.
  caption(8, 'Every task on one board, with who has it.', 'view');
  await click(await control('Tasks', 'button'));
  await wait(2600);
  await click(await find(() => [...document.querySelectorAll<HTMLElement>('[data-demo-view] *')].filter((e) => visible(e) && words(e) === 'Hendersons, Q4 advisory fee').pop(), 'the Hendersons card'));
  await wait(4200);
  await sceneEnd();
  await click(await find(() => document.querySelector<HTMLElement>('[role="dialog"] button[aria-label="Close"]'), 'Close'));
  useStore.setState({ taskDetailId: null } as never);
  await wait(1200);

  // 9. Pulse.
  pulseLive = true;
  caption(9, 'Three weeks in: what got done, and what it cost.', 'view');
  await click(await control('Pulse', 'button'));
  setOverlay({ cursor: { ...overlay.cursor, shown: false } });
  await wait(3500);
  const scroller = [...document.querySelectorAll<HTMLElement>('div')].find((e) => e.scrollHeight > e.clientHeight + 40 && getComputedStyle(e).overflowY !== 'visible' && e.closest('[data-demo-view]'));
  if (scroller) {
    const to = scroller.scrollHeight - scroller.clientHeight;
    for (let y = 0; y <= to; y += 6) { scroller.scrollTop = y; await wait(28); }
  }
  // The last of Pulse holds longest: the team at work, hours and cost per
  // member, the most to talk over. The caption has had its turn; it goes, so
  // it covers none of the bars.
  setOverlay({ caption: null });
  await wait(12000);
  await sceneEnd();

  // 10. End card.
  await click(await control('Office', 'button'));
  setOverlay({ cursor: { ...overlay.cursor, shown: false }, caption: null, end: true });
  await wait(7000);
  await sceneEnd();
  if (!params.has('once')) location.reload();
}

/* ── The page ─────────────────────────────────────────────────────────────── */

function Shell() {
  const floorView = useStore((s) => s.floorView);
  const whole = floorView !== 'office';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100vw', height: '100vh', overflow: 'hidden', background: 'var(--cth-bg)' }}>
      <TopBar onOpenSettings={() => {}} />
      <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        <div style={{ flex: 1, minHeight: 0, minWidth: 0, position: 'relative', background: 'var(--cth-bg)' }}>
          <StudioStage config={config} bleed={whole ? 0 : SIDEBAR + 10} />
          {whole && (
            <div data-demo-view={floorView} style={{ position: 'absolute', inset: 0, zIndex: 50, display: 'flex', flexDirection: 'column', paddingBottom: floorView === 'pulse' ? 0 : 96, background: 'var(--cth-bg)' }}>
              {floorView === 'tasks' && <TasksKanban />}
              {floorView === 'pulse' && <PulseView />}
            </div>
          )}
          {floorView !== 'pulse' && <BottomBar />}
          <SetupLayer />
        </div>
        {!whole && <SidebarSplitter width={SIDEBAR} onChange={() => {}} viewportWidth={1440} />}
        <div data-right-column="" style={{ width: SIDEBAR, flexShrink: 0, minHeight: 0, position: 'relative', zIndex: 60, display: whole ? 'none' : 'flex', flexDirection: 'column', overflow: 'hidden', margin: '4px 6px 0 0' }}>
          <NeedsYouBoard />
        </div>
      </div>
      <TaskDetailOverlay />
    </div>
  );
}

function SetupLayer() {
  const [s, set] = useState<SetupScript | null>(null);
  useEffect(() => { setSetup = set; }, []);
  return s ? <SetupCard s={s} team={TEAM} firstTasks={FIRST_TASKS.map((f) => f.id)} schedules={MISSIONS.length} /> : null;
}

function Pointer() {
  const { cursor } = useOverlay();
  return (
    <div aria-hidden style={{
      position: 'fixed', left: 0, top: 0, zIndex: 10000, pointerEvents: 'none',
      transform: `translate(${cursor.x}px, ${cursor.y}px)`, transition: 'transform 700ms cubic-bezier(.4,.1,.2,1), opacity 300ms',
      opacity: cursor.shown ? 1 : 0
    }}>
      <span key={cursor.press} style={{ position: 'absolute', left: -16, top: -16, width: 32, height: 32, borderRadius: '50%', background: 'var(--cth-indigo)', opacity: 0, animation: cursor.press ? 'demo-press 450ms ease-out' : undefined }} />
      <svg width="22" height="26" viewBox="0 0 22 26" style={{ position: 'absolute', left: -3, top: -2, filter: 'drop-shadow(0 2px 3px rgba(0,0,0,.25))' }}>
        <path d="M2 2l16 11.5-7 1.2 4.2 8.3-3 1.5-4.2-8.4L2 21z" fill="#111" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

const PLACE: Record<Place, CSSProperties> = {
  left: { left: 24, bottom: 22 },
  center: { left: 0, right: 0, bottom: 22, justifyContent: 'center' },
  right: { left: 560, right: 0, bottom: 22, justifyContent: 'center' },
  floor: { left: 0, right: SIDEBAR + 16, bottom: 104, justifyContent: 'center' },
  view: { left: 0, right: 0, bottom: 104, justifyContent: 'center' }
};

function Caption() {
  const { caption: c, end } = useOverlay();
  const [on, setOn] = useState(!params.has('nocaptions'));
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key.toLowerCase() === 'c') setOn((v) => !v); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  if (!on || !c || end) return null;
  return (
    <div style={{ position: 'fixed', zIndex: 9000, display: 'flex', pointerEvents: 'none', ...PLACE[c.place] }}>
      <div key={c.n} style={{
        display: 'flex', alignItems: 'center', gap: 10, padding: '10px 18px 10px 10px', borderRadius: 999,
        background: 'rgba(17, 18, 28, .86)', color: '#fff', boxShadow: '0 10px 30px rgba(0,0,0,.22)', backdropFilter: 'blur(8px)',
        fontFamily: 'var(--cth-font-ui)', fontSize: 15, fontWeight: 500, letterSpacing: '-0.01em', animation: 'demo-in 420ms cubic-bezier(.2,.8,.2,1)'
      }}>
        <span style={{ width: 26, height: 26, borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'var(--cth-indigo)', fontSize: 12.5, fontWeight: 700 }}>{c.n}</span>
        {c.text}
      </div>
    </div>
  );
}

function EndCard() {
  const { end } = useOverlay();
  if (!end) return null;
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9500, display: 'grid', placeItems: 'center', background: 'color-mix(in srgb, var(--cth-bg) 55%, transparent)', backdropFilter: 'blur(3px)', animation: 'demo-fade 700ms ease-out' }}>
      <div style={{ textAlign: 'center', padding: '34px 48px', borderRadius: 24, background: 'var(--cth-card)', boxShadow: 'inset 0 0 0 1px var(--cth-line), var(--cth-shadow-md)', fontFamily: 'var(--cth-font-ui)' }}>
        <div style={{ fontSize: 34, fontWeight: 700, letterSpacing: '-0.03em', color: 'var(--cth-ink)' }}>Virtual Office</div>
        <div style={{ marginTop: 8, fontSize: 17, color: 'var(--cth-ink-2)' }}>An AI office for your small business.</div>
        <div style={{ marginTop: 18, fontSize: 13, color: 'var(--cth-ink-3)', fontFamily: 'var(--cth-font-mono)', letterSpacing: '.06em' }}>DONTBEMICHAEL.COM</div>
      </div>
    </div>
  );
}

function Curtain() {
  const { curtain } = useOverlay();
  return <div aria-hidden style={{ position: 'fixed', inset: 0, zIndex: 9800, pointerEvents: 'none', background: 'var(--cth-bg)', opacity: curtain, transition: 'opacity 420ms ease' }} />;
}

function TrafficLights() {
  return (
    <div style={{ position: 'fixed', top: 22, left: 20, zIndex: 1000, display: 'flex', gap: 8, pointerEvents: 'none' }}>
      {['#FF5F57', '#FEBC2E', '#28C840'].map((c) => (
        <span key={c} style={{ width: 12, height: 12, borderRadius: '50%', background: c, boxShadow: 'inset 0 0 0 0.5px rgba(0,0,0,.18)' }} />
      ))}
    </div>
  );
}

/** What the presenter holds: a click anywhere pauses or goes on (and no click
 *  reaches the app, so a stray one can't derail the script); while paused the
 *  wheel still scrolls what is under the mouse. The controls show when the
 *  mouse moves and hide when it rests; a Paused badge stays while paused. */
function Presenter() {
  const { paused: held, stepping: steps } = useOverlay();
  const [awake, setAwake] = useState(false);
  useEffect(() => {
    if (!awake) return;
    const id = window.setTimeout(() => setAwake(false), 2500);
    return () => window.clearTimeout(id);
  }, [awake]);
  const wake = () => setAwake((a) => (a ? a : true));
  // Going on hides the controls at once, so they never cover what the pointer
  // clicks next; while paused the badge keeps them up.
  const toggle = () => { setPaused(!paused); setAwake(false); };
  const scrollUnder = (e: WheelEvent) => {
    if (!held) return;
    let el = document.elementsFromPoint(e.clientX, e.clientY).find((x) => !(x as HTMLElement).dataset.demoShield) as HTMLElement | undefined;
    while (el && !(el.scrollHeight > el.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(el).overflowY))) el = el.parentElement ?? undefined;
    el?.scrollBy({ top: e.deltaY });
  };
  const show = awake || held;
  const pill: CSSProperties = {
    display: 'flex', alignItems: 'center', gap: 6, padding: 6, borderRadius: 999,
    background: 'rgba(17, 18, 28, .86)', color: '#fff', boxShadow: '0 10px 30px rgba(0,0,0,.22)', backdropFilter: 'blur(8px)',
    fontFamily: 'var(--cth-font-ui)', fontSize: 13, fontWeight: 500
  };
  const btn = (on = false): CSSProperties => ({
    display: 'flex', alignItems: 'center', gap: 7, height: 32, padding: '0 12px', borderRadius: 999, border: 'none', cursor: 'pointer',
    background: on ? 'var(--cth-indigo)' : 'rgba(255,255,255,.12)', color: '#fff', font: 'inherit'
  });
  return (
    <>
      <div data-demo-shield="1" onClick={toggle} onMouseMove={wake} onWheel={scrollUnder}
        style={{ position: 'fixed', inset: 0, zIndex: 9990, cursor: 'default' }} />
      <div onMouseMove={wake} style={{
        position: 'fixed', right: 16, bottom: 16, zIndex: 10001, opacity: show ? 1 : 0, pointerEvents: show ? 'auto' : 'none',
        transform: show ? 'none' : 'translateY(6px)', transition: 'opacity 250ms, transform 250ms', ...pill
      }}>
        {held && <span style={{ padding: '0 8px 0 10px', color: 'rgba(255,255,255,.75)' }}>Paused</span>}
        <button type="button" style={btn(held)} onClick={toggle} title="Space">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>{held
            ? <path d="M2.5 1.5v9l8-4.5z" fill="currentColor" />
            : <path d="M2.5 1.5h2.5v9H2.5zM7 1.5h2.5v9H7z" fill="currentColor" />}</svg>
          {held ? 'Go on' : 'Pause'}
        </button>
        <button type="button" style={btn(steps)} onClick={() => setStepping(!stepping)} title="S">Stop after each scene</button>
        <button type="button" style={btn()} onClick={() => location.reload()} title="R">Start over</button>
      </div>
    </>
  );
}

function Demo() {
  const [phase, set] = useState<'setup' | 'office'>('setup');
  useEffect(() => {
    setPhase = set;
    const onKey = (e: KeyboardEvent) => {
      // Only the script types in this page (no click reaches the app), so a
      // key always means the demo, even while setup has a field focused; and
      // it never lands in that field.
      const key = e.key.toLowerCase();
      if (![' ', 's', 'r', 'c'].includes(key)) return;
      e.preventDefault();
      if (key === ' ') setPaused(!paused);
      if (key === 's') setStepping(!stepping);
      if (key === 'r') location.reload();
    };
    window.addEventListener('keydown', onKey);
    // The fit page (demo-fit.html) passes on keys pressed before anyone clicks
    // the demo. On the web the demo runs sandboxed, another origin, so they
    // come as a message; replayed as a keydown, they reach every key handler.
    const onMessage = (m: MessageEvent) => {
      const key = (m.data as { demoKey?: unknown } | null)?.demoKey;
      if (m.source === window.parent && typeof key === 'string') window.dispatchEvent(new KeyboardEvent('keydown', { key }));
    };
    window.addEventListener('message', onMessage);
    void play().catch((e) => { console.error(e); if (!params.has('once')) window.setTimeout(() => location.reload(), 4000); });
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('message', onMessage); if (hum) window.clearInterval(hum); };
  }, []);
  return (
    <>
      {phase === 'setup' ? <OnboardingWizard add={{ draft: null, openBusinessName: '', onClose: () => {} }} preview={{ step: 'business', businessType: '', businessName: '' }} /> : <Shell />}
      <TrafficLights />
      <Pointer />
      <Caption />
      <EndCard />
      <Curtain />
      <Presenter />
    </>
  );
}

const keyframes = document.createElement('style');
keyframes.textContent = `
@keyframes demo-press { from { opacity: .35; transform: scale(.4); } to { opacity: 0; transform: scale(1.5); } }
@keyframes demo-in { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
@keyframes demo-fade { from { opacity: 0; } to { opacity: 1; } }`;
document.head.appendChild(keyframes);

class Boundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) { return { error }; }
  render() {
    return this.state.error
      ? <pre id="demo-error" style={{ padding: 24, color: 'var(--cth-coral-text)' }}>{String((this.state.error as Error)?.stack ?? this.state.error)}</pre>
      : this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(<Boundary><Demo /></Boundary>);
