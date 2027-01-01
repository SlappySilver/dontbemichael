import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { PhoneAlert } from '../../shared/phoneApi';
import { buildSnapshot, type PhoneAsk } from './phoneSnapshot';

/**
 * Tells the owner's phone that someone asks something, from what the PC itself
 * knows (the task file, the waiting requests): never from the office window, so
 * it works with it closed and with no phone connected. What exists at the first
 * look is the starting line: no alert for it. The line and the last alerts live
 * in a small file, so a restart sends nothing twice. Nothing runs while
 * `tick(false)` is told no phone is paired. No electron imports, so tests run it
 * for real.
 */

const KEEP = 50;
const MAX_AGE_MS = 24 * 3600_000;
/** The file is rewritten at least this often while nothing changes, so its age says how long the app was away. */
const REFRESH_MS = 3600_000;

interface State { v: 1; line: boolean; at: number; last: string; seen: { question: string[] }; alerts: PhoneAlert[] }
export interface AlertDeps {
  path: string;
  registry: () => Array<{ id: string; name: string }>;
  tasks: () => unknown[];
  asks?: () => PhoneAsk[];
  now?: () => number;
}

const fresh = (): State => ({ v: 1, line: false, at: 0, last: '', seen: { question: [] }, alerts: [] });
const first = (s: string, n = 100): string => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

export class PhoneAlerts {
  private st: State = fresh();
  private subs = new Set<(a: PhoneAlert) => void>();
  private wasActive = false;
  private idle = false;
  private saved = '';

  constructor(private d: AlertDeps) {
    try {
      const j = JSON.parse(readFileSync(d.path, 'utf8')) as Partial<State>;
      if (j && j.v === 1 && j.seen && Array.isArray(j.alerts)) this.st = { ...fresh(), ...j, seen: { question: j.seen.question ?? [] } } as State;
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

  /** Look again. `active` = Phone view is on and a phone is paired; otherwise nothing is read at all. */
  tick(active: boolean): void {
    if (!active) { if (this.wasActive) this.idle = true; return; }
    try { this.look(); } catch (e) { console.error('[phone] alerts:', e); }
    this.wasActive = true;
  }

  private look(): void {
    const t = this.now();
    const tasks = this.d.tasks();
    const { questions } = buildSnapshot({ officeName: '', registry: this.d.registry(), tasks, asks: this.d.asks?.() });
    const s = this.st;
    const ids = questions.map((q) => q.id);
    // An empty board where there was one is a file that could not be read just now: old questions must not count as new when it is back.
    const now = tasks.length ? ids : [...new Set([...s.seen.question.filter((id) => !id.startsWith('ask:')), ...ids])];
    // First look, a look after the phone side was off, or a file older than a day: what exists is the starting line.
    if (!s.line || this.idle || t - s.at > MAX_AGE_MS) {
      s.seen = { question: now };
      s.line = true; this.idle = false;
      return this.save(true);
    }
    const q = questions.filter((x) => !s.seen.question.includes(x.id));
    if (q.length === 1) this.emit(q[0].from ? `${q[0].from} asks` : 'A question for you', first(q[0].q) || 'Someone has a question for you');
    else if (q.length) this.emit('Questions for you', `${q.length} questions are waiting for you`);
    s.seen = { question: now };
    this.save(false);
  }

  private emit(title: string, body: string): void {
    const t = this.now();
    // Grows with time, as text of one width, and never repeats.
    const id = String(Math.max(t, (Number(this.st.last) || 0) + 1)).padStart(15, '0');
    const a: PhoneAlert = { id, kind: 'question', title, body, at: new Date(t).toISOString(), place: 'questions' };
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
