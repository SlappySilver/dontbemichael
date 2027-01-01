/* Michael asks before he hires (owner, 2026-12-31). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');
const { makeHireRequests } = loadTs('src/main/hireRequests.ts');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

function office(answer = 'Control hire: done. Hired and started Dana, Tester.') {
  const o = { cfg: {}, runs: [], mail: [], toasts: [], answer };
  o.h = makeHireRequests({
    readConfig: () => o.cfg, writeConfig: (p) => Object.assign(o.cfg, p),
    agents: () => ({ god: { name: 'Michael', isGod: true }, pam: { name: 'Pam' } }),
    run: async (req, by) => { o.runs.push([req, by]); return o.answer; },
    tell: (b) => o.mail.push(b), toast: (...a) => o.toasts.push(a), updated: () => {}, now: () => 1
  });
  return o;
}
const ask = (x = {}) => ({ action: 'hire', member: '', role: 'Tester', job: 'Tests.', reason: 'Nobody checks the app.', ...x });

test('asking hires nobody: it waits with its reason, once, and needs a reason and a free name', () => {
  const o = office();
  assert.match(o.h.ask(ask({ reason: '' })), /refused\. Give a "reason"/);
  assert.match(o.h.ask(ask({ member: 'Pam' })), /refused\. "Pam" is already on the team/);
  assert.match(o.h.ask(ask()), /waiting\. The owner was asked and nobody is hired yet/);
  assert.match(o.h.ask(ask({ role: 'tester' })), /already has this request/);
  assert.equal(o.cfg.hireRequests.length, 1);
  assert.equal(o.cfg.hireRequests[0].reason, 'Nobody checks the app.');
  assert.deepEqual([o.runs.length, o.toasts.length], [0, 1]);
});

test('approve hires once and tells Michael; decline hires nobody and tells him', async () => {
  const o = office();
  o.h.ask(ask({ card: 'makers/tester' }));
  const id = o.cfg.hireRequests[0].id;
  const both = await Promise.all([o.h.decide(id, true), o.h.decide(id, true)]);
  assert.deepEqual(both.map((r) => r.ok), [true, false], 'a double click hires one');
  assert.deepEqual(o.runs, [[{ action: 'hire', member: '', reason: 'Nobody checks the app.', role: 'Tester', job: 'Tests.', card: 'makers/tester' }, 'michael']]);
  assert.match(o.mail[0], /^The owner approved\. .*Hired and started Dana/);
  assert.equal(o.cfg.hireRequests.length, 0);
  o.h.ask(ask());
  assert.equal((await o.h.decide(o.cfg.hireRequests[0].id, false)).ok, true);
  assert.equal(o.runs.length, 1);
  assert.match(o.mail[1], /declined hiring someone as Tester/);
  assert.equal(o.cfg.hireRequests.length, 0);
});

test('a hire that adds nobody keeps its card and says why', async () => {
  const o = office('Control hire: failed. Nobody was hired: the folder could not be made. Look at the team before asking again.');
  o.h.ask(ask());
  assert.deepEqual(await o.h.decide(o.cfg.hireRequests[0].id, true), { ok: false, error: 'the folder could not be made' });
  assert.equal(o.cfg.hireRequests.length, 1);
  assert.equal(o.mail.length, 0);
});

test("Michael's hire requests go to the owner, and no screen offers Hire", () => {
  assert.match(read('src/main/index.ts'), /req\.action === 'hire' \? hireRequests\.ask\(req\) : runOfficeControl\(req, 'michael'\)/);
  assert.match(read('src/renderer/src/components/AskMeTab.tsx'), /<HireRequestCards requests=\{hires\}/);
  for (const f of ['shell/BottomBar.tsx', 'shell/QuickFind.tsx', 'shell/shortcuts.ts', 'markdown/PlaceChip.tsx']) assert.doesNotMatch(read(`src/renderer/src/${f}`), /setAddAgentOpen|HireButton|openHire|'hire'/, f);
  const said = read('src/shared/planAudit.ts');
  assert.match(said, /you always ask the owner first/);
  assert.doesNotMatch(said, /with no approval and no button/);
});

test('the phone answers a hire request: the real server, the real hire path', async () => {
  const { setupPhone } = loadTs('src/main/phone/phoneMain.ts');
  const { makeHireRequests } = loadTs('src/main/hireRequests.ts');
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-hire-'));
  let cfg = {}; const ran = [], told = [], ipc = {}, sent = []; let fails = true;
  const hires = makeHireRequests({
    readConfig: () => cfg, writeConfig: (p) => { cfg = { ...cfg, ...p }; }, agents: () => ({}), toast() {}, updated() {}, tell: (b) => told.push(b),
    run: async (r) => { if (fails) { fails = false; return 'Control hire: failed. Nobody was hired: the window is busy. Look at the team'; } ran.push(r.role); return 'Control hire: done.'; }
  });
  hires.ask({ action: 'hire', member: '', role: 'Designer', job: 'Draws.', reason: 'Three logo jobs wait.' });
  hires.ask({ action: 'hire', member: '', role: 'Writer', job: 'Writes.', reason: 'Two posts wait.' });
  const phone = setupPhone({
    ipcMain: { handle: (c, f) => { ipc[c] = f; }, on() {} }, userData: dir, pageDir: dir, window: () => ({ send: (c) => sent.push(c) }), wanted: () => true, setWanted() {},
    officeName: () => 'O', registry: () => [], tasks: () => [], addresses: () => ['127.0.0.1'], answer: {},
    asks: () => (cfg.hireRequests ?? []).map((r) => ({ id: r.id, q: `Can I hire a new ${r.role}?`, why: r.reason })), decide: hires.decide
  });
  try {
    await phone.start();
    const base = `http://127.0.0.1:${ipc['phone:status']().port}`;
    const post = async (url, body, token) => (await fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })).json();
    const { token } = await post('/api/pair', { code: ipc['phone:newCode']().code, name: 'P' });
    const see = async () => (await (await fetch(`${base}/api/state`, { headers: { authorization: `Bearer ${token}` } })).json()).questions;
    const [a, b] = await see();
    assert.deepEqual([a.q, a.about, a.yesNo], ['Can I hire a new Designer?', 'Three logo jobs wait.', true]);
    assert.equal((await post('/api/answer', { questionId: a.id, pick: 0 }, token)).ok, false, 'only a plain yes or no decides');
    assert.deepEqual(await post('/api/answer', { questionId: a.id, yes: true }, token), { ok: false, error: 'the window is busy' });
    assert.equal((await see()).length, 2, 'a hire that failed still waits');
    assert.deepEqual(await post('/api/answer', { questionId: a.id, yes: true }, token), { ok: true });
    assert.deepEqual(await post('/api/answer', { questionId: a.id, yes: true }, token), { ok: true, already: true });
    assert.deepEqual(await post('/api/answer', { questionId: b.id, yes: false }, token), { ok: true });
    assert.deepEqual(ran, ['Designer'], 'approved once, declined hires nobody');
    assert.equal(told.length, 2);
    assert.deepEqual(await see(), []);
  } finally { phone.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});
