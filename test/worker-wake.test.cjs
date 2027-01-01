const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

// hooks.ts imports Electron's Notification class; give it the tiny surface it needs.
const electron = require.resolve('electron');
require.cache[electron] = {
  id: electron, filename: electron, loaded: true,
  exports: { Notification: class { show() {} static isSupported() { return false; } } }
};
const { HookServer } = loadTs('src/main/hooks.ts');

const {
  WorkerWakeWatchdog,
  classifyHook,
  WORKER_WAKE_IDLE_MS,
  WORKER_WAKE_BOOT_GRACE_MS,
  WORKER_WAKE_COOLDOWN_MS
} = loadTs('src/main/workerWake.ts');

/** A permissive fact; tests override the fields they care about. */
function fact(overrides = {}) {
  return {
    agentId: 'alice',
    ptyId: 'pty-alice',
    lastOutputAt: 100_000,
    inboxIds: ['mail-1'],
    paused: false,
    halted: false,
    ...overrides
  };
}

test('nudges an idle worker with undrained inbox mail', () => {
  const w = new WorkerWakeWatchdog(-Infinity);
  w.noteSpawn('pty-alice', 0);
  const now = 200_000;
  const out = w.decide([fact({ lastOutputAt: now - WORKER_WAKE_IDLE_MS - 1 })], now);
  assert.deepEqual(out, ['alice']);
});

test('never nudges god, archived agents, or agents without a live pty', () => {
  const w = new WorkerWakeWatchdog(-Infinity);
  w.noteSpawn('p1', 0);
  const now = 200_000;
  const out = w.decide([
    fact({ agentId: 'god', isGod: true, ptyId: 'p1' }),
    fact({ agentId: 'gone', archived: true, ptyId: undefined }),
    fact({ agentId: 'no-pty', ptyId: undefined })
  ], now);
  assert.deepEqual(out, []);
});

test('never nudges when there is no inbox mail', () => {
  const w = new WorkerWakeWatchdog(-Infinity);
  w.noteSpawn('pty-alice', 0);
  const now = 200_000;
  const out = w.decide([fact({ inboxIds: [] })], now);
  assert.deepEqual(out, []);
});

test('never nudges a mid-turn worker (recent PTY output)', () => {
  const w = new WorkerWakeWatchdog(-Infinity);
  w.noteSpawn('pty-alice', 0);
  const now = 200_000;
  const out = w.decide([fact({ lastOutputAt: now - 1 })], now);
  assert.deepEqual(out, []);
});

test('never nudges a worker that never produced output (still booting)', () => {
  const w = new WorkerWakeWatchdog(-Infinity);
  w.noteSpawn('pty-alice', 0);
  const now = 200_000;
  const out = w.decide([fact({ lastOutputAt: 0 })], now);
  assert.deepEqual(out, []);
});

test('respects the boot grace window', () => {
  const w = new WorkerWakeWatchdog(-Infinity);
  w.noteSpawn('pty-alice', 10_000);
  const now = 10_000 + WORKER_WAKE_BOOT_GRACE_MS - 1;
  assert.deepEqual(w.decide([fact({ lastOutputAt: 0 })], now), []);
  // past the grace (and idle long enough) → eligible
  const late = 10_000 + WORKER_WAKE_BOOT_GRACE_MS + WORKER_WAKE_IDLE_MS + 1;
  assert.deepEqual(w.decide([fact({ lastOutputAt: late - WORKER_WAKE_IDLE_MS - 1 })], late), ['alice']);
});

test('never nudges a paused or halted agent', () => {
  const w = new WorkerWakeWatchdog(-Infinity);
  w.noteSpawn('p1', 0);
  const now = 200_000;
  const out = w.decide([
    fact({ agentId: 'a2', ptyId: 'p1', paused: true }),
    fact({ agentId: 'a3', ptyId: 'p1', halted: true })
  ], now);
  assert.deepEqual(out, []);
});

