'use strict';
// Office gates (src/main/officeGate.ts): one case per rule, plus "no helpers = nothing refused" and "Michael never refused".
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { OfficeGate } = loadTs('src/main/officeGate.ts');
const CWD = path.resolve('office-gate-test-member');
const BOARDS = path.join(CWD, 'boards');
const MEM = path.resolve('office-gate-test-hive', 'agents', 'mccool');
const OUTSIDE = path.resolve('office-gate-test-elsewhere', 'app.ts');

let n = 0;
function member(over = {}) {
  const logs = [];
  const gate = new OfficeGate((l) => logs.push(l));
  const ev = (event, toolName, toolInput = {}, extra = {}) => gate.decide({
    agentId: 'mccool', isGod: false, subagent: false, event, toolName, toolInput, toolUseId: `t${++n}`,
    cwd: CWD, boardsRoots: [BOARDS], memoryRoots: [MEM], ...over, ...extra
  });
  const launch = (model, extra = {}) => { const id = `t${++n}`; return { id, r: ev('PreToolUse', 'Agent', { model, description: `${model === 'haiku' ? 'scout' : 'builder'}: x`, prompt: 'work', ...extra }, { toolUseId: id }) }; };
  const finish = (id, ok = true) => ev(ok ? 'PostToolUse' : 'PostToolUseFailure', 'Agent', {}, { toolUseId: id });
  const scoutDone = () => { const s = launch('haiku'); assert.equal(s.r.deny, false); finish(s.id); };
  const builderDone = () => { scoutDone(); const b = launch('sonnet'); assert.equal(b.r.deny, false); finish(b.id); };
  return { gate, ev, launch, finish, scoutDone, builderDone, logs };
}
const write = (m, file, extra) => m.ev('PreToolUse', 'Write', { file_path: file }, extra);
const sentence = (r) => assert.ok(r.reason && /[.:]$/.test(r.reason) && !r.reason.includes('\n'), `plain one-sentence reason: ${r.reason}`);

test('no helpers started: nothing is refused', () => {
  const m = member();
  for (const [t, i] of [['Write', { file_path: OUTSIDE }], ['mcp__md-google__gmail_save_draft', {}], ['mcp__md-git__git_push', {}], ['Bash', { command: 'git push origin x' }]])
    assert.equal(m.ev('PreToolUse', t, i).deny, false, t);
});

test('Michael is never refused, even with a bad helper launch and a delivery', () => {
  const m = member({ isGod: true });
  assert.equal(m.launch('opus').r.deny, false);
  assert.equal(m.launch('sonnet').r.deny, false);
  assert.equal(write(m, OUTSIDE).deny, false);
  assert.equal(m.ev('PreToolUse', 'mcp__md-google__gmail_save_draft', {}, { subagent: true }).deny, false);
});

test('helper models: only haiku or sonnet; a missing model says which to use', () => {
  const m = member();
  const bad = m.launch('opus'); assert.equal(bad.r.deny, true); assert.match(bad.r.reason, /haiku.*sonnet/); sentence(bad.r);
  const none = m.ev('PreToolUse', 'Agent', { description: 'scout: x' }); assert.equal(none.deny, true); assert.match(none.reason, /haiku/);
  assert.equal(m.launch('haiku').r.deny, false);
});

test('a background launch is allowed (Claude Code launches helpers async by default)', () => {
  const m = member();
  assert.equal(m.launch('haiku', { run_in_background: true }).r.deny, false);
});

test('an async helper runs until its own end, not its launch result; the job outlives the manager Stop', () => {
  const m = member();
  const s = m.launch('haiku');
  m.ev('PostToolUse', 'Agent', {}, { toolUseId: s.id, background: true }); // "Async agent launched"
  m.ev('PostToolBatch', '', [{ tool_use_id: s.id }]);
  assert.match(m.launch('sonnet').r.reason, /scout is still working|scout .*report/i, 'builder waits while the scout still works');
  assert.equal(write(m, OUTSIDE).deny, true, 'no early delivery');
  m.ev('Stop', '');
  assert.equal(write(m, OUTSIDE).deny, true, 'Stop while a helper runs keeps the job');
  m.ev('HelperEnd', 'Agent', {}, { toolUseId: s.id });
  m.ev('UserPromptSubmit', ''); // the notification turn
  const b = m.launch('sonnet'); assert.equal(b.r.deny, false, 'builder starts after the scout really ended');
  m.ev('PostToolUse', 'Agent', {}, { toolUseId: b.id, background: true });
  assert.equal(write(m, OUTSIDE).deny, true, "delivery waits for the async builder");
  m.ev('HelperEnd', 'Agent', {}, { toolUseId: b.id });
  assert.equal(write(m, OUTSIDE).deny, false);
  m.ev('Stop', '');
  assert.equal(m.launch('sonnet').r.deny, true, 'Stop with nothing running ends the job');
});

