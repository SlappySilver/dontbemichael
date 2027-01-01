'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');
const { atClock } = loadTs('src/main/atClock.ts');
const W = loadTs('src/shared/weeklySchedule.ts');

test('a timer that ends before the clock reaches the slot does not run the job twice', (t) => {
  // Value: protects=a daily job runs once (run 3, 2027-01-01); fails_when=the job runs on a timer that ended early, so its slot is still ahead and runs again
  const nine = new Date(2026, 8, 21, 9, 0).getTime();
  let clock = nine - 3_600_000;
  const real = Date.now; Date.now = () => clock;
  const waits = [];
  const realSet = global.setTimeout;
  global.setTimeout = (fn, ms) => { waits.push({ fn, ms }); return waits.length; };
  t.after(() => { Date.now = real; global.setTimeout = realSet; });
  const ran = [];
  const held = [];
  const arm = () => atClock(clock + W.weeklyDelayMs({ days: [1], minute: 540 }, clock, clock), () => { ran.push(clock); arm(); }, (x) => held.push(x));
  arm();
  assert.equal(waits[0].ms, 3_600_000);
  clock = nine - 300; waits[0].fn(); // the timer ended 300 ms early
  assert.deepEqual(ran, []);
  assert.equal(waits[1].ms, 300, 'waits for the rest');
  clock = nine + 2; waits[1].fn();
  assert.deepEqual(ran, [nine + 2]);
  assert.ok(waits[2].ms > 6 * 86_400_000, 'the next run is next week');
  assert.equal(held.length, 3, 'every timer can be cancelled');
});

test('the scheduler waits for its slots with it', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src/main/index.ts'), 'utf8');
  assert.match(main, /atClock\(now \+ delay, \(\) => \{ fire\(\); rearm\(true\); \}, \(t\) => \{ entry\.timeout = t; \}\);/);
});