test('an open permission prompt blocks nudges until the agent moves on, even an hour later', () => {
  // Value: protects=the nudge's Enter never answers a permission prompt; fails_when=the hold expires on a short timer; why_new=owner 2026-10-15, Pete's prompts were approved by the nudge after 5 minutes; seam=none
  const w = new WorkerWakeWatchdog(-Infinity);
  w.noteSpawn('pty-alice', 0);
  const now = 200_000;
  w.noteHook('alice', 'Notification', 'Claude needs your permission to use Bash.', now - 1_000);
  assert.deepEqual(w.decide([fact()], now), []);
  // An hour later, still open: still never typed into.
  const later = now + 60 * 60_000;
  assert.deepEqual(w.decide([fact({ lastOutputAt: later - WORKER_WAKE_IDLE_MS - 1 })], later), []);
  // An idle notice while it is open does not release it.
  w.noteHook('alice', 'Notification', 'Claude is waiting for your input', later + 1);
  assert.deepEqual(w.decide([fact({ lastOutputAt: later - WORKER_WAKE_IDLE_MS - 1 })], later + 2), []);
  // The tool ran (the prompt was answered): nudges resume.
  w.noteHook('alice', 'PostToolUse', undefined, later + 3);
  const after = later + 70_000;
  assert.deepEqual(w.decide([fact({ lastOutputAt: after - WORKER_WAKE_IDLE_MS - 1 })], after), ['alice']);
});

test('a new session releases a prompt hold', () => {
  const w = new WorkerWakeWatchdog(-Infinity);
  w.noteSpawn('pty-alice', 0);
  w.noteHook('alice', 'Notification', 'Claude needs your permission', 100_000);
  w.noteHook('alice', 'SessionStart', undefined, 150_000);
  assert.deepEqual(w.decide([fact()], 200_000), ['alice']);
});

test("a subagent's tool calls do not release a prompt hold, the main session's do", () => {
  // Value: protects=a prompt still on screen is never typed into; fails_when=a Task subagent's PostToolUse ends the hold; why_new=ship review 2026-10-16; seam=none
  const w = new WorkerWakeWatchdog(-Infinity);
  w.noteSpawn('pty-alice', 0);
  w.noteHook('alice', 'Notification', 'Needs your permission to use Bash.', 100_000);
  w.noteHook('alice', 'PreToolUse', undefined, 110_000, true);
  w.noteHook('alice', 'PostToolUse', undefined, 120_000, true);
  assert.deepEqual(w.decide([fact()], 200_000), []);
  w.noteHook('alice', 'PostToolUse', undefined, 130_000);
  assert.deepEqual(w.decide([fact()], 200_000), ['alice']);
});

