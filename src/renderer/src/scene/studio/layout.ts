/**
 * Where everyone sits in the studio (branding/DESIGN.md 8.9): departments, not
 * seats. Each department gets one pod on the ring around Michael's glass pod; a
 * pod holds up to four desks. Past nine pods (one for every kind of department),
 * or 28 people, the Office view switches to a compact grid instead of crowding
 * the ring.
 */
import type { DepartmentName } from '@/design/tokens';
import { OFFICE_ROLES, departmentOf as sharedDepartmentOf } from '@shared/officeRoles';
import { G, P, type Pt } from './iso';

/** The fields layout needs from an agent. */
export interface Seatable { id: string; character?: string; description?: string; sourceCard?: string; isGod?: boolean }

const ROLES = OFFICE_ROLES as Record<string, { role: string }>;

/** The department a team member sits in (src/shared/officeRoles.ts); the
 *  shared names are the studio's department names. */
export const departmentOf = sharedDepartmentOf as (a: Seatable) => DepartmentName;

/** A short job title for a card or a panel header: the hired job card's role,
 *  else the character's usual job, else the first phrase of the role line (a
 *  "Title: what they do" line gives its title). */
export function roleOf(a: Seatable): string {
  const card = a.sourceCard?.split('/').pop();
  const fromCard = card ? ROLES[card]?.role : undefined;
  const usual = !a.sourceCard ? (ROLES[a.id]?.role ?? (a.character ? ROLES[a.character]?.role : undefined)) : undefined;
  const line = (a.description ?? '').split(/[.:\n]/)[0].trim();
  return fromCard ?? usual ?? (line.length <= 28 ? line : `${line.slice(0, 26)}...`);
}

/** One pod slot on the ring: its stage position, and where its label card goes. */
export interface Slot {
  x: number; y: number;               // stage px of the pod center (floor level)
  mode: 'above' | 'below';            // label card above or below the pod
  dx: number; gap: number;            // card horizontal offset, and gap to the pod
}

/** Nine slots around Michael: the seven tuned against the approved reference
 *  screen, then Operations front left and the team pod front (owner,
 *  2026-10-03: an eighth department flipped a small office to the grid). The
 *  two front slots were placed in the studio lab with every card open. */
export const SLOTS: Slot[] = [
  { x: 400, y: 335, mode: 'above', dx: -34, gap: 100 },   // 0 left, near
  { x: 490, y: 245, mode: 'above', dx: -30, gap: 88 },    // 1 back left
  { x: 660, y: 270, mode: 'above', dx: 84, gap: 92 },     // 2 back
  { x: 765, y: 335, mode: 'above', dx: 66, gap: 74 },     // 3 back right
  { x: 900, y: 460, mode: 'below', dx: -10, gap: 42 },    // 4 right
  { x: 730, y: 540, mode: 'below', dx: 24, gap: 42 },     // 5 front right
  { x: 270, y: 385, mode: 'above', dx: -30, gap: 80 },    // 6 far left
  { x: 470, y: 590, mode: 'below', dx: -70, gap: 42 },    // 7 front left (operations)
  { x: 615, y: 615, mode: 'above', dx: -40, gap: 60 }     // 8 front, card toward Michael (team)
];
export const MAX_RING_DEPARTMENTS = SLOTS.length;
export const MAX_RING_PEOPLE = 28;

/** Each department's preferred slot, so the office looks the same every day. */
const PREFERRED: Partial<Record<DepartmentName, number>> = {
  'front-desk': 0, marketing: 1, support: 2, sales: 3, finance: 4, it: 5, people: 6, operations: 7, team: 8
};
const ORDER: DepartmentName[] = ['front-desk', 'support', 'sales', 'finance', 'marketing', 'people', 'it', 'operations', 'team'];

export interface PodPlan<A extends Seatable> {
  dept: DepartmentName;
  members: A[];                      // up to 4
  slot: Slot;
  grid: Pt;                          // grid position of the pod center
}

export interface StudioPlan<A extends Seatable> {
  pods: PodPlan<A>[];
  /** True when the ring cannot hold the team: show the compact grid instead. */
  compact: boolean;
  /** Everyone who is not Michael, grouped by department, for the compact grid. */
  groups: { dept: DepartmentName; members: A[] }[];
}

