// Michael's hands: start, stop, pause and resume a team member. One request
// shape for Michael (outbox file), the owner's buttons and, later, the phone.
// runOfficeControl in the main process is the only place that acts on it.
export type OfficeAction = 'start' | 'stop' | 'pause' | 'resume';
export interface OfficeControlRequest { action: OfficeAction; member: string; reason: string }
export type OfficeControlBy = 'owner' | 'michael' | 'phone';
export type OfficeControlResult = { ok: true; status: 'done'; message: string } | { ok: false; status: 'refused' | 'failed'; message: string };

export const OFFICE_ACTIONS: readonly OfficeAction[] = ['start', 'stop', 'pause', 'resume'];

/** Checks the `control` object of an outbox file. Returns the clean request or a plain reason it was refused. */
export function parseOfficeControl(raw: unknown): { ok: true; req: OfficeControlRequest } | { ok: false; why: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, why: 'The control request needs {"action", "member", "reason"}.' };
  const o = raw as Record<string, unknown>;
  const action = typeof o.action === 'string' ? o.action.trim().toLowerCase() : '';
  if (!(OFFICE_ACTIONS as readonly string[]).includes(action)) return { ok: false, why: 'The control action must be start, stop, pause or resume.' };
  const member = typeof o.member === 'string' ? o.member.trim() : '';
  if (!member || member.length > 120) return { ok: false, why: 'The control request needs the team member\'s id.' };
  const reason = typeof o.reason === 'string' ? o.reason.trim().slice(0, 500) : '';
  return { ok: true, req: { action: action as OfficeAction, member, reason } };
}

/** The one plain sentence Michael gets back. */
export function officeControlReply(req: OfficeControlRequest, r: OfficeControlResult): string {
  return `Control ${req.action} ${req.member}: ${r.status}. ${r.message}`;
}
