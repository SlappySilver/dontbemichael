/**
 * The business dictionary's one writer (docs/designs/office-ontology.md). The
 * record lives in the app's private folder, out of every member's reach, and
 * only this class writes it. Members and Michael reach it through the hive
 * route `ontology`; the owner through the ontology card and the dictionary in
 * Settings. Nothing enters the approved dictionary without the owner.
 *
 *   member ─(add | refine | change | retire, quote, ref)─► handle()
 *     ├─ source: an owner message the app kept as reaching the sender, Michael, or the member
 *     ├─ gates (section 13): a need named; quiet until a second piece of work shows it
 *     ├─ matched on name, aliases or words: refine an open draft, never a second one
 *     ├─ a rule a foundation question asks for goes to Company foundations instead
 *     ├─ a new candidate ─► Michael raises its card (three a day one by one, then one daily list)
 *     └─ approved stays in force; a member's different words become a change card (B4)
 *   owner ─► decide() | ownerAdd/Edit/Retire/Merge ─► approved ─► publish the read only copy
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { privateRoot } from '../shared/agentPrivatePaths';
import { writeFileAtomic } from './atomicFile';
import { FOUNDATION_QUESTIONS, FOUNDATION_TERMS, isFoundationId, type FoundationId } from '../shared/foundations';
import {
  ALIASES_MAX, DEFINITION_MAX, NAME_MAX, NEED_MAX, ONTOLOGY_SINGLE_PER_DAY, WHY_MAX, ONTOLOGY_TAG, ONTOLOGY_TITLE, QUOTE_MAX, RULE_MAX, SEED_TYPES,
  cleanOntology, emptyOntology, isOntologyDoc, itemKey, itemLine, keyOf, line, localDay, ontologyContext, renderOntology, sameContent, termNamed,
  type ApprovedItem, type DraftItem, type DraftOp, type OntologyEvidence, type OntologyFields, type OntologyKind, type OntologyRecord, type OntologySource, type OntologyView, type PastItem
} from '../shared/ontology';

export interface OntologyDeps {
  /** The office's data folder; null while no office is open. */
  home: () => string | null;
  now?: () => number;
  /** Publish the copy into company knowledge, replacing the old one; returns its id. */
  publish?: (text: string, oldId: string | undefined) => string | undefined;
  exists?: (docId: string) => boolean;
  nameOf?: (id: string) => string;
  godId?: () => string | null;
  /** Whether a message with this id came from the owner and reached this agent. */
  ownerSaid?: (messageId: string, recipient: string) => boolean;
  /** An app message to Michael, sent as `ontology`. */
  tell?: (to: string, subject: string, body: string) => void;
  /** Whether a note to Michael can be delivered now (the hive is running). */
  canTell?: () => boolean;
  /** The team members (not Michael, not Research), for the first fill. */
  members?: () => string[];
  changed?: () => void;
  publishDelayMs?: number;
}

/** What a member sends to `ontology`, as `"ontology": {...}`. */
export interface OntologyPayload {
  op?: unknown;
  kind?: unknown;
  name?: unknown;
  definition?: unknown;
  aliases?: unknown;
  type?: unknown;
  foundation?: unknown;
  subject?: unknown;
  verb?: unknown;
  object?: unknown;
  many?: unknown;
  text?: unknown;
  appliesTo?: unknown;
  /** refine, change, retire: the draft or approved item, by id or name. */
  target?: unknown;
  quote?: unknown;
  ref?: unknown;
  /** Gate 2: the recurring task, decision, rule or question that needs it. */
  need?: unknown;
}

/** What the owner may set when approving with edits or editing in Settings. */
export interface OwnerFields {
  name?: unknown;
  definition?: unknown;
  aliases?: unknown;
  type?: unknown;
  verb?: unknown;
  many?: unknown;
  text?: unknown;
  /** Reject: the owner's reason, shown to the team as an example. */
  why?: unknown;
}
export type OntologyError = 'no-office' | 'unknown' | 'invalid' | 'gone';

const questionText = (id: string): string | undefined => (isFoundationId(id) ? FOUNDATION_QUESTIONS[id].text : undefined);
const OWNER_REF = 'owner:dictionary';

/** Bumped when the first fill must go out again to offices it left empty. */
const FIRST_FILL_ROUND = 2;