test("the hook server tells the watchdog which frames are a subagent's", () => {
  // Value: protects=the watchdog learns a frame is a subagent's in the running app; fails_when=hooks.ts or index.ts drops the flag; why_new=ship review 2026-10-16; seam=none
  const seen = [];
  const hive = { recordSession() {}, isGod() { return false; }, root() { return null; } };
  const server = new HookServer(hive, () => null, () => ({ notifications: false }), undefined, undefined, undefined,
    (agentId, event, message, toolName, subagent) => seen.push(subagent));
  server.handle({ agent_id: 'alice', subagent_id: 'task-1', hook_event_name: 'PostToolUse', tool_name: 'Read' });
  server.handle({ agent_id: 'alice', hook_event_name: 'PostToolUse', tool_name: 'Read' });
  assert.deepEqual(seen, [true, false]);
  const main = fs.readFileSync(path.join(__dirname, '..', 'src/main/index.ts'), 'utf8');
  assert.match(main, /\(agentId, event, message, toolName, subagent\) => \{[\s\S]{0,600}workerWake\.noteHook\(agentId, event, message, Date\.now\(\), subagent\);/);
});

test('an idle-waiting notification does NOT count as a HITL hold', () => {
  const w = new WorkerWakeWatchdog(-Infinity);
  w.noteSpawn('pty-alice', 0);
  const now = 200_000;
  w.noteHook('alice', 'Notification', 'waiting for your input', now - 1_000);
  assert.deepEqual(w.decide([fact()], now), ['alice']);
});

test('the same inbox mail is not re-announced after the cooldown', () => {
  const w = new WorkerWakeWatchdog(-Infinity);
  w.noteSpawn('pty-alice', 0);
  const now = 200_000;
  assert.deepEqual(w.decide([fact()], now), ['alice']);
  assert.deepEqual(w.decide([fact()], now + WORKER_WAKE_COOLDOWN_MS - 1), []);
  assert.deepEqual(w.decide([fact({ lastOutputAt: now + WORKER_WAKE_COOLDOWN_MS + 1 - WORKER_WAKE_IDLE_MS - 1 })], now + WORKER_WAKE_COOLDOWN_MS + 1), []);
});

test('new mail is announced after the cooldown even while older mail remains', () => {
  const w = new WorkerWakeWatchdog(-Infinity);
  w.noteSpawn('pty-alice', 0);
  const now = 200_000;
  assert.deepEqual(w.decide([fact()], now), ['alice']);

  const duringCooldown = now + WORKER_WAKE_COOLDOWN_MS - 1;
  assert.deepEqual(w.decide([fact({
    inboxIds: ['mail-1', 'mail-2'],
    lastOutputAt: duringCooldown - WORKER_WAKE_IDLE_MS - 1
  })], duringCooldown), []);

  const afterCooldown = now + WORKER_WAKE_COOLDOWN_MS + 1;
  assert.deepEqual(w.decide([fact({
    inboxIds: ['mail-1', 'mail-2'],
    lastOutputAt: afterCooldown - WORKER_WAKE_IDLE_MS - 1
  })], afterCooldown), ['alice']);
});

test('filing one of several announced messages does not re-announce the remainder', () => {
  const w = new WorkerWakeWatchdog(-Infinity);
  w.noteSpawn('pty-alice', 0);
  const now = 200_000;
  assert.deepEqual(w.decide([fact({ inboxIds: ['mail-1', 'mail-2'] })], now), ['alice']);

  const later = now + WORKER_WAKE_COOLDOWN_MS + 1;
  assert.deepEqual(w.decide([fact({
    inboxIds: ['mail-2'],
    lastOutputAt: later - WORKER_WAKE_IDLE_MS - 1
  })], later), []);
});

test('draining the inbox resets announcement memory', () => {
  const w = new WorkerWakeWatchdog(-Infinity);
  w.noteSpawn('pty-alice', 0);
  const now = 200_000;
  assert.deepEqual(w.decide([fact()], now), ['alice']);
  assert.deepEqual(w.decide([fact({ inboxIds: [] })], now + 1), []);

  const later = now + WORKER_WAKE_COOLDOWN_MS + 1;
  assert.deepEqual(w.decide([fact({
    lastOutputAt: later - WORKER_WAKE_IDLE_MS - 1
  })], later), ['alice']);
});

test('forget clears cooldown + boot grace + HITL state', () => {
  const w = new WorkerWakeWatchdog(-Infinity);
  w.noteSpawn('pty-alice', Date.now());
  w.noteHook('alice', 'Notification', 'permission', Date.now());
  w.decide([fact()], Date.now());
  w.forget('alice', 'pty-alice');
  const now = 200_000;
  assert.deepEqual(w.decide([fact({ lastOutputAt: now - WORKER_WAKE_IDLE_MS - 1 })], now), ['alice']);
});

test('classifyHook: permission/approve/confirm shapes are needsHuman', () => {
  assert.equal(classifyHook('Notification', 'Claude needs your permission to use Bash.'), 'needsHuman');
  assert.equal(classifyHook('Notification', 'Approve tool use?'), 'needsHuman');
  assert.equal(classifyHook('Notification', 'confirm the change?'), 'needsHuman');
});

test('classifyHook: idle-waiting shapes are idle, other events are null', () => {
  assert.equal(classifyHook('Notification', 'waiting for your input'), 'idle');
  assert.equal(classifyHook('Notification', 'Claude is idle — waiting for input'), 'idle');
  assert.equal(classifyHook('Notification', ''), 'idle');
  assert.equal(classifyHook('Stop', 'some message'), null);
  assert.equal(classifyHook('UserPromptSubmit', undefined), null);
});

test('says why a worker with waiting mail was not nudged', () => {
  const w = new WorkerWakeWatchdog(-Infinity);
  w.noteSpawn('pty-alice', 0);
  // Busy terminal: output 1s ago.
  w.decide([fact({ lastOutputAt: 199_000 })], 200_000);
  assert.deepEqual(w.waiting(0, 200_000), [{ agentId: 'alice', waitedMs: 0, reason: 'terminal busy' }]);
  // Under the minimum wait it is not reported yet.
  assert.deepEqual(w.waiting(60_000, 200_000), []);
  // Quiet now: nudged; the same mail again is held as already announced.
  assert.deepEqual(w.decide([fact()], 300_000), ['alice']);
  assert.equal(w.waiting(0, 300_000)[0].reason, 'nudged');
  w.decide([fact()], 400_000);
  assert.deepEqual(w.waiting(150_000, 400_000), [{ agentId: 'alice', waitedMs: 200_000, reason: 'already nudged for this mail' }]);
  // A drained inbox clears the report.
  w.decide([fact({ inboxIds: [] })], 500_000);
  assert.deepEqual(w.waiting(0, 500_000), []);
  // Michael is never nudged here, so his waiting mail is never reported.
  w.decide([fact({ agentId: 'god', ptyId: 'pty-god', isGod: true })], 600_000);
  assert.deepEqual(w.waiting(0, 900_000), []);
});

test('the wait report names each guard', () => {
  const cases = [
    [fact({ paused: true }), 'paused'],
    [fact({ halted: true }), 'halted'],
    [fact({ lastOutputAt: 0 }), 'no output yet']
  ];
  for (const [f, reason] of cases) {
    const w = new WorkerWakeWatchdog(-Infinity);
    w.decide([f], 200_000);
    assert.equal(w.waiting(0, 200_000)[0].reason, reason);
  }
  const w = new WorkerWakeWatchdog(-Infinity);
  w.noteHook('alice', 'Notification', 'Claude needs your permission to use Bash', 150_000);
  w.decide([fact()], 200_000);
  assert.equal(w.waiting(0, 200_000)[0].reason, 'at a prompt');
});

test('office open: the backup wake leaves a worker that has not started a turn to the window for 15 minutes (owner, 2026-12-08)', () => {
  // Value: protects=the window's stagger is not undone by this backup typing into every held member about 47 s after launch; fails_when=a held worker is nudged inside the opening, or one that already started a turn is held, or the hold outlives 15 minutes; why_new=office open now starts members a few at a time; seam=none
  const Q = loadTs('src/renderer/src/hooks/queueDelivery.ts');
  const { WORKER_WAKE_OPENING_MS } = loadTs('src/main/workerWake.ts');
  // The window holds nobody past START_WINDOW_MS + START_HOLD_MAX_MS from its
  // own start, which comes after this clock's: this hold outlasts that.
  assert.ok(WORKER_WAKE_OPENING_MS >= Q.START_WINDOW_MS + Q.START_HOLD_MAX_MS + 60_000, 'outlasts the longest hold the window can apply');
  const launch = 1_000_000;
  const w = new WorkerWakeWatchdog(launch);
  w.noteSpawn('pty-alice', launch);
  const at = launch + 90_000;
  assert.deepEqual(w.decide([fact({ lastOutputAt: at - WORKER_WAKE_IDLE_MS - 1 })], at), [], 'held while the office opens');
  assert.equal(w.waiting(0, at)[0].reason, 'office opening');
  w.noteHook('alice', 'UserPromptSubmit', undefined, at);
  assert.deepEqual(w.decide([fact({ lastOutputAt: at - WORKER_WAKE_IDLE_MS - 1, inboxIds: ['m2'] })], at + 1), ['alice'], 'started a turn: as before');
  const mid = new WorkerWakeWatchdog(launch);
  const twelve = launch + 12 * 60_000;
  assert.deepEqual(mid.decide([fact({ lastOutputAt: twelve - WORKER_WAKE_IDLE_MS - 1 })], twelve), [], 'still held where the window can still hold it');
  const late = new WorkerWakeWatchdog(launch);
  const after = launch + WORKER_WAKE_OPENING_MS;
  assert.deepEqual(late.decide([fact({ lastOutputAt: after - WORKER_WAKE_IDLE_MS - 1 })], after), ['alice'], 'after the opening: as before');
});
