/**
 * Where everyone sits in the studio (branding/DESIGN.md 8.9): departments, not
 * seats. Each department gets one pod on the ring around Michael's glass pod; a
 * pod holds up to four desks. Past nine pods they stand closer together, up to
 * fifteen; only past those, or 60 people, does the Office view switch to a
 * compact grid.
 */
import type { DepartmentName } from '@/design/tokens';
import { OFFICE_ROLES, departmentOf as sharedDepartmentOf } from '@shared/officeRoles';
import { CX, CY, G, P, S, STAGE_H, STAGE_W, type Pt } from './iso';

import type { FloorSpots } from '@shared/floorSpots';
export type { FloorSpots };

/** A cubicle's floor, in grid cells: it holds the manager, three more desks and eight helper desks. */
export const CUB_W = 5.6;
export const CUB_D = 4;
/** Stage px from a cubicle's centre to just past its back wall (up) or front corner (down): where a card starts. */
const CUB_UP = 192;
const CUB_DOWN = 132;
/** The window scale the room is laid out for. Cards keep their size in screen px, so in stage px they are 1 / FIT_K times larger. */
export const FIT_K = 0.46;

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

/** The room (round dbm5, owner: "the office needs way more space"): nine walled
 *  cubicles stand around Michael's glass office on a floor 13 cells out each
 *  way. Slot x/y are stage px of a cubicle's centre (its manager's desk), given
 *  as an offset from Michael. Cards above stand on the cubicle's back corner,
 *  cards below under its front corner, so a card grows away from the office.
 *  The positions were found by a search (tools in the round's board folder)
 *  that keeps every cubicle, the hub, the channel row and every open label
 *  card (at FIT_K) clear of each other by 14 px, then checked by test/floor-cubicles.test.cjs. */
const slotAt = (rx: number, ry: number, mode: 'above' | 'below'): Slot => ({ x: CX + rx, y: CY + ry, mode, dx: 0, gap: mode === 'above' ? CUB_UP : CUB_DOWN });
export const SLOTS: Slot[] = [
  slotAt(-452, -138, 'above'),   // 0 left, near
  slotAt(37, -426, 'above'),     // 1 back
  slotAt(519, -270, 'above'),    // 2 back right
  slotAt(1040, -35, 'above'),    // 3 far right
  slotAt(790, 119, 'below'),     // 4 right
  slotAt(341, 201, 'below'),     // 5 front right
  slotAt(-905, -60, 'above'),    // 6 far left
  slotAt(-567, 129, 'below'),    // 7 front left (operations)
  slotAt(-113, 263, 'below')     // 8 front, toward Michael (team)
];
/** Fifteen cubicles on the same floor for a bigger team, in rows (each box's top-left, in grid cells): all the
 *  floor holds with Michael's office and the channel row clear. */
