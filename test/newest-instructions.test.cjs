'use strict';

// Newest instructions: a conversation is continued only when it began with the instructions about to be given;
// Michael's start context names stopped members; the solo rules say nobody only when truly nobody.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { HiveManager, SOLO_RULES } = loadTs('src/main/hive.ts');
const promptOf = require('./prompt-of.cjs');

async function office(t, members = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'newest-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const hive = new HiveManager(() => home);
  const god = { id: 'god', name: 'Michael', provider: 'claude', cwd: home, isGod: true };
  await hive.ensureAgent(god);
  for (const [id, m] of Object.entries(members)) {
    await hive.ensureAgent({ id, name: id[0].toUpperCase() + id.slice(1), provider: 'claude', cwd: home, role: m.role ?? 'Helper' });
    if (m.stopped) hive.setArchived(id, true);
    if (m.closed) hive.setClosedByOwner(id, true);
  }
  return { hive, home, god };
}
const start = (hive, opts = {}) => hive.mayContinue('god', opts.hadSession ?? true, opts.respect ?? false);

test('never recorded (the owner\'s case) starts a new conversation and says why once', async (t) => {
  const { hive } = await office(t);
  hive.recordSession('god', 's1');
  assert.equal(start(hive), false);
  assert.match(hive.takeNewConversationNote('god'), /new conversation: your instructions changed.*memory\.md.*board\.md.*tasks\.json.*inbox\/\.done\//s);
  assert.equal(hive.takeNewConversationNote('god'), null);
});

test('the same text twice continues; one changed word does not; a failed start never marks it up to date', async (t) => {
  const { hive, god } = await office(t);
  hive.recordSession('god', 's1');
  assert.equal(start(hive), false);          // new conversation begun ...
  hive.recordSession('god', 's2');           // ... its first hook records the hash
  assert.equal(start(hive), true, 'same text continues');
  assert.equal(hive.takeNewConversationNote('god'), null, 'no note when continued');
  await hive.ensureAgent({ ...god, name: 'Mikael' });
  assert.equal(start(hive), false, 'one changed word = new conversation');
  // that start failed: no hook ever came, or only the old conversation's own id comes again
  hive.recordSession('god', 's2');
  assert.equal(start(hive), false, 'still new after a failed start');
  hive.recordSession('god', 's3');
  assert.equal(start(hive), true, 'recorded only by the new conversation first hook');
  await hive.ensureAgent(god);
  assert.equal(start(hive), false, 'changing back is a change too');
});

test('a typed session id and requireResume are respected, and keep no hash for the conversation they continue', async (t) => {
  const { hive } = await office(t);
  hive.recordSession('god', 's1');
  assert.equal(start(hive, { respect: true }), true);
  hive.recordSession('god', 's9');
  assert.equal(start(hive), false, 'the next ordinary start is new');
  hive.takeNewConversationNote('god');
  assert.equal(start(hive, { hadSession: false }), false, 'no earlier conversation: new, with no note');
  assert.equal(hive.takeNewConversationNote("god"), null);
});

test('the text is the same at two starts, with a changed roster, stopped members and later in time', async (t) => {
  const o = await office(t);
  const first = o.hive.injectedPromptFor('god');
  const real = Date.now;
  Date.now = () => real() + 3 * 86400000;
  t.after(() => { Date.now = real; });
  for (let i = 0; i < 15; i++) {
    await o.hive.ensureAgent({ id: `m${i}`, name: `Member ${i}`, provider: 'claude', cwd: o.home, role: 'Helper' });
    o.hive.setArchived(`m${i}`, true);
  }
  await o.hive.ensureAgent(o.god);
  assert.equal(o.hive.injectedPromptFor('god'), first);
  assert.doesNotMatch(first, /No team member works here yet|Member 3/);
});

test('start context: 15 stopped, one running, nobody, one closed by the owner', async (t) => {
  const none = await office(t);
  assert.equal(none.hive.hasWorkerMember(), false);
  assert.equal(none.hive.stoppedMembersLine(), null);
  assert.match(SOLO_RULES, /^The team has nobody you can start.*hire whom the work needs/);

  const m = {};
  for (let i = 0; i < 15; i++) m[`m${i}`] = { stopped: true, role: `Role${i}` };
  const stopped = await office(t, m);
  assert.equal(stopped.hive.hasWorkerMember(), true, 'stopped members mean the solo rules are not said');
  const line = stopped.hive.stoppedMembersLine();
  for (let i = 0; i < 15; i++) assert.ok(line.includes(`M${i} (m${i}, Role${i})`), `names m${i}`);
  assert.match(line, /Start the ones a job needs with a start request, before you hire anyone new\./);
  assert.doesNotMatch(line, /closed/);

  const one = await office(t, { pam: {}, ann: { stopped: true } });
  assert.match(one.hive.stoppedMembersLine(), /^Stopped team members, not running: Ann \(ann, Helper\)\./);

  const closed = await office(t, { jim: { stopped: true, closed: true } });
  assert.equal(closed.hive.hasWorkerMember(), false, 'only an owner-closed member: nobody Michael can start');
  assert.match(closed.hive.stoppedMembersLine(), /^The owner closed Jim \(jim, Helper\) himself: leave them closed\.$/);
});

test('his instructions tell him to hire, start, and ask the owner only for money, access or a sign-in', async (t) => {
  const { hive, home, god } = await office(t);
  const p = promptOf(await hive.ensureAgent(god));
  assert.match(p, /"action":"hire"/);
  assert.match(p, /start a stopped member before you hire anyone new/i);
  assert.match(p, /Where the job needs money, an access or a sign-in/);
  assert.doesNotMatch(p, /you cannot start one|do NOT start a new agent|dbm:hire|suggest the one hire/);
});

test('company knowledge and search by meaning change by themselves: the conversation goes on and is told', async (t) => {
  const { hive, home, god } = await office(t);
  const off = { businessFolder: home, knowledgeGraph: false };
  const on = { businessFolder: home, knowledgeGraph: true, kgCliPath: 'kg.cjs', meaningSearch: { bin: 'mp', palace: 'p', model: 'minilm' } };
  const now = { active: true, cliPath: 'kg.cjs', meaning: on.meaningSearch };
  await hive.ensureAgent(god, off);
  start(hive, { hadSession: false });
  hive.recordSession('god', 's1');
  for (let i = 0; i < 2; i++) { // his kept instructions lack it at every later start, so each start tells him
    const p = promptOf(await hive.ensureAgent(god, on));
    assert.match(p, /kg\.cjs/);
    assert.equal(start(hive), true, 'continued');
    assert.match(hive.knowledgeUpdate('god', now) ?? '', /kg\.cjs/, 'told in the start context');
    assert.equal(hive.knowledgeUpdate('god', now), null, 'once');
  }
});

test('an id with no conversation file (a start that lost its sign-in): the new one is noted and recorded', async (t) => {
  const { hive } = await office(t);
  hive.recordSession('god', 's1');
  assert.equal(start(hive), false);
  hive.recordSession('god', 's2');
  hive.takeNewConversationNote('god');       // given to the conversation that was lost
  assert.equal(start(hive), true);
  hive.beginConversation('god', true);       // index.ts: s2 has no file
  assert.match(hive.takeNewConversationNote('god'), /new conversation/);
  hive.recordSession('god', 's3');
  assert.equal(start(hive), true, 's3 goes on at the next start');
  const main = fs.readFileSync(path.resolve(__dirname, '../src/main/index.ts'), 'utf8');
  assert.match(main, /didResume = true;\s*\} else \{[^}]*hive\.beginConversation\(opts\.hive\.id, true\);/);
});