export function planStudio<A extends Seatable>(agents: A[]): StudioPlan<A> {
  const team = agents.filter((a) => !a.isGod);
  const byDept = new Map<DepartmentName, A[]>();
  for (const a of team) {
    const d = departmentOf(a);
    byDept.set(d, [...(byDept.get(d) ?? []), a]);
  }
  const depts = ORDER.filter((d) => byDept.has(d));
  const groups = depts.map((dept) => ({ dept, members: byDept.get(dept)! }));

  // A department with more than four people takes a second pod.
  const units: { dept: DepartmentName; members: A[] }[] = [];
  for (const g of groups) {
    for (let i = 0; i < g.members.length; i += 4) units.push({ dept: g.dept, members: g.members.slice(i, i + 4) });
  }
  const compact = units.length > MAX_RING_DEPARTMENTS || team.length > MAX_RING_PEOPLE;
  if (compact) return { pods: [], compact, groups };

  const taken = new Set<number>();
  const pods: PodPlan<A>[] = [];
  const place = (u: { dept: DepartmentName; members: A[] }, i: number) => {
    taken.add(i);
    const slot = SLOTS[i];
    pods.push({ ...u, slot, grid: G(slot.x, slot.y) });
  };
  const rest: typeof units = [];
  for (const u of units) {
    const pref = PREFERRED[u.dept];
    if (pref !== undefined && !taken.has(pref)) place(u, pref);
    else rest.push(u);
  }
  for (const u of rest) {
    const free = SLOTS.findIndex((_, i) => !taken.has(i));
    place(u, free);
  }
  return { pods, compact, groups };
}

/* ── Label cards ──────────────────────────────────────────────────────────── */

export const CARD_W = 186;
export const CARD_W_WIDE = 200;
export const CARD_H = 66;
/** Each extra person adds a row: name, role, what they are doing, a bar. */
export const CARD_ROW_H = 78;

export function cardSize(members: number): { w: number; h: number } {
  return { w: members > 1 ? CARD_W_WIDE : CARD_W, h: CARD_H + CARD_ROW_H * (members - 1) };
}

/** Stage px of a pod's label card (top-left) and its stem. */
export function cardRect(slot: Slot, members: number): { left: number; top: number; w: number; h: number; stem: { x: number; y1: number; y2: number } } {
  const { w, h } = cardSize(members);
  const left = slot.x + slot.dx - w / 2;
  const top = slot.mode === 'above' ? slot.y - slot.gap - h : slot.y + slot.gap;
  const sx = Math.min(Math.max(slot.x, left + 16), left + w - 16);
  const stem = slot.mode === 'above'
    ? { x: sx, y1: top + h, y2: slot.y - 76 }
    : { x: sx, y1: top, y2: slot.y + 36 };
  return { left, top, w, h, stem };
}

/* ── Channel spots (docs/designs/floor-channel-posts.md) ───────────────────── */

export const POST_GY = 4.4;

/** The channel row along the platform's front left edge, in grid x: it starts
 *  at the corner and ends left of Michael's hub card. */
export const ROW_START = -4.6;
export const ROW_END = 0.8;
/** Between two spots, and between two objects in one spot. */
export const SPOT_GAP = 1.3;
export const PAIR_GAP = 0.55;
/** More room after a spot whose tag carries the "stopped working" line, so
 *  the taller coral tag clears the next one. Between objects of different
 *  spots the gap is otherwise always SPOT_GAP (owner, 2026-12-06). */
export const TAG_LINE_GAP = 0.5;

export interface ChannelIn { id: string; kind: 'mail' | 'chat'; ownerId?: string; broken?: boolean }
export interface ChannelSpot<C extends ChannelIn = ChannelIn> {
  /** Where its tag goes: under the spot's first object, so a taller shared
   *  tag reaches back toward the corner instead of into the next spot's tag. */
  gx: number;
  /** Its objects left to right, email first. */
  items: { channel: C; gx: number }[];
}

/**
 * One spot per holder at the front edge (owner, 2026-12-06): every mailbox in
 * Settings order, each with the channels its watcher also holds beside it on
 * one base, then any channel whose holder has no mailbox, or that nobody holds,
 * on its own. The row shrinks evenly when it would pass ROW_END, as the
 * mailbox posts always have.
 */
