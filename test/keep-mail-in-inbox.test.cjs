'use strict';

/**
 * Keep mail in the inbox (docs/designs/keep-mail-in-inbox.md, owner
 * 2026-11-28). An owner complained that every email left their inbox: the
 * front desk's inbox zero archived each message once it had an outcome. With
 * the mailbox's switch on, archive labels and marks read, records the message
 * as dealt with, and leaves it in the inbox; a search of the inbox then shows
 * only mail nobody has dealt with, so the team never works a message twice.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { MailService, handleMailRequest, saveMailbox, removeMailbox, setMailboxKeep } = loadTs('src/main/mail.ts');
const { parseOrganized } = loadTs('src/shared/organizedRecord.ts');
const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');

const server = { host: 'h', port: 993, secure: true };
const msg = (uid, subject) => ({ uid, from: 'client@x.com', subject, flags: new Set(), labels: new Set() });

/** The handled record as MailService sees it, in memory. */
function memoryHandled() {
  const rows = new Map(); // `${mailbox}|${validity}` -> Map(uid -> label)
  const h = {
    open: true,
    rows,
    ready: () => h.open,
    handled(mailbox, validity) {
      let restarted = false;
      for (const k of [...rows.keys()]) if (k.startsWith(`${mailbox}|`) && k !== `${mailbox}|${validity}`) { rows.delete(k); restarted = true; }
      return { uids: new Set(rows.get(`${mailbox}|${validity}`)?.keys() ?? []), restarted };
    },
    mark(mailbox, validity, uids, label) {
      if (!h.open) throw new Error('closed');
      const k = `${mailbox}|${validity}`;
      if (!rows.has(k)) rows.set(k, new Map());
      for (const u of uids) rows.get(k).set(u, label ?? null);
    },
    prune(mailbox, validity, inInbox) {
      const m = rows.get(`${mailbox}|${validity}`);
      if (m) for (const u of [...m.keys()]) if (!inInbox.has(u)) m.delete(u);
    },
    forget(mailbox) { for (const k of [...rows.keys()]) if (k.startsWith(`${mailbox}|`)) rows.delete(k); }
  };
  return h;
}

/** A mail server fake: Gmail-shaped (labels, All Mail) or a plain IMAP host. */
function setup({ gmail = true, keep = true, handled = memoryHandled(), inbox } = {}) {
  const folders = gmail
    ? { INBOX: inbox ?? [msg(1, 'Quote please'), msg(2, 'Invoice'), msg(3, 'Lunch?')], '[Gmail]/All Mail': [], '[Gmail]/Spam': [], '[Gmail]/Sent Mail': [] }
    : { INBOX: inbox ?? [msg(1, 'Quote please'), msg(2, 'Invoice'), msg(3, 'Lunch?')], Archive: [], Junk: [], Sent: [] };
  const uses = gmail
    ? { '[Gmail]/All Mail': '\\All', '[Gmail]/Spam': '\\Junk', '[Gmail]/Sent Mail': '\\Sent' }
    : { Archive: '\\Archive', Junk: '\\Junk', Sent: '\\Sent' };
  const calls = { moved: [], created: [], labelled: [] };
  let folder = 'INBOX';
  const imap = {
    usable: true,
    mailbox: { uidValidity: 7n },
    async connect() {}, async logout() {},
    async list() { return Object.keys(folders).map((p) => ({ path: p, delimiter: '/', ...(uses[p] ? { specialUse: uses[p] } : {}) })); },
    async getMailboxLock(p) { folder = p; return { release() {} }; },
    async search(q) {
      const list = folders[folder] ?? [];
      if (q.uid) { const want = String(q.uid).split(',').map(Number); return list.filter((m) => want.includes(m.uid)).map((m) => m.uid); }
      return list.filter((m) => (!q.subject || m.subject.includes(q.subject)) && (q.seen !== false || !m.flags.has('\\Seen'))).map((m) => m.uid);
    },
    async *fetch(uids) { for (const m of folders[folder] ?? []) if (uids.includes(m.uid)) yield { uid: m.uid, envelope: { from: [{ address: m.from }], subject: m.subject, date: new Date('2026-11-28') }, flags: m.flags }; },
    async fetchOne() { return false; },
    async append() {},
    async messageFlagsAdd(uids, flags, opts) {
      for (const m of folders[folder]) if (uids.includes(m.uid)) for (const f of flags) (opts?.useLabels ? m.labels : m.flags).add(f);
      if (opts?.useLabels) calls.labelled.push(...flags);
    },
    async messageMove(uids, dest) {
      calls.moved.push(dest);
      const out = folders[folder].filter((m) => uids.includes(m.uid));
      folders[folder] = folders[folder].filter((m) => !uids.includes(m.uid));
      (folders[dest] ??= []).push(...out);
    },
    async mailboxCreate(p) { calls.created.push(p); folders[p] ??= []; }
  };
  const config = {
    mailboxes: [{ id: 'office', address: 'office@x.com', provider: gmail ? 'gmail' : 'other', imap: server, smtp: server, status: 'connected', ...(keep ? { keepInInbox: true } : {}), createdAt: 1, updatedAt: 1 }],
    agentCapabilities: { pam: { email: { enabled: true, mailboxes: ['office'], send: false, sending: 'draft' } } }
  };
  const organized = [];
  const logs = [];
  const deps = {
    getConfig: () => config, getPassword: () => 'app-pass', markStatus() {}, createImap: () => imap,
    createSmtp: () => ({ async sendMail() {}, close() {} }), handled, log: (l) => logs.push(l),
    organized: (m) => organized.push(m)
  };
  const svc = new MailService(deps);
  return { folders, calls, imap, config, handled, organized, logs, svc, call: (op, body) => handleMailRequest(svc, deps, 'pam', op, { mailbox: 'office', ...body }) };
}

