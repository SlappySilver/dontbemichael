/**
 * Where the owner dragged each cubicle to (round dbm6). Key = the cubicle's key from layout.ts
 * cubicles(); x/y = the cubicle box's top-left in grid units. A missing key = the default spot.
 * Checked at every trust boundary (saved settings, the renderer's IPC, the phone).
 */
export type FloorSpots = Record<string, { x: number; y: number }>;

export const FLOOR_SPOTS_MAX = 64;
export const FLOOR_KEY_MAX = 96;
/** Grid units either side of the middle; far past any real floor. */
export const FLOOR_RANGE = 200;

export const validSpotKey = (k: unknown): k is string => typeof k === 'string' && k.length > 0 && k.length <= FLOOR_KEY_MAX && !/[\u0000-\u001f]/.test(k);
export const validSpotCoord = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && Math.abs(n) <= FLOOR_RANGE;

/** One spot, or null when the key or either number is not allowed. */
export function cleanFloorSpot(spot: unknown, x: unknown, y: unknown): { spot: string; x: number; y: number } | null {
  return validSpotKey(spot) && validSpotCoord(x) && validSpotCoord(y) ? { spot, x, y } : null;
}

/** The whole map, or null when anything in it is not allowed (nothing is half kept). */
export function cleanFloorSpots(v: unknown): FloorSpots | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const entries = Object.entries(v as Record<string, unknown>);
  if (entries.length > FLOOR_SPOTS_MAX) return null;
  const out: FloorSpots = {};
  for (const [k, p] of entries) {
    const o = p as { x?: unknown; y?: unknown } | null;
    const c = o && typeof o === 'object' ? cleanFloorSpot(k, o.x, o.y) : null;
    if (!c) return null;
    out[k] = { x: c.x, y: c.y };
  }
  return out;
}
