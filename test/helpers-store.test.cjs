'use strict';

// Round dbm4 (floor): a manager's Agent/Task calls show as helpers on the floor
// until the call ends, the manager stops, or he is closed.
const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');

const { agentModel, validateHookEvent } = loadTs('src/shared/hookEvents.ts');
const { helperFromEvent, useHelpers, clearStoppedManagers } = loadTs('src/renderer/src/store/helpers.ts');
const { helperSpots, MAX_HELPER_SEATS, SLOTS: SLOTS_FOR_TEST } = loadTs('src/renderer/src/scene/studio/layout.ts');

const pre = (o) => ({ agentId: 'mccool', event: 'PreToolUse', tool: 'Agent', toolUseId: 't1', detail: 'scout: read the plan', model: 'haiku', ...o });
const reset = () => useHelpers.setState({ helpers: [] });

test('the event carries the model, and validation accepts it only as a string', () => {
  assert.equal(agentModel('Agent', { model: 'claude-haiku-4-5' }), 'haiku');
  assert.equal(agentModel('Task', { model: 'SONNET' }), 'sonnet');
  assert.equal(agentModel('Bash', { model: 'haiku' }), undefined);
  assert.equal(agentModel('Agent', { model: 7 }), undefined);
  assert.equal(agentModel('Agent', {}), undefined);
  assert.equal(validateHookEvent(pre()), true);
  assert.equal(validateHookEvent(pre({ model: 7 })), false);
});

test('a helper starts from an Agent call, with kind from the description prefix', () => {
  assert.deepEqual(helperFromEvent(pre()), { managerId: 'mccool', toolUseId: 't1', kind: 'scout', model: 'haiku', label: 'read the plan' });
  assert.equal(helperFromEvent(pre({ detail: 'Builder: fix it', model: 'sonnet' })).kind, 'builder');
  assert.equal(helperFromEvent(pre({ detail: 'look around', model: undefined })).kind, 'helper');
  assert.equal(helperFromEvent(pre({ tool: 'Bash' })), null);
  assert.equal(helperFromEvent(pre({ blocked: true })), null);
  assert.equal(helperFromEvent(pre({ toolUseId: undefined })), null);
  assert.equal(helperFromEvent(pre({ event: 'PostToolUse' })), null);
});

test('start, finish by the same tool id, and close', () => {
  reset();
  const s = useHelpers.getState();
  s.start(helperFromEvent(pre()));
  s.start(helperFromEvent(pre())); // a repeated event adds nothing
  s.start(helperFromEvent(pre({ toolUseId: 't2', detail: 'builder: make it', model: 'sonnet' })));
  s.start(helperFromEvent(pre({ agentId: 'other', toolUseId: 't3' })));
  assert.deepEqual(useHelpers.getState().helpers.map((h) => h.toolUseId), ['t1', 't2', 't3']);
  useHelpers.getState().finish('t1');
  assert.deepEqual(useHelpers.getState().helpers.map((h) => h.toolUseId), ['t2', 't3']);
  useHelpers.getState().finish('nope');
  useHelpers.getState().finish(undefined);
  assert.equal(useHelpers.getState().helpers.length, 2);
  useHelpers.getState().clear('mccool');
  assert.deepEqual(useHelpers.getState().helpers.map((h) => h.toolUseId), ['t3']);
  useHelpers.getState().finish(['t3']);
  assert.equal(useHelpers.getState().helpers.length, 0);
});

test('an async helper stays on the floor past its launch result, the batch and the manager Stop, until its HelperEnd', () => {
  reset();
  const s = useHelpers.getState();
  s.start(helperFromEvent(pre()));
  s.start(helperFromEvent(pre({ toolUseId: 'f1', detail: 'builder: fg', model: 'sonnet' })));
  useHelpers.getState().background('t1'); // PostToolUse "Async agent launched"
  useHelpers.getState().finish(['t1', 'f1']); // PostToolBatch: the foreground one ends, the async one works on
  assert.deepEqual(useHelpers.getState().helpers.map((h) => h.toolUseId), ['t1']);
  useHelpers.getState().clear('mccool', false); // the manager's Stop
  assert.deepEqual(useHelpers.getState().helpers.map((h) => h.toolUseId), ['t1']);
  useHelpers.getState().end('t1'); // its own SubagentStop
  assert.equal(useHelpers.getState().helpers.length, 0);
  // SendMessage resumes it: back on the floor, in the background
  const r = helperFromEvent({ agentId: 'mccool', event: 'HelperResume', tool: 'Agent', toolUseId: 't1', detail: 'scout: read the plan', model: 'haiku' });
  assert.equal(r.background, true); assert.equal(r.kind, 'scout');
  useHelpers.getState().start(r);
  useHelpers.getState().clear('mccool'); // closed: all go
  assert.equal(useHelpers.getState().helpers.length, 0);
  assert.equal(validateHookEvent({ event: 'PostToolUse', background: true }), true);
  assert.equal(validateHookEvent({ event: 'PostToolUse', background: 'yes' }), false);
});

