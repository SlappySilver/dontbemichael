import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { PhoneAlert, PhoneAlertKind } from '../../shared/phoneApi';
import { buildSnapshot, words } from './phoneSnapshot';

/**
 * Works out the alerts the owner's phone may show, from what the PC itself
 * knows (the task file, the dock, the not reporting watch, a terminal that
 * ended): never from the office window, so it works with it closed and with no
 * phone connected. What exists at the first look is the starting line: no
 * alert for it. The line and the last alerts live in a small file, so a
 * restart sends nothing twice. Nothing runs while `tick(false)` is told no
 * phone is paired. No electron imports, so tests run it for real.
 */

const KEEP = 50;
const MAX_AGE_MS = 24 * 3600_000;
/** The file is rewritten at least this often while nothing changes, so its age says how long the app was away. */
const REFRESH_MS = 3600_000;
const SEEN_MAX = 300;

type Seen = Record<'question' | 'done' | 'blocked' | 'reply', string[]>;
interface State { v: 1; line: boolean; at: number; last: string; seen: Seen; alerts: PhoneAlert[] }
export interface AlertDeps {
  path: string;
  registry: () => Array<{ id: string; name: string }>;
  tasks: () => unknown[];
  dock: () => Array<{ kind: string; id: string; text: string; at: string }>;
  now?: () => number;
}

const fresh = (): State => ({ v: 1, line: false, at: 0, last: '', seen: { question: [], done: [], blocked: [], reply: [] }, alerts: [] });
const first = (s: string, n = 100): string => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

export class PhoneAlerts {
  private st: State = fresh();
  private subs = new Set<(a: PhoneAlert) => void>();
  /** Workers that ended or stopped reporting since the last look: one entry per occurrence. */
  private events: string[] = [];
  /** Finished at the last look for the first time: the app may still pull a card back to be checked. */
  private justDone = new Set<string>();
  private wasActive = false;
  private idle = false;
  private saved = '';

  constructor(private d: AlertDeps) {
    try {
      const j = JSON.parse(readFileSync(d.path, 'utf8')) as Partial<State>;
      if (j && j.v === 1 && j.seen && Array.isArray(j.alerts)) this.st = { ...fresh(), ...j, seen: { ...fresh().seen, ...j.seen } } as State;
    } catch { /* no file or a damaged one: a starting line again */ }
    this.saved = JSON.stringify({ ...this.st, at: 0 });
  }
  private now(): number { return this.d.now?.() ?? Date.now(); }

  /** Alerts after `after` (none without it): the ones a phone missed while it was away. */
  since(after: string | undefined): PhoneAlert[] {
    if (!after) return [];
    // A phone that remembers a later id than this PC (the file was lost, or the clock was set back): count on from there, or it would hear nothing until the clock passes it.
    if (after > this.st.last && /^0\d{14}$/.test(after)) { this.st.last = after; this.save(true); }
    const t = this.now() - MAX_AGE_MS;
    return this.st.alerts.filter((a) => a.id > after && Date.parse(a.at) >= t);
  }
  /** Where a phone that has seen nothing yet starts from. */
  last(): string { return this.st.last || '0'.repeat(15); }
  subscribe(fn: (a: PhoneAlert) => void): () => void { this.subs.add(fn); return () => { this.subs.delete(fn); }; }

  /** A worker's terminal ended without anyone asking (not an owner, Michael, phone, closing or quit stop). */
  noteEnded(agentId: string): void { if (this.wasActive) this.events.push(agentId); }
  /** The not reporting watch opened an episode for a worker. */
  noteSilent(agentId: string): void { if (this.wasActive) this.events.push(agentId); }

  /** Look again. `active` = Phone view is on and a phone is paired; otherwise nothing is read at all. */
  tick(active: boolean): void {
    if (!active) { if (this.wasActive) this.idle = true; this.events = []; return; }
    try { this.look(); } catch (e) { console.error('[phone] alerts:', e); }
    this.wasActive = true;
  }

