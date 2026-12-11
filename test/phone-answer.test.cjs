'use strict';

// A phone's answer takes the desktop's own steps (Needs you): patch the card,
// then remember, then tell Michael; nothing is sent when the patch did not land.

const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');
const { answerQuestion, questionDigest } = loadTs('src/main/phone/phoneAnswer.ts');

function world(over = {}) {
  const calls = [];
  const task = { id: 't2', title: 'Pick a colour', assignee: 'god', humanQA: [{ q: 'Which colour?', raisedBy: 'ann', options: [{ label: 'Red' }, { label: 'Blue' }] }] };
  const tasks = [task];
  const deps = {
    tasks: () => tasks, knownIds: () => ['god', 'ann'], nameOf: (id) => (id === 'ann' ? 'Ann' : id),
    patchTask: (id, patch, index) => {
      calls.push(['patch', id, index]);
      if (over.landed === false) return { ok: true, landed: false };
      Object.assign(task, { humanQA: patch.humanQA }); return { ok: true, landed: true };
    },
    remember: (p) => calls.push(['remember', p.agentId, p.a]),
    send: (m) => calls.push(['send', m.to, m.subject]),
    now: () => new Date('2026-12-10T12:00:00Z')
  };
  return { calls, task, deps, id: `t2#0#${questionDigest('Which colour?')}` };
}

test('an answer is patched, remembered for who asked, then sent to Michael, in that order', () => {
  const w = world();
  assert.deepEqual(answerQuestion(w.deps, { questionId: w.id, pick: 1 }), { ok: true });
  assert.deepEqual(w.calls.map((c) => c[0]), ['patch', 'remember', 'send']);
  assert.equal(w.calls[1][1], 'ann');
  assert.equal(w.calls[1][2], 'Picked: Blue');
  assert.equal(w.task.humanQA[0].picked, 1);
});

test('the same answer sent again after the line broke is simply in: nothing is sent twice', () => {
  const w = world();
  answerQuestion(w.deps, { questionId: w.id, pick: 1 });
  const n = w.calls.length;
  assert.deepEqual(answerQuestion(w.deps, { questionId: w.id, pick: 1 }), { ok: true });
  assert.equal(w.calls.length, n);
});

test('answered again, it says so and sends nothing more', () => {
  const w = world();
  answerQuestion(w.deps, { questionId: w.id, pick: 0 });
  const n = w.calls.length;
  assert.deepEqual(answerQuestion(w.deps, { questionId: w.id, pick: 1 }), { ok: true, already: true });
  assert.equal(w.calls.length, n);
});

test('when the patch did not land nothing is remembered or sent', () => {
  const w = world({ landed: false });
  assert.deepEqual(answerQuestion(w.deps, { questionId: w.id, pick: 0 }), { ok: true, already: true });
  assert.deepEqual(w.calls.map((c) => c[0]), ['patch']);
});

test('a question that changed since the phone drew it, or a bad option, is not answered', () => {
  const w = world();
  assert.equal(answerQuestion(w.deps, { questionId: 't2#0#deadbeef', pick: 0 }).already, true);
  assert.equal(answerQuestion(w.deps, { questionId: w.id, pick: 9 }).ok, false);
  assert.equal(answerQuestion(w.deps, { questionId: w.id }).ok, false, 'no words');
  assert.equal(w.calls.length, 0);
});
