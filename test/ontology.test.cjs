'use strict';

/**
 * The business dictionary (docs/designs/office-ontology.md): the one writer's
 * rules, the hive route `ontology`, Michael's cards, the owner's decisions,
 * the read only copy, delivery beside the foundations, and F1 and F2.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const electron = require.resolve('electron');
require.cache[electron] = { id: electron, filename: electron, loaded: true, exports: { Notification: class { show() {} static isSupported() { return false; } } } };

const O = loadTs('src/shared/ontology.ts');
const { Ontology, publishOntologyCopy } = loadTs('src/main/ontology.ts');
const { Foundations } = loadTs('src/main/foundations.ts');
const { HiveManager } = loadTs('src/main/hive.ts');
const F = loadTs('src/shared/foundations.ts');
const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');

function tmp(t, name) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), name)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A writer on a temp office, with every side effect captured. */
function writer(t, over = {}) {
  const home = tmp(t, 'md-onto-');
  const told = [], published = [];
  let now = Date.parse('2026-12-06T10:00:00');
  let n = 0;
  const w = new Ontology({
    home: () => home,
    now: () => now,
    publish: (text, oldId) => { published.push({ text, oldId }); return `doc${++n}`; },
    nameOf: (id) => ({ ryan: 'Ryan', oscar: 'Oscar', god: 'Michael' }[id] ?? id),
    godId: () => 'god',
    ownerSaid: (id, to) => id === 'msg-owner' && to === 'ryan',
    tell: (to, subject, body) => told.push({ to, subject, body }),
    canTell: () => true,
    members: () => [],
    publishDelayMs: 60_000,
    ...over
  });
  return { w, home, told, published, advance: (ms) => { now += ms; } };
}

const term = (name, definition, extra = {}) => ({ op: 'add', kind: 'term', name, definition, need: 'quoting and billing work', quote: `we call them ${name}`, ref: 'card-1', ...extra });
/** Gate 4: a second, separate piece of work raises the draft to the owner. */
const twice = (w, from, payload) => { w.handle(from, payload); return w.handle(from, { ...payload, ref: `${payload.ref}-again`, quote: `${payload.quote} again` }); };
const approveAll = (w) => { for (const d of w.read().drafts) assert.deepEqual(w.decide(d.id, 'approve'), { ok: true }); };

test('a member drafts a term; nothing is approved until the owner decides; Michael raises one card', (t) => {
  // Value: protects=decisions 1 to 4; fails_when=a draft reaches the approved list or the agents' context without the owner, or Michael is not told; why_new=new feature; seam=none
  const { w, told } = writer(t);
  // Gate 4: one piece of work keeps a quiet draft, out of the owner's view.
  assert.match(w.handle('ryan', term('Retainer client', 'A customer billed a fixed monthly fee')), /Kept as a draft/);
  assert.equal(told.length, 0);
  assert.equal(w.view().drafts.length, 0, 'not the owner\'s yet');
  assert.match(w.handle('oscar', term('Retainer client', 'A customer billed a fixed monthly fee', { ref: 'thread-9', quote: 'retainer again' })), /Sent to the owner for approval/);
  assert.equal(w.read().approved.length, 0);
  assert.equal(w.context(), null, 'agents carry nothing while nothing is approved');
  assert.equal(told.length, 1);
  assert.match(told[0].body, /Needed for: quoting and billing work/);
  assert.equal(w.view().drafts.length, 1);
  assert.equal(told[0].to, 'god');
  assert.equal(told[0].subject, 'Business dictionary candidate');
  const id = w.read().drafts[0].id;
  assert.match(told[0].body, new RegExp(`"kind": "ontology", "ontology": "${id}"`));
  assert.match(told[0].body, /we call them Retainer client/, 'Michael sees the quote');
  assert.deepEqual(w.decide(id, 'approve'), { ok: true });
  const rec = w.read();
  assert.equal(rec.drafts.length, 0);
  assert.equal(rec.approved[0].name, 'Retainer client');
  assert.equal(rec.approved[0].evidence[0].source, 'member');
  assert.match(w.context(), /BUSINESS DICTIONARY/);
  assert.match(w.context(), /\*\*Retainer client\*\* \(other\)\. A customer billed a fixed monthly fee\./);
});

test('every item needs a quote and a ref; the owner source only from a real owner message to the sender', (t) => {
  // Value: protects=provenance and the owner-said check; fails_when=an item without its words is kept, or a member's claim of the owner's words counts; why_new=new feature; seam=ownerSaid stubbed
  const { w } = writer(t);
  assert.match(w.handle('ryan', { op: 'add', kind: 'term', name: 'Deal' }), /needs "quote"/);
  // Gate 2: no need, no proposal; the owner's own words are need enough.
  assert.match(w.handle('ryan', { op: 'add', kind: 'term', name: 'Deal', quote: 'q', ref: 'r' }), /name the need first/);
  assert.match(w.handle('ryan', { op: 'add', kind: 'term', name: 'Quote', definition: 'A priced offer', quote: 'q', ref: 'msg-owner' }), /Sent to the owner/, 'the owner\'s words skip the quiet wait');
  w.decide(w.read().drafts[0].id, 'reject');
  w.handle('ryan', term('Deal', 'A sale in progress', { ref: 'msg-owner' }));
  w.handle('oscar', term('Invoice', 'A bill we send', { ref: 'msg-owner' }));
  w.handle('god', term('Booking', 'A meeting in the calendar'));
  const by = Object.fromEntries(w.read().drafts.map((d) => [d.name, d.evidence[0].source]));
  assert.deepEqual(by, { Deal: 'owner', Invoice: 'member', Booking: 'michael' });
});

