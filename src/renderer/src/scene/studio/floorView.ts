/**
 * The floor's camera and the cubicle drag, as plain maths (round dbm6): StudioStage
 * wires pointers to these, the test calls them directly.
 * A view is the stage point at the middle of the viewport and a scale k (screen px per stage px).
 */
import { CX, CY, G, type Pt } from './iso';
import { CUB_D, CUB_W, FLOOR_A, FLOOR_EXTENT, cubicleHull, placeCubicle, type Cubicle } from './layout';

export interface View { k: number; cx: number; cy: number }
export interface Viewport { w: number; h: number }

/** Largest zoom: desks twice their normal size. */
export const MAX_K = 1.6;
/** Smallest zoom that still has the whole floor in the viewport. */
export const minK = (vp: Viewport): number => Math.min(vp.w / FLOOR_EXTENT.w, vp.h / FLOOR_EXTENT.h);
/** A press that moves less than this many screen px is a tap, not a drag. */
export const TAP_PX = 5;
/** A cubicle is picked up only after the press is held this long without moving (owner, 2026-12-13:
 *  "click/tap and hold to drag them"); moving sooner pans the view instead. */
export const HOLD_MS = 450;

/** Opening view: centred on Michael, at the size 0.8.0 drew desks (its stage was 1060 x 816, fit to the window: about 1.0 at 1440 x 900); 0.75, the low end, so more of the ring shows at once. Never below 0.55, so a phone still shows desks and name chips you can read (dbm6 audit: 0.36 showed more of the ring, but a full office's chips then had to shrink to about 6 px text to stay off the next cubicle); pinch out for the rest. */
export function homeView(vp: Viewport): View {
  const k = Math.max(0.55, Math.min(0.75, vp.w / 1060, (vp.h - 40) / 816));
  return clampView({ k, cx: CX, cy: CY }, vp);
}

/** Keep the zoom in range and the viewport inside the floor's extent (centred on it when the viewport is bigger). */
export function clampView(v: View, vp: Viewport): View {
  const k = Math.min(Math.max(v.k, minK(vp)), MAX_K);
  const fit = (c: number, lo: number, len: number, view: number): number => {
    const half = view / (2 * k);
    return half * 2 >= len ? lo + len / 2 : Math.min(Math.max(c, lo + half), lo + len - half);
  };
  return { k, cx: fit(v.cx, FLOOR_EXTENT.x, FLOOR_EXTENT.w, vp.w), cy: fit(v.cy, FLOOR_EXTENT.y, FLOOR_EXTENT.h, vp.h) };
}

/** Stage px at viewport position (px, py). */
export const toStage = (v: View, vp: Viewport, px: number, py: number): Pt => [v.cx + (px - vp.w / 2) / v.k, v.cy + (py - vp.h / 2) / v.k];

/** Zoom by `factor` keeping the stage point under (px, py) where it is (wheel, pinch). */
export function zoomAt(v: View, vp: Viewport, px: number, py: number, factor: number): View {
  const [sx, sy] = toStage(v, vp, px, py);
  const k = Math.min(Math.max(v.k * factor, minK(vp)), MAX_K);
  return clampView({ k, cx: sx - (px - vp.w / 2) / k, cy: sy - (py - vp.h / 2) / k }, vp);
}

/** Pinch: the stage point `s0` that was between the fingers at the start stays between them (now at `mid`) while the fingers' spread changes by `factor`. */
export function pinchTo(v0: View, vp: Viewport, s0: Pt, mid: { x: number; y: number }, factor: number): View {
  const k = Math.min(Math.max(v0.k * factor, minK(vp)), MAX_K);
  return clampView({ k, cx: s0[0] - (mid.x - vp.w / 2) / k, cy: s0[1] - (mid.y - vp.h / 2) / k }, vp);
}

/** Drag the floor by (dx, dy) screen px. */
export const panBy = (v: View, vp: Viewport, dx: number, dy: number): View => clampView({ ...v, cx: v.cx - dx / v.k, cy: v.cy - dy / v.k }, vp);

/** Grid point under viewport position (px, py), on the floor plane. */
export const toGrid = (v: View, vp: Viewport, px: number, py: number): Pt => { const [x, y] = toStage(v, vp, px, py); return G(x, y); };

const inside = (poly: readonly Pt[], x: number, y: number): boolean => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]; const [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
/** The cubicle (floor and walls) under a stage point; the nearest to the viewer when two overlap on screen. */
export function hitCubicle(cubs: readonly Cubicle[], x: number, y: number): Cubicle | null {
  const hit = cubs.filter((c) => inside(cubicleHull(c), x, y));
  return hit.sort((a, b) => b.box.x + b.box.y - (a.box.x + a.box.y))[0] ?? null;
}

/** Where a dragged cubicle's box top-left is while the pointer is at grid g1, having grabbed it at g0 (box at `start`): follows the pointer, kept on the floor plate. */
export function dragTo(start: { x: number; y: number }, g0: Pt, g1: Pt): { x: number; y: number } {
  return {
    x: Math.min(Math.max(start.x + g1[0] - g0[0], -FLOOR_A), FLOOR_A - CUB_W),
    y: Math.min(Math.max(start.y + g1[1] - g0[1], -FLOOR_A), FLOOR_A - CUB_D)
  };
}

/** What a drop does: save the snapped spot, or slide back (overlap, Michael's office, the channel row). */
export const dropResult = (all: readonly Cubicle[], spot: string, x: number, y: number): { save: { x: number; y: number } } | { back: true } => {
  const s = placeCubicle(all, spot, x, y);
  return s ? { save: s } : { back: true };
};

/** A press that stayed within TAP_PX of where it started. */
export const isTap = (dx: number, dy: number): boolean => Math.hypot(dx, dy) < TAP_PX;

/** Widest a pod's chip may be, in stage px, and still sit over its own cubicle (floor-drag test, full office at 1440x900). */
export const CHIP_MAX = 245;
/** How a chip of `n` people shows at zoom k: names (capped, "Pam +3") unless 3+ people zoomed out, then faces only;
 *  scaled down just enough to stay within CHIP_MAX. Badges come on top of `w` (screen px). */
export function chipLook(n: number, k: number): { faces: boolean; scale: number; w: number } {
  const faces = n > 2 && k < 0.7;
  const w = 34 + 14 * (n - 1) + (faces ? 0 : 82);
  // Below 0.72 the chip also shrinks with the floor, or its height reaches the cubicle behind (measured, full office).
  return { faces, scale: Math.min(1, k / 0.72, (CHIP_MAX * k) / w), w };
}