test('a foreground helper ends at its PostToolUse; a resumed helper runs again', () => {
  const m = member();
  const s = m.launch('haiku'); m.finish(s.id);
  m.ev('HelperResume', 'Agent', {}, { toolUseId: s.id });
  assert.match(m.launch('sonnet').r.reason, /scout is still working/);
  m.ev('HelperEnd', 'Agent', {}, { toolUseId: s.id });
  assert.equal(m.launch('sonnet').r.deny, false);
});

test('no forks', () => {
  const r = member().launch('haiku', { subagent_type: 'fork' }).r;
  assert.equal(r.deny, true); assert.match(r.reason, /fork/); sentence(r);
});

test('no helper of a helper: an Agent call carrying subagent_id is refused', () => {
  const m = member(); m.scoutDone();
  const r = m.ev('PreToolUse', 'Agent', { model: 'haiku' }, { subagent: true });
  assert.equal(r.deny, true); assert.match(r.reason, /cannot start helpers/); sentence(r);
});

test('a builder needs a reported scout first', () => {
  const m = member();
  const r = m.launch('sonnet').r;
  assert.equal(r.deny, true); assert.match(r.reason, /scout/); sentence(r);
  m.scoutDone();
  assert.equal(m.launch('sonnet').r.deny, false);
});

test('a failed scout is finished but does not unlock builders', () => {
  const m = member();
  const s = m.launch('haiku'); m.finish(s.id, false);
  assert.equal(m.launch('sonnet').r.deny, true);
});

test('no builder while a scout is still running', () => {
  const m = member(); m.scoutDone();
  const running = m.launch('haiku'); assert.equal(running.r.deny, false);
  const r = m.launch('sonnet').r;
  assert.equal(r.deny, true); assert.match(r.reason, /scout is still working/); sentence(r);
  m.finish(running.id);
  assert.equal(m.launch('sonnet').r.deny, false);
});

test('delivery waits for a reported builder (writes, mail, whatsapp, push)', () => {
  const m = member(); m.scoutDone();
  for (const [t, i] of [['Write', { file_path: OUTSIDE }], ['mcp__md-google__calendar_create_event', {}], ['mcp__md-git__git_push', {}], ['Bash', { command: 'git push' }]]) {
    const r = m.ev('PreToolUse', t, i); assert.equal(r.deny, true, t); sentence(r);
  }
  m.builderDone();
  assert.equal(write(m, OUTSIDE).deny, false);
  assert.equal(m.ev('PreToolUse', 'mcp__md-google__gmail_save_draft', {}).deny, false);
});

test('no delivery while a builder is running', () => {
  const m = member(); m.builderDone();
  const b = m.launch('sonnet'); assert.equal(b.r.deny, false);
  const r = write(m, OUTSIDE); assert.equal(r.deny, true); assert.match(r.reason, /builder is still working/);
  m.finish(b.id);
  assert.equal(write(m, OUTSIDE).deny, false);
});

test('the board and memory are always writable, before any builder', () => {
  const m = member(); m.scoutDone();
  assert.equal(write(m, path.join(BOARDS, 'job', 'plan.md')).deny, false);
  assert.equal(write(m, path.join(MEM, 'notes.md')).deny, false);
  assert.equal(write(m, path.join('boards', 'job', 'report.md')).deny, false, 'relative path resolves against his folder');
});

test('helpers write only on the board and files named in their brief', () => {
  const m2 = member(); m2.scoutDone();
  const named = m2.launch('sonnet', { prompt: `edit ${OUTSIDE} please` }); assert.equal(named.r.deny, false);
  const sub = { subagent: true };
  assert.equal(write(m2, path.join(BOARDS, 'job', 'builder-1.md'), sub).deny, false);
  assert.equal(write(m2, OUTSIDE, sub).deny, false, 'a file named in the brief');
  const other = write(m2, path.resolve('office-gate-test-elsewhere', 'other.ts'), sub);
  assert.equal(other.deny, true); assert.match(other.reason, /board/); sentence(other);
});

test('helpers never send, pay or delete', () => {
  const m = member(); m.builderDone();
  const sub = { subagent: true };
  for (const [t, i] of [['mcp__md-google__gmail_save_draft', {}], ['mcp__md-git__git_push', {}], ['mcp__md-google__drive_create_file', {}], ['mcp__shop__delete_order', {}], ['Bash', { command: 'rm -rf x' }], ['Bash', { command: 'git push' }]]) {
    const r = m.ev('PreToolUse', t, i, sub); assert.equal(r.deny, true, t); sentence(r);
  }
  assert.equal(m.ev('PreToolUse', 'Read', { file_path: OUTSIDE }, sub).deny, false, 'reading is free');
});