test('every card id Michael is given is one a hire finds, in every kind of office', async (t) => {
  const { loadBundledPacks } = loadTs('src/main/packs.ts');
  const { cardJobs, hireCardLines } = loadTs('src/shared/hireTemplates.ts');
  const { parseOfficeControl } = loadTs('src/shared/officeControl.ts');
  const loaded = loadBundledPacks({ packsDir: () => path.resolve(__dirname, '../resources/packs') });
  const packs = loaded.packs.map((p) => p.pack);
  const { hive, home, god } = await office(t);
  for (const { businessType } of packs) {
    const cards = hireCardLines(packs, loaded.core, businessType);
    assert.ok(cards.length > 3, businessType);
    const p = promptOf(await hive.ensureAgent(god, { businessFolder: home, business: { cards, noBusiness: businessType === 'makers' } }));
    const known = new Set(cardJobs(packs, loaded.core, businessType, {}).map((j) => j.sourceCard));
    for (const line of cards) {
      assert.ok(p.includes(line), line);
      const card = /\(([^()]+)\)$/.exec(line)[1];
      assert.ok(known.has(card), card);
      assert.equal(parseOfficeControl({ action: 'hire', role: 'x', card }).ok, true, card);
    }
  }
});

test('the hire and start examples in his instructions are requests the app accepts', async (t) => {
  const { parseOfficeControl } = loadTs('src/shared/officeControl.ts');
  const { hive, home, god } = await office(t);
  const p = promptOf(await hive.ensureAgent(god, { businessFolder: home }));
  const found = p.match(/\{"to":"control".*?\}\}/g).map((x) => JSON.parse(x));
  assert.deepEqual(found.map((m) => m.control.action), ['start', 'hire']);
  assert.deepEqual(Object.keys(found[1].control), ['action', 'member', 'role', 'job', 'card', 'reason']);
  for (const m of found) assert.equal(parseOfficeControl({ ...m.control, member: 'Dana', card: undefined }).ok, true);
  for (const business of [false, true]) {
    hive.setBusinessOffice(business);
    await hive.ensureAgent(god, { businessFolder: home });
    assert.match(fs.readFileSync(path.join(hive.root(), 'PROTOCOL.md'), 'utf8'), /"to": "control"[\s\S]*"role"/, `business ${business}`);
  }
});

