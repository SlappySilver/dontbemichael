/**
 * Opening the app starts nobody, Michael included (owner, 2026-12-10). He
 * starts when the owner messages him or clicks Start. This is the one decision
 * for that: is he up, so a message just waits its turn in his queue, or does
 * it have to wake him first. A start already under way counts as up, so two
 * quick messages start him once.
 */
export function michaelNeedsWaking(s: { godStatus: string; michaelStopped: boolean }): boolean {
  if (s.godStatus === 'booting') return false;
  return s.godStatus !== 'ready' || s.michaelStopped;
}