  private look(): void {
    const t = this.now();
    const registry = this.d.registry();
    const snap = buildSnapshot({ officeName: '', live: null, registry, tasks: this.d.tasks(), dock: this.d.dock() });
    const asking = new Set(snap.questions.map((q) => q.taskId));
    const cur: Seen = {
      question: snap.questions.map((q) => q.id),
      done: snap.tasks.filter((x) => x.status === 'done').map((x) => x.id),
      // A card that is blocked because it asks the owner something is a question, not stuck.
      blocked: snap.tasks.filter((x) => x.status === 'blocked' && !asking.has(x.id)).map((x) => x.id),
      reply: snap.messages.filter((m) => m.from === 'michael').map((m) => m.id)
    };
    const s = this.st;
    // An empty board where there was one is a file that could not be read just now: finished cards must not count as new when it is back.
    if (!snap.tasks.length) { cur.question = s.seen.question; cur.done = s.seen.done; cur.blocked = s.seen.blocked; }
    // First look, a look after the phone side was off, or a file older than a day: what exists is the starting line.
    if (!s.line || this.idle || t - s.at > MAX_AGE_MS) {
      s.seen = { question: cur.question, done: cur.done, blocked: cur.blocked, reply: cur.reply };
      s.line = true; this.idle = false; this.events = []; this.justDone.clear();
      return this.save(true);
    }
    const isNew = (k: keyof Seen): string[] => cur[k].filter((id) => !s.seen[k].includes(id));
    const young = (at: string | undefined): boolean => !at || t - Date.parse(at) < MAX_AGE_MS;
    const q = snap.questions.filter((x) => isNew('question').includes(x.id) && young(x.askedAt));
    const finished = isNew('done');
    const done = snap.tasks.filter((x) => finished.includes(x.id) && this.justDone.has(x.id));
    this.justDone = new Set(finished.filter((id) => !this.justDone.has(id)));
    const blocked = snap.tasks.filter((x) => isNew('blocked').includes(x.id));
    const reply = snap.messages.filter((m) => isNew('reply').includes(m.id) && young(m.at));
    const ended = [...new Set(this.events)]; this.events = [];
    const name = (id: string): string => words(registry.find((a) => a.id === id)?.name, 60) || 'A worker';

    if (q.length) this.emit('question', q.length === 1 ? 'A question for you' : 'Questions for you', q.length === 1 ? first(q[0].q) || 'Someone has a question for you' : `${q.length} questions are waiting for you`, 'questions');
    if (done.length) {
      const title = done.length === 1 && done[0].title !== done[0].id ? first(done[0].title) : '';
      this.emit('done', done.length === 1 ? 'Job finished' : 'Jobs finished', done.length === 1 ? title || 'A job is finished' : `${done.length} jobs are finished`, 'tasks');
    }
    const n = blocked.length + ended.length;
    if (n) {
      const one = n === 1 ? (ended.length ? `${name(ended[0])} is stuck` : `${blocked[0].title !== blocked[0].id ? first(blocked[0].title) : 'A job'} is blocked`) : '';
      this.emit('stuck', 'Something is stuck', one || `${n} ${blocked.length ? 'things' : 'workers'} are stuck`, ended.length ? 'office' : 'tasks');
    }
    if (reply.length) this.emit('reply', 'Michael replied', reply.length === 1 ? first(reply[0].text) || 'Michael answered you' : `Michael sent ${reply.length} replies`, 'michael');

    s.seen = { question: cur.question, done: cur.done.filter((id) => !this.justDone.has(id)), blocked: cur.blocked, reply: [...new Set([...s.seen.reply, ...cur.reply])].slice(-SEEN_MAX) };
    this.save(false);
  }

  private emit(kind: PhoneAlertKind, title: string, body: string, place: PhoneAlert['place']): void {
    const t = this.now();
    // Grows with time, as text of one width, and never repeats.
    const id = String(Math.max(t, (Number(this.st.last) || 0) + 1)).padStart(15, '0');
    const a: PhoneAlert = { id, kind, title, body, at: new Date(t).toISOString(), place };
    this.st.last = id;
    this.st.alerts = [...this.st.alerts.filter((x) => t - Date.parse(x.at) < MAX_AGE_MS), a].slice(-KEEP);
    for (const fn of [...this.subs]) { try { fn(a); } catch { /* a closed phone */ } }
  }

  private save(force: boolean): void {
    const t = this.now();
    const body = JSON.stringify({ ...this.st, at: 0 });
    if (!force && body === this.saved && t - this.st.at < REFRESH_MS) return;
    this.st.at = t;
    this.saved = body;
    try {
      if (!existsSync(dirname(this.d.path))) mkdirSync(dirname(this.d.path), { recursive: true });
      writeFileSync(`${this.d.path}.tmp`, JSON.stringify(this.st));
      renameSync(`${this.d.path}.tmp`, this.d.path);
    } catch (e) { console.error('[phone] alerts file:', e); }
  }
}