test('repeats refine one draft and never raise a second card; aliases match', (t) => {
  // Value: protects=card volume and dedupe; fails_when=the same word raises two drafts or two cards; why_new=new feature; seam=none
  const { w, told } = writer(t);
  w.handle('ryan', term('Retainer client', 'A customer billed monthly', { aliases: ['Monthly client'] }));
  assert.match(w.handle('oscar', term('monthly client', 'Pays a fixed fee each month')), /Added to the draft/);
  assert.equal(told.length, 0, 'the same piece of work twice is still one');
  assert.match(w.handle('ryan', { op: 'refine', target: 'Retainer client', definition: 'A customer billed a fixed monthly fee', quote: 'fixed fee', ref: 'm2' }), /now that more than one piece of work shows it/);
  const rec = w.read();
  assert.equal(rec.drafts.length, 1);
  assert.equal(rec.drafts[0].definition, 'A customer billed a fixed monthly fee', 'an explicit refine replaces the words');
  assert.equal(rec.drafts[0].evidence.length, 3);
  assert.equal(told.length, 1, 'one card only');
});

test('past three a day, candidates wait for one list the next day', (t) => {
  // Value: protects=open question 2; fails_when=a busy day floods Needs you, or held candidates are never raised; why_new=new feature; seam=clock stubbed
  const { w, told, advance } = writer(t);
  for (const n of ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo']) twice(w, 'ryan', term(n, `${n} thing`));
  assert.equal(told.length, 3);
  assert.equal(w.read().held.length, 2);
  w.tick();
  assert.equal(told.filter((m) => m.subject === 'Business dictionary candidates').length, 0, 'not the same day');
  advance(86_400_000);
  w.tick();
  const list = told.find((m) => m.subject === 'Business dictionary candidates');
  assert.ok(list);
  const ids = w.read().drafts.filter((d) => ['Delta', 'Echo'].includes(d.name)).map((d) => d.id);
  assert.match(list.body, new RegExp(`"ontology": \\["${ids[0]}","${ids[1]}"\\]`));
  assert.equal(w.read().held.length, 0);
  assert.deepEqual(O.ontologyAsk({ kind: 'ontology', ontology: ids }), ids);
  assert.deepEqual(O.ontologyAsk({ kind: 'ontology', ontology: 'x' }), ['x']);
  assert.equal(O.ontologyAsk({ kind: 'foundation', foundation: 'x' }), null);
});

test('a member\'s different words for an approved item become a change card; the approved item stays in force (B4)', (t) => {
  // Value: protects=owner precedence; fails_when=a member's later words replace what the owner approved; why_new=new feature; seam=none
  const { w, told } = writer(t);
  w.handle('ryan', term('Retainer client', 'A customer billed a fixed monthly fee'));
  approveAll(w);
  assert.match(w.handle('ryan', term('Retainer client', 'A customer billed a fixed monthly fee')), /Already in the business dictionary/);
  assert.match(w.handle('oscar', term('Retainer client', 'A customer on a yearly contract')), /Kept as a draft: a change to "Retainer client"/);
  assert.match(w.handle('oscar', term('Retainer client', 'A customer on a yearly contract', { ref: 'card-7' })), /Sent to the owner for approval/);
  const rec = w.read();
  assert.equal(rec.approved[0].definition, 'A customer billed a fixed monthly fee', 'still in force');
  const change = rec.drafts[0];
  assert.equal(change.op, 'change');
  assert.equal(change.conflict, true);
  assert.equal(told.at(-1).subject, 'Business dictionary change');
  assert.deepEqual(w.decide(change.id, 'approve'), { ok: true });
  const after = w.read();
  assert.equal(after.approved[0].definition, 'A customer on a yearly contract');
  assert.equal(after.approved[0].version, 2);
  assert.equal(after.history[0].definition, 'A customer billed a fixed monthly fee', 'the old words kept');
});

test('the owner edits, merges and rejects on the card; a turned down item returns only with someone else\'s evidence', (t) => {
  // Value: protects=decision 3 actions; fails_when=edits are lost, a merge leaves two terms, or a rejected item is raised again by the same member; why_new=new feature; seam=none
  const { w } = writer(t);
  w.handle('ryan', term('Client', 'Someone who buys from us'));
  approveAll(w);
  w.handle('ryan', term('Customer', 'A buyer'));
  w.handle('ryan', term('Lead', 'Maybe a buyer'));
  const [customer, lead] = w.read().drafts;
  const client = w.read().approved[0];
  assert.deepEqual(w.decide(customer.id, 'merge', undefined, client.id), { ok: true });
  assert.deepEqual(w.read().approved.map((a) => [a.name, a.aliases]), [['Client', ['Customer']]]);
  assert.deepEqual(w.decide(lead.id, 'reject', { why: 'Every business means the same by it.' }), { ok: true });
  assert.equal(w.read().rejected[0].why, 'Every business means the same by it.');
  assert.match(w.context(), /Turned down by the owner \(do not propose these or anything like them again\): Lead \(Every business means the same by it\)\./, 'the team learns from the reason');
  assert.match(w.handle('ryan', term('Lead', 'Maybe a buyer')), /turned "Lead" down/);
  assert.match(twice(w, 'oscar', term('Lead', 'Someone who asked about us')), /Sent to the owner/);
  const again = w.read().drafts[0];
  assert.deepEqual(w.decide(again.id, 'approve', { name: 'Prospect', definition: 'Someone who asked about us', aliases: ['Lead'] }), { ok: true });
  assert.ok(w.read().approved.some((a) => a.name === 'Prospect' && a.aliases[0] === 'Lead'));
  assert.deepEqual(w.decide('nope', 'approve'), { ok: false, error: 'gone' });
});

test('relationships join two approved terms; rules point at approved terms; retiring a term takes its relationships', (t) => {
  // Value: protects=phase 3; fails_when=a relationship joins an unapproved term, or a retired term leaves a dangling relationship; why_new=new feature; seam=none
  const { w } = writer(t);
  assert.match(w.handle('ryan', { op: 'add', kind: 'relation', subject: 'Project', verb: 'belongs to', object: 'Customer', need: 'who bills a project', quote: 'q', ref: 'r' }), /must be in the business dictionary first/);
  w.handle('ryan', term('Project', 'Work we do for a customer'));
  w.handle('ryan', term('Customer', 'Someone who buys'));
  approveAll(w);
  w.handle('ryan', { op: 'add', kind: 'relation', subject: 'project', verb: 'belongs to', object: 'Customer', many: false, need: 'who bills a project', quote: 'each project has one client', ref: 'r' });
  w.handle('ryan', { op: 'add', kind: 'rule', text: 'Quotes over 5,000 need the owner\'s sign off', appliesTo: ['Project'], need: 'sending quotes', quote: 'owner said so', ref: 'r' });
  approveAll(w);
  const doc = w.document();
  assert.match(doc, /## Relationships\n- Project belongs to one Customer\./);
  assert.match(doc, /## Rules\n- Quotes over 5,000 need the owner's sign off\./);
  const project = w.read().approved.find((a) => a.name === 'Project');
  w.ownerRetire(project.id);
  const rec = w.read();
  assert.ok(!rec.approved.some((a) => a.kind === 'relation'), 'the relationship went with it');
  assert.deepEqual(rec.approved.find((a) => a.kind === 'rule').appliesTo, []);
  assert.equal(rec.history.filter((h) => h.why === 'retired').length, 2);
});

test('every proposal kind under every owner decision (ship review state matrix)', (t) => {
  // Value: protects=the owner's three decisions on every proposal kind; fails_when=rejecting a change or retirement marks the approved item turned down, a retirement approved on the card keeps the item or its relationships, a merge takes a non term, or two approved items share a name; why_new=the earlier tests cover add term only; seam=none; no_claim=the card's buttons (unit only)
  const { w } = writer(t);
  const owner = (payload) => w.handle('ryan', { need: 'how we bill', quote: 'the owner said', ref: 'msg-owner', ...payload });
  owner(term('Client', 'Someone who buys from us'));
  owner(term('Project', 'Work we do for a client'));
  approveAll(w);
  const id = (name) => w.read().approved.find((a) => a.name === name).id;
  owner({ op: 'add', kind: 'relation', subject: 'Project', verb: 'belongs to', object: 'Client', many: true });
  approveAll(w);
  const draft = () => w.read().drafts[0];

  // Reject a change or a retirement: the approved item stays and is not turned down.
  owner({ op: 'change', target: 'Client', definition: 'Anyone we invoice' });
  assert.equal(draft().op, 'change');
  assert.deepEqual(w.decide(draft().id, 'merge', undefined, id('Project')), { ok: false, error: 'invalid' }, 'a change never merges');
  assert.deepEqual(w.decide(draft().id, 'reject'), { ok: true });
  assert.equal(w.read().approved.find((a) => a.name === 'Client').definition, 'Someone who buys from us');
  owner({ op: 'retire', target: 'Client' });
  assert.deepEqual(w.decide(draft().id, 'merge', undefined, id('Project')), { ok: false, error: 'invalid' }, 'a retirement never merges');
  assert.deepEqual(w.decide(draft().id, 'reject'), { ok: true });
  assert.equal(w.read().rejected.length, 0, 'nothing turned down');
  assert.doesNotMatch(w.context(), /Turned down/);
  assert.ok(w.read().approved.some((a) => a.name === 'Client'));

  // A change to a relationship that leaves out "many" keeps it.
  owner({ op: 'change', target: id('Project belongs to many Client'), verb: 'is billed to' });
  assert.equal(draft().many, true);
  assert.deepEqual(w.decide(draft().id, 'reject'), { ok: true });

  // A rule or relationship can be turned down, and never merges.
  owner({ op: 'add', kind: 'rule', text: 'Every project has a signed quote', appliesTo: ['Project'] });
  assert.deepEqual(w.decide(draft().id, 'merge', undefined, id('Client')), { ok: false, error: 'invalid' });
  assert.deepEqual(w.decide(draft().id, 'reject'), { ok: true });
  assert.equal(w.read().rejected.at(-1).key.startsWith('rule:'), true);
  owner({ op: 'add', kind: 'relation', subject: 'Client', verb: 'refers', object: 'Client', many: true });
  assert.deepEqual(w.decide(draft().id, 'merge', undefined, id('Client')), { ok: false, error: 'invalid' }, 'a relationship never merges');
  assert.ok(w.read().drafts.some((d) => d.kind === 'relation'), 'the draft stays');
  assert.deepEqual(w.decide(draft().id, 'reject'), { ok: true });
  assert.equal(w.read().rejected.at(-1).key.startsWith('relation:'), true);

  // Approving a new item under a name an approved item has is refused: merge it instead.
  owner(term('Job', 'A piece of work'));
  assert.deepEqual(w.decide(draft().id, 'approve', { name: 'Project' }), { ok: false, error: 'invalid' });
  assert.equal(w.read().approved.filter((a) => a.name === 'Project').length, 1);
  assert.deepEqual(w.decide(draft().id, 'reject'), { ok: true });
  // So is approving a change that renames a term to another approved term's name.
  owner({ op: 'change', target: 'Client', name: 'Project', definition: 'Anyone we invoice' });
  assert.deepEqual(w.decide(draft().id, 'approve'), { ok: false, error: 'invalid' });
  assert.deepEqual(w.decide(draft().id, 'approve', { name: 'Customer' }), { ok: true }, 'a free name is fine');
  assert.ok(w.read().approved.some((a) => a.name === 'Customer'));
  assert.deepEqual(w.ownerEdit(id('Customer'), { name: 'Client' }), { ok: true });

  // Approve a retirement on the card: the term goes to history with its relationships.
  owner({ op: 'retire', target: 'Client' });
  assert.deepEqual(w.decide(draft().id, 'approve'), { ok: true });
  const rec = w.read();
  assert.ok(!rec.approved.some((a) => a.name === 'Client' || a.kind === 'relation'));
  assert.ok(rec.history.some((h) => h.name === 'Client' && h.why === 'retired'));
});

test('a rule a foundation question asks for goes to Company foundations; a foundation term links, never copies the value (section 11)', (t) => {
  // Value: protects=one home for each fact; fails_when=a value is kept in both stores; why_new=new feature; seam=none
  const { w } = writer(t);
  assert.match(w.handle('ryan', { op: 'add', kind: 'rule', text: 'Net 30 for all clients', foundation: 'prices', need: 'invoicing', quote: 'q', ref: 'r' }), /belongs in Company foundations/);
  w.handle('oscar', term('Financial year', 'The 12 months our books and targets count in'));
  assert.equal(w.read().drafts[0].foundation, 'fiscal_year', 'linked by its name');
  approveAll(w);
  assert.match(w.document(), /Our value: Company foundations, "Financial year"\./);
});

test('the owner adds, edits and merges in Settings at once; the copy is published read only and replaces the old one', (t) => {
  // Value: protects=phase 2 and decision 4; fails_when=an owner edit needs a card, or two copies stay in company knowledge; why_new=new feature; seam=publish stubbed
  const { w, published } = writer(t);
  const a = w.ownerAdd('term', { name: 'Client', definition: 'Buys from us', type: 'customer' });
  const b = w.ownerAdd('term', { name: 'Customer' });
  assert.ok(a.ok && b.ok);
  assert.deepEqual(w.ownerAdd('term', { name: 'client' }), { ok: false, error: 'invalid' }, 'no second term of that name');
  assert.deepEqual(w.ownerEdit(a.id, { name: 'Client account' }), { ok: true });
  assert.deepEqual(w.ownerMerge(b.id, a.id), { ok: true });
  const rec = w.read();
  assert.deepEqual(rec.approved.map((x) => [x.name, x.aliases]), [['Client account', ['Customer']]]);
  assert.equal(rec.approved[0].evidence[0].source, 'owner');
  w.publishNow();
  assert.equal(published.length, 1);
  assert.equal(w.read().publishedId, 'doc1');
  w.publishNow();
  assert.equal(published.length, 1, 'unchanged text publishes once');
  const docs = [{ id: 'old', tags: ['ontology'] }, { id: 'mine', tags: ['x'] }];
  const removed = [];
  const id = publishOntologyCopy({ ingestText: () => ({ docId: 'new' }), list: () => [...docs, { id: 'new', tags: ['ontology'] }], remove: (x) => removed.push(x) }, 'text');
  assert.equal(id, 'new');
  assert.deepEqual(removed, ['old']);
  assert.equal(O.isOntologyDoc({ tags: ['ontology'] }), true);
  // Read only in Settings, and never counted as the owner's own documents.
  assert.match(read('src/main/knowledgeEdits.ts'), /isFoundationsDoc\(meta\) \|\| isOntologyDoc\(meta\)/);
  assert.equal(F.knowledgeNoticeDue(false, false, [{ tags: ['ontology'] }, { tags: ['foundations'] }]), false);
});

test('the first fill asks Michael once, with the five checks; nothing asks to define a foundation question\'s word (section 13)', (t) => {
  // Value: protects=open question 3 and the F2 removal; fails_when=Michael is asked every launch, or the app asks for generic words such as Opening hours; why_new=owner, 2026-12-06; seam=members stubbed
  const { w, told } = writer(t, { members: () => ['ryan', 'oscar'] });
  w.seed();
  w.seed();
  const fill = told.filter((m) => m.subject === 'Business dictionary: first fill');
  assert.equal(fill.length, 1);
  assert.match(fill[0].body, /Ryan, Oscar/);
  assert.match(fill[0].body, /five checks/);
  assert.match(fill[0].body, /a kind of thing, not one particular message or step or a screen of this app/);
  assert.match(fill[0].body, /starts "Business dictionary:"/, 'tells members where the checks are');
  assert.match(fill[0].body, /PROTOCOL\.md/);
  assert.equal(w.read().firstFillRound, 2, 'a fresh office is never asked again');
  assert.equal(told.filter((m) => m.subject === 'Business dictionary: ask the team again').length, 0);
  assert.equal(told.filter((m) => m.subject === 'Business dictionary: terms to define').length, 0);
  assert.doesNotMatch(read('src/main/ontology.ts'), /terms to define/);
  const blocked = writer(t, { canTell: () => false, members: () => ['ryan'] });
  blocked.w.seed();
  assert.equal(blocked.told.length, 0, 'waits for the hive');
});

test('a first fill that left the dictionary empty goes out once more, pointing to the checks; one that brought items does not (owner 2026-12-07)', (t) => {
  // Value: protects=offices where the members could not find the four checks and were told to hold; fails_when=they stay holding forever, the re-ask repeats each launch, or an office that already has items is asked again; why_new=owner, 2026-12-07 (Michael told the owner the instructions were missing); seam=members stubbed
  const seeded = (t, extra) => {
    const r = writer(t, { members: () => ['ryan', 'oscar'] });
    fs.mkdirSync(path.join(r.home, 'private'), { recursive: true });
    fs.writeFileSync(path.join(r.home, 'private', 'ontology.json'), JSON.stringify({ v: 1, approved: [], drafts: [], history: [], rejected: [], held: [], wanted: {}, firstFillAt: '2026-12-06T23:08:13.676Z', ...extra }));
    return r;
  };
  const empty = seeded(t, {});
  empty.w.seed();
  empty.w.seed();
  const again = empty.told.filter((m) => m.subject === 'Business dictionary: ask the team again');
  assert.equal(again.length, 1, 'once, not each launch');
  assert.equal(empty.told.filter((m) => m.subject === 'Business dictionary: first fill').length, 0);
  assert.equal(again[0].to, 'god');
  assert.match(again[0].body, /Ryan, Oscar/);
  assert.match(again[0].body, /starts "Business dictionary:"/);
  assert.match(again[0].body, /Messages the app answers/);
  assert.match(again[0].body, /drop any note that says to wait/);
  assert.match(again[0].body, /dismissedAt/, 'Michael withdraws a card that told the owner they were missing');
  assert.equal(empty.w.read().firstFillAt, '2026-12-06T23:08:13.676Z', 'the first ask keeps its time');
  const reread = new Ontology({ home: () => empty.home, now: () => Date.parse('2026-12-07T10:00:00'), publish: () => 'doc', nameOf: (id) => id, godId: () => 'god', tell: (to, subject) => empty.told.push({ to, subject }), canTell: () => true, members: () => ['ryan'], publishDelayMs: 60_000 });
  reread.seed();
  assert.equal(empty.told.filter((m) => m.subject === 'Business dictionary: ask the team again').length, 1, 'a restart does not ask again');
  const full = seeded(t, { rejected: [{ key: 'lead', name: 'Lead', at: '2026-12-06T23:20:00Z', by: ['ryan'] }] });
  full.w.seed();
  assert.equal(full.told.length, 0, 'an office the first fill brought items to is left alone');
  assert.equal(full.w.read().firstFillRound, 2);
});

test('members are pointed to the dictionary format: PROTOCOL.md shows it, and Michael never tells the owner it is missing (owner 2026-12-07)', () => {
  // Value: protects=members finding the "ontology" format where the prompt says the full format lives, and app workings staying off Needs you; fails_when=PROTOCOL.md drops the app's ids, or Michael's rules lose the pointer; why_new=owner, 2026-12-07; seam=source pin
  const hive = read('src/main/hive.ts');
  const proto = hive.slice(hive.indexOf('const PROTOCOL_BUSINESS_MD'), hive.indexOf('// ─── cth-hook shim'));
  assert.match(proto, /## Messages the app answers/);
  assert.match(proto, /"to": "ontology"[^`]*"need"[^`]*"quote"[^`]*"ref"/);
  assert.match(proto, /"to": "foundations"/);
  assert.match(proto, /five checks/);
  const michael = hive.slice(hive.indexOf('export function michaelInstructions'), hive.indexOf('export function researchInstructions'));
  assert.match(michael, /Never put the app\\'s own workings on Needs you/);
  assert.match(michael, /starts "Business dictionary:", and PROTOCOL\.md shows the format: when a member says it cannot find them, point it there and have it send; never tell it to hold, and never tell the owner they are missing/);
  const member = hive.slice(hive.indexOf('export function teamMemberInstructions'));
  assert.match(member, /`Business dictionary: the app gives you/, 'the paragraph the pointer names');
});

test('F1: a member\'s learned foundations answer under an approved rule waits for Michael; the owner\'s and Michael\'s go in', (t) => {
  // Value: protects=F1; fails_when=a learned answer contradicting the owner's rules goes live, or a question with no rules is held; why_new=new feature; seam=rulesFor stubbed
  const home = tmp(t, 'md-onto-f1-');
  const office = path.join(home, 'Office');
  fs.mkdirSync(office, { recursive: true });
  const file = path.join(office, 'terms.txt');
  fs.writeFileSync(file, 'x');
  const told = [];
  const f = new Foundations({
    home: () => home, nameOf: (id) => id, godId: () => 'god', jobs: () => ['sales'],
    ownerSaid: () => false, inOffice: (p) => p.startsWith(office), tell: (to, subject, body) => told.push({ to, subject, body }),
    publishDelayMs: 60_000,
    rulesFor: (id) => (id === 'prices' ? ['Quotes over 5,000 need the owner\'s sign off'] : [])
  });
  assert.match(f.handle('ryan', { question: 'prices', answer: 'Net 30, quotes up to 10,000 without sign off', source: { file } }), /check against the business dictionary/);
  assert.equal(f.read().answers.prices, undefined, 'not live');
  assert.equal(told.at(-1).subject, 'Foundation answer to check against the business dictionary');
  assert.match(told.at(-1).body, /Quotes over 5,000/);
  assert.match(f.handle('god', { question: 'prices', answer: 'Net 30', source: { confirmed: 'fits the rule' } }), /Saved/);
  assert.equal(f.read().answers.prices.text, 'Net 30');
  assert.match(f.handle('ryan', { question: 'voice', answer: 'Warm and plain', source: { file } }), /Saved/, 'no rules, no hold');
});

test('F1 after the usual checks: a repeat is already saved, a differing answer keeps the first, unreadable rules still wait for Michael', (t) => {
  // Value: protects=the dictionary hold never skips the foundations' own checks and fails closed; fails_when=a repeated answer pings Michael for a dictionary check, a differing one replaces the first, or a thrown rules read lets a learned answer in; why_new=ship review; seam=rulesFor stubbed; no_claim=the hive delivery (unit only)
  const home = tmp(t, 'md-onto-f1b-');
  const office = path.join(home, 'Office');
  fs.mkdirSync(office, { recursive: true });
  const file = path.join(office, 'terms.txt');
  fs.writeFileSync(file, 'x');
  const told = [];
  let rules = () => [];
  const f = new Foundations({
    home: () => home, nameOf: (id) => id, godId: () => 'god', jobs: () => ['sales'],
    ownerSaid: () => false, inOffice: (p) => p.startsWith(office), tell: (to, subject, body) => told.push({ to, subject, body }),
    publishDelayMs: 60_000,
    rulesFor: (id) => rules(id)
  });
  assert.match(f.handle('ryan', { question: 'prices', answer: 'Net 30', source: { file } }), /Saved/);
  rules = () => ['Quotes over 5,000 need the owner\'s sign off'];
  assert.match(f.handle('ryan', { question: 'prices', answer: 'Net 30', source: { file } }), /Already in the company foundations/);
  assert.match(f.handle('ryan', { question: 'prices', answer: 'Net 60', source: { file } }), /already recorded, so it stays/);
  assert.equal(told.at(-1).subject, 'Foundation answers differ');
  rules = () => { throw new Error('unreadable'); };
  assert.match(f.handle('ryan', { question: 'voice', answer: 'Warm and plain', source: { file } }), /check against the business dictionary/);
  assert.equal(f.read().answers.voice, undefined, 'not live while the rules cannot be read');
});

test('the card says "You said this" only for the owner\'s words from you or Michael; a teammate citing your message says so', () => {
  // Value: protects=the owner is never shown a teammate's paraphrase as their own words; fails_when=the tag ignores who sent the evidence; why_new=ship review; seam=none; no_claim=the rendered card (source pin)
  const card = read('src/renderer/src/components/OntologyCard.tsx');
  assert.match(card, /const ownerSaid = draft\.evidence\.some\(\(e\) => e\.source === 'owner' && \(e\.by === 'owner' \|\| !!isMichael\?\.\(e\.by\)\)\)/);
  assert.match(card, /t\(ownerSaid \? 'ontology\.card\.youSaid' : 'ontology\.card\.citesYou'\)/);
  assert.match(read('src/renderer/src/components/AskMeTab.tsx'), /isMichael=\{\(mid\) => !!agents\.find\(\(a\) => a\.id === mid\)\?\.isGod\}/);
});

test('rulesFor finds the rules on a foundation question\'s term', (t) => {
  // Value: protects=the F1 link; fails_when=rules on the term are missed; why_new=new feature; seam=none
  const { w } = writer(t);
  const fy = w.ownerAdd('term', { name: 'Pricing rule', definition: 'How we set prices' });
  w.ownerAdd('rule', { text: 'Never discount more than 10 percent', appliesTo: ['Pricing rule'] });
  w.ownerAdd('rule', { text: 'Unrelated' });
  assert.ok(fy.ok);
  assert.deepEqual(w.rulesFor('prices'), ['Never discount more than 10 percent']);
  assert.deepEqual(w.rulesFor('voice'), []);
});

test('a file that cannot be read is never written over; a failed publish keeps the last copy; hundreds of terms stay within the context budget', (t) => {
  // Value: protects=the owner's approved dictionary and its copy survive a bad read or a failed publish, and every turn's context stays bounded; fails_when=a read error or an uncopyable broken file is followed by a save over it, a caller reports success or tells Michael while nothing was saved, an empty copy is published, rulesFor reads "no rules", a publish with no new copy removes the old one, or the names list grows past CONTEXT_MAX; why_new=ship review (outside voice, round 2); seam=none; no_claim=a real disk error (a folder stands in for an unreadable file)
  const { w, home, told, published } = writer(t, { members: () => ['ryan'] });
  const file = path.join(home, 'private', 'ontology.json');
  fs.mkdirSync(file, { recursive: true }); // reading a folder throws, like a locked file
  assert.deepEqual(w.read().approved, []);
  assert.deepEqual(w.ownerAdd('term', { name: 'Client', definition: 'Someone who buys' }), { ok: false, error: 'unknown' }, 'the owner hears it was not saved');
  assert.match(w.handle('ryan', term('Lead', 'Maybe a buyer', { ref: 'msg-owner' })), /^Nothing saved/);
  assert.equal(told.length, 0, 'Michael is not asked to raise a card for a draft that was never kept');
  for (let i = 0; i < 3; i++) w.tick();
  assert.equal(told.length, 0, 'no first fill while it cannot be read');
  w.publishNow();
  assert.deepEqual(published, [], 'no empty copy published over the last good one');
  assert.throws(() => w.rulesFor('prices'), /could not be read/, 'Foundations holds the answer for Michael');
  assert.equal(w.view(), null, 'a card waits rather than reading its candidates as decided elsewhere');
  assert.ok(fs.statSync(file).isDirectory(), 'nothing written over it');
  fs.rmSync(file, { recursive: true });
  assert.deepEqual(w.ownerAdd('term', { name: 'Client', definition: 'Someone who buys' }).ok, true, 'saves again once it reads');
  assert.ok(fs.statSync(file).isFile());

  const removed = [];
  const old = [{ id: 'old', tags: ['ontology'] }];
  assert.equal(publishOntologyCopy({ ingestText: () => undefined, list: () => old, remove: (x) => removed.push(x) }, 'text'), undefined);
  assert.deepEqual(removed, [], 'the last good copy stays');

  const ctx = O.ontologyContext({ approved: Array.from({ length: 300 }, (_, i) => ({ id: `t${i}`, kind: 'term', name: `A rather long business term number ${i}`, evidence: [], approvedAt: '', version: 1 })), publishedId: 'doc9' });
  assert.ok(ctx.length <= O.CONTEXT_MAX, `context is ${ctx.length}`);
  assert.match(ctx, /and \d+ more in the copy/);
  assert.match(ctx, /get doc9/);
});

test('a long dictionary rides as names and the copy\'s id, not the whole copy', (t) => {
  // Value: protects=the context budget (section 11); fails_when=a large dictionary floods every turn; why_new=new feature; seam=none
  const { w } = writer(t);
  for (let i = 0; i < 40; i++) w.ownerAdd('term', { name: `Term ${i}`, definition: 'x'.repeat(200) });
  w.publishNow();
  const ctx = w.context();
  assert.ok(ctx.length < O.CONTEXT_MAX);
  assert.match(ctx, /Terms: Term 0, Term 1/);
  assert.match(ctx, /get doc1/);
});

test('a restart reads back every draft, held candidate, turned down reason and the first fill', (t) => {
  // Value: protects=after a restart quiet drafts stay hidden, held candidates stay held, reasons and the first fill are kept; fails_when=the file read drops a field; why_new=other tests read the writer's own cache; seam=none; no_claim=two writers at once (one process)
  const { w, home } = writer(t);
  w.handle('ryan', term('Retainer client', 'A customer billed a fixed monthly fee'));
  w.handle('ryan', term('Lead', 'Maybe a buyer', { ref: 'msg-owner' }));
  w.decide(w.read().drafts.find((d) => d.name === 'Lead').id, 'reject', { why: 'Every business means the same by it.' });
  for (const n of ['A', 'B', 'C', 'D']) w.handle('ryan', term(`Kind ${n}`, 'x', { ref: 'msg-owner' }));
  const before = w.read();
  const again = new Ontology({ home: () => home, now: () => Date.parse('2026-12-06T11:00:00'), publish: () => 'doc', nameOf: (id) => id, godId: () => 'god', tell: () => {}, canTell: () => true, members: () => [], publishDelayMs: 60_000 });
  const after = again.read();
  const sorted = (o) => JSON.parse(JSON.stringify(o, Object.keys(o).sort()));
  assert.deepEqual(after.drafts.map(sorted), before.drafts.map(sorted));
  assert.deepEqual(after.held, before.held);
  assert.ok(after.held.length > 0, 'past three a day, some wait');
  assert.equal(after.rejected[0].why, 'Every business means the same by it.');
  assert.equal(after.drafts.find((d) => d.name === 'Retainer client').quiet, true);
  assert.equal(again.view().drafts.some((d) => d.name === 'Retainer client'), false, 'still out of the owner\'s view');
});

test('a broken file is kept beside it and reads as empty; no empty copy goes out over the last good one', (t) => {
  // Value: protects=the owner's approved items on a bad write, and the published copy agents read; fails_when=a broken file throws or is lost, JSON that is not a record is saved over without a copy, or an empty copy replaces the last good one; why_new=new feature, ship review round 2 (outside voice); seam=none
  for (const bad of ['{not json', '[]', 'null']) {
    const { w, home, published } = writer(t);
    fs.mkdirSync(path.join(home, 'private'), { recursive: true });
    fs.writeFileSync(path.join(home, 'private', 'ontology.json'), bad);
    assert.deepEqual(w.read().approved, []);
    assert.ok(fs.readdirSync(path.join(home, 'private')).some((n) => n.startsWith('ontology.json.broken-')), `${bad} kept beside it`);
    w.publishNow();
    assert.deepEqual(published, [], 'nothing approved and no copy of its own: nothing published');
  }
});

test('the hive route hands a candidate to the writer as the sender, replies, never mails, and drops plain replies', async (t) => {
  // Value: protects=the route; fails_when=a candidate is mailed to Michael, Research reaches the writer, or a plain reply bounces; why_new=new feature; seam=none
  const home = tmp(t, 'md-onto-hive-');
  const hive = new HiveManager(() => home);
  await hive.ensureAgent({ id: 'god', name: 'Michael', provider: 'claude', cwd: home, isGod: true });
  await hive.ensureAgent({ id: 'ryan', name: 'Ryan', provider: 'claude', cwd: home });
  const outbox = (id) => path.join(home, 'hive', 'agents', id, 'outbox');
  const drop = (id, msg) => fs.writeFileSync(path.join(outbox(id), `m-${Date.now()}-${Math.random()}.json`), JSON.stringify(msg));
  const calls = [];
  hive.onOntology((actor, payload) => { calls.push({ actor, payload }); return 'Sent.'; });
  drop('ryan', { to: 'ontology', from: 'god', act: 'inform', subject: 'o', body: '', ontology: { op: 'add', kind: 'term', name: 'Deal' } });
  hive.routeOnce();
  assert.deepEqual(calls, [{ actor: 'ryan', payload: { op: 'add', kind: 'term', name: 'Deal' } }]);
  assert.equal(hive.inbox('ryan')[0].from, 'ontology');
  assert.equal(hive.inbox('ryan')[0].body, 'Sent.');
  assert.equal(hive.inbox('god').length, 0, 'never mail');
  drop('ryan', { to: 'ontology', act: 'inform', subject: 'Thanks', body: 'ok' });
  hive.routeOnce();
  assert.equal(hive.inbox('ryan').length, 1, 'no bounce');
  assert.equal(hive.inbox('god').length, 0);
  const src = read('src/main/hive.ts');
  assert.match(src, /msg\.to === 'ontology' && ontology !== undefined && this\.ontologyHandler && !research/);
  assert.match(src, /PRIVACY_CHECK_SENDER\]\.includes\(to\) \|\| (to === 'control' \|\| )?to === 'ontology'/, 'Research\'s message to it is dropped');
});

test('instructions: members propose with a quote and ref and follow the approved copy; Michael raises the card the app describes', () => {
  // Value: protects=B1 to B4 in the prompts; fails_when=an instruction is lost; why_new=new feature; seam=none
  const src = read('src/main/hive.ts');
  assert.match(src, /Business dictionary: the app gives you the owner's approved business dictionary/);
  assert.match(src, /Every message needs "quote", "ref" and "need"/);
  assert.match(src, /check five things in order and propose only when all pass/);
  assert.match(src, /2\. A kind of thing, not one particular thing: one particular email, message, template, file, form, report or system step/, 'a particular message or step is how work gets done, not a term (owner 2026-12-07)');
  assert.match(src, /"Sign up email", the one the website sends for each new sign up, does not/);
  assert.match(src, /5\. Seen in the work:/);
  assert.match(src, /"Opening hours" does not belong \(its content is a value, and its meaning is the same everywhere\)/);
  assert.match(src, /apply the same five checks team members do \(value or meaning, a kind of thing and not one particular message or step or a screen of this app,/);
  // Owner 2026-12-08: "Needs you" reached the owner as a term, from an office that writes about the app.
  assert.match(src, /The names of this app's own screens and parts, such as Needs you, Pulse or the task board, fail here too, even when this business writes about the app/);
  assert.match(src, /is a value and goes to "foundations", never here/);
  assert.match(src, /'## Business dictionary'/);
  assert.match(src, /never replace it: the app makes a change card/);
  assert.match(src, /Approved rules guide the work; they block nothing by themselves/);
  // Delivered beside the foundations, through the same hook.
  const index = read('src/main/index.ts');
  assert.match(index, /dictionary = ontology\.context\(\)/);
  assert.match(index, /hive\.onOntology\(\(actor, payload\) => ontology\.handle\(actor, payload\)\)/);
  assert.match(read('src/main/factoryReset.ts'), /'ontology\.json'/);
  assert.match(read('src/main/homeFolder.ts'), /'ontology\.json'/);
});

test('every live foundation question with a term maps to a dictionary word', () => {
  // Value: protects=F2's mapping; fails_when=a new question ships without its term; why_new=new feature; seam=none
  for (const id of Object.keys(F.FOUNDATION_QUESTIONS)) {
    if (F.questionOf(id).retired) continue;
    assert.ok(F.termOf(id), `${id} names its term`);
  }
});

test('a turned down item stays turned down until a repeat is raised; a merge carries open relationship drafts along', (t) => {
  // Value: protects=the owner's rejection keeps teaching until new evidence actually reaches the owner, and a merge never strands a draft; fails_when=one quiet repeat drops the rejection, or an open relationship draft still points at the merged away term; why_new=ship review round 2; seam=none
  const { w } = writer(t);
  w.handle('ryan', term('Lead', 'Maybe a buyer', { ref: 'msg-owner' }));
  w.decide(w.read().drafts[0].id, 'reject', { why: 'Every business means the same by it.' });
  w.handle('oscar', term('Lead', 'Maybe a buyer'));
  assert.equal(w.read().rejected.length, 1, 'one quiet repeat is not enough');
  assert.match(w.context(), /Turned down/);
  w.handle('oscar', term('Lead', 'Maybe a buyer', { ref: 'card-2', quote: 'another lead came in' }));
  assert.equal(w.read().rejected.length, 0, 'raised to the owner, so the owner decides again');

  const { w: m } = writer(t);
  for (const n of ['Client', 'Customer', 'Project']) m.ownerAdd('term', { name: n, definition: 'x' });
  const id = (name) => m.read().approved.find((a) => a.name === name).id;
  m.handle('ryan', { op: 'add', kind: 'relation', subject: 'Project', verb: 'belongs to', object: 'Customer', many: true, need: 'billing', quote: 'q', ref: 'msg-owner' });
  assert.deepEqual(m.ownerMerge(id('Customer'), id('Client')), { ok: true });
  const rel = m.read().drafts.find((d) => d.kind === 'relation');
  assert.equal(rel.object, id('Client'));
  assert.deepEqual(m.decide(rel.id, 'approve'), { ok: true }, 'still approvable');
});

test('approving a change with edits on its card keeps the fields the change left alone', (t) => {
  // Value: protects=the owner's approved definition and other names when a rename is approved from the card's Edit form; fails_when=the form's empty fields overwrite the approved term; why_new=ship review final round; seam=none; no_claim=the card itself (unit only)
  const { w } = writer(t);
  w.ownerAdd('term', { name: 'Client', definition: 'Buys from us', aliases: ['Account'] });
  w.handle('ryan', { op: 'change', target: 'Client', name: 'Client account', need: 'billing', quote: 'q', ref: 'msg-owner' });
  const d = w.read().drafts[0];
  assert.deepEqual(w.decide(d.id, 'approve', { name: d.name, definition: '', type: d.type ?? '', aliases: [] }), { ok: true });
  const term = w.read().approved[0];
  assert.equal(term.name, 'Client account');
  assert.equal(term.definition, 'Buys from us');
  assert.ok(term.aliases.includes('Account'));

  // A change that names a new alias adds it; the approved ones stay.
  w.handle('ryan', { op: 'change', target: 'Client account', aliases: ['Patron'], need: 'billing', quote: 'q', ref: 'msg-owner' });
  assert.deepEqual(w.decide(w.read().drafts[0].id, 'approve'), { ok: true });
  const after = w.read().approved[0].aliases;
  assert.ok(after.includes('Account') && after.includes('Patron'), after.join(', '));
});

test('a dictionary card asks three at a time, and a decided item leaves at once for the next', () => {
  // Value: protects=the owner faces at most three dictionary items, and never a row it can do nothing more with (owner 2026-12-08, a card of 15 and an Approved row that stayed); fails_when=a decided item stays shown, the page reorders, or a pending item is skipped for good; why_new=the card listed every id with a line for each decided one; seam=none
  const { cardPage, skipAheadPage } = loadTs('src/shared/ontology.ts');
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  assert.deepEqual(cardPage(ids, [], ids, 3), ['a', 'b', 'c'], 'the first three');
  assert.deepEqual(cardPage(ids, ['a', 'b', 'c'], ['a', 'c', 'd', 'e', 'f', 'g'], 3), ['a', 'c', 'd'], 'b decided: it leaves, the rest stay in place, d comes in');
  assert.deepEqual(cardPage(ids, ['d', 'e', 'f'], ['a', 'b', 'e', 'f', 'g'], 3), ['e', 'f', 'g'], 'after Next, the one after the page comes in first');
  assert.deepEqual(cardPage(ids, ['e', 'f', 'g'], ['a', 'f', 'g'], 3), ['f', 'g', 'a'], 'then back round to the ones skipped');
  assert.deepEqual(cardPage(ids, [], ['c', 'f'], 3), ['c', 'f'], 'items decided before or elsewhere are left out');
  assert.deepEqual(cardPage(ids, ['f', 'g'], [], 3), [], 'nothing left: nothing shown');
  assert.deepEqual(skipAheadPage(ids, ['a', 'b', 'c'], ids, 3), ['d', 'e', 'f']);
  assert.deepEqual(skipAheadPage(ids, ['g'], ['a', 'b', 'g'], 3), ['a', 'b'], 'Next comes back round to the ones skipped');
  const card = read('src/renderer/src/components/OntologyCard.tsx');
  assert.match(card, /const shown = cardPage\(ids, held, pending, QUESTIONS_PER_PAGE\);/);
  assert.match(card, /\{loaded && shown\.map\(\(id\) => \{/, 'only the page is drawn');
  assert.doesNotMatch(card, /DoneLine/, 'no row for a decided item');
  assert.match(card, /\{loaded && ids\.length > 1 && !allDone && \(/, 'the count shows on any card of more than one');
  assert.match(card, /t\('ontology\.card\.progress', \{ done: doneCount, total: ids\.length \}\)/);
});