test('helper spots: seats inside the manager\'s own cubicle, off every other cubicle and open card, for 0/1/6/9 helpers beside 1, 4 and 9 pods', () => {
  const { helperObstacles, helperBox, helperClear } = loadTs('src/renderer/src/scene/studio/layout.ts');
  const { STAGE_W, STAGE_H } = loadTs('src/renderer/src/scene/studio/iso.ts');
  const hit = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
  let seated = 0;
  for (const open of [true, false]) for (const n of [1, 4, 9]) {
    const pods = SLOTS_FOR_TEST.slice(0, n).map((slot, i) => ({ slot, members: i % 2 ? 4 : 1, open }));
    for (let self = 0; self < n; self++) {
      const walls = helperObstacles(pods, self); // every other pod's cubicle and every open card
      for (const count of [0, 1, 6, 9]) {
        const r = helperSpots(pods, self, count);
        const tag = `${n} pods (cards ${open ? 'open' : 'closed'}), pod ${self}, ${count} helpers`;
        assert.equal(r.at.length, r.shown, tag);
        assert.ok(r.shown <= Math.min(count, MAX_HELPER_SEATS), tag);
        assert.equal(r.shown, Math.min(count, MAX_HELPER_SEATS), tag); // a cubicle always has eight seats
        seated += r.shown;
        for (const [x, y] of r.at) {
          const b = helperBox(x, y);
          assert.ok(helperClear(x, y, walls), `${tag}: desk at ${x},${y} in another cubicle or under a card`);
          assert.ok(!walls.cards.some((w) => hit(b, w)), `${tag}: desk under a card`);
          assert.ok(b.l >= 0 && b.r <= STAGE_W && b.t >= 0 && b.b <= STAGE_H, `${tag}: desk off the stage`);
        }
        r.at.forEach((p, i) => r.at.slice(i + 1).forEach((q) => assert.ok(Math.abs(p[0] - q[0]) >= 64 || Math.abs(p[1] - q[1]) >= 38, `${tag}: two desks on one spot`)));
      }
    }
  }
  assert.ok(seated > 100, `desks do get seated (${seated})`); // a layout that seats nobody would pass the overlap checks
  // All managers at once: no two managers' desks share a spot, and every desk still clears the walls.
  const { helperLayouts } = loadTs('src/renderer/src/scene/studio/layout.ts');
  for (const n of [4, 9]) {
    const pods = SLOTS_FOR_TEST.slice(0, n).map((slot) => ({ slot, members: 1, open: true }));
    const lays = helperLayouts(pods, pods.map(() => 9));
    const all = lays.flatMap((l) => l.at);
    assert.equal(all.length, n * MAX_HELPER_SEATS);
    all.forEach((p, i) => all.slice(i + 1).forEach((q) => assert.ok(Math.abs(p[0] - q[0]) >= 64 || Math.abs(p[1] - q[1]) >= 38, `${n} pods: two desks on one spot`)));
    lays.forEach((l, self) => { const walls = helperObstacles(pods, self); l.at.forEach(([x, y]) => assert.ok(helperClear(x, y, walls), `${n} pods: a desk in another cubicle or under a card`)); });
  }
  assert.equal(helperSpots([{ slot: SLOTS_FOR_TEST[0], members: 1, open: false }], 0, 0).shown, 0);
});

test('the hive feeds the store: Agent start, its own end (done, failed or batch), the manager\'s Stop or his leaving', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const read = (f) => fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8');
  const hive = read('src/renderer/src/hooks/useHive.ts');
  assert.match(hive, /const helper = helperFromEvent\(e\);\s*if \(helper\) useHelpers\.getState\(\)\.start\(helper\);/);
  // PostToolUse, PostToolUseFailure and PostToolBatch all reach this branch.
  assert.match(hive, /e\.event === 'PostToolUse' \|\| e\.event === 'PostToolUseFailure' \|\| e\.event === 'PostToolBatch'[\s\S]{0,1600}if \(e\.event === 'PostToolUse' && e\.background && e\.toolUseId\) useHelpers\.getState\(\)\.background\(e\.toolUseId\);\s*else if \(toolEnded\) useHelpers\.getState\(\)\.finish\(e\.toolUseIds \?\? e\.toolUseId\);/);
  assert.match(hive, /if \(e\.event === 'Stop'\) useHelpers\.getState\(\)\.clear\(e\.agentId, false\);/);
  assert.match(hive, /e\.event === 'HelperEnd' && e\.toolUseId\) \{\s*useHelpers\.getState\(\)\.end\(e\.toolUseId\);/);
  assert.match(hive, /e\.event === 'HelperResume'\) \{\s*const helper = helperFromEvent\(e\);\s*if \(helper\) useHelpers\.getState\(\)\.start\(helper\);/);
  assert.match(read('src/renderer/src/store/store.ts'), /archiveAgent: \(id\) =>\s*set\(\(s\) => \{\s*useHelpers\.getState\(\)\.clear\(id\);/);
  // A batch of two helpers ends both.
  reset();
  useHelpers.getState().start(helperFromEvent(pre()));
  useHelpers.getState().start(helperFromEvent(pre({ toolUseId: 't2' })));
  useHelpers.getState().finish(['t1', 't2']);
  assert.equal(useHelpers.getState().helpers.length, 0);
});

test('a manager whose process ended without a Stop loses his helpers, others keep theirs', () => {
  reset();
  useHelpers.getState().start(helperFromEvent(pre()));
  useHelpers.getState().start(helperFromEvent(pre({ toolUseId: 't2', agentId: 'nick' })));
  clearStoppedManagers([{ agentId: 'mccool', isMichael: false }]);
  assert.deepEqual(useHelpers.getState().helpers.map((h) => h.managerId), ['nick']);
  const fs = require('node:fs');
  const src = fs.readFileSync(require('node:path').resolve(__dirname, '../src/renderer/src/hooks/useHive.ts'), 'utf8');
  assert.match(src, /clearStoppedManagers\(list\)/, 'the stopped-members list clears helpers');
  assert.match(src, /useHelpers\.getState\(\)\.clear\(id\)/, 'memberStopped clears helpers');
});