export const PACKED: Slot[] = ([
  [-13.5, -13.3], [-13.5, -7.9], [-13.5, -2.5], [-13.5, 2.9],
  [-6.52, -13.3], [-6.52, -7.9], [-6.52, 2.9],
  [0.46, -13.3], [0.46, -7.9], [0.46, 2.9],
  [7.44, -13.3], [7.44, -7.9], [7.44, -2.5], [7.44, 2.9], [7.44, 8.3]
] as const).map(([gx, gy]) => {
  const [x, y] = P(gx + CUB_W / 2, gy + CUB_D / 2);
  return slotAt(x - CX, y - CY, y < CY ? 'above' : 'below');
});
export const MAX_RING_DEPARTMENTS = PACKED.length;
export const MAX_RING_PEOPLE = MAX_RING_DEPARTMENTS * 4;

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

  // A bigger team: each department takes the free place nearest to where it always stands.
  const slots = units.length > SLOTS.length ? PACKED : SLOTS;
  const taken = new Set<number>();
  const pods: PodPlan<A>[] = [];
  const nearest = (to: Slot): number => slots.reduce((best, s, i) => (taken.has(i) ? best
    : best < 0 || Math.hypot(s.x - to.x, s.y - to.y) < Math.hypot(slots[best].x - to.x, slots[best].y - to.y) ? i : best), -1);
  const place = (u: { dept: DepartmentName; members: A[] }, i: number) => {
    taken.add(i);
    const slot = slots[i];
    pods.push({ ...u, slot, grid: G(slot.x, slot.y) });
  };
  const rest: typeof units = [];
  for (const u of units) {
    const pref = PREFERRED[u.dept];
    const second = pods.some((p) => p.dept === u.dept);
    if (pref !== undefined && !second) place(u, slots === SLOTS ? pref : nearest(SLOTS[pref]));
    else rest.push(u);
  }
  for (const u of rest) {
    place(u, slots === SLOTS ? SLOTS.findIndex((_, i) => !taken.has(i)) : nearest(SLOTS[PREFERRED[u.dept] ?? 0]));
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

/** Stage px of a pod's label card (top-left) and its stem. The card keeps its
 *  screen size while the stage scales (StudioStage), so it is centred on its
 *  slot at the scale the room is laid out for (FIT_K). */
export function cardRect(slot: Slot, members: number): { left: number; top: number; w: number; h: number; stem: { x: number; y1: number; y2: number } } {
  const { w, h } = cardSize(members);
  const left = slot.x + slot.dx - w / (2 * FIT_K);
  const top = slot.mode === 'above' ? slot.y - slot.gap - h : slot.y + slot.gap;
  const sx = Math.min(Math.max(slot.x, left + 16 / FIT_K), left + w / FIT_K - 16 / FIT_K);
  const stem = slot.mode === 'above'
    ? { x: sx, y1: top + h, y2: slot.y - 76 }
    : { x: sx, y1: top, y2: slot.y + 36 };
  return { left, top, w, h, stem };
}

/** The stage-px box an open card covers at the scale the room is laid out for. Above its slot it hangs from its bottom edge, below it from its top edge, so it always grows away from the cubicle. */
export function cardBox(slot: Slot, members: number): Box {
  const { left, top, w, h } = cardRect(slot, members);
  const k = FIT_K;
  return slot.mode === 'above'
    ? { l: left, t: top + h - h / k, r: left + w / k, b: top + h }
    : { l: left, t: top, r: left + w / k, b: top + h / k };
}

/* ── Channel spots (docs/designs/floor-channel-posts.md) ───────────────────── */

/** The platform reaches this many cells out from Michael on each side. */
export const FLOOR_A = 13.5;
export const POST_GY = FLOOR_A - 0.6;

/** The channel row along the platform's front left edge, in grid x: it starts
 *  at the corner and ends left of Michael's hub card. */
export const ROW_START = -FLOOR_A + 0.4;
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
export const HUB_CARD = { left: CX - 98, top: CY + 69, w: 212 };
/** Where an escalation leaves the stage, toward the Needs you board. */
export const EXIT: Pt = [STAGE_W - 120, CY - 760];
/** The top of Michael's pod, where his tokens start. */
/** Where things leave Michael's office from: above his desk. */
export const HUB_TOP: Pt = P(0, -0.2, 100);

/* ── Cubicles and a manager's helpers (round dbm5) ───────────────────────── */

/** Most helpers drawn beside one manager; the rest show as "+N". */
export const MAX_HELPER_SEATS = 8;

/** Stage-px boxes (relative to a floor point). */
export interface Box { l: number; t: number; r: number; b: number }
const HELPER_BOX = { l: -34, t: -62, r: 34, b: 16 };   // a helper: desk, person
const HELPER_FOOT = { l: -36, t: -24, r: 36, b: 16 };  // against another helper only (people stand behind desks)
/** One pod as the helper layout sees it: where, how many people, and whether its label card is open (someone is working). */
export interface HelperPod { slot: Slot; members: number; open: boolean }

const shift = (b: Box, x: number, y: number): Box => ({ l: b.l + x, t: b.t + y, r: b.r + x, b: b.b + y });
const hits = (a: Box, b: Box) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

/** Desk spots inside a cubicle, as grid offsets from its manager: a staggered
 *  lattice of 66 x 40 stage px, nearest first, each desk point half a cell in
 *  from the walls. The first three are the other members' desks, the next
 *  MAX_HELPER_SEATS the helpers'. */
const LATTICE: Pt[] = (() => {
  const out: { sx: number; sy: number; g: Pt }[] = [];
  const toGrid = (sx: number, sy: number): Pt => { const u = sx / S; const v = sy / (S / 2); return [(u + v) / 2, (v - u) / 2]; };
  for (let r = -4; r <= 4; r++) for (let c = -6; c <= 6; c++) {
    const sx = c * 66 + (r % 2 ? 33 : 0); const sy = r * 40;
    if (!sx && !sy) continue;
    const [gx, gy] = toGrid(sx, sy);
    const inside = Math.abs(gx) <= CUB_W / 2 - 0.5 && Math.abs(gy) <= CUB_D / 2 - 0.5;
    if (inside) out.push({ sx, sy, g: [gx, gy] });
  }
  out.sort((p, q) => Math.hypot(p.sx, p.sy * 1.6) - Math.hypot(q.sx, q.sy * 1.6) || p.sx - q.sx);
  return out.map((o) => o.g);
})();
const MEMBER_SEATS = 3;

/** One manager's walled cubicle section (grid units, like the pod's grid point). */
export interface Cubicle {
  key: string;                                            // the pod's key (dept-firstMemberId)
  spot: string;                                           // the stable spot key: the department name, `${dept}#2` for its second pod
  dept: DepartmentName;
  box: { x: number; y: number; w: number; d: number };    // floor rectangle inside the walls
  door: 'front' | 'left' | 'right';                       // the open side facing Michael's office: front = both lower edges (a cubicle behind him), left = the +gy edge, right = the +gx edge
  manager: Pt;                                            // the manager's desk (the first member of the pod), centre of the cubicle
  seats: Pt[];                                            // the other members' desks (three at most), around the manager
  helperSeats: Pt[];                                      // MAX_HELPER_SEATS spots for helpers, around the manager, inside the box
  plate: Pt;                                              // where the department label plate stands (front wall, middle)
  label: Pt;                                              // where "N helpers" goes: inside the box, on its front edge
}

/** A cubicle around a grid point. */
export function cubicleAt(grid: Pt, key: string, dept: DepartmentName, spot = key): Cubicle {
  const [gx, gy] = grid;
  const at = (o: Pt): Pt => [gx + o[0], gy + o[1]];
  const dx = -gx; const dy = -gy;                           // toward Michael
  const door = dx > 0 && dy > 0 ? 'front' : dx >= dy ? 'right' : 'left';
  return {
    key, spot, dept, door,
    box: { x: gx - CUB_W / 2, y: gy - CUB_D / 2, w: CUB_W, d: CUB_D },
    manager: [gx, gy],
    seats: LATTICE.slice(0, MEMBER_SEATS).map(at),
    helperSeats: LATTICE.slice(MEMBER_SEATS, MEMBER_SEATS + MAX_HELPER_SEATS).map(at),
    plate: [gx, gy + CUB_D / 2],
    label: [gx + CUB_W / 2 - 1.2, gy + CUB_D / 2 - 0.3]  // the front edge's right end, clear of the plate in its middle
  };
}

/** The stable key of each pod's spot: the department name, `${dept}#2` for its second pod. Unlike `key` it does not change when members come and go. */
export const spotKeys = (plan: StudioPlan<Seatable>): string[] => {
  const seen = new Map<DepartmentName, number>();
  return plan.pods.map((p) => { const n = (seen.get(p.dept) ?? 0) + 1; seen.set(p.dept, n); return n === 1 ? p.dept : `${p.dept}#${n}`; });
};

/** A cubicle's corners on the stage (floor and top of its walls, 60 px up), as a polygon. */
const boxHull = ({ x, y, w, d }: Cubicle['box']): Pt[] => {
  const corners: Pt[] = [P(x, y), P(x + w, y), P(x + w, y + d), P(x, y + d)];
  const top = corners.map(([px, py]) => [px, py - 60] as Pt);
  return hullOf([...corners, ...top]);
};
export const cubicleHull = (c: Cubicle): Pt[] => boxHull(c.box);

/** Gap in px between two convex polygons (negative when they overlap): the best separating axis. */
function hullGap(A: Pt[], B: Pt[]): number {
  let best = -Infinity;
  for (const poly of [A, B]) for (let i = 0; i < poly.length; i++) {
    const p = poly[i]; const q = poly[(i + 1) % poly.length];
    const nx = q[1] - p[1]; const ny = p[0] - q[0]; const n = Math.hypot(nx, ny) || 1;
    const pr = (X: Pt[]) => X.map((v) => (v[0] * nx + v[1] * ny) / n);
    const a = pr(A); const b = pr(B);
    best = Math.max(best, Math.min(...a) - Math.max(...b), Math.min(...b) - Math.max(...a));
  }
  return best;
}
function hullOf(all0: Pt[]): Pt[] {
  const all = [...all0].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: Pt[] = []; for (const q of all) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  const up: Pt[] = []; for (const q of [...all].reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
}

/** What a cubicle may never touch besides another cubicle: Michael's glass office, and the channel row on the front edge. */
const FIXED_HULLS: Pt[][] = [
  hullOf([-1.6, 1.6].flatMap((a) => [-1.6, 1.6].flatMap((b) => [P(a, b, 0), P(a, b, 112)]))),
  hullOf([ROW_START - 0.4, ROW_END + 0.4].flatMap((gx) => [POST_GY - 0.5, POST_GY + 0.5].flatMap((gy) => [P(gx, gy, 0), P(gx, gy, 90)])))
];
/** Least clearance in stage px between two cubicles (the default layout keeps well over this). */
export const CUB_GAP = 8;

const boxAt = (x: number, y: number): Cubicle['box'] => ({ x, y, w: CUB_W, d: CUB_D });
const onFloor = (x: number, y: number) => x >= -FLOOR_A && x + CUB_W <= FLOOR_A && y >= -FLOOR_A && y + CUB_D <= FLOOR_A;
const free = (x: number, y: number, others: readonly Cubicle['box'][]) => {
  const h = boxHull(boxAt(x, y));
  return FIXED_HULLS.every((f) => hullGap(h, f) > 0) && others.every((o) => hullGap(h, boxHull(o)) >= CUB_GAP);
};

/** Drop a cubicle (by spot key) with its box's top-left near grid (x, y): snapped to whole cells, kept on the floor plate; null when it would overlap another cubicle in `all`, Michael's office or the channel row (the caller slides it back). */
export function placeCubicle(all: readonly Cubicle[], spot: string, x: number, y: number): { x: number; y: number } | null {
  const sx = Math.min(Math.max(Math.round(x), Math.ceil(-FLOOR_A)), Math.floor(FLOOR_A - CUB_W));
  const sy = Math.min(Math.max(Math.round(y), Math.ceil(-FLOOR_A)), Math.floor(FLOOR_A - CUB_D));
  return free(sx, sy, all.filter((c) => c.spot !== spot).map((c) => c.box)) ? { x: sx, y: sy } : null;
}

/** Each pod's cubicle centre in grid cells: a saved spot, else the default slot, else (collision) the nearest free whole cell. */
function resolveSpots(plan: StudioPlan<Seatable>, spots: FloorSpots = {}): Pt[] {
  const keys = spotKeys(plan);
  const out: (Pt | null)[] = plan.pods.map(() => null);
  const placed = (): Cubicle['box'][] => out.flatMap((o) => (o ? [boxAt(o[0] - CUB_W / 2, o[1] - CUB_D / 2)] : []));
  // A saved spot counts only while it is on the floor and clear of Michael and the spots already taken: a bad save (a
  // phone's move, which the PC cannot check) falls back to the default spot instead of drawing two cubicles in one place.
  plan.pods.forEach((_, i) => { const s = spots[keys[i]]; if (s && onFloor(s.x, s.y) && free(s.x, s.y, placed())) out[i] = [s.x + CUB_W / 2, s.y + CUB_D / 2]; });
  let full = false;
  plan.pods.forEach((p, i) => {
    if (out[i]) return;
    const dx = p.grid[0] - CUB_W / 2; const dy = p.grid[1] - CUB_D / 2;
    const others = placed();
    if (onFloor(dx, dy) && free(dx, dy, others)) { out[i] = p.grid; return; } // the exact default grid point, no rounding
    let best: Pt | null = null; let bd = Infinity;
    for (let x = Math.ceil(-FLOOR_A); x + CUB_W <= FLOOR_A; x++) for (let y = Math.ceil(-FLOOR_A); y + CUB_D <= FLOOR_A; y++) {
      const d = Math.hypot(x - dx, y - dy);
      if (d < bd && free(x, y, others)) { best = [x + CUB_W / 2, y + CUB_D / 2]; bd = d; }
    }
    if (!best) full = true;
    out[i] = best ?? p.grid;
  });
  // The owner's own spots leave no room for everyone: the tidy rows until there is.
  if (full && Object.keys(spots).length) return resolveSpots(plan);
  return out as Pt[];
}

/** Every pod's cubicle, in the plan's order. A saved spot puts that cubicle's box top-left at its (x, y); the rest take their default slot. */
export function cubicles(plan: StudioPlan<Seatable>, spots?: FloorSpots): Cubicle[] {
  const keys = spotKeys(plan); const at = resolveSpots(plan, spots);
  return plan.pods.map((p, i) => cubicleAt(at[i], `${p.dept}-${p.members[0].id}`, p.dept, keys[i]));
}

/** The plan with every pod's slot and grid moved to where its cubicle stands, for the helper-desk and label-card functions that read pod.slot. */
export function withSpots<A extends Seatable>(plan: StudioPlan<A>, spots?: FloorSpots): StudioPlan<A> {
  const cubs = cubicles(plan, spots);
  return { ...plan, pods: plan.pods.map((p, i) => { const grid: Pt = cubs[i].manager; const [x, y] = P(grid[0], grid[1]); return { ...p, grid, slot: { ...p.slot, x, y } }; }) };
}

/** The floor's whole extent on the stage in px (platform diamond plus the walls above its back corner and the room under its front): the view clamps panning to it and centres on Michael at (CX, CY). */
export const FLOOR_EXTENT = { x: CX - 2 * FLOOR_A * S - 5, y: CY - FLOOR_A * S - 25 - 60, w: 4 * FLOOR_A * S + 10, h: 2 * FLOOR_A * S + 110 + 60 };

/** A convex polygon as stacked boxes 10 px high, so a desk box is tested against its real outline, not the corners around it. */
function hullBands(h: Pt[]): Box[] {
  const out: Box[] = [];
  const top = Math.min(...h.map((q) => q[1])); const bottom = Math.max(...h.map((q) => q[1]));
  for (let y = top; y < bottom; y += 10) {
    const xs: number[] = [];
    for (const yy of [y, y + 10]) h.forEach((q, i) => {
      const r = h[(i + 1) % h.length]; const lo = Math.min(q[1], r[1]); const hi = Math.max(q[1], r[1]);
      if (yy < lo || yy > hi) return;
      if (hi === lo) xs.push(q[0], r[0]); else xs.push(q[0] + ((yy - q[1]) / (r[1] - q[1])) * (r[0] - q[0]));
    });
    if (xs.length) out.push({ l: Math.min(...xs), t: y, r: Math.max(...xs), b: y + 10 });
  }
  return out;
}

/** A helper desk's box when it stands at stage point [x, y]. */
export const helperBox = (x: number, y: number): Box => shift(HELPER_BOX, x, y);

/** Stage px of one pod's cubicle walls as a box, and its open card (or none when quiet): what another manager's helper desk must stay out of. */
export function helperObstacles(pods: readonly HelperPod[], self = -1): { floors: Box[]; cards: Box[] } {
  const floors: Box[] = []; const cards: Box[] = [];
  pods.forEach((p, i) => {
    if (i !== self) {
      const c = cubicleAt(G(p.slot.x, p.slot.y), '', 'team'); const h = cubicleHull(c);
      floors.push(...hullBands(h));
    }
    if (p.open) cards.push(cardBox(p.slot, p.members));
  });
  return { floors, cards };
}
/** True when a desk at stage point [x, y] clears every obstacle. */
export const helperClear = (x: number, y: number, o: { floors: Box[]; cards: Box[] }): boolean =>
  !o.floors.some((f) => hits(shift(HELPER_BOX, x, y), f)) && !o.cards.some((c) => hits(shift(HELPER_BOX, x, y), c));

/**
 * Where one manager's helpers sit: the first seats of his own cubicle (stage px
 * of each desk), then the label's point. `taken` is kept for old callers: seats
 * are the cubicle's own, so no two managers can share one. `shown` is how many
 * are drawn, up to the cap; the rest show as "+N".
 */
export function helperSpots(pods: readonly HelperPod[], self: number, count: number, _taken: readonly Box[] = []): { at: Pt[]; label: Pt; shown: number } {
  const want = Math.min(count, MAX_HELPER_SEATS);
  const c = cubicleAt(G(pods[self].slot.x, pods[self].slot.y), '', 'team');
  const at = c.helperSeats.slice(0, want).map(([gx, gy]) => P(gx, gy));
  return { at, label: P(...c.label), shown: at.length };
}

/** Every manager's helpers at once, pod by pod. `counts[i]` is pod i's helper count. */
export function helperLayouts(pods: readonly HelperPod[], counts: readonly number[]): { at: Pt[]; label: Pt; shown: number }[] {
  return pods.map((_, i) => helperSpots(pods, i, counts[i]));
}
