'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');

const { ControlRegistry } = loadTs('src/main/control.ts');

test('pause denies every tool until resumed; halt is separate', () => {
  const control = new ControlRegistry();
  assert.equal(control.toolDecision('dev1').deny, false);
  control.pause('dev1', true);
  assert.equal(control.toolDecision('dev1').deny, true);
  assert.equal(control.shouldHalt('dev1'), false);
  control.halt('dev1');
  control.resume('dev1');
  assert.deepEqual(control.snapshot('dev1'), { paused: false, halted: false, pendingSteers: 0 });
});

test('steer queue is capped so a stalled agent cannot accumulate unbounded notes', () => {
  const control = new ControlRegistry();
  for (let i = 1; i <= 25; i++) control.steer('dev9', `note ${i}`);

  // Only the cap is retained, never all 25.
  assert.equal(control.snapshot('dev9').pendingSteers, 20);

  // FIFO + drop-oldest: the oldest notes are shed, so the survivors start at
  // note 6 and the newest (note 25) is the last one delivered.
  assert.equal(control.takeSteer('dev9'), 'note 6');
  let last = '';
  for (let i = 0; i < 19; i++) last = control.takeSteer('dev9'); // notes 7..25
  assert.equal(last, 'note 25');
  assert.equal(control.takeSteer('dev9'), undefined, 'queue fully drained');
});

test('whitespace-only steers are ignored and never fill the queue', () => {
  const control = new ControlRegistry();
  control.steer('dev9', '   ');
  control.steer('dev9', '');
  control.steer('dev9', 'real guidance');
  assert.equal(control.snapshot('dev9').pendingSteers, 1);
  assert.equal(control.takeSteer('dev9'), 'real guidance');
});

test('removeSteer drops only the matching note', () => {
  // Value: protects=closing time can withdraw its own note without losing the owner's; fails_when=removeSteer clears other notes or misses a trimmed match; why_new=ship run 3 Step 11 adversarial F1; seam=none
  const control = new ControlRegistry();
  control.steer('a', 'keep me');
  control.steer('a', '  drop me  ');
  control.steer('a', 'drop me');
  control.removeSteer('a', 'drop me');
  control.removeSteer('nobody', 'drop me');
  assert.equal(control.takeSteer('a'), 'keep me');
  assert.equal(control.takeSteer('a'), undefined);
});
