import { clipUnits } from './cutText';

// Michael's hands: start, stop, pause, resume and hire a team member. One request
// shape for Michael (outbox file), the owner's buttons and, later, the phone.
// runOfficeControl in the main process is the only place that acts on it.
export type OfficeAction = 'start' | 'stop' | 'pause' | 'resume' | 'hire';
/** For a hire, `member` is the new name (may be empty: the app picks one) and role, job and card say what he does. */
export interface OfficeControlRequest { action: OfficeAction; member: string; reason: string; role?: string; job?: string; card?: string }
/** A hire Michael asked for, waiting for the owner on Needs you. */
export interface HireRequest { id: string; member: string; role: string; job: string; card?: string; reason: string; createdAt: number }
export type OfficeControlBy = 'owner' | 'michael' | 'phone';
export type OfficeControlResult = { ok: true; status: 'done'; message: string } | { ok: false; status: 'refused' | 'failed'; message: string };

export const OFFICE_ACTIONS: readonly OfficeAction[] = ['start', 'stop', 'pause', 'resume', 'hire'];

/** Checks the `control` object of an outbox file. Returns the clean request or a plain reason it was refused. */
export function parseOfficeControl(raw: unknown): { ok: true; req: OfficeControlRequest } | { ok: false; why: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, why: 'The control request needs {"action", "member", "reason"}.' };
  const o = raw as Record<string, unknown>;
  const action = typeof o.action === 'string' ? o.action.trim().toLowerCase() : '';
  if (!(OFFICE_ACTIONS as readonly string[]).includes(action)) return { ok: false, why: 'The control action must be start, stop, pause, resume or hire.' };
  const reason = typeof o.reason === 'string' ? o.reason.trim().slice(0, 500) : '';
  if (action === 'hire') {
    // Text from Michael is data: one line, no path or control characters, before it goes anywhere.
    const name = oneLine(o.member, 40);
    if (typeof o.member === 'string' && o.member.trim() && !/[\p{L}\p{N}]/u.test(name)) return { ok: false, why: 'The new member\'s name needs letters or digits.' };
    const role = oneLine(o.role, 40); // the longest text the app reads as a job title (agentRole.ts)
    if (!role) return { ok: false, why: 'A hire needs a "role", a few words such as "Bookkeeper".' };
    const card = typeof o.card === 'string' ? o.card.trim() : '';
    if (card && !/^[A-Za-z0-9_-]{1,60}\/[A-Za-z0-9_.-]{1,80}$/.test(card)) return { ok: false, why: 'The "card" is a role card id like "business/role"; leave it out if unsure.' };
    // Job text keeps its line breaks (control characters other than newline and tab go), at most 3000 characters.
    const job = typeof o.job === 'string' ? clipUnits(o.job.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim(), 3000) : '';
    return { ok: true, req: { action: 'hire', member: name, reason, role, job, card: card || undefined } };
  }
  const member = typeof o.member === 'string' ? o.member.trim() : '';
  if (!member || member.length > 120) return { ok: false, why: 'The control request needs the team member\'s id.' };
  return { ok: true, req: { action: action as OfficeAction, member, reason } };
}

/** One clean line: no control, invisible or line break characters, no path characters, no % (cmd.exe fills in %NAME% even inside quotes), spaces squeezed, cut to `max`, no dots at the ends. */
function oneLine(v: unknown, max: number): string {
  return typeof v === 'string' ? clipUnits(v.replace(/\p{Cf}+/gu, '').replace(/[\p{Cc}\\/:*?"<>|%]+/gu, ' ').replace(/\s+/g, ' ').trim(), max).replace(/^[.\s]+|[.\s]+$/g, '') : '';
}

/** The one plain sentence Michael gets back. */
export function officeControlReply(req: OfficeControlRequest, r: OfficeControlResult): string {
  return `Control ${req.action}${req.member ? ` ${req.member}` : ''}: ${r.status}. ${r.message}`;
}
