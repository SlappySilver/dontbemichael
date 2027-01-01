/** A window size no bigger than the smallest screen's free area: a small laptop
 *  at 150% has about 1280 x 672, and a taller minimum puts the message box
 *  below its edge. */
export interface Size { width: number; height: number }
export function fitWithin(want: Size, areas: readonly Size[]): Size {
  return { width: Math.min(want.width, ...areas.map((a) => a.width)), height: Math.min(want.height, ...areas.map((a) => a.height)) };
}
