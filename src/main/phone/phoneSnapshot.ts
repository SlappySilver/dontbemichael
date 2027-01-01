import { createHash } from 'node:crypto';
import { questionDigest } from './phoneAnswer';
import { readAskShape, openAskIndexes } from '../../shared/askMeRouting';
import type { PhoneOption, PhoneQuestion, PhoneSnapshot } from '../../shared/phoneApi';

/**
 * Builds what the phone may see, field by field. Nothing is copied over whole:
 * every value is picked, cut, and kept off the phone if it looks like a path or
 * a secret. No electron or file access here, so tests load it directly.
 */

/** A yes or no the team asks outside a card: a hire, a schedule. */
export interface PhoneAsk { id: string; q: string; from?: string; boss?: boolean; why?: string }

export interface SnapshotInput {
  officeName: string;
  registry: Array<{ id: string; name: string; isGod?: boolean }>;
  tasks: unknown[];
  asks?: PhoneAsk[];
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

const opts = (list: Array<{ label: string; note?: string; recommended?: boolean }>): PhoneOption[] =>
  list.map((o) => ({ label: words(o.label, 200), ...(o.note ? { note: words(o.note, 300) } : {}), ...(o.recommended ? { recommended: true } : {}) }));

export function buildSnapshot(i: SnapshotInput): PhoneSnapshot {
  const nameOf = new Map(i.registry.map((m) => [m.id, words(m.name, 60)]));
  const boss = i.registry.find((m) => m.isGod)?.id;
  const questions: PhoneQuestion[] = (i.asks ?? []).map((a) => ({
    id: `ask:${a.id}`, q: words(a.q, 300), yesNo: true as const,
    ...(a.from ? { from: words(a.from, 60) } : {}), ...(a.boss ? { boss: true as const } : {}), ...(a.why ? { about: words(a.why, 600, true) } : {})
  }));
  for (const t of (i.tasks ?? []) as Array<Record<string, unknown> | null>) {
    if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !Array.isArray(t.humanQA)) continue;
    const qa = t.humanQA, about = words(t.title, 120);
    for (const index of openAskIndexes(qa as never)) {
      const e = qa[index] as Record<string, unknown>;
      // Reports and notices are not questions to answer.
      if (typeof e.q !== 'string' || e.kind === 'report' || e.kind === 'foundation' || typeof e.noticeKind === 'string') continue;
      const shape = readAskShape(e as never);
      const from = typeof e.raisedBy === 'string' ? nameOf.get(e.raisedBy) : undefined;
      questions.push({
        id: `${t.id.slice(0, 80)}#${index}#${questionDigest(e.q)}`, q: words(e.q, 3000, true),
        ...(from ? { from } : {}), ...(from && e.raisedBy === boss ? { boss: true as const } : {}), ...(about ? { about } : {}),
        ...(shape.kind === 'choice' ? { options: opts(shape.options) } : {}),
        ...(shape.kind === 'parts' ? { parts: shape.parts.map((p) => ({ q: words(p.q, 1500, true), ...(p.options ? { options: opts(p.options) } : {}) })) } : {})
      });
    }
  }
  const body = { officeName: words(i.officeName, 60), questions };
  const rev = createHash('sha1').update(JSON.stringify(body)).digest('hex').slice(0, 16);
  return { rev, ...body };
}
