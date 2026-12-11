import { createHash } from 'node:crypto';
import { answerMessages, askAsText, isAnswered, isWithdrawn, labeledAnswer, MICHAEL_ID, partAnswerText, raiserOf, readAskShape, type PartAnswer } from '../../shared/askMeRouting';
import type { PhoneAnswerRequest, PhoneAnswerResponse } from '../../shared/phoneApi';

/** The id a question carries on the phone: the card, its place on the card, and a digest of the words, so an answer to a question that changed since the phone drew it is not sent. */
export const questionDigest = (q: string): string => createHash('sha1').update(q).digest('hex').slice(0, 8);

export interface AnswerDeps {
  tasks: () => unknown[];
  knownIds: () => string[];
  nameOf: (id: string) => string;
  /** hive:patchTask's own function: checks, merges onto the card on disk. */
  patchTask: (id: string, patch: { humanQA: unknown[] }, index: number) => { ok: boolean; landed?: boolean };
  remember: (p: { agentId: string; task: string; taskId: string; q: string; a: string }) => void;
  /** hive:send as the owner. */
  send: (m: Record<string, unknown>) => void;
  now?: () => Date;
}

type Entry = { q: string; a?: string; dismissedAt?: string; options?: unknown; parts?: unknown; raisedBy?: string; picked?: number; partAnswers?: unknown } & Record<string, unknown>;

/**
 * The owner's answer from the phone, the same steps as the desktop's Needs you
 * (AskMeTab sendAnswer): patch the card (which checks the question is still
 * open), then remember it for whoever raised it, then tell Michael. When the
 * patch did not land nothing else happens, and the phone is told it was
 * already answered or has changed.
 */
export function answerQuestion(d: AnswerDeps, req: PhoneAnswerRequest): PhoneAnswerResponse {
  const m = /^([^#]{1,80})#(\d{1,4})#([0-9a-f]{8})$/.exec(req.questionId);
  if (!m) return { ok: false, error: 'which question?' };
  const taskId = m[1], index = Number(m[2]);
  const task = d.tasks().find((t) => (t as { id?: unknown })?.id === taskId) as ({ id: string; title?: string; assignee?: string; humanQA?: Entry[] } | undefined);
  const entry = task?.humanQA?.[index];
  if (!task || !entry || typeof entry.q !== 'string' || questionDigest(entry.q) !== m[3] || isWithdrawn(entry)) return { ok: true, already: true };

  const shape = readAskShape(entry);
  const picked = typeof req.pick === 'number' && Number.isInteger(req.pick) ? req.pick : undefined;
  if (shape.kind === 'choice' && picked !== undefined && !shape.options[picked]) return { ok: false, error: 'no such option' };
  const parts: (PartAnswer | undefined)[] = shape.kind === 'parts'
    ? shape.parts.map((p, i) => {
      const a = req.parts?.[i];
      const chip = typeof a?.chip === 'number' && p.options?.[a.chip] ? a.chip : undefined;
      return a ? { ...(chip !== undefined ? { chip } : {}), ...(typeof a.text === 'string' ? { text: a.text.slice(0, 2000) } : {}) } : undefined;
    })
    : [];
  const words = labeledAnswer(shape, { pick: picked, note: req.note, parts });
  // The same answer again is a resend after the line broke: it is in, and nothing is sent twice.
  if (isAnswered(entry)) return words.trim() && entry.a === words ? { ok: true } : { ok: true, already: true };
  if (!words.trim()) return { ok: false, error: 'an answer needs some words' };

  const answeredAt = (d.now?.() ?? new Date()).toISOString();
  const detail = shape.kind === 'choice' && picked !== undefined ? { picked }
    : shape.kind === 'parts' ? { partAnswers: shape.parts.map((p, i) => partAnswerText(p, parts[i])) } : {};
  const { picked: _p, partAnswers: _pa, ...clean } = entry;
  const qa = (task.humanQA ?? []).map((e, i) => (i === index ? { ...clean, a: words, answeredAt, ...detail } : e));
  const res = d.patchTask(taskId, { humanQA: qa }, index);
  if (!res.ok) return { ok: false, error: 'could not save the answer' };
  if (res.landed === false) return { ok: true, already: true };

  const known = d.knownIds();
  const raiser = raiserOf(entry, task, new Set(known));
  const asked = askAsText(entry.q, shape);
  d.remember({ agentId: raiser, task: task.title ?? '', taskId, q: asked, a: words });
  for (const msg of answerMessages({ raiser, raiserName: raiser === MICHAEL_ID ? 'Michael' : d.nameOf(raiser), taskId, title: task.title ?? taskId, q: asked, a: words, answeredAt })) {
    d.send({ to: msg.to, act: msg.act, subject: msg.subject, body: msg.body, ...(msg.conversation ? { conversation: msg.conversation } : {}), ...(msg.requires_reply !== undefined ? { requires_reply: msg.requires_reply } : {}) });
  }
  return { ok: true };
}