const subjects = (res) => res.body.messages.map((m) => m.subject);

test('Gmail, kept: archive labels and marks read, nothing moves, and the inbox search shows only the rest', async () => {
  // Value: protects=the owner's inbox keeps every email while the team still works each once; fails_when=archive moves mail, skips the label or read mark, or a handled message comes back in the inbox search; why_new=new behavior (owner 2026-11-28); seam=none
  const { call, folders, calls, organized } = setup();
  const res = await call('archive', { ids: ['1', '2'], label: 'Finance' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.done, ['1', '2']);
  assert.match(res.body.kept_in_inbox, /Kept in the inbox, the owner's choice/);
  assert.deepEqual(calls.moved, [], 'nothing leaves the inbox');
  assert.deepEqual(folders.INBOX.map((m) => m.uid), [1, 2, 3]);
  for (const m of folders.INBOX.slice(0, 2)) {
    assert.ok(m.labels.has('Finance'), 'labelled');
    assert.ok(m.flags.has('\\Seen'), 'marked read (owner D1)');
  }
  assert.equal(organized[0].kept, true);
  assert.equal(organized[0].folder, 'Finance');
  const inbox = await call('search', {});
  assert.deepEqual(subjects(inbox), ['Lunch?']);
  assert.equal(inbox.body.total, 1);
  assert.equal(inbox.body.handled_not_shown, 2);
  const all = await call('search', { include_handled: true });
  assert.deepEqual(subjects(all).sort(), ['Invoice', 'Lunch?', 'Quote please']);
});

test('other servers, kept: no folder is made and nothing moves; the label is kept in the record', async () => {
  // Value: protects=a plain IMAP mailbox keeps its inbox too, with no stray label folders; fails_when=keep mode still creates or moves to a folder; why_new=new; seam=none
  const { call, folders, calls, handled } = setup({ gmail: false });
  const res = await call('archive', { ids: ['3'], label: 'Waiting' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(calls.created, []);
  assert.deepEqual(calls.moved, []);
  assert.deepEqual(calls.labelled, [], 'no labels outside Gmail');
  assert.ok(folders.INBOX.find((m) => m.uid === 3).flags.has('\\Seen'));
  assert.equal(handled.rows.get('office|7').get(3), 'Waiting');
});

test('kept: junk still leaves the inbox, and mark_read records nothing', async () => {
  // Value: protects=spam is still cleared and a read mark does not hide mail from the team; fails_when=mark_junk stays put or mark_read counts as dealt with; why_new=new; seam=none
  const { call, calls, handled } = setup();
  assert.equal((await call('mark_junk', { ids: ['2'] })).status, 200);
  assert.deepEqual(calls.moved, ['[Gmail]/Spam']);
  assert.equal((await call('mark_read', { ids: ['1'] })).status, 200);
  assert.equal(handled.rows.size, 0);
  assert.deepEqual(subjects(await call('search', {})).sort(), ['Lunch?', 'Quote please']);
});

test('off is today: archive moves mail out, records nothing, and the inbox search hides nothing', async () => {
  // Value: protects=every existing mailbox keeps inbox zero exactly as before; fails_when=the default changes or keep logic runs with the switch off; why_new=owner D2 (off by default); seam=none
  const { call, folders, calls, handled } = setup({ keep: false });
  const res = await call('archive', { ids: ['1'], label: 'Finance' });
  assert.equal(res.status, 200);
  assert.equal(res.body.kept_in_inbox, undefined);
  assert.deepEqual(calls.moved, ['[Gmail]/All Mail']);
  assert.deepEqual(folders.INBOX.map((m) => m.uid), [2, 3]);
  assert.equal(handled.rows.size, 0);
  const inbox = await call('search', {});
  assert.equal(inbox.body.handled_not_shown, undefined);
});

test('kept: with no record to write, archive and the inbox search refuse and change nothing', async () => {
  // Value: protects=mail is never left in the inbox unrecorded, which would make the team answer it again; fails_when=archive labels or marks while the store is closed; why_new=new; seam=none
  const handled = memoryHandled();
  handled.open = false;
  const { call, folders } = setup({ handled });
  const res = await call('archive', { ids: ['1'], label: 'Finance' });
  assert.notEqual(res.status, 200);
  assert.match(res.body.error, /cannot record which mail is dealt with right now, so nothing was changed/);
  assert.equal(folders.INBOX[0].flags.size + folders.INBOX[0].labels.size, 0);
  const refused = await call('search', {});
  assert.notEqual(refused.status, 200);
  assert.match(refused.body.error, /could show answered mail as new/);
  assert.equal((await call('search', { include_handled: true })).status, 200, 'the whole inbox can still be listed');
});

test('kept: a rebuilt inbox (new UIDVALIDITY) starts a fresh record and logs it once', async () => {
  // Value: protects=old uids never hide new mail after the server renumbers the inbox; fails_when=rows from the old validity still filter the search; why_new=new; seam=none
  const { call, imap, logs } = setup();
  await call('archive', { ids: ['1', '2'] });
  imap.mailbox = { uidValidity: 8n };
  assert.deepEqual(subjects(await call('search', {})).sort(), ['Invoice', 'Lunch?', 'Quote please']);
  assert.equal(logs.filter((l) => /inbox rebuilt on office, handled record restarts/.test(l)).length, 1);
});

test('kept: paging counts only mail not dealt with, and a full listing drops rows for mail the owner moved away', async () => {
  // Value: protects=pages and totals match what the team still has to do, and the record does not grow forever; fails_when=handled uids count toward totals or pages, or stale rows stay; why_new=new; seam=none
  const inbox = Array.from({ length: 30 }, (_, i) => msg(i + 1, `Message ${i + 1}`));
  const { call, folders, handled } = setup({ inbox });
  await call('archive', { ids: Array.from({ length: 10 }, (_, i) => String(i + 21)) });
  const first = await call('search', { limit: 15 });
  assert.equal(first.body.total, 20);
  assert.equal(first.body.messages.length, 15);
  assert.equal(first.body.more, true);
  assert.equal(first.body.messages[0].subject, 'Message 20', 'newest not yet dealt with first');
  const second = await call('search', { limit: 15, page: 1 });
  assert.equal(second.body.messages.length, 5);
  assert.equal(second.body.more, false);
  folders.INBOX = folders.INBOX.filter((m) => m.uid !== 30);
  await call('search', {});
  assert.equal(handled.rows.get('office|7').has(30), false, 'pruned');
  assert.equal(handled.rows.get('office|7').size, 9);
});

test('kept: an empty inbox says where handled mail is', async () => {
  // Value: protects=an agent does not conclude the inbox is empty or broken when everything is dealt with; fails_when=the hint still points to the archive only; why_new=new; seam=none
  const { call } = setup({ inbox: [msg(1, 'Only one')] });
  await call('archive', { ids: ['1'] });
  const res = await call('search', {});
  assert.match(res.body.hint, /Nothing new in the inbox\. Mail the team already dealt with that is still in the inbox is left out: search with include_handled/);
});

test('switched off after a while: mail the team dealt with stays hidden, new mail moves out as before', async () => {
  // Value: protects=clients never get a second reply after the owner turns the switch off; fails_when=handled mail shows as new once keepInInbox is false; why_new=ship review 2026-11-28 (important finding); seam=none
  const { call, config, folders, calls } = setup();
  await call('archive', { ids: ['1', '2'], label: 'Finance' });
  delete config.mailboxes[0].keepInInbox;
  config.mailboxes[0].keptMailBefore = true;
  const inbox = await call('search', {});
  assert.deepEqual(subjects(inbox), ['Lunch?']);
  assert.equal(inbox.body.handled_not_shown, 2);
  assert.match(inbox.body.handled_note, /dealt with these while this mailbox kept mail in the inbox; the owner has since turned that off[\s\S]*include_handled/);
  const res = await call('archive', { ids: ['3'] });
  assert.equal(res.body.kept_in_inbox, undefined);
  assert.deepEqual(calls.moved, ['[Gmail]/All Mail'], 'off: archive moves again');
  assert.deepEqual(folders.INBOX.map((m) => m.uid), [1, 2]);
  const empty = await call('search', {});
  assert.deepEqual(subjects(empty), []);
  assert.match(empty.body.hint, /left out: search with include_handled/);
  assert.equal((await call('search', { include_handled: true })).body.total, 2);
});

test('a failing record is the app\'s problem, never the mail server\'s, and pruning never fails a search', async () => {
  // Value: protects=an agent is not told the mail server broke when the app's own record failed, and housekeeping cannot fail a search; fails_when=a store error surfaces as "The mail server returned an error" or a prune error fails the search; why_new=ship review 2026-11-28; seam=none
  const broken = memoryHandled();
  broken.handled = () => { throw new Error('database is locked'); };
  const a = setup({ handled: broken });
  const res = await a.call('search', {});
  assert.notEqual(res.status, 200);
  assert.match(res.body.error, /cannot read its record of the mail the team already dealt with right now/);
  assert.doesNotMatch(res.body.error, /mail server returned/);

  const noMark = memoryHandled();
  noMark.mark = () => { throw new Error('disk I/O error'); };
  const b = setup({ handled: noMark });
  const arch = await b.call('archive', { ids: ['1'], label: 'Finance' });
  assert.match(arch.body.error, /the app cannot record which mail is dealt with right now, so nothing was changed/);
  assert.equal(b.folders.INBOX[0].labels.size + b.folders.INBOX[0].flags.size, 0, 'nothing changed');

  const noPrune = memoryHandled();
  noPrune.prune = () => { throw new Error('database is locked'); };
  const c = setup({ handled: noPrune });
  await c.call('archive', { ids: ['1'] });
  const ok = await c.call('search', {});
  assert.equal(ok.status, 200);
  assert.ok(c.logs.some((l) => /handled record not pruned on office: database is locked/.test(l)));
});

test('switched off: an unreadable record refuses the search for a mailbox that kept mail, never for one that did not', async () => {
  // Value: protects=a database hiccup after the switch goes off never shows answered mail as new, and ordinary mailboxes keep working; fails_when=an off mailbox with keptMailBefore shows handled mail on a read failure, or a never kept mailbox is refused; why_new=ship review 2026-11-28 (second pass); seam=none
  const broken = memoryHandled();
  broken.handled = () => { throw new Error('database is locked'); };
  const was = setup({ keep: false, handled: broken });
  was.config.mailboxes[0].keptMailBefore = true;
  const res = await was.call('search', {});
  assert.notEqual(res.status, 200);
  assert.match(res.body.error, /could show answered mail as new/);
  const never = setup({ keep: false, handled: memoryHandled() });
  never.handled.handled = () => { throw new Error('database is locked'); };
  const ok = await never.call('search', {});
  assert.equal(ok.status, 200);
  assert.equal(ok.body.total, 3);
  assert.equal(ok.body.handled_note, undefined);
});

test('a filtered first page search also drops rows for mail the owner moved away', async () => {
  // Value: protects=the record shrinks even for a member who always searches with a filter; fails_when=prune runs only on unfiltered listings; why_new=ship review 2026-11-28; seam=none
  const { call, folders, handled } = setup();
  await call('archive', { ids: ['1', '2'] });
  folders.INBOX = folders.INBOX.filter((m) => m.uid !== 1);
  await call('search', { subject: 'Lunch' });
  assert.deepEqual([...handled.rows.get('office|7').keys()], [2]);
});

test('kept: an archive or label id is pointed at include_handled, not called out of the inbox', async () => {
  // Value: protects=an agent that found kept mail through All Mail or a label gets its inbox id instead of a false claim; fails_when=the old "already out of the inbox" wording comes back in keep mode; why_new=ship review 2026-11-28; seam=none
  const on = await setup().call('archive', { ids: ['archive:8'], label: 'Waiting' });
  assert.equal(on.status, 400);
  assert.match(on.body.error, /keeps mail in the inbox, so the message may still be there: search the inbox with include_handled/);
  const sent = await setup().call('archive', { ids: ['sent:3'] });
  assert.match(sent.body.error, /is already out of the inbox/);
  const off = await setup({ keep: false }).call('archive', { ids: ['archive:8'] });
  assert.match(off.body.error, /is already out of the inbox/);
});

test('list_mailboxes tells the member the mailbox keeps mail, in its how', async () => {
  // Value: protects=the member follows the owner's choice over a Work style that says mail leaves the inbox; fails_when=the how or the flag is missing, or shows with the switch off; why_new=new; seam=none
  const on = await setup().call('list_mailboxes', {});
  assert.equal(on.body.mailboxes[0].keeps_mail_in_inbox, true);
  assert.match(on.body.how, /The owner chose to keep mail in this inbox[\s\S]*stays in the inbox[\s\S]*include_handled/);
  const off = await setup({ keep: false }).call('list_mailboxes', {});
  assert.equal(off.body.mailboxes[0].keeps_mail_in_inbox, undefined);
  assert.doesNotMatch(off.body.how, /keep mail in this inbox/);
});

test('the switch: saved per mailbox, kept by a password fix, and a removed mailbox forgets its record', async () => {
  // Value: protects=the owner's choice survives an Edit and leaves nothing behind on removal; fails_when=saveMailbox drops the field, the setter writes the wrong box, or removal keeps rows; why_new=new; seam=none
  let cfg = {
    mailboxes: [
      { id: 'a', address: 'a@x.com', provider: 'gmail', imap: server, smtp: server, status: 'connected', createdAt: 1, updatedAt: 1 },
      { id: 'b', address: 'b@x.com', provider: 'gmail', imap: server, smtp: server, status: 'connected', createdAt: 1, updatedAt: 1 }
    ],
    agentCapabilities: {}
  };
  const forgot = [];
  const admin = { getConfig: () => cfg, saveConfig: (p) => { cfg = { ...cfg, ...p }; }, setSecret: () => ({ ok: true }), deleteSecret: () => true, forgetHandled: (id) => forgot.push(id), canStoreSecrets: () => true };
  assert.deepEqual(setMailboxKeep(admin, 'a', true), { ok: true });
  assert.equal(cfg.mailboxes.find((m) => m.id === 'a').keepInInbox, true);
  assert.equal(cfg.mailboxes.find((m) => m.id === 'b').keepInInbox, undefined);
  assert.deepEqual(setMailboxKeep(admin, 'nope', true), { ok: false });

  const imap = { usable: true, async connect() {}, async logout() {}, async list() { return []; }, async getMailboxLock() { return { release() {} }; } };
  const svc = new MailService({ getConfig: () => cfg, getPassword: () => 'p', markStatus() {}, createImap: () => imap, createSmtp: () => ({ async verify() {}, close() {} }) });
  const presets = { gmail: { imap: server, smtp: server } };
  const saved = await saveMailbox(svc, admin, presets, { id: 'a', provider: 'gmail', address: 'a@x.com', password: 'new-pass' });
  assert.equal(saved.ok, true, JSON.stringify(saved));
  assert.equal(cfg.mailboxes.find((m) => m.id === 'a').keepInInbox, true, 'a password fix keeps the choice');

  assert.deepEqual(setMailboxKeep(admin, 'a', false), { ok: true });
  assert.equal('keepInInbox' in cfg.mailboxes.find((m) => m.id === 'a'), false);
  assert.equal(cfg.mailboxes.find((m) => m.id === 'a').keptMailBefore, true, 'remembered once on');
  assert.equal(cfg.mailboxes.find((m) => m.id === 'b').keptMailBefore, undefined);
  // A mailbox saved on by the first build (no flag yet) is remembered when turned off.
  cfg.mailboxes = cfg.mailboxes.map((m) => (m.id === 'b' ? { ...m, keepInInbox: true } : m));
  setMailboxKeep(admin, 'b', false);
  assert.equal(cfg.mailboxes.find((m) => m.id === 'b').keptMailBefore, true);
  removeMailbox(svc, admin, 'b');
  assert.deepEqual(forgot, ['b']);
});

test('Pulse keeps the kept flag on organized rows and says so', () => {
  // Value: protects=the owner's list does not say "Archived to" for mail still in the inbox; fails_when=the flag is dropped on read or the view ignores it; why_new=new; seam=none
  const row = parseOrganized(JSON.stringify({ at: 1, agentId: 'pam', agentName: 'Pam', mailbox: 'office', action: 'archive', folder: 'Finance', kept: true, subject: 's', from: 'f' }));
  assert.equal(row.kept, true);
  assert.equal(parseOrganized(JSON.stringify({ at: 1, agentId: 'pam', mailbox: 'office', action: 'archive', folder: null })).kept, undefined);
  const view = read('src/renderer/src/components/pulse/PulseView.tsx');
  assert.match(view, /r\.kept \? \(r\.folder \? t\('pulse\.organized\.keptLabelled'/);
  const hive = read('src/main/hive.ts');
  assert.match(hive, /\.\.\.\(moved\.kept \? \{ kept: true \} : \{\}\)/);
});

test('the words: tool text and Pulse, with no dashes', () => {
  // Value: protects=the owner can find and read the choice, and agents see it in the tools; fails_when=a string is missing, the switch is not on each row, or a dash slips into copy; why_new=new; seam=none
  const en = JSON.parse(read('src/renderer/src/i18n/locales/en.json'));
  const words = [en.pulse.organized.kept, en.pulse.organized.keptLabelled];
  for (const w of words) {
    assert.equal(typeof w, 'string');
    assert.doesNotMatch(w, /[–—]| - /, w);
  }
  assert.match(read('src/preload/index.ts'), /mailSetKeepInInbox: \(id: string, keep: boolean\)/);
  assert.match(read('src/main/index.ts'), /ipcMain\.handle\('mail:setKeepInInbox'/);
  const mcp = read('resources/md-mail-mcp.cjs');
  assert.match(mcp, /include_handled: \{ type: 'boolean', description: 'Also list inbox mail the team already dealt with and left in the inbox \(a mailbox that keeps mail in the inbox, or did\)/);
  assert.doesNotMatch(mcp, /Only for a mailbox that keeps mail/);
  assert.match(mcp, /When the mailbox keeps mail in the inbox \(list_mailboxes says so\)/);
  assert.match(mcp, /Keep mail in the inbox\); list_mailboxes says which/);
});