export function channelSpots<C extends ChannelIn>(channels: readonly C[]): ChannelSpot<C>[] {
  const groups: C[][] = [];
  for (const c of channels.filter((x) => x.kind === 'mail')) groups.push([c]);
  for (const c of channels.filter((x) => x.kind !== 'mail')) {
    const home = c.ownerId ? groups.find((g) => g[0].kind === 'mail' && g[0].ownerId === c.ownerId) : undefined;
    if (home) home.push(c); else groups.push([c]);
  }
  const after = (g: C[]): number => SPOT_GAP + (g.some((c) => c.broken) ? TAG_LINE_GAP : 0);
  const length = groups.reduce((n, g, i) => n + PAIR_GAP * (g.length - 1) + (i < groups.length - 1 ? after(g) : 0), 0);
  const k = length > ROW_END - ROW_START ? (ROW_END - ROW_START) / length : 1;
  let at = ROW_START;
  return groups.map((g) => {
    const items = g.map((channel, j) => ({ channel, gx: at + PAIR_GAP * k * j }));
    const spot = { gx: items[0].gx, items };
    at = items[items.length - 1].gx + after(g) * k;
    return spot;
  });
}

export const HUB: Pt = [0, 0];
/** Stage px of Michael's hub card, under his glass pod. 212 px wide so its
 *  five board counts' labels never touch ("Blocked" is 38.5 px at 10 px;
 *  design review 2026-10-18, 3A). */
export const HUB_CARD = { left: 447, top: 494, w: 212 };
/** Where an escalation leaves the stage, toward the Needs you board. */
export const EXIT: Pt = [1056, 196];
/** The top of Michael's pod, where his tokens start. */
/** Where things leave Michael's office from: above his desk. */
export const HUB_TOP: Pt = P(0, -0.2, 100);

/* ── A manager's helpers (round dbm4) ─────────────────────────────────────── */

/** Most helpers drawn beside one manager; the rest show as "+N". */
export const MAX_HELPER_SEATS = 8;

/** Stage-px boxes (relative to a floor point) that the helper layout keeps clear. */
export interface Box { l: number; t: number; r: number; b: number }
const HELPER_BOX = { l: -34, t: -62, r: 34, b: 16 };   // a helper: desk, person
const HELPER_FOOT = { l: -36, t: -24, r: 36, b: 16 };  // against another helper only (people stand behind desks)
const LABEL_BOX = { l: -38, t: -9, r: 38, b: 7 };      // the "N helpers" line
const CHANNEL_BOX: Box = { l: 40, t: 430, r: 450, b: 625 };   // the mailbox and chat posts and their tags, front left
const CHIP_BOX = { l: -50, t: -100, r: 50, b: -50 };    // a quiet pod's chip, over its monitors
/** One pod as the helper layout sees it: where, how many people, and whether its label card is open (someone is working). */
export interface HelperPod { slot: Slot; members: number; open: boolean }
const FLOOR = { l: 14, t: 40, r: 1046, b: 800 };       // the stage, with a margin
const PITCH_X = 76; const PITCH_Y = 46;
/** A helper sits within this reach of its manager's pod (stage px, y counted 1.6 times), so he is plainly his. */
const REACH = 520;

const shift = (b: Box, x: number, y: number): Box => ({ l: b.l + x, t: b.t + y, r: b.r + x, b: b.b + y });
const hits = (a: Box, b: Box) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
/** A pod's floor (its diamond, centred 2 below its point: 80 wide by 40 high either side for one or two desks, 118 by 59 for up to four) as stepped boxes, so a helper may sit in the empty corners beside it. */
export function podFloor(slot: { x: number; y: number }, members = 4): Box[] {
  const hw = members <= 2 ? 80 : 118; const hh = hw / 2;
  const out: Box[] = [];
  for (let y = -hh; y < hh; y += 12) { const w = hw * (1 - Math.min(Math.abs(y), Math.abs(y + 12)) / hh); out.push({ l: -w, t: y + 2, r: w, b: y + 14 }); }
  return out.map((b) => shift(b, slot.x, slot.y));
}
/** What a helper desk must stay off: its feet off every pod's floor and Michael's, its whole figure off every open label card (a quiet pod's chip instead) and the channel posts. Michael's own card only opens on hover and is left out. */
export function helperObstacles(pods: readonly HelperPod[]): { floors: Box[]; cards: Box[] } {
  const hub = P(0, 0);
  const card = (p: HelperPod): Box => {
    if (!p.open) return shift(CHIP_BOX, p.slot.x, p.slot.y); // a quiet pod shows only its chip
    const r = cardRect(p.slot, p.members); return { l: r.left, t: r.top, r: r.left + r.w, b: r.top + r.h };
  };
  return { floors: [...pods.flatMap((p) => podFloor(p.slot, p.members)), ...podFloor({ x: hub[0], y: hub[1] })], cards: [...pods.map(card), CHANNEL_BOX] };
}
/** True when a desk at stage point [x, y] clears every obstacle. */
export const helperClear = (x: number, y: number, o: { floors: Box[]; cards: Box[] }): boolean =>
  !o.floors.some((f) => hits(shift(HELPER_FOOT, x, y), f)) && !o.cards.some((c) => hits(shift(HELPER_BOX, x, y), c));
