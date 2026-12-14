import { updateOfficeSettings, officeSettings } from './officeSettings';
import { FLOOR_SPOTS_MAX, cleanFloorSpot, cleanFloorSpots, validSpotKey, type FloorSpots } from '../shared/floorSpots';

/** Saved per office (offices[id].settings.floorSpots). A damaged saved map reads as none. */
export function readFloorSpots(): FloorSpots {
  return cleanFloorSpots(officeSettings().floorSpots) ?? {};
}

/**
 * Move one cubicle. Shape only is checked here; dg-sonnet-geo's placeCubicle (layout.ts) decides
 * overlap in the renderer, and the phone route re-checks with it when it exists.
 */
export function setFloorSpot(spot: unknown, x: unknown, y: unknown): { ok: boolean; error?: string } {
  const c = cleanFloorSpot(spot, x, y);
  if (!c) return { ok: false, error: 'that is not a place on the floor' };
  const cur = readFloorSpots();
  if (!(c.spot in cur) && Object.keys(cur).length >= FLOOR_SPOTS_MAX) return { ok: false, error: 'too many moved cubicles' };
  return updateOfficeSettings({ floorSpots: { ...cur, [c.spot]: { x: c.x, y: c.y } } }) ? { ok: true } : { ok: false, error: 'no office is open' };
}

/** Back to the default spot. */
export function resetFloorSpot(spot: unknown): { ok: boolean; error?: string } {
  if (!validSpotKey(spot)) return { ok: false, error: 'that is not a place on the floor' };
  const { [spot]: _gone, ...rest } = readFloorSpots();
  return updateOfficeSettings({ floorSpots: rest }) ? { ok: true } : { ok: false, error: 'no office is open' };
}