test('through the hook: any member gets the note once, and a stopped member is never in the roster too', async (t) => {
  const electron = require.resolve('electron');
  require.cache[electron] = { id: electron, filename: electron, loaded: true, exports: { Notification: class { show() {} static isSupported() { return false; } } } };
  const { HookServer } = loadTs('src/main/hooks.ts');
  const { hive, home } = await office(t, { pam: {}, ann: { stopped: true } });
  hive.writeFleetSnapshot({ ts: Date.now(), agents: [{ id: 'god', name: 'Michael', isGod: true }, { id: 'pam', name: 'Pam', role: 'Desk' }, { id: 'ann', name: 'Ann', role: 'Books' }] });
  const server = new HookServer(hive, () => null, () => ({ notifications: false, businessFolder: home }));
  const ctx = async (agent_id, event, extra) => (await server.handle({ agent_id, hook_event_name: event, session_id: `${agent_id}-2`, ...extra }))?.hookSpecificOutput?.additionalContext ?? '';
  for (const id of ['god', 'pam']) {
    hive.mayContinue(id, true, false);
    assert.match(await ctx(id, 'SessionStart', { source: 'startup' }), /^This is a new conversation/, id);
    assert.doesNotMatch(await ctx(id, 'SessionStart', { source: 'compact' }), /This is a new conversation/, id);
  }
  const seen = await ctx('god', 'SessionStart', { source: 'resume' });
  assert.match(seen, /- Pam \(pam\)/);
  assert.doesNotMatch(seen, /- Ann \(ann\)/);
  assert.match(seen, /Stopped team members, not running: Ann/);
});

test('back to 0.7.0 and up again: a conversation the older version began is not taken for one with the newest instructions', async (t) => {
  const { hive } = await office(t);
  start(hive, { hadSession: false });
  hive.recordSession('god', 's1');
  hive.recordSession('god', 's2');           // a /clear keeps the instructions
  assert.equal(start(hive), true);
  hive.restoreSession('god', 's1');          // and so does undoing it
  assert.equal(start(hive), true);
  const file = path.join(hive.root(), 'registry.json');
  const reg = JSON.parse(fs.readFileSync(file, 'utf8'));
  reg.agents.god.sessionId = 'by-0.7.0';     // 0.7.0 keeps the fields it does not know and moves only the id
  fs.writeFileSync(file, JSON.stringify(reg));
  assert.equal(start(hive), false);
});