/** A helper desk's box when it stands at stage point [x, y]. */
export const helperBox = (x: number, y: number): Box => shift(HELPER_BOX, x, y);

/**
 * Where one manager's helpers sit (stage px of each desk, then the label's
 * point). Candidates are a staggered lattice around his pod, nearest first and
 * staying together; a spot is taken only when its box touches no pod, no card,
 * Michael's pod or card, another helper, or the edge of the floor. A crowded
 * side therefore wraps into a second row or moves to another side by itself.
 * `shown` is how many fit, up to the cap; the rest show as "+N".
 */
export function helperSpots(pods: readonly HelperPod[], self: number, count: number, taken: readonly Box[] = []): { at: Pt[]; label: Pt; shown: number } {
  const want = Math.min(count, MAX_HELPER_SEATS);
  const walls = helperObstacles(pods);
  walls.floors.push(...taken);
  const { x: px, y: py } = pods[self].slot;
  const free = (x: number, y: number) => {
    const [gx, gy] = G(x, y);
    return Math.abs(gx) <= 4.6 && Math.abs(gy) <= 4.6
      && x + HELPER_BOX.l >= FLOOR.l && x + HELPER_BOX.r <= FLOOR.r && y + HELPER_BOX.t >= FLOOR.t && y + HELPER_BOX.b <= FLOOR.b
      && helperClear(x, y, walls);
  };
  const cands: Pt[] = [];
  for (let r = -9; r <= 9; r++) for (let c = -9; c <= 9; c++) {
    const x = px + c * PITCH_X + (r % 2 ? PITCH_X / 2 : 0); const y = py + r * PITCH_Y;
    if (Math.hypot(x - px, (y - py) * 1.6) <= REACH && free(x, y)) cands.push([x, y]);
  }
  const at: Pt[] = [];
  while (at.length < want && cands.length) {
    const cx = at.length ? at.reduce((n, p) => n + p[0], 0) / at.length : px;
    const cy = at.length ? at.reduce((n, p) => n + p[1], 0) / at.length : py;
    const score = (p: Pt) => Math.hypot(p[0] - px, (p[1] - py) * 1.6) + 0.8 * Math.hypot(p[0] - cx, (p[1] - cy) * 1.6);
    let bi = 0;
    cands.forEach((p, i) => { if (score(p) < score(cands[bi])) bi = i; });
    const [p] = cands.splice(bi, 1);
    at.push(p);
    for (let i = cands.length - 1; i >= 0; i--) if (hits(shift(HELPER_FOOT, p[0], p[1]), shift(HELPER_FOOT, cands[i][0], cands[i][1]))) cands.splice(i, 1);
  }
  // The label goes under the block, over it, or beside it: the first spot that touches no pod (desks stand 60 px tall), card or desk.
  const xs = at.map((p) => p[0]); const ys = at.map((p) => p[1]);
  const lowest = Math.max(...ys); const highest = Math.min(...ys); const mx = at.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : px; const my = at.length ? (lowest + highest) / 2 : py;
  const spots: Pt[] = at.length
    ? [[mx, lowest + 28], [mx, highest - 70], [Math.min(...xs) - 60, my - 20], [Math.max(...xs) + 60, my - 20], [mx, lowest + 44]]
    : [[px, py + 90], [px, py + 110]];
  const tall = walls.floors.map((f) => shift(f, 0, -60));
  const clear = ([x, y]: Pt) => { const l = shift(LABEL_BOX, x, y); return ![...walls.floors, ...tall, ...walls.cards].some((w) => hits(l, w)) && !at.some((p) => hits(l, helperBox(p[0], p[1]))); };
  const label = spots.find(clear) ?? spots[0];
  return { at, label, shown: at.length };
}

/** Every manager's helpers at once, pod by pod, each one seeing the desks and label the earlier ones took, so two managers' helpers never overlap. `counts[i]` is pod i's helper count. */
export function helperLayouts(pods: readonly HelperPod[], counts: readonly number[]): { at: Pt[]; label: Pt; shown: number }[] {
  const taken: Box[] = [];
  return pods.map((_, i) => {
    const r = helperSpots(pods, i, counts[i], taken);
    if (counts[i] > 0) taken.push(...r.at.map(([x, y]) => shift(HELPER_FOOT, x, y)), shift(LABEL_BOX, r.label[0], r.label[1]));
    return r;
  });
}
