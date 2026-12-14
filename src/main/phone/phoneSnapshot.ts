import { createHash } from 'node:crypto';
import { cleanFloorSpots } from '../../shared/floorSpots';
import { questionDigest } from './phoneAnswer';
import { readAskShape, openAskIndexes } from '../../shared/askMeRouting';
import type { PhoneLive, PhoneMember, PhoneMessage, PhoneOption, PhoneQuestion, PhoneSnapshot, PhoneTask, PhoneTaskStatus } from '../../shared/phoneApi';

/**
 * Builds what the phone may see, field by field. Nothing is copied over whole:
 * every value is picked, cut, and kept off the phone if it looks like a path or
 * a secret. No electron or file access here, so tests load it directly.
 */

/** What the desktop window tells us about one member (usePhoneBridge). */
export interface LiveMember {
  id: string; name: string; role: string; character: string;
  status: string; action: string; isGod?: boolean; paused?: boolean;
}
export interface SnapshotInput {
  officeName: string;
  /** Null while the desktop window has not reported yet. */
  live: LiveMember[] | null;
  /** Is the office window open on the PC? */
  windowOpen?: boolean;
  registry: Array<{ id: string; name: string; role?: string; isGod?: boolean; archived?: boolean; isAssistant?: boolean }>;
  tasks: unknown[];
  /** Michael's conversation with the owner (hive.ownerConversationView items). */
  dock: Array<{ kind: string; id: string; text: string; at: string }>;
  /** The dragged cubicle spots; anything not allowed is left off. */
  floorSpots?: unknown;
}

