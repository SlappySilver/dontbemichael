'use strict';

/**
 * Every agent files its inbox one message at a time, by name (2026-12-07: a
 * team member's wildcard move filed six "Email approved" notes unread, and the
 * owner's approved emails never went). The refusal in hooks.ts covers only the
 * hive's own inbox (shared/inboxSweep.ts); these tests run the real HiveManager
 * so the text agents are given and the paths the refusal matches stay in step.
 *
 * Protects: the Stop hook's inbox text, the older protocol text and an office
 * member's prompt all say to move by name; the exact inbox path the hive gives
 * an agent is the one the refusal recognises, so a wildcard move of it is
 * refused and a move by name runs.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const electron = require.resolve('electron');
require.cache[electron] = {
  id: electron, filename: electron, loaded: true,
  exports: { Notification: class { show() {} static isSupported() { return false; } } }
};

const { HiveManager } = loadTs('src/main/hive.ts');
const { sweepsInbox } = loadTs('src/shared/inboxSweep.ts');
const promptOf = require('./prompt-of.cjs');

function home(t) {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), 'md-inbox-name-'));
  t.after(() => fs.rmSync(h, { recursive: true, force: true }));
  return h;
}

// Value: protects=agents on the older protocol text (no business folder) are told to move by name, never with a wildcard; fails_when=line 1 of HIVE PROTOCOL loses "by its own name" or the wildcard warning; why_new=the text changed with no test; seam=none
test('the older hive protocol text says to move each message by its own name, never with a wildcard', async (t) => {
  const h = home(t);
  const hive = new HiveManager(() => h);
  const p = promptOf(await hive.ensureAgent({ id: 'pam', name: 'Pam', provider: 'claude', cwd: h, role: 'Office' }));
  const dir = path.join(h, 'hive', 'agents', 'pam');
  assert.ok(p.includes(`After handling an inbox message, move that file by its own name into ${path.join(dir, 'inbox', '.done')}, never the inbox with a wildcard.`), 'line 1 of HIVE PROTOCOL');
});

// Value: protects=an office member's real prompt (business folder) carries the move by name rule with its own paths; fails_when=ensureAgent stops passing the member text, or passes it paths the rule does not name; why_new=house-rules pins teamMemberInstructions with made up paths only; seam=none
test('an office team member is started with the move by name rule, on its own inbox paths', async (t) => {
  const h = home(t);
  const business = path.join(h, 'Business');
  fs.mkdirSync(business, { recursive: true });
  const hive = new HiveManager(() => h);
  const p = promptOf(await hive.ensureAgent({ id: 'pam', name: 'Pam', provider: 'claude', cwd: business, role: 'Office' }, { businessFolder: business }));
  const dir = path.join(h, 'hive', 'agents', 'pam');
  assert.ok(p.includes(`Act on each message in your inbox (${path.join(dir, 'inbox')}), then move that message to ${path.join(dir, 'inbox', '.done')} by its own file name.`));
  assert.match(p, /Never move the inbox with a wildcard or all at once/);
  assert.match(p, /Before you end your turn, look at the inbox once more\./);
});

// Value: protects=the refusal matches the inbox path the hive actually gives an agent, so a wildcard move of it is refused and the move by name the text asks for runs; fails_when=the hive inbox pattern is narrowed or the hive layout moves, so the real path slips past the refusal, or a move by name is refused; why_new=the refusal was scoped to the hive inbox (ship review, 2026-12-08) and was tested only on hand written paths; seam=none; no_claim=Windows backslash paths (the pattern reads forward slashes; POSIX only)
test('the inbox path the hive gives an agent is the one the refusal recognises', { skip: path.sep !== '/' && 'POSIX paths only' }, async (t) => {
  const h = home(t);
  const hive = new HiveManager(() => h);
  await hive.ensureAgent({ id: 'pam', name: 'Pam', provider: 'claude', cwd: h, role: 'Office' });
  hive.send({ to: 'pam', act: 'request', subject: 'ping', body: 'hello' }, 'tester');
  const inbox = path.join(h, 'hive', 'agents', 'pam', 'inbox');
  const done = path.join(inbox, '.done');
  const name = fs.readdirSync(inbox).find((f) => f.endsWith('.json'));
  assert.ok(name, 'a message landed in the inbox');
  assert.equal(sweepsInbox(`mv ${inbox}/*.json ${done}/`), true, 'a wildcard move of the real inbox is refused');
  assert.equal(sweepsInbox(`for f in ${inbox}/*.json; do mv "$f" ${done}/; done`), true, 'a loop that moves it too');
  assert.equal(sweepsInbox(`mv ${inbox}/${name} ${done}/`), false, 'the move by name the text asks for runs');
  assert.equal(sweepsInbox(`mv ${path.join(h, 'Business', 'inbox')}/*.pdf ${path.join(h, 'Business', 'filed')}/`), false, 'a work folder that is only named inbox moves');
});
