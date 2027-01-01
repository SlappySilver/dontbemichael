/**
 * Run something when the computer's clock reaches `at`, never before. A long
 * timer can end a moment early, because it does not follow the clock when that
 * is corrected: a job set for 09:00 then ran at 08:59:59, found 09:00 still
 * ahead and ran again. `hold` gets each timer, so the caller can cancel it.
 */
export function atClock(at: number, run: () => void, hold: (t: NodeJS.Timeout) => void): void {
  hold(setTimeout(() => {
    if (Date.now() < at) atClock(at, run, hold);
    else run();
  }, Math.max(0, at - Date.now())));
}
