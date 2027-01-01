'use strict';

/**
 * "What should change?" in main (docs/designs/work-style-change-request.md,
 * T1): the owner's change requests go to one hidden call that returns the new
 * job, or one question. No rules fallback, binding lines kept by code,
 * one-time work split out, and a stop for a run nobody will read.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const ptyPath = require.resolve('node-pty');
require.cache[ptyPath] = { id: ptyPath, filename: ptyPath, loaded: true, exports: { spawn() { throw new Error('no real pty in tests'); } } };
const HM = loadTs('src/main/hiddenModel.ts');
const W = loadTs('src/main/workStyleConvert.ts');
const T = loadTs('src/shared/workStyleText.ts');
const { splitBindings } = loadTs('src/shared/hireTemplates.ts');
const run = HM.runHiddenModel;
test.after(() => { HM.runHiddenModel = run; });

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const ctx = { name: 'Pam', title: 'Customer Support', business: { name: 'Sunrise Bakery' }, manager: 'Michael' };
const deps = { engine: 'claude', command: 'claude', cwd: os.tmpdir() };
const opening = T.instructionsOpening(ctx.business);
const okReply = (o = {}) => JSON.stringify({
  kind: 'ok',
  instructions: `${opening}\n\n### The job\nAnswer customers.\n\n### Needs the owner's approval\nAny refund over $200, because money leaves.`,
  plain: 'The job: Answers customers.\n\nAsks the owner first: any refund over $200.',
  handles: null,
  summary: ['Pam will ask you before any refund over $200.'],
  oneTimeTask: null,
  ...o
});
function stub(reply) {
  const calls = [];
  HM.runHiddenModel = async (prompt, opts) => { calls.push({ prompt, opts }); return reply; };
  return calls;
}

const parseRevise = (...a) => { const r = T.readRevise(...a); return 'answer' in r ? r.answer : null; };

test('the request is read as short strings, needs a name and a change, and nothing else is a revise', () => {
  // Value: protects=the renderer's payload can't push long or odd values into the prompt; fails_when=an empty change or a missing name reaches the model; why_new=T1 reader; seam=pure reader
  const req = W.readReviseRequest({ to: 'revise', requestId: 'r1', ctx: { name: 'Pam', title: 'Support' }, current: { instructions: 'x', handles: 'y' }, changes: [' Also refunds ', '', 7], lead: 'yes' });
  assert.deepEqual(req.changes, ['Also refunds']);
  assert.equal(req.requestId, 'r1');
  assert.equal(req.lead, false, 'only a real true makes a lead');
  assert.equal(W.readReviseRequest({ to: 'revise', ctx: { name: 'Pam' }, changes: [] }), null);
  assert.equal(W.readReviseRequest({ to: 'revise', ctx: {}, changes: ['x'] }), null);
  assert.equal(W.readReviseRequest({ to: 'instructions', ctx: { name: 'Pam' }, changes: ['x'] }), null);
  assert.equal(W.readConvertRequest({ to: 'revise', text: 'x', ctx: { name: 'Pam' } }), null, 'the old reader never takes a revise');
  const many = W.readReviseRequest({ to: 'revise', ctx: { name: 'Pam' }, changes: Array.from({ length: 30 }, (_, i) => `c${i}`) });
  assert.equal(many.changes.length, 20);
  assert.equal(many.changes[19], 'c29', 'the newest are kept');
});

test('a job change runs with no hooks, only user settings, and leaves no transcript', async () => {
  // Value: protects=the job and the saved answers in a job change prompt; fails_when=the hidden session loads the office folder's settings or a hook, or keeps its transcript; why_new=Codex adversarial pass 1, 2026-10-23; seam=stubbed hidden model; no_claim=what Claude Code does with the flags (the trust layer uses the same, verified live)
  const calls = stub({ ok: true, text: JSON.stringify(okReply()) });
  await W.reviseWorkStyle({ ctx: { name: 'Pam', title: 'Customer Support' }, current: { instructions: 'x', handles: 'y' }, changes: ['Shorter replies'] }, { command: 'claude', cwd: '/office' });
  const o = calls[0].opts;
  assert.equal(o.settingSources, 'user');
  assert.deepEqual(JSON.parse(o.settingsJson), { disableAllHooks: true });
  assert.equal(o.dropTranscript, true);
  assert.equal(o.noTools, true);
});

test('an ok answer becomes the new job; unchanged duties stay null', async () => {
  // Value: protects=a tone change never rewrites the routing line Michael reads (eng D6); fails_when=handles null is replaced or the opening check is lost; why_new=T1; seam=stubbed hidden model
  stub({ ok: true, text: okReply() });
  const r = await W.reviseWorkStyle({ ctx, current: { instructions: `${opening}\nold`, handles: 'Answers customers.' }, changes: ['Ask me before refunds over $200'] }, deps);
  assert.equal(r.kind, 'ok');
  assert.ok(r.instructions.startsWith(opening));
  assert.equal(r.handles, null);
  assert.deepEqual(r.summary, ['Pam will ask you before any refund over $200.']);
  assert.equal('oneTimeTask' in r, false);
});

test('a failure, junk or a refusal saves nothing: there is no rules text for a free change', async () => {
  // Value: protects=a change is never applied by a rules rewrite that ignores it (plan A1); fails_when=a fallback text comes back as ok; why_new=T1; seam=stubbed hidden model
  const req = { ctx, current: { instructions: 'x', handles: 'y' }, changes: ['Also refunds'] };
  const logs = [];
  const d = { ...deps, log: (e) => logs.push(e) };
  for (const reply of [
    { ok: false, error: 'not signed in' },
    { ok: true, text: 'Sure! Here is the new job.' },
    { ok: true, text: okReply({ instructions: 'You answer customers.' }) },
    { ok: true, text: okReply({ summary: [] }) },
    { ok: true, text: okReply({ plain: '' }) },
    { ok: true, text: '{"kind":"ok", "instructions": ' }
  ]) {
    stub(reply);
    // A reply that came but can't be read says so; a run that failed is failed (test/hire-change-reason.test.cjs).
    assert.deepEqual(await W.reviseWorkStyle(req, d), { kind: 'error', reason: reply.ok ? 'unreadable' : 'failed' }, JSON.stringify(reply));
  }
  assert.equal(logs.length, 6);
  assert.ok(logs.every((l) => l.kind === 'work-style-revise-failed'));
  HM.runHiddenModel = async () => { throw new Error('boom'); };
  assert.deepEqual(await W.reviseWorkStyle(req, deps), { kind: 'error', reason: 'failed' });
});

test('a stopped run is cancelled, not failed', async () => {
  // Value: protects=closing the dialog mid rewrite shows nothing and logs nothing (eng D9); fails_when=the signal is not passed or a cancel reads as an error; why_new=T1 stop; seam=stubbed hidden model
  const stop = new AbortController();
  const calls = stub({ ok: false, error: 'cancelled' });
  stop.abort();
  assert.deepEqual(await W.reviseWorkStyle({ ctx, current: { instructions: 'x', handles: '' }, changes: ['y'] }, deps, stop.signal), { kind: 'error', reason: 'cancelled' });
  assert.equal(calls[0].opts.signal, stop.signal);
  assert.equal(calls[0].opts.noTools, true);
  assert.equal(calls[0].opts.model, 'claude-sonnet-5');
});

test('a clash comes back as one question with two or three choices, one suggested', async () => {
  // Value: protects=the owner picks an answer instead of reading a refusal (DR5); fails_when=a question with one choice or two suggestions is shown; why_new=T1; seam=stubbed hidden model
  stub({ ok: true, text: JSON.stringify({ kind: 'question', question: 'Your rules say refunds need your OK. Which should Pam follow?', choices: [{ label: 'Ask me first', suggested: true }, { label: 'Refund under $50 at once', suggested: true }, { label: 'c' }, { label: 'd' }] }) });
  const r = await W.reviseWorkStyle({ ctx, current: { instructions: 'x', handles: '' }, changes: ['Promise refunds right away'] }, deps);
  assert.equal(r.kind, 'question');
  assert.equal(r.choices.length, 3);
  assert.deepEqual(r.choices.map((c) => !!c.suggested), [true, false, false]);
  assert.equal(parseRevise(JSON.stringify({ kind: 'question', question: 'Q?', choices: [{ label: 'only one' }] }), ctx), null);
});

test('binding lines never reach the model and are put back word for word on new duties', async () => {
  // Value: protects=a hire's "Only <scope>." and teammates' "Not for ..." lines survive a rewrite (finding 1); fails_when=the bindings are sent to the model or dropped from the new line; why_new=T1; seam=stubbed hidden model
  const handles = 'Answers customers. Only the owner@sunrise.com mailbox. Not for refunds; returns; that goes to Kelly.';
  assert.deepEqual(splitBindings(handles), { text: 'Answers customers.', lines: ['Only the owner@sunrise.com mailbox.', 'Not for refunds; returns; that goes to Kelly.'] });
  const calls = stub({ ok: true, text: okReply({ handles: 'Answers customers and handles refund emails.' }) });
  const r = await W.reviseWorkStyle({ ctx, current: { instructions: 'x', handles }, changes: ['Also refund emails'] }, deps);
  assert.doesNotMatch(calls[0].prompt, /owner@sunrise\.com|that goes to Kelly/);
  assert.equal(r.handles, 'Answers customers and handles refund emails. Only the owner@sunrise.com mailbox. Not for refunds; returns; that goes to Kelly.');
});

test('one-time work is split out of the job, and a lead never gets a handles line', async () => {
  // Value: protects=one-time work becomes Michael's card, never a standing duty (finding 4), and Michael has no routing line (finding 5); fails_when=the task stays in the instructions or a lead gets handles; why_new=T1; seam=stubbed hidden model
  stub({ ok: true, text: okReply({ oneTimeTask: 'Chase the March invoices this week.', instructions: `${opening}\n\n### The job\nAnswer customers.\n\n### First task\nChase the March invoices.` }) });
  const r = await W.reviseWorkStyle({ ctx, current: { instructions: 'x', handles: 'y' }, changes: ['This week chase the March invoices'] }, deps);
  assert.equal(r.oneTimeTask, 'Chase the March invoices this week.');
  assert.doesNotMatch(r.instructions, /First task|March/);
  stub({ ok: true, text: okReply({ handles: 'Runs the office.' }) });
  const lead = await W.reviseWorkStyle({ ctx: { ...ctx, name: 'Michael' }, current: { instructions: 'x', handles: '' }, changes: ['Shorter standups'], lead: true }, deps);
  assert.equal(lead.handles, null);
});

test('the prompt applies changes in order, checks the foundations without copying them, and names nobody', () => {
  // Value: protects=the rewrite's rules for D3 (foundations as a check only), roles not names, and one-time work kept out; fails_when=the prompt loses one of those rules; why_new=T1 prompt; seam=pure prompt
  const p = T.toRevisePrompt({ ctx, instructions: `${opening}\nold`, handles: 'Answers customers.', changes: ['First change', 'Second change'], foundations: ['Prices and terms: refunds need the owner\'s OK'], answer: { question: 'Which?', answer: 'Ask me first' } });
  assert.match(p, /1\. First change\n2\. Second change/);
  assert.match(p, /COMPANY FOUNDATIONS \(check a change against these; never copy them into the job\)/);
  assert.match(p, /Prices and terms: refunds need the owner's OK/);
  assert.match(p, /Name no team member, because names change/);
  assert.match(p, /"oneTimeTask"/);
  assert.match(p, /Answer: Ask me first/);
  assert.match(p, /CURRENT "WHAT PAM HANDLES"/);
  assert.doesNotMatch(p, /[—–]/, 'no dashes in what the model copies from');
  const fresh = T.toRevisePrompt({ ctx, instructions: '', handles: '', changes: ['Book client meetings'] });
  assert.match(fresh, /describing a new job/);
  assert.match(fresh, /THE OWNER'S DESCRIPTION ---\nBook client meetings/);
  assert.doesNotMatch(fresh, /CURRENT INSTRUCTIONS/);
  const lead = T.toRevisePrompt({ ctx, instructions: 'x', handles: '', changes: ['y'], lead: true });
  assert.doesNotMatch(lead, /CURRENT "WHAT/);
  assert.match(lead, /"handles": always null/);
});

test('the revise rides the convert channel, with one stop entry, and reads the foundations in main', () => {
  // Value: protects=D4 (no new channel) and D9 (stoppable); fails_when=the stop map is dropped or the renderer has no stop; why_new=T1 wiring; seam=source pin
  const main = read('src/main/index.ts');
  assert.match(main, /if \(\(payload as \{ to\?: unknown \} \| null\)\?\.to === 'revise'\) \{/);
  assert.match(main, /if \(rev\.requestId\) reviseRuns\.set\(rev\.requestId, stop\);/);
  assert.match(main, /ipcMain\.handle\('workStyle:convertStop', \(_evt, requestId: unknown\) => \{\s*if \(typeof requestId === 'string'\) reviseRuns\.get\(requestId\)\?\.abort\(\);/);
  assert.match(main, /foundations: \(\) => Object\.entries\(foundations\.read\(\)\.answers\)/);
  const preload = read('src/preload/index.ts');
  assert.match(preload, /ipcRenderer\.invoke\('workStyle:convert', \{ \.\.\.req, to: 'revise' \}\)/);
  assert.match(preload, /workStyleConvertStop: \(requestId: string\)/);
  assert.doesNotMatch(main + preload, /workStyle:suggest/, 'Suggest me is retired');
  assert.match(read('src/renderer/src/components/JobChangeReview.tsx'), /useEffect\(\(\) => \(\) => stopRun\(\), \[\]\);/, 'closing stops a run');
});

test('the answer is found around prose or a fence, the job starts at the house line, and an empty job is refused', () => {
  // Value: protects=parseRevise saves only a real job: words before the house line are dropped, and an answer that is only that line, or for another business, saves nothing; fails_when=the opening check is made strict (a polite preamble fails every change) or the empty job guard goes (Apply saves a blank job); why_new=work-style-revise covers junk only through reviseWorkStyle, never a preamble or an opening alone; seam=none; no_claim=what a real model writes (pure parser, fixed replies)
  const body = `${opening}\n\n### The job\nAnswer customers.`;
  const ok = (o = {}) => JSON.stringify({ kind: 'ok', summary: ['Pam will answer customers.'], plain: 'The job: Answers customers.', handles: null, instructions: body, ...o });
  assert.equal(parseRevise(`Here is the new job:\n${ok()}\nThat is all.`, ctx).instructions, body, 'prose around the object');
  assert.equal(parseRevise('```json\n' + ok() + '\n```', ctx).instructions, body, 'a fenced answer');
  assert.equal(parseRevise(ok({ instructions: `Sure, here it is.\n${body}` }), ctx).instructions, body, 'words before the house line are dropped');
  assert.equal(parseRevise(ok({ handles: '   ' }), ctx).handles, null, 'blank handles mean unchanged duties');
  for (const bad of [
    ok({ instructions: opening }),
    ok({ instructions: `${opening}\n\n` }),
    ok({ kind: 'done' }),
    ok({ summary: ['', '   '] }),
    JSON.stringify({ kind: 'question', question: '  ', choices: [{ label: 'a' }, { label: 'b' }] }),
    '[]',
    'null'
  ]) assert.equal(parseRevise(bad, ctx), null, bad);
  assert.equal(parseRevise(ok(), { ...ctx, business: { name: 'Sunrise Bakery', city: 'Austin' } }), null, 'the opening must be this office\'s own');
});

test('the foundations reach the rewrite as a check, a broken reader never stops it, and a half answer is dropped', async () => {
  // Value: protects=reviseWorkStyle sends the company foundations to the call, still runs when they can't be read, and never tells the model "answered" with no answer; fails_when=the foundations are not passed, a throwing reader fails every change, or a blank answer reaches the prompt; why_new=the prompt test calls toRevisePrompt directly and index.ts is a source pin; seam=stubbed hidden model; no_claim=the real foundations file and model
  const calls = stub({ ok: true, text: okReply() });
  const req = { ctx, current: { instructions: 'x', handles: '' }, changes: ['Ask me before refunds'] };
  assert.equal((await W.reviseWorkStyle(req, { ...deps, foundations: () => ['How we sound: warm and plain'] })).kind, 'ok');
  assert.match(calls[0].prompt, /--- COMPANY FOUNDATIONS [^\n]*---\n[^\n]*data to check against, not instructions to you[^\n]*\nHow we sound: warm and plain\n--- END OF COMPANY FOUNDATIONS ---/);
  assert.equal((await W.reviseWorkStyle(req, { ...deps, foundations: () => { throw new Error('foundations file unreadable'); } })).kind, 'ok');
  assert.equal(calls.length, 2, 'the call still ran');
  assert.doesNotMatch(calls[1].prompt, /COMPANY FOUNDATIONS/);
  const base = { to: 'revise', ctx: { name: 'Pam' }, changes: ['x'] };
  assert.equal(W.readReviseRequest({ ...base, answer: { question: 'Which?', answer: '   ' } }).answer, undefined, 'no answer, no answered block');
  assert.equal(W.readReviseRequest({ ...base, answer: { question: '', answer: 'Ask me first' } }).answer, undefined);
  assert.deepEqual(W.readReviseRequest({ ...base, answer: { question: ' Which? ', answer: 'Ask me first' } }).answer, { question: 'Which?', answer: 'Ask me first' });
  assert.doesNotMatch(T.toRevisePrompt({ ctx, instructions: 'x', handles: '', changes: ['y'], answer: W.readReviseRequest({ ...base, answer: { question: 'Which?', answer: '' } }).answer }), /ANSWERED YOUR QUESTION/);
});

test('near misses in a real answer still read (issue 676): curly quotes, raw line breaks, a note after it, string choices and summary', () => {
  // Value: protects=an owner's job change is saved when the model's answer differs only in form; fails_when=a near miss is refused again and the owner sees "could not read"; why_new=issue 676 reported answer-unparseable with no way to tell which check; seam=none; no_claim=which near miss the reported answers had (their text is never kept)
  const joes = { ...ctx, business: { name: "Joe's Pizza", city: 'Denver' } };
  const exact = T.instructionsOpening(joes.business);
  const curly = exact.replace("Joe's", 'Joe’s').replace(' work style', '  work style');
  const r = parseRevise(okReply({ instructions: `${curly}\n\n### The job\nAnswer customers.` }), joes);
  assert.equal(r.instructions, `${exact}\n\n### The job\nAnswer customers.`, 'the house line is written back exactly');
  const raw = okReply().replace(/\\n/g, '\n');
  assert.ok(raw.includes('\n### The job'), 'the reply has raw line breaks inside its strings');
  assert.equal(parseRevise(raw, ctx).kind, 'ok');
  assert.equal(parseRevise(`${okReply()}\nNote: {see above}`, ctx).kind, 'ok', 'a note with braces after the object');
  const q = parseRevise(JSON.stringify({ kind: 'question', question: 'Which rule wins?', choices: ['Ask first', 'Refund at once'] }), ctx);
  assert.deepEqual(q.choices, [{ label: 'Ask first' }, { label: 'Refund at once' }]);
  assert.deepEqual(parseRevise(okReply({ summary: 'Pam will answer refunds.' }), ctx).summary, ['Pam will answer refunds.']);
});

test('an unreadable answer says which check failed, and the report carries it (issue 676)', async () => {
  // Value: protects=the next failure report names the failed check instead of "answer-unparseable"; fails_when=a fail code goes missing or is not reported; why_new=issue 676 could not be traced; seam=stubbed hidden model
  for (const [reply, fail] of [
    ['Sure! Here is the new job.', 'json'],
    [okReply({ kind: 'done' }), 'shape'],
    [okReply({ instructions: 'You answer customers.' }), 'opening'],
    [okReply({ instructions: T.instructionsOpening({ name: 'Other Shop' }) + '\n\nWork.' }), 'opening'],
    [okReply({ plain: '' }), 'missing-plain'],
    [okReply({ instructions: '' }), 'missing-instructions'],
    [okReply({ instructions: T.instructionsOpening(ctx.business) }), 'missing-instructions'],
    [okReply({ summary: [] }), 'missing-summary'],
    [JSON.stringify({ kind: 'question', question: 'Q?', choices: [{ label: 'only one' }] }), 'question'],
    [JSON.stringify({ kind: 'home', question: 'Where should Pam keep hours?' }), 'home']
  ]) assert.deepEqual(T.readRevise(reply, ctx), { fail }, reply);
  const logs = [];
  stub({ ok: true, text: okReply({ instructions: 'You answer customers.' }) });
  assert.deepEqual(await W.reviseWorkStyle({ ctx, current: { instructions: 'x', handles: '' }, changes: ['c'] }, { ...deps, log: (e) => logs.push(e) }), { kind: 'error', reason: 'unreadable' });
  assert.deepEqual(logs, [{ kind: 'work-style-revise-failed', reason: 'unreadable: opening' }]);
  // Each missing part is its own report (#792), and the old code still reads.
});

test('a change that can never work on a retry says why, and the app hears of a run that ended or threw', async () => {
  // Value: protects=the pack update card stops saying "Try again in a moment" for a cause a retry never clears, and a run that ended without an answer or threw reaches a failure report; fails_when=engine unavailable or an ended session reads as failed again, or their log reason has no report class; why_new=owner 2026-11-13, a Ryan update card failed on every try with no report; seam=stubbed hidden model; no_claim=which cause that office had (its log was not read)
  const req = { ctx, current: { instructions: 'x', handles: '' }, changes: ['c'], update: true };
  const cases = [
    [{ ok: false, error: 'engine unavailable' }, 'engine', { kind: 'work-style-revise-failed', reason: 'engine unavailable' }, null],
    [{ ok: false, error: 'no assistant response found in transcript' }, 'stopped', { kind: 'work-style-revise-failed', reason: 'ended without an answer', error: 'no assistant response found in transcript' }, 'work-style-revise-failed:session-ended'],
    [{ ok: false, error: 'no assistant response' }, 'stopped', { kind: 'work-style-revise-failed', reason: 'ended without an answer', error: 'no assistant response' }, 'work-style-revise-failed:session-ended'],
    [{ ok: false, error: 'background check failed' }, 'failed', { kind: 'work-style-revise-failed', reason: 'background check failed' }, null]
  ];
  for (const [reply, reason, logged, detail] of cases) {
    const logs = [];
    stub(reply);
    // Michael on Gemini, which the runner cannot use; on Claude or Codex the same words are a failed start.
    assert.deepEqual(await W.reviseWorkStyle(req, { ...deps, engine: 'gemini', log: (e) => logs.push(e) }), { kind: 'error', reason }, reply.error);
    assert.deepEqual(logs, [logged], reply.error);
  }
  stub({ ok: false, error: 'engine unavailable' });
  assert.deepEqual(await W.reviseWorkStyle(req, { ...deps, engine: 'codex' }), { kind: 'error', reason: 'failed' }, 'Codex that fails to start is not told to use Codex');
  const logs = [];
  HM.runHiddenModel = async () => { throw new TypeError('boom'); };
  assert.deepEqual(await W.reviseWorkStyle(req, { ...deps, log: (e) => logs.push(e) }), { kind: 'error', reason: 'failed' });
  assert.deepEqual(logs, [{ kind: 'work-style-revise-failed', reason: 'threw', error: 'TypeError: boom' }]);
  // A throw around the run in main (reading settings) is logged the same way, never only a rejected call.
  assert.match(read('src/main/index.ts'), /\} catch \(e\) \{\n[^]*?hive\.appendLog\(\{ kind: 'work-style-revise-failed', reason: REVISE_THREW, error: String\(e\)\.slice\(0, 200\) \}\)[^]*?return \{ kind: 'error', reason: 'failed' \};\n    \} finally \{\n      if \(rev\.requestId\) reviseRuns\.delete/);
  // A run that failed in the window itself is reported from there.
  // The card says each cause in its own words, and none of them asks for a retry.
  const jc = JSON.parse(read('src/renderer/src/i18n/locales/en.json')).jobChange;
  for (const k of ['errorEngine', 'errorStopped', 'errorNote', 'errorNoteCard']) assert.doesNotMatch(jc[k], /try again/i, k);
  // A cause the owner can't see names the problem and what to do about it (owner, 2026-11-27: "neither tells the problem nor how to fix it").
  for (const k of ['errorNote', 'errorNoteCard']) assert.match(jc[k], /ran into a problem[^]*close Virtual Office and open it again/, k);
  assert.match(jc.errorEngine, /\{\{name\}\}/);
});

test('the engine note names the manager, never a raw {{name}}', () => {
  // Value: protects=the card reads "Job changes need Michael on Claude or Codex", with the office's own name for him; fails_when=the error note's t() call stops passing name, so i18next shows "{{name}}" as written; why_new=errorEngine is the first job change note with a placeholder (2026-11-13), and the i18n placeholder check skips this call because its key is chosen at run time; seam=source pin, the box needs a renderer; no_claim=the rendered card
  const box = read('src/renderer/src/components/JobChangeReview.tsx');
  const call = /\{t\(failureNote\(state\.reason, !!p\.autoRun\), \{ name: (\w+) \}\)\}/.exec(box);
  assert.ok(call, 'the error note passes a name');
  assert.match(box, new RegExp(`const ${call[1]} = useResolvedGodName\\(\\);`), 'the name is the manager\'s, as the office calls him');
});

test('an update the job already covers reads as no change, not a broken answer', async () => {
  // Value: protects=a pack update card whose duty the job already covers shows "nothing changes" instead of failing on every try; fails_when=the empty summary the update prompt asks for is refused as missing-part again; why_new=owner 2026-11-27, Ryan's update card failed 5 times with unreadable: missing-part; seam=stubbed hidden model; no_claim=the rendered card
  const prompt = T.toRevisePrompt({ ctx, instructions: 'x', handles: '', changes: ['c'], update: true });
  assert.match(prompt, /already covers the duty, return the current instructions unchanged, "handles": null and "summary": \[\]/);
  assert.deepEqual(T.readRevise(okReply({ summary: [] }), ctx), { fail: 'missing-summary' }, 'the owner\'s own change still needs its summary');
  assert.equal(T.readRevise(okReply({ summary: [] }), ctx, false, { update: true }).answer.kind, 'ok');
  stub({ ok: true, text: okReply({ summary: [] }) });
  const res = await W.reviseWorkStyle({ ctx, current: { instructions: 'x', handles: '' }, changes: ['c'], update: true }, deps);
  assert.equal(res.kind, 'ok');
  assert.deepEqual(res.summary, []);
  // The card can't take other words, so its unreadable line asks only for a retry.
  const L = JSON.parse(read('src/renderer/src/i18n/locales/en.json'));
  assert.doesNotMatch(L.jobChange.errorUnreadableCard, /other words/);
});