test('a job ends at the manager Stop: the next turn starts clean', () => {
  const m = member(); m.scoutDone();
  assert.equal(write(m, OUTSIDE).deny, true);
  m.ev('Stop', '');
  assert.equal(write(m, OUTSIDE).deny, false);
  assert.equal(m.launch('sonnet').r.deny, true, 'scout count is back to zero');
});

test('a helper Stop does not end the manager job', () => {
  const m = member(); m.scoutDone();
  m.ev('Stop', '', {}, { subagent: true });
  assert.equal(write(m, OUTSIDE).deny, true);
});

test('a broken gate fails open with a log line; a refused order never does', () => {
  const m = member();
  const r = m.gate.decide({ agentId: 'mccool', isGod: false, subagent: false, event: 'PreToolUse', toolName: 'Write', toolInput: { get file_path() { throw new Error('boom'); } }, cwd: CWD, boardsRoots: [BOARDS], memoryRoots: [] });
  assert.equal(r.deny, false); assert.equal(m.logs.length, 1);
  assert.equal(m.launch('opus').r.deny, true, 'bad order still refused');
});

test('wired into HookServer.handle: the refusal is the deny shape; Michael passes', () => {
  const electron = require.resolve('electron');
  require.cache[electron] = { id: electron, filename: electron, loaded: true, exports: { Notification: class { static isSupported() { return false; } } } };
  const { HookServer } = loadTs('src/main/hooks.ts');
  const reg = { godId: 'god', agents: { god: { isGod: true, cwd: CWD }, mccool: { cwd: CWD } } };
  const hive = { registry: () => reg, root: () => path.resolve('office-gate-test-hive'), appendLog() {}, recordSession() {}, sockPath: () => 'x', hookTokenOwner: () => 'mccool' };
  const server = new HookServer(hive, () => null, () => ({ notifications: false }));
  const call = (agent, tool, input, extra = {}) => server.handle({ agent_id: agent, hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input, tool_use_id: `w${++n}`, cwd: CWD, ...extra });
  assert.equal(call('mccool', 'Agent', { model: 'haiku', description: 'scout: a' }).hookSpecificOutput, undefined);
  const r = call('mccool', 'Agent', { model: 'opus', description: 'builder: a' });
  assert.equal(r.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(r.hookSpecificOutput.permissionDecisionReason, /haiku/);
  assert.equal(call('god', 'Agent', { model: 'opus' }).hookSpecificOutput, undefined);
  assert.equal(call('mccool', 'Agent', { model: 'x' }, { subagent_id: 'h1' }).hookSpecificOutput.permissionDecision, 'deny');
});

test('wired: both payload shapes (async launch then SubagentStop; foreground result) drive the gate and the floor event', () => {
  const electron = require.resolve('electron');
  require.cache[electron] = { id: electron, filename: electron, loaded: true, exports: { Notification: class { static isSupported() { return false; } } } };
  const { HookServer } = loadTs('src/main/hooks.ts');
  const reg = { godId: 'god', agents: { god: { isGod: true, cwd: CWD }, mccool: { cwd: CWD } } };
  const hive = { registry: () => reg, root: () => path.resolve('office-gate-test-hive'), appendLog() {}, recordSession() {}, sockPath: () => 'x', hookTokenOwner: () => 'mccool' };
  const sent = [];
  const server = new HookServer(hive, () => ({ send: (_c, e) => sent.push(e) }), () => ({ notifications: false }));
  const h = (o) => server.handle({ agent_id: 'mccool', cwd: CWD, ...o });
  const pre = (id, model) => h({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { model, description: `${model === 'haiku' ? 'scout' : 'builder'}: x`, prompt: 'p' } });
  const denied = (r) => r.hookSpecificOutput?.permissionDecision === 'deny';
  // async: the launch result arrives at once
  assert.equal(denied(pre('a1', 'haiku')), false);
  h({ hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'a1', helper_agent_id: 'sub1', helper_async: true });
  h({ hook_event_name: 'PostToolBatch', tool_calls: [{ tool_use_id: 'a1' }] });
  h({ hook_event_name: 'Stop' });
  assert.equal(denied(pre('a2', 'sonnet')), true, 'builder refused while the async scout works');
  assert.equal(sent.find((e) => e.event === 'PostToolUse' && e.toolUseId === 'a1')?.background, true, 'floor told the helper still works');
  h({ hook_event_name: 'SubagentStop', subagent_id: 'sub1' });
  assert.deepEqual(sent.filter((e) => e.event === 'HelperEnd').map((e) => [e.agentId, e.toolUseId]), [['mccool', 'a1']]);
  assert.equal(denied(pre('a3', 'sonnet')), false, 'builder allowed after the scout SubagentStop');
  // foreground: a real result ends it at PostToolUse
  h({ hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'a3', helper_agent_id: 'sub3', helper_async: false });
  assert.equal(sent.find((e) => e.event === 'PostToolUse' && e.toolUseId === 'a3')?.background, undefined);
  assert.equal(denied(h({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_use_id: 'w', tool_input: { file_path: OUTSIDE } })), false, 'delivery after the foreground builder');
  // resume: SendMessage to the finished builder runs it again until its SubagentStop
  h({ hook_event_name: 'PreToolUse', tool_name: 'SendMessage', tool_use_id: 's1', tool_input: { to: 'sub3', message: 'fix x' } });
  const resumed = sent.find((e) => e.event === 'HelperResume');
  assert.equal(resumed?.toolUseId, 'a3'); assert.equal(resumed?.model, 'sonnet'); assert.match(resumed?.detail ?? '', /^builder:/);
  assert.equal(denied(h({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_use_id: 'w2', tool_input: { file_path: OUTSIDE } })), true, 'delivery waits for the resumed builder');
  h({ hook_event_name: 'SubagentStop', subagent_id: 'sub3' });
  assert.equal(denied(h({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_use_id: 'w3', tool_input: { file_path: OUTSIDE } })), false);
});
test('the description names the helper: "scout:" for haiku, "builder:" for sonnet', () => {
  const m = member();
  const r = m.ev('PreToolUse', 'Agent', { model: 'haiku', description: 'builder: x' });
  assert.equal(r.deny, true); assert.match(r.reason, /"scout:"/); sentence(r);
  assert.equal(m.ev('PreToolUse', 'Agent', { model: 'haiku', description: 'Scout: look' }).deny, false);
});

test('a refused launch is no helper: the member still works ungated', () => {
  const m = member();
  assert.equal(m.launch('opus').r.deny, true);
  assert.equal(m.launch('sonnet').r.deny, true);
  assert.equal(write(m, OUTSIDE).deny, false);
});

test('a launch that never ran (refused later in the batch) stops counting as running at PostToolBatch', () => {
  const m = member(); m.scoutDone();
  const ghost = m.launch('haiku'); assert.equal(ghost.r.deny, false);
  assert.equal(m.launch('sonnet').r.deny, true);
  m.ev('PostToolBatch', '', [{ tool_use_id: ghost.id }]);
  assert.equal(m.launch('sonnet').r.deny, false);
});

test('a new prompt starts clean; a compaction keeps the job', () => {
  const m = member(); m.scoutDone();
  m.ev('SessionStart', '', {}, { source: 'compact' });
  assert.equal(write(m, OUTSIDE).deny, true, 'compaction keeps the order');
  m.ev('UserPromptSubmit', '');
  assert.equal(write(m, OUTSIDE).deny, false);
});

test('the manager delivering by shell waits for a builder; shell notes on the board pass', () => {
  const m = member(); m.scoutDone();
  for (const c of [`echo hi > ${OUTSIDE}`, `cp a.ts ${OUTSIDE}`, `mv a b`, `Set-Content -Path ${OUTSIDE} -Value x`, 'git push origin main'])
    assert.equal(m.ev('PreToolUse', 'Bash', { command: c }).deny, true, c);
  for (const c of ['npm test 2>&1', 'ls > /dev/null', 'git status', `echo x >> ${path.join(BOARDS, 'job', 'plan.md')}`, 'echo x > boards/job/plan.md'])
    assert.equal(m.ev('PreToolUse', 'Bash', { command: c }).deny, false, c);
  m.builderDone();
  assert.equal(m.ev('PreToolUse', 'PowerShell', { command: `Set-Content -Path ${OUTSIDE} -Value x` }).deny, false);
});

test('helpers: a file named relative to the folder counts as named; his agent-folder board is a board', () => {
  const agentBoards = path.join(MEM, 'boards');
  const m = member({ boardsRoots: [BOARDS, agentBoards] }); m.scoutDone();
  assert.equal(m.launch('sonnet', { prompt: 'edit src/a.ts' }).r.deny, false);
  const sub = { subagent: true };
  assert.equal(write(m, path.join(CWD, 'src', 'a.ts'), sub).deny, false);
  assert.equal(write(m, path.join(agentBoards, 'job', 'builder-1.md'), sub).deny, false);
  assert.equal(write(m, path.join(CWD, 'src', 'b.ts'), sub).deny, true);
});