export class Ontology {
  private cache: { home: string; rec: OntologyRecord } | null = null;
  /** Set while the file could not be read and no copy of it was kept: nothing
   *  is written over it until a read works again (ship review). */
  private unreadable = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly d: OntologyDeps) {}

  private now(): number { return this.d.now ? this.d.now() : Date.now(); }
  private iso(): string { return new Date(this.now()).toISOString(); }
  private newId(prefix: string): string { return `${prefix}${this.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; }
  private nameOf(id: string): string { return id === 'owner' ? 'the owner' : this.d.nameOf ? this.d.nameOf(id) : id; }
  private godId(): string { return this.d.godId?.() ?? 'god'; }
  private isMichael(id: string): boolean { return id === this.godId() || id === 'god'; }

  file(): string | null {
    const home = this.d.home();
    return home ? join(privateRoot(home), 'ontology.json') : null;
  }

  read(): OntologyRecord {
    const home = this.d.home();
    if (!home) return emptyOntology();
    if (this.cache?.home === home) { this.unreadable = false; return this.cache.rec; }
    const file = this.file()!;
    let rec = emptyOntology();
    let text: string | null = null;
    try { if (existsSync(file)) text = readFileSync(file, 'utf8'); } catch (e) {
      // A file that cannot be read now (locked, a disk hiccup) is never written
      // over: nothing is cached, so the next read tries again (ship review).
      console.error('[ontology] ontology.json could not be read; nothing is saved until it can be', e);
      this.unreadable = true;
      return rec;
    }
    if (text !== null) {
      try {
        const raw: unknown = JSON.parse(text);
        // JSON that is not a dictionary record is as broken as bad JSON (ship review).
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('not a dictionary record');
        rec = cleanOntology(raw);
      } catch {
        // Kept beside it first, so the approved items it held can be put back;
        // without that copy, nothing is written over it.
        try {
          copyFileSync(file, `${file}.broken-${this.iso().replace(/[:.]/g, '-')}`);
          console.error('[ontology] ontology.json could not be read; kept a copy beside it and started empty');
        } catch (e) {
          console.error('[ontology] ontology.json could not be read or copied; nothing is saved until it can be', e);
          this.unreadable = true;
          return rec;
        }
      }
    }
    this.unreadable = false;
    this.cache = { home, rec };
    return rec;
  }

  /** True while this office's file cannot be read: nothing is saved, told or
   *  published, and every caller says so instead of reporting success. */
  private unreadableNow(): boolean { this.read(); return this.unreadable; }

  private save(rec: OntologyRecord): void {
    const file = this.file();
    if (!file) return;
    if (this.unreadable) { console.error('[ontology] not saved: ontology.json could not be read'); return; }
    mkdirSync(dirname(file), { recursive: true });
    writeFileAtomic(file, JSON.stringify(rec, null, 2));
    this.cache = { home: this.d.home()!, rec };
    try { this.d.changed?.(); } catch { /* the view refreshes on its next read */ }
  }

  /** The copy agents read. */
  document(): string { return renderOntology(this.read(), questionText); }

  /** What every agent carries beside its foundations, or null. */
  context(): string | null { return ontologyContext(this.read(), questionText); }

  view(): OntologyView | null {
    const r = this.read();
    // Not readable now: no view, so a card waits instead of reading every
    // candidate as decided elsewhere (ship review, final round).
    if (this.unreadable) return null;
    // A quiet draft is not the owner's yet (gate 4).
    return { approved: r.approved, drafts: r.drafts.filter((d) => !d.quiet), history: r.history };
  }

  /** At launch: the file made, the copy published when it changed, and the
   *  first fill asked once it can be. */
  seed(): void {
    const file = this.file();
    if (!file) return;
    if (!existsSync(file)) this.save(this.read());
    if (this.unreadableNow()) return;
    const rec = this.read();
    const gone = !!rec.publishedId && !!this.d.exists && !this.d.exists(rec.publishedId);
    if (rec.approved.length && (rec.publishedText !== this.document() || !rec.publishedId || gone)) this.publishSoon(0);
    this.tick();
  }

  /** The fleet beat: yesterday's held candidates go to Michael as one list,
   *  and the first fill goes out once the hive runs. */
  tick(): void {
    if (!this.file() || (this.d.canTell && !this.d.canTell()) || this.unreadableNow()) return;
    this.flushHeld();
    this.firstFill();
  }

  // ─── Members and Michael ─────────────────────────────────────────────────

  /** A message to `ontology`. Returns the reply for the sender. */
  handle(from: string, payload: unknown): string | null {
    if (!this.file()) return 'The business dictionary is not open. Try again later.';
    if (this.unreadableNow()) return 'Nothing saved: the business dictionary could not be read just now. Send it again later.';
    const p = (payload && typeof payload === 'object' ? payload : {}) as OntologyPayload;
    const op = typeof p.op === 'string' ? p.op : 'add';
    if (!['add', 'refine', 'change', 'retire'].includes(op)) return `Nothing saved: "op" is one of add, refine, change or retire.`;
    const quote = line(p.quote, QUOTE_MAX);
    const ref = line(p.ref, 200);
    if (!quote || !ref) return 'Nothing saved: every item needs "quote" (the words that showed it, under 200 characters) and "ref" (the message id, card id, file path or company knowledge document id it came from).';
    const ev: OntologyEvidence = { by: from, source: this.sourceOf(from, ref), ref, quote, at: this.iso() };
    if (op === 'refine') return this.refine(p, ev);
    // Gate 2 (section 13): the owner's own words are need enough; anyone else names it.
    const need = line(p.need, NEED_MAX) || (ev.source === 'owner' ? 'The owner said so.' : '');
    if (!need) return 'Not saved: name the need first. Send "need": the recurring task, decision, rule or question in this office that you or a teammate would get wrong without this. If you cannot name one, it does not belong in the business dictionary.';
    if (op === 'change' || op === 'retire') return this.changeApproved(op, p, ev, need);
    return this.add(p, ev, need);
  }

  /** The owner's words only when the app's own list shows that owner message
   *  reaching the sender; otherwise Michael or the member. */
  private sourceOf(from: string, ref: string): OntologySource {
    if (this.d.ownerSaid?.(ref, from)) return 'owner';
    return this.isMichael(from) ? 'michael' : 'member';
  }

  /** The fields a payload proposes, checked; a string is why not. */
  private fields(p: OntologyPayload, kind: OntologyKind, rec: OntologyRecord): OntologyFields | string {
    if (kind === 'term') {
      const name = line(p.name, NAME_MAX);
      if (!name) return 'Nothing saved: a term needs "name".';
      const f: OntologyFields = { kind, name };
      const definition = line(p.definition, DEFINITION_MAX);
      if (definition) f.definition = definition;
      const aliases = this.aliases(p.aliases, name);
      if (aliases.length) f.aliases = aliases;
      const type = line(p.type, 40).toLowerCase();
      f.type = (SEED_TYPES as readonly string[]).includes(type) ? type : 'other';
      const foundation = typeof p.foundation === 'string' && isFoundationId(p.foundation) ? p.foundation : this.foundationFor(name);
      if (foundation) f.foundation = foundation;
      return f;
    }
    if (kind === 'rule') {
      const text = line(p.text, RULE_MAX);
      if (!text) return 'Nothing saved: a rule needs "text", the rule as one plain sentence.';
      const f: OntologyFields = { kind, name: line(p.name, NAME_MAX) || text.slice(0, NAME_MAX), text };
      const applies = (Array.isArray(p.appliesTo) ? p.appliesTo : []).map((n) => this.approvedTerm(rec, n)?.id).filter((x): x is string => !!x);
      if (applies.length) f.appliesTo = [...new Set(applies)];
      return f;
    }
    const s = this.approvedTerm(rec, p.subject), o = this.approvedTerm(rec, p.object);
    const verb = line(p.verb, 40);
    if (!s || !o) return 'Not saved: both terms of a relationship must be in the business dictionary first. Propose the missing term, and send the relationship once the owner approved it.';
    if (!verb) return 'Nothing saved: a relationship needs "verb", such as "belongs to".';
    const many = p.many === true;
    return { kind, name: `${s.name} ${verb} ${many ? 'many' : 'one'} ${o.name}`.slice(0, NAME_MAX), subject: s.id, verb, object: o.id, many };
  }

  private aliases(v: unknown, name: string): string[] {
    const k = keyOf(name);
    const out: string[] = [];
    for (const a of Array.isArray(v) ? v : []) {
      const t = line(a, NAME_MAX);
      if (t && keyOf(t) !== k && !out.some((x) => keyOf(x) === keyOf(t))) out.push(t);
    }
    return out.slice(0, ALIASES_MAX);
  }

  /** The foundation question whose term this is (F2). */
  private foundationFor(name: string): FoundationId | undefined {
    const k = keyOf(name);
    return (Object.keys(FOUNDATION_TERMS) as FoundationId[]).find((id) => keyOf(FOUNDATION_TERMS[id] ?? '') === k);
  }

  private approvedTerm(rec: OntologyRecord, v: unknown): ApprovedItem | undefined {
    if (typeof v !== 'string' || !v.trim()) return undefined;
    return rec.approved.find((i) => i.kind === 'term' && (i.id === v || termNamed(i, v)));
  }

  /** The approved item a payload means: by id, a term by name or alias, or a rule or relationship by its key. */
  private approvedMatch(rec: OntologyRecord, f: OntologyFields): ApprovedItem | undefined {
    if (f.kind === 'term') return rec.approved.find((i) => i.kind === 'term' && (termNamed(i, f.name) || (f.aliases ?? []).some((a) => termNamed(i, a))));
    const k = itemKey(f);
    return rec.approved.find((i) => itemKey(i) === k);
  }

  private draftMatch(rec: OntologyRecord, f: OntologyFields, op: DraftOp, target?: string): DraftItem | undefined {
    if (op !== 'add') return rec.drafts.find((d) => d.op === op && d.target === target);
    if (f.kind === 'term') return rec.drafts.find((d) => d.op === 'add' && d.kind === 'term' && (termNamed(d, f.name) || (f.aliases ?? []).some((a) => termNamed(d, a))));
    const k = itemKey(f);
    return rec.drafts.find((d) => d.op === 'add' && itemKey(d) === k);
  }

  private add(p: OntologyPayload, ev: OntologyEvidence, need: string): string {
    const rec = this.read();
    const kind = (['term', 'relation', 'rule'] as const).find((k) => k === p.kind);
    if (!kind) return 'Nothing saved: "kind" is term, relation or rule.';
    // A rule a foundation question asks for has one home: Company foundations.
    if (kind === 'rule' && typeof p.foundation === 'string' && isFoundationId(p.foundation)) {
      return `Not saved here: this belongs in Company foundations, under "${FOUNDATION_QUESTIONS[p.foundation].text}". Send it to "foundations" as that question's answer instead.`;
    }
    const f = this.fields(p, kind, rec);
    if (typeof f === 'string') return f;
    const approved = this.approvedMatch(rec, f);
    if (approved) {
      if (sameContent(f, approved) || (f.kind === 'term' && !f.definition)) return `Already in the business dictionary: ${itemLine(approved, rec.approved)}.`;
      // Different words for what the owner approved: a change card, the approved item stays (B4).
      return this.proposeChange(rec, 'change', approved, f, ev, need);
    }
    const open = this.draftMatch(rec, f, 'add');
    if (open) return this.mergeInto(rec, open, f, ev, false, need);
    const key = itemKey(f);
    const turned = rec.rejected.find((r) => r.key === key);
    if (turned && turned.by.includes(ev.by)) return `The owner turned "${turned.name}" down on ${turned.at.slice(0, 10)}. Send it again only with new evidence from someone else.`;
    // Gate 4: one piece of work is not enough; the owner's own words are.
    const quiet = ev.source !== 'owner';
    const draft: DraftItem = { ...f, id: this.newId('o'), op: 'add', evidence: [ev], createdAt: this.iso(), need, ...(quiet ? { quiet: true } : {}) };
    // The turned down entry stays until the draft is raised to the owner.
    const next = { ...rec, drafts: [...rec.drafts, draft], rejected: turned && !quiet ? rec.rejected.filter((r) => r !== turned) : rec.rejected };
    this.save(next);
    if (quiet) return `Kept as a draft: ${itemLine(draft, rec.approved)}. It goes to the owner once a second, separate piece of work shows it too; then send it again with that work's quote and ref. Keep working from the approved copy.`;
    this.announce(draft.id);
    return `Sent to the owner for approval: ${itemLine(draft, rec.approved)}. It is not in the business dictionary until the owner approves it; keep working from the approved copy.`;
  }

  /** Refine an open draft: better words, an alias, or more evidence. No new card. */
  private refine(p: OntologyPayload, ev: OntologyEvidence): string {
    const rec = this.read();
    const t = typeof p.target === 'string' ? p.target : typeof p.name === 'string' ? p.name : '';
    const draft = rec.drafts.find((d) => d.id === t) ?? rec.drafts.find((d) => d.kind === 'term' && termNamed(d, t)) ?? rec.drafts.find((d) => keyOf(d.name) === keyOf(t));
    if (!draft) return `No open draft "${t.slice(0, 60)}". Use "op": "add" for something new.`;
    const f: OntologyFields = { kind: draft.kind, name: draft.name };
    const definition = line(p.definition, DEFINITION_MAX);
    if (definition) f.definition = definition;
    const text = line(p.text, RULE_MAX);
    if (text) f.text = text;
    const aliases = this.aliases(p.aliases, draft.name);
    if (aliases.length) f.aliases = aliases;
    return this.mergeInto(rec, draft, f, ev, true, line(p.need, NEED_MAX));
  }

  /** More for a draft already waiting: its evidence grows, and newer words
   *  replace the older ones only when `replace` (an explicit refine). */
  private mergeInto(rec: OntologyRecord, draft: DraftItem, f: OntologyFields, ev: OntologyEvidence, replace = false, need = ''): string {
    const aliases = this.aliases([...(draft.aliases ?? []), ...(f.aliases ?? []), ...(f.kind === 'term' && keyOf(f.name) !== keyOf(draft.name) ? [f.name] : [])], draft.name);
    const next: DraftItem = {
      ...draft,
      ...(f.definition && (replace || !draft.definition) ? { definition: f.definition } : {}),
      ...(f.text && (replace || !draft.text) ? { text: f.text } : {}),
      ...(aliases.length ? { aliases } : {}),
      ...(need && (replace || !draft.need) ? { need } : {}),
      evidence: draft.evidence.some((e) => e.by === ev.by && e.quote === ev.quote) ? draft.evidence : [...draft.evidence, ev]
    };
    // Gate 4: a second, separate piece of work (another ref), or the owner's words, raises a quiet draft.
    const raise = !!draft.quiet && (ev.source === 'owner' || !draft.evidence.some((e) => e.ref === ev.ref));
    if (raise) delete next.quiet;
    const key = itemKey(draft);
    this.save({ ...rec, drafts: rec.drafts.map((d) => (d === draft ? next : d)), rejected: raise ? rec.rejected.filter((r) => r.key !== key) : rec.rejected });
    if (raise) { this.announce(draft.id); return `Sent to the owner for approval: ${draft.name}, now that more than one piece of work shows it.`; }
    return draft.quiet ? `Added to the draft: ${draft.name}. It goes to the owner once a separate piece of work shows it too.` : `Added to the draft waiting for the owner: ${draft.name}.`;
  }

  private changeApproved(op: 'change' | 'retire', p: OntologyPayload, ev: OntologyEvidence, need: string): string {
    const rec = this.read();
    const t = typeof p.target === 'string' ? p.target : typeof p.name === 'string' ? p.name : '';
    const target = rec.approved.find((i) => i.id === t) ?? this.approvedTerm(rec, t) ?? rec.approved.find((i) => keyOf(i.name) === keyOf(t));
    if (!target) return `No approved item "${t.slice(0, 60)}" in the business dictionary. Use "op": "add" for something new.`;
    if (op === 'retire') return this.proposeChange(rec, 'retire', target, { kind: target.kind, name: target.name }, ev, need);
    const f = this.fields({ ...p, kind: target.kind, name: p.name ?? target.name, subject: p.subject ?? target.subject, object: p.object ?? target.object, verb: p.verb ?? target.verb, many: p.many ?? target.many }, target.kind, rec);
    if (typeof f === 'string') return f;
    if (sameContent(f, target) && (f.kind !== 'term' || keyOf(f.definition ?? '') === keyOf(target.definition ?? ''))) return `The business dictionary already says this: ${itemLine(target, rec.approved)}.`;
    return this.proposeChange(rec, 'change', target, f, ev, need);
  }

  /** A change or retirement of an approved item: one draft per item, the
   *  approved item in force until the owner decides. */
  private proposeChange(rec: OntologyRecord, op: 'change' | 'retire', target: ApprovedItem, f: OntologyFields, ev: OntologyEvidence, need: string): string {
    const open = this.draftMatch(rec, f, op, target.id);
    if (open) return this.mergeInto(rec, open, f, ev, false, need);
    // A change adds names; the approved ones stay (ship review, final round).
    const aliases = f.kind === 'term' ? this.aliases([...(target.aliases ?? []), ...(f.aliases ?? [])], f.name) : [];
    const keep = f.kind === 'term' ? { ...(target.foundation ? { foundation: target.foundation } : {}), ...(f.type === 'other' && target.type ? { type: target.type } : {}), ...(aliases.length ? { aliases } : {}) } : {};
    const quiet = ev.source !== 'owner';
    const draft: DraftItem = { ...f, ...keep, id: this.newId('o'), op, target: target.id, evidence: [ev], createdAt: this.iso(), need, ...(quiet ? { conflict: true, quiet: true } : {}) };
    this.save({ ...rec, drafts: [...rec.drafts, draft] });
    if (quiet) return `Kept as a draft: ${op === 'retire' ? `retire "${target.name}"` : `a change to "${target.name}"`}. It goes to the owner once a second, separate piece of work shows it too. Keep following the approved words.`;
    this.announce(draft.id);
    return op === 'retire'
      ? `Sent to the owner: retire "${target.name}". Keep following it until the owner decides.`
      : `Sent to the owner: a change to "${target.name}". Keep following the approved words until the owner decides.`;
  }

  // ─── Michael ─────────────────────────────────────────────────────────────

  private toMichael(subject: string, body: string): void {
    try { this.d.tell?.(this.godId(), subject, body); } catch (e) { console.error('[ontology] tell', e); }
  }

  /** A new candidate: Michael raises its card, three a day one by one; after
   *  that they wait for one list the next day (open question 2). */
  private announce(id: string): void {
    const rec = this.read();
    const day = localDay(this.now());
    const count = rec.toldDay === day ? (rec.toldCount ?? 0) : 0;
    if (count >= ONTOLOGY_SINGLE_PER_DAY) {
      if (!rec.held.includes(id)) this.save({ ...rec, held: [...rec.held, id], toldDay: day, toldCount: count });
      return;
    }
    const draft = rec.drafts.find((d) => d.id === id);
    if (!draft) return;
    this.save({ ...rec, toldDay: day, toldCount: count + 1, drafts: rec.drafts.map((d) => (d.id === id ? { ...d, toldAt: this.iso() } : d)) });
    this.toMichael(draft.op === 'add' ? 'Business dictionary candidate' : 'Business dictionary change', `${this.describe(rec, draft)}\n\nRaise one card for it on Needs you: title it "${draft.op === 'add' ? 'New in the business dictionary' : 'Change to the business dictionary'}: ${draft.name.slice(0, 50)}", assign it to ${this.nameOf(draft.evidence[0]?.by ?? this.godId())}, and give it one humanQA entry {"kind": "ontology", "ontology": "${draft.id}", "q": "<one bold sentence on what it would add or change and why it matters to the work>", "askedAt": "<time>", "raisedBy": "${draft.evidence[0]?.by ?? this.godId()}"}. The card shows the owner the words, who said them and where; the app applies what the owner decides, so close the card as done when the answer comes.`);
  }

  /** Yesterday's held candidates, as one list card. */
  private flushHeld(): void {
    const rec = this.read();
    const day = localDay(this.now());
    if (!rec.held.length || rec.toldDay === day) return;
    const ids = rec.held.filter((id) => rec.drafts.some((d) => d.id === id));
    this.save({ ...rec, held: [], toldDay: day, toldCount: 0, drafts: rec.drafts.map((d) => (ids.includes(d.id) ? { ...d, toldAt: this.iso() } : d)) });
    if (!ids.length) return;
    const rows = ids.map((id) => `- ${this.describe(rec, rec.drafts.find((d) => d.id === id)!)}`);
    this.toMichael('Business dictionary candidates', `${ids.length} more items wait for the owner's approval:\n${rows.join('\n')}\n\nRaise one card for all of them on Needs you: title it "Business dictionary: ${ids.length} to approve", assign it to yourself, and give it one humanQA entry {"kind": "ontology", "ontology": ${JSON.stringify(ids)}, "q": "<one bold sentence naming what they cover>", "askedAt": "<time>", "raisedBy": "${this.godId()}"}. The app applies what the owner decides on each; close the card as done when the answer comes.`);
  }

  private describe(rec: OntologyRecord, d: DraftItem): string {
    const target = d.target ? rec.approved.find((i) => i.id === d.target) : undefined;
    const what = d.op === 'retire' ? `Retire "${target?.name ?? d.name}"` : d.op === 'change' && target ? `Change "${itemLine(target, rec.approved)}" to "${itemLine(d, rec.approved)}"` : `${d.kind === 'term' ? 'Term' : d.kind === 'rule' ? 'Rule' : 'Relationship'}: ${itemLine(d, rec.approved)}`;
    const e = d.evidence[0];
    const refs = new Set(d.evidence.map((x) => x.ref)).size;
    return `${what} (${d.id}). Needed for: ${d.need ?? 'not given'}. From ${e ? `${this.nameOf(e.by)} (${e.source === 'owner' ? "the owner's words" : e.source === 'michael' ? 'you' : 'seen at work'}), "${e.quote}", ref ${e.ref}` : 'no evidence'}${refs > 1 ? `, and ${refs - 1} more piece${refs > 2 ? 's' : ''} of work` : ''}.`;
  }

  /** Once, after the dictionary ships: Michael asks each member for what it
   *  already knows (open question 3). Offices asked before the members were
   *  pointed to the checks got nothing back (the members looked in
   *  PROTOCOL.md, found no format and were told to hold): when that ask left
   *  the dictionary empty, it goes out once more (round 2, owner 2026-12-07). */
  private firstFill(): void {
    const rec = this.read();
    if ((rec.firstFillRound ?? 0) >= FIRST_FILL_ROUND) return;
    const again = !!rec.firstFillAt;
    const empty = !rec.approved.length && !rec.drafts.length && !rec.history.length && !rec.rejected.length && !rec.held.length;
    if (again && !empty) { this.save({ ...rec, firstFillRound: FIRST_FILL_ROUND }); return; }
    const members = this.d.members?.() ?? [];
    if (!members.length) return;
    this.save({ ...rec, firstFillAt: again ? rec.firstFillAt : this.iso(), firstFillRound: FIRST_FILL_ROUND });
    const names = members.map((m) => this.nameOf(m)).join(', ');
    const where = 'the five checks (a value goes to the foundations; a kind of thing, not one particular message or step or a screen of this app; a named need; ours, not generic; seen in the work) and the message format are in the paragraph of their instructions that starts "Business dictionary:", and PROTOCOL.md shows the format under "Messages the app answers"';
    if (!again) {
      this.toMichael('Business dictionary: first fill', `The office now keeps a business dictionary: what words mean in this business, how they relate, and the rules that hold, each approved by the owner. Ask each team member once (${names}) to send "ontology" the terms and rules their work already relies on, from their own memory and files, and only those that pass the five checks, each with its need, quote and source. Tell them where: ${where}. One message to each; no reply is needed. The app sends the candidates to you as they come.`);
      return;
    }
    this.toMichael('Business dictionary: ask the team again', `When the team was asked for its business dictionary terms, nothing came back: the members could not find the checks or the message format, and were told to hold. Both were there all along: ${where}. Ask each team member once more (${names}) to send "ontology" the terms and rules their work already relies on that pass the five checks, each with its need, quote and source, and to drop any note that says to wait for the app. One message to each; no reply is needed. If you raised a card telling the owner the instructions were missing, withdraw it with "dismissedAt" and "dismissedReason": nothing was missing.`);
  }

  // ─── The owner ───────────────────────────────────────────────────────────

  /** The owner's decision on a card. `fields` are the owner's edits; `into` the term a merge joins. */
  decide(draftId: unknown, action: unknown, fields?: OwnerFields, into?: unknown): { ok: true } | { ok: false; error: OntologyError } {
    if (!this.file()) return { ok: false, error: 'no-office' };
    if (this.unreadableNow()) return { ok: false, error: 'unknown' };
    const rec = this.read();
    const draft = rec.drafts.find((d) => d.id === draftId);
    if (!draft) return { ok: false, error: 'gone' };
    const drafts = rec.drafts.filter((d) => d !== draft);
    const held = rec.held.filter((h) => h !== draft.id);
    const at = this.iso();
    if (action === 'reject') {
      // A turned down change or retirement leaves the approved item as it is;
      // only a new item's name goes on the turned down list (ship review).
      if (draft.op !== 'add') { this.save({ ...rec, drafts, held }); return { ok: true }; }
      const key = itemKey(draft);
      const by = [...new Set(draft.evidence.map((e) => e.by))];
      const why = line(fields?.why, WHY_MAX);
      this.save({ ...rec, drafts, held, rejected: [...rec.rejected.filter((r) => r.key !== key), { key, name: draft.name, at, by, ...(why ? { why } : {}) }] });
      return { ok: true };
    }
    if (action === 'merge') {
      const target = rec.approved.find((i) => i.id === into && i.kind === 'term');
      if (draft.kind !== 'term' || draft.op !== 'add' || !target) return { ok: false, error: 'invalid' };
      const aliases = this.aliases([...(target.aliases ?? []), draft.name, ...(draft.aliases ?? [])], target.name);
      this.save(this.replaceApproved({ ...rec, drafts, held }, target, { ...target, aliases, evidence: [...target.evidence, ...draft.evidence] }, 'changed'));
      this.publishSoon();
      return { ok: true };
    }
    if (action !== 'approve') return { ok: false, error: 'invalid' };
    const edited = this.ownerEdits(draft, fields);
    if (typeof edited === 'string') return { ok: false, error: 'invalid' };
    let next: OntologyRecord = { ...rec, drafts, held };
    if (draft.op === 'add') {
      if (draft.kind === 'relation' && !(rec.approved.some((i) => i.id === draft.subject) && rec.approved.some((i) => i.id === draft.object))) return { ok: false, error: 'invalid' };
      // Never two approved items with one name: the owner merges instead (ship review).
      if (this.approvedMatch(rec, { ...draft, ...edited } as OntologyFields)) return { ok: false, error: 'invalid' };
      const { op: _op, target: _t, createdAt: _c, toldAt: _told, conflict: _conf, ...item } = { ...draft, ...edited };
      next = { ...next, approved: [...next.approved, { ...item, id: this.newId('a'), approvedAt: at, version: 1 }] };
    } else {
      const target = rec.approved.find((i) => i.id === draft.target);
      if (!target) return { ok: false, error: 'gone' };
      if (draft.op === 'retire') next = this.retire(next, target);
      else {
        const { op: _op, target: _t, createdAt: _c, toldAt: _told, conflict: _conf, id: _id, ...all } = { ...draft, ...edited };
        // Only what the change says: a field the card's form left empty keeps
        // the approved item's own (ship review, final round).
        const fresh = Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length))) as typeof all;
        if (target.kind === 'term' && fresh.name && rec.approved.some((i) => i.id !== target.id && i.kind === 'term' && termNamed(i, fresh.name))) return { ok: false, error: 'invalid' };
        next = this.replaceApproved(next, target, { ...target, ...fresh, evidence: [...target.evidence, ...draft.evidence] }, 'changed');
      }
    }
    this.save(next);
    this.publishSoon();
    return { ok: true };
  }

  /** The owner's edits, checked against the item's kind; a string is why not. */
  private ownerEdits(item: OntologyFields, f?: OwnerFields): Partial<OntologyFields> | string {
    if (!f) return {};
    const out: Partial<OntologyFields> = {};
    if (f.name !== undefined) { const n = line(f.name, NAME_MAX); if (!n) return 'empty'; out.name = n; }
    if (item.kind === 'term') {
      if (f.definition !== undefined) { const d = line(f.definition, DEFINITION_MAX); if (d) out.definition = d; else out.definition = undefined; }
      if (f.aliases !== undefined) out.aliases = this.aliases(f.aliases, out.name ?? item.name);
      if (f.type !== undefined && line(f.type, 40)) { const t = line(f.type, 40).toLowerCase(); out.type = (SEED_TYPES as readonly string[]).includes(t) ? t : 'other'; }
    }
    if (item.kind === 'rule' && f.text !== undefined) { const t = line(f.text, RULE_MAX); if (!t) return 'empty'; out.text = t; if (f.name === undefined) out.name = t.slice(0, NAME_MAX); }
    if (item.kind === 'relation') {
      if (f.verb !== undefined) { const v = line(f.verb, 40); if (!v) return 'empty'; out.verb = v; }
      if (typeof f.many === 'boolean') out.many = f.many;
    }
    return out;
  }

  private replaceApproved(rec: OntologyRecord, target: ApprovedItem, next: ApprovedItem, why: PastItem['why']): OntologyRecord {
    const past: PastItem = { ...target, until: this.iso(), why };
    return { ...rec, approved: rec.approved.map((i) => (i.id === target.id ? { ...next, id: target.id, approvedAt: this.iso(), version: target.version + 1 } : i)), history: [...rec.history, past] };
  }

  /** Retire an item; relationships and rules that only stood on a retired term go with it. */
  private retire(rec: OntologyRecord, target: ApprovedItem): OntologyRecord {
    const until = this.iso();
    const gone = new Set([target.id]);
    if (target.kind === 'term') {
      for (const i of rec.approved) if (i.kind === 'relation' && (i.subject === target.id || i.object === target.id)) gone.add(i.id);
    }
    const approved = rec.approved
      .filter((i) => !gone.has(i.id))
      .map((i) => (i.kind === 'rule' && i.appliesTo?.includes(target.id) ? { ...i, appliesTo: i.appliesTo.filter((x) => x !== target.id) } : i));
    const past = rec.approved.filter((i) => gone.has(i.id)).map((i): PastItem => ({ ...i, until, why: 'retired' }));
    // A draft about a retired item has nothing left to change.
    const drafts = rec.drafts.filter((d) => !(d.target && gone.has(d.target)) && !(d.kind === 'relation' && (gone.has(d.subject ?? '') || gone.has(d.object ?? ''))));
    return { ...rec, approved, drafts, history: [...rec.history, ...past] };
  }

  /** The owner adds an item in Settings: approved at once (the owner is the approver). */
  ownerAdd(kind: unknown, fields: OwnerFields & { subject?: unknown; object?: unknown; appliesTo?: unknown; foundation?: unknown }): { ok: true; id: string } | { ok: false; error: OntologyError } {
    if (!this.file()) return { ok: false, error: 'no-office' };
    if (this.unreadableNow()) return { ok: false, error: 'unknown' };
    const k = (['term', 'relation', 'rule'] as const).find((x) => x === kind);
    if (!k) return { ok: false, error: 'invalid' };
    const rec = this.read();
    const f = this.fields({ ...fields, kind: k }, k, rec);
    if (typeof f === 'string') return { ok: false, error: 'invalid' };
    if (this.approvedMatch(rec, f)) return { ok: false, error: 'invalid' };
    const id = this.newId('a');
    const ev: OntologyEvidence = { by: 'owner', source: 'owner', ref: OWNER_REF, quote: 'Added by the owner', at: this.iso() };
    this.save({ ...rec, approved: [...rec.approved, { ...f, id, evidence: [ev], approvedAt: this.iso(), version: 1 }] });
    this.publishSoon();
    return { ok: true, id };
  }

  /** The owner edits or renames an approved item in Settings. */
  ownerEdit(id: unknown, fields: OwnerFields): { ok: true } | { ok: false; error: OntologyError } {
    if (!this.file()) return { ok: false, error: 'no-office' };
    if (this.unreadableNow()) return { ok: false, error: 'unknown' };
    const rec = this.read();
    const target = rec.approved.find((i) => i.id === id);
    if (!target) return { ok: false, error: 'gone' };
    const edited = this.ownerEdits(target, fields);
    if (typeof edited === 'string') return { ok: false, error: 'invalid' };
    const next = { ...target, ...edited };
    if (target.kind === 'relation') next.name = `${this.approvedTerm(rec, next.subject)?.name ?? ''} ${next.verb} ${next.many ? 'many' : 'one'} ${this.approvedTerm(rec, next.object)?.name ?? ''}`.trim().slice(0, NAME_MAX);
    if (target.kind === 'term' && rec.approved.some((i) => i.id !== target.id && i.kind === 'term' && termNamed(i, next.name))) return { ok: false, error: 'invalid' };
    this.save(this.replaceApproved(rec, target, next, 'changed'));
    this.publishSoon();
    return { ok: true };
  }

  ownerRetire(id: unknown): { ok: true } | { ok: false; error: OntologyError } {
    if (!this.file()) return { ok: false, error: 'no-office' };
    if (this.unreadableNow()) return { ok: false, error: 'unknown' };
    const rec = this.read();
    const target = rec.approved.find((i) => i.id === id);
    if (!target) return { ok: false, error: 'gone' };
    this.save(this.retire(rec, target));
    this.publishSoon();
    return { ok: true };
  }

  /** Two terms are one: `from` becomes an alias of `into`, and what pointed at it points at `into`. */
  ownerMerge(fromId: unknown, intoId: unknown): { ok: true } | { ok: false; error: OntologyError } {
    if (!this.file()) return { ok: false, error: 'no-office' };
    if (this.unreadableNow()) return { ok: false, error: 'unknown' };
    const rec = this.read();
    const from = rec.approved.find((i) => i.id === fromId && i.kind === 'term');
    const into = rec.approved.find((i) => i.id === intoId && i.kind === 'term');
    if (!from || !into || from === into) return { ok: false, error: 'invalid' };
    const until = this.iso();
    const swap = (x?: string): string | undefined => (x === from.id ? into.id : x);
    let next: OntologyRecord = {
      ...rec,
      approved: rec.approved.filter((i) => i !== from).map((i) => ({
        ...i,
        ...(i.subject ? { subject: swap(i.subject) } : {}),
        ...(i.object ? { object: swap(i.object) } : {}),
        ...(i.appliesTo ? { appliesTo: [...new Set(i.appliesTo.map((x) => swap(x)!))] } : {})
      })),
      drafts: rec.drafts.filter((d) => d.target !== from.id).map((d) => ({
        ...d,
        ...(d.subject ? { subject: swap(d.subject) } : {}),
        ...(d.object ? { object: swap(d.object) } : {}),
        ...(d.appliesTo ? { appliesTo: [...new Set(d.appliesTo.map((x) => swap(x)!))] } : {})
      })),
      history: [...rec.history, { ...from, until, why: 'merged' }]
    };
    const target = next.approved.find((i) => i.id === into.id)!;
    const aliases = this.aliases([...(into.aliases ?? []), from.name, ...(from.aliases ?? [])], into.name);
    next = this.replaceApproved(next, target, { ...target, aliases, evidence: [...into.evidence, ...from.evidence], ...(!into.foundation && from.foundation ? { foundation: from.foundation } : {}) }, 'changed');
    this.save(next);
    this.publishSoon();
    return { ok: true };
  }

  // ─── Company foundations (F1) ────────────────────────────────────────────

  /** The approved words a foundation question's answer must not contradict:
   *  the rules on its term. A term's meaning alone holds no value, so a
   *  question with no rules is never held. */
  rulesFor(question: FoundationId): string[] {
    // Throws while the file cannot be read, so Foundations holds the answer
    // for Michael instead of reading "no rules" (ship review).
    if (this.unreadableNow()) throw new Error('the business dictionary could not be read');
    const rec = this.read();
    const terms = rec.approved.filter((i) => i.kind === 'term' && (i.foundation === question || (FOUNDATION_TERMS[question] && termNamed(i, FOUNDATION_TERMS[question]!))));
    if (!terms.length) return [];
    const ids = new Set(terms.map((t) => t.id));
    return rec.approved.filter((i) => i.kind === 'rule' && (i.appliesTo ?? []).some((x) => ids.has(x))).map((r) => r.text || r.name);
  }

  // ─── The copy ────────────────────────────────────────────────────────────

  publishSoon(delay = this.d.publishDelayMs ?? 5000): void {
    if (!this.d.publish) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; this.publishNow(); }, delay);
    (this.timer as { unref?: () => void }).unref?.();
  }

  publishNow(): void {
    if (!this.d.publish || !this.file() || this.unreadableNow()) return;
    const rec = this.read();
    // Nothing approved and no copy of its own (a broken file was set aside):
    // never publish an empty copy over the last good one (ship review).
    if (!rec.approved.length && !rec.publishedId) return;
    const text = this.document();
    const present = !rec.publishedId || !this.d.exists || this.d.exists(rec.publishedId);
    if (rec.publishedId && rec.publishedText === text && present) return;
    try {
      const id = this.d.publish(text, rec.publishedId);
      if (id) this.save({ ...this.read(), publishedId: id, publishedText: text });
    } catch (e) { console.error('[ontology] publish', e); }
  }
}

/** What publishing the copy needs from company knowledge. */
export interface OntologyCopyStore {
  ingestText: (text: string, opts: { title?: string; tags?: string[] }) => { docId?: string } | unknown;
  list: () => Array<{ id: string; tags?: unknown }>;
  remove: (id: string) => unknown;
}

/** Publish the Business dictionary copy: one copy in the store, every older one removed. */
export function publishOntologyCopy(store: OntologyCopyStore, text: string, changed?: () => void): string | undefined {
  const r = store.ingestText(text, { title: ONTOLOGY_TITLE, tags: [ONTOLOGY_TAG] }) as { docId?: string } | undefined;
  // No new copy, no removal: the last good copy stays (ship review).
  if (!r?.docId) return undefined;
  for (const d of store.list()) {
    if (d.id !== r?.docId && isOntologyDoc(d)) { try { store.remove(d.id); } catch { /* gone already */ } }
  }
  try { changed?.(); } catch { /* the next pass indexes it */ }
  return r?.docId;
}