const WORDS_MAX = 240;
// A path goes up to its last separator with its spaces, then to the file's extension or the next space.
const DRIVE = /(?:file:\/\/\/?)?(?<![A-Za-z])[A-Za-z]:[\\/](?:[^\\/:*?"<>|\n]*[\\/])*(?:[^\\/:*?"<>|\n.]{0,60}\.[A-Za-z0-9]{1,5}\b|[^\s\\/:*?"<>|]*)/g;
const SHARE = /\\\\[\w.$-]+(?:\\[^\\/:*?"<>|\n]*)*\\(?:[^\\/:*?"<>|\n.]{0,60}\.[A-Za-z0-9]{1,5}\b|[^\s\\/:*?"<>|]*)/g;
const UNIX = /(?<![\w/.:])(?:~|\/(?:home|users|etc|var|tmp|opt|mnt|root|usr|private|c|d))\/[^\s"'<>|]*/gi;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const KEYS = /\bbearer\s+[\w.~+/=-]{8,}|\b(?:sk|pk|rk|ghp|gho|ghs|glpat|xox[a-z]|github_pat)[-_][\w-]{8,}|\bAKIA[0-9A-Z]{12,}|\bAIza[\w-]{20,}|\beyJ[\w-]{6,}(?:\.[\w-]+)*/gi;
/** "password: hunter2", "API_KEY=abc123": the value goes, when it looks like one ("Token: fix refresh" stays). */
const NAMED = /\b((?:[\w-]*(?:password|passcode|passwd|pwd|secret|token|api[_ -]?key))\s*(?:[:=]|\bis\b)\s*)["']?(?=[^\s"']*[\d!@#$%^&*])[^\s"']{4,}/gi;

/** A long run of letters and digits mixed like a key. A long readable name with dashes in it is not one. */
const keyLike = (run: string): boolean =>
  run.split(/[-_]/).some((p) => p.length >= 12 && ((/\d/.test(p) && /[A-Za-z]/.test(p)) || (/[a-z]/.test(p) && /[A-Z]{2}/.test(p))));

function blank(s: string): string {
  return s.replace(DRIVE, '[file]').replace(SHARE, '[file]').replace(UNIX, '[file]').replace(KEYS, '[hidden]').replace(NAMED, '$1[hidden]')
    .replace(EMAIL, '[email address]').replace(/[A-Za-z0-9_-]{24,}/g, (run) => (keyLike(run) ? '[hidden]' : run));
}

/** Words for the phone, cut to a length, with paths, keys and mail addresses blanked out. `lines` keeps the line breaks. */
export function words(v: unknown, max = WORDS_MAX, lines = false): string {
  if (typeof v !== 'string') return '';
  const flat = lines ? v.replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/\n{3,}/g, '\n\n') : v.replace(/\s+/g, ' ');
  const s = blank(flat.trim());
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** A short line for the phone, or '' if anything in it had to be blanked out. */
export function safeLine(v: unknown, max = 120): string {
  if (typeof v !== 'string') return '';
  const s = v.replace(/\s+/g, ' ').trim();
  return blank(s) === s ? words(s, max) : '';
}

/** A moment in time, or nothing: whatever else stands in the field stays on the PC. */
const moment = (v: unknown): string => { const t = typeof v === 'string' ? Date.parse(v) : NaN; return Number.isNaN(t) ? '' : new Date(t).toISOString(); };

const LIVE: Record<string, PhoneLive> = { working: 'working', idle: 'idle', waiting: 'waiting', blocked: 'blocked', paused: 'paused' };
const TASK_STATUS = new Set(['todo', 'doing', 'waiting', 'blocked', 'done']);
const isChecking = (t: Record<string, unknown>): boolean => t.status === 'doing' && (t.audit as { state?: unknown } | undefined)?.state === 'checking';

const opts = (list: Array<{ label: string; note?: string; recommended?: boolean }>): PhoneOption[] =>
  list.map((o) => ({ label: words(o.label, 200), ...(o.note ? { note: words(o.note, 300) } : {}), ...(o.recommended ? { recommended: true } : {}) }));

export function buildSnapshot(i: SnapshotInput): PhoneSnapshot {
  const tasksRaw = (i.tasks ?? []).filter((t): t is Record<string, unknown> => !!t && typeof t === 'object' && typeof (t as { id?: unknown }).id === 'string');
  const tasks: PhoneTask[] = tasksRaw.map((t) => {
    const status = isChecking(t) ? 'checking' : TASK_STATUS.has(t.status as string) ? (t.status as PhoneTaskStatus) : 'todo';
    return {
      id: String(t.id).slice(0, 80), title: words(t.title, 120) || words(t.id, 80), status,
      ...(typeof t.assignee === 'string' ? { assignee: t.assignee.slice(0, 80) } : {}),
      ...(typeof t.waitingOn === 'string' && words(t.waitingOn, 80) ? { waitingOn: words(t.waitingOn, 80) } : {}),
      ...(status === 'done' && typeof t.result === 'string' && words(t.result, 160) ? { result: words(t.result, 160) } : {})
    };
  });
  const titleOf = new Map(tasks.map((t) => [t.id, t.title]));
  const doingBy = new Map<string, PhoneTask>();
  for (const t of tasks) if (t.status === 'doing' && t.assignee && !doingBy.has(t.assignee)) doingBy.set(t.assignee, t);

  const base = i.live ?? i.registry.filter((a) => !a.archived && !a.isAssistant).map((a): LiveMember => ({
    id: a.id, name: a.name, role: a.role ?? '', character: 'default', status: 'offline', action: '', isGod: a.isGod
  }));
  const members: PhoneMember[] = base.map((m) => {
    const t = doingBy.get(m.id);
    const live: PhoneLive = m.paused ? 'paused' : LIVE[m.status] ?? 'offline';
    return {
      id: m.id.slice(0, 80), name: words(m.name, 60) || words(m.id, 60), role: words(m.role, 80), look: safeLine(m.character, 40) || 'default', live,
      doing: live === 'working' ? safeLine(m.action) : '',
      ...(t ? { taskTitle: t.title, taskId: t.id } : {}),
      ...(m.isGod ? { boss: true } : {})
    };
  });
  const nameOf = new Map(members.map((m) => [m.id, m.name]));

  const questions: PhoneQuestion[] = [];
  for (const t of tasksRaw) {
    const qa = (t as { humanQA?: unknown }).humanQA;
    if (!Array.isArray(qa)) continue;
    for (const index of openAskIndexes(qa as never)) {
      const e = qa[index] as Record<string, unknown>;
      // Reports and notices are not questions to answer.
      if (typeof e.q !== 'string' || e.kind === 'report' || e.kind === 'foundation' || typeof e.noticeKind === 'string') continue;
      const shape = readAskShape(e as never);
      const taskId = String(t.id).slice(0, 80);
      questions.push({
        id: `${taskId}#${index}#${questionDigest(e.q)}`, taskId, taskTitle: titleOf.get(taskId) ?? taskId, index, q: words(e.q, 3000, true),
        ...(moment(e.askedAt) ? { askedAt: moment(e.askedAt) } : {}),
        ...(typeof e.raisedBy === 'string' && nameOf.get(e.raisedBy) ? { from: nameOf.get(e.raisedBy) } : {}),
        ...(shape.kind === 'choice' ? { options: opts(shape.options) } : {}),
        ...(shape.kind === 'parts' ? { parts: shape.parts.map((p) => ({ q: words(p.q, 1500, true), ...(p.options ? { options: opts(p.options) } : {}) })) } : {})
      });
    }
  }

  const messages: PhoneMessage[] = i.dock.filter((d) => (d.kind === 'owner' || d.kind === 'michael') && typeof d.text === 'string' && words(d.text))
    .map((d) => ({ id: String(d.id).slice(0, 80), from: d.kind === 'owner' ? 'you' as const : 'michael' as const, text: words(d.text, 6000, true), at: moment(d.at) }))
    .filter((m) => m.at).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(-30);

  const body = { officeName: words(i.officeName, 60), michaelRunning: !!i.live?.some((m) => m.isGod && !!LIVE[m.status]), windowOpen: i.windowOpen !== false, members, tasks, questions, messages, floorSpots: cleanFloorSpots(i.floorSpots) ?? {} };
  const rev = createHash('sha1').update(JSON.stringify(body)).digest('hex').slice(0, 16);
  return { rev, ...body };
}
