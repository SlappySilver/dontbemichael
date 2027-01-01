import { agentMailboxes, grantPaused, sendOnlyGrant, sendingMode, sendingWords, type MailAccessConfig, type SendingMode } from './mailboxes';
import { isQuickBooksKey, usableConnectors, type ConnectorConfig } from './claudeConnectors';
import { quickbooksCapability } from './quickbooks';
import { SHOW_GOOGLE, SHOW_WHATSAPP } from './buildFeatures';
import { GOOGLE_SERVICES, type GoogleAccount, type GoogleLevel, type GoogleService } from './google';

/** One thing an agent can really reach. */
export type AccessItem =
  | { kind: 'mailbox'; address: string; sending: SendingMode }
  /** Send only from another member's mailbox (shared-mailboxes.md, S2). */
  | { kind: 'send-only'; address: string; sending: SendingMode; paused: boolean }
  | { kind: 'connector'; key: string }
  | { kind: 'quickbooks'; changes: boolean }
  /** Holds the office's WhatsApp ("Can check WhatsApp"). */
  | { kind: 'whatsapp' }
  /** Google services on one signed in account (shared/google.ts). */
  | { kind: 'google'; email: string; levels: Partial<Record<GoogleService, GoogleLevel>> };

/**
 * What an agent can actually use right now, for its profile's "Uses" row:
 * its mailbox (agentMailboxes, the rule the mail tools apply) and the Claude
 * connectors it may call (usableConnectors, the rule its spawn and the hook
 * apply), QuickBooks with its level. Never the pack card's `connections`:
 * those are a job template's wish list, and an agent was shown "Mailchimp,
 * Instagram / Facebook" it could never reach (owner, 2026-10-02).
 */
export function agentAccessSummary(cfg: MailAccessConfig & ConnectorConfig & { whatsapp?: unknown; google?: GoogleAccount[] }, agentId: string, roleReadsBooks: boolean, present?: (agentId: string) => boolean, showWhatsApp: boolean = SHOW_WHATSAPP): AccessItem[] {
  const items: AccessItem[] = [];
  const mailboxId = agentMailboxes(cfg, agentId)[0];
  const mailbox = mailboxId ? (cfg.mailboxes ?? []).find((m) => m.id === mailboxId) : undefined;
  if (mailbox) items.push({ kind: 'mailbox', address: mailbox.address, sending: sendingMode(cfg.agentCapabilities?.[agentId]?.email) });
  const grant = sendOnlyGrant(cfg, agentId);
  const granted = grant ? (cfg.mailboxes ?? []).find((m) => m.id === grant.mailbox) : undefined;
  if (grant && granted) items.push({ kind: 'send-only', address: granted.address, sending: grant.sending, paused: grantPaused(cfg, grant.mailbox, present) });
  // WhatsApp's holder, by the tools' own rule (whatsappAccess): connected, and
  // "Can check WhatsApp" on.
  if (showWhatsApp && cfg.whatsapp && cfg.agentCapabilities?.[agentId]?.whatsapp?.enabled) items.push({ kind: 'whatsapp' });
  // Google, by account: the levels the tools check (googleAccess).
  if (SHOW_GOOGLE) {
    const grants = cfg.agentCapabilities?.[agentId]?.google ?? {};
    for (const acct of cfg.google ?? []) {
      const levels = Object.fromEntries(GOOGLE_SERVICES.filter((s) => grants[acct.id]?.[s]).map((s) => [s, grants[acct.id][s]])) as Partial<Record<GoogleService, GoogleLevel>>;
      if (Object.keys(levels).length) items.push({ kind: 'google', email: acct.email, levels });
    }
  }
  const connectors = usableConnectors(cfg, agentId, roleReadsBooks).sort((a, b) => a.key.localeCompare(b.key));
  for (const c of connectors) {
    if (isQuickBooksKey(c.key)) {
      items.push({ kind: 'quickbooks', changes: quickbooksCapability(cfg.agentCapabilities?.[agentId]?.quickbooks, roleReadsBooks).changes });
    } else {
      items.push({ kind: 'connector', key: c.key });
    }
  }
  return items;
}

/**
 * The same access in one line for Michael's roster, with the screen each part
 * comes from, so a team member's mail limit is never blamed on the wrong one.
 * The mailbox is connected in Settings, but
 * Can send or Draft only is the member's own Access tab: the connection itself
 * can send (owner, 2026-10-05). Null when the agent has none.
 */
/**
 * The mailboxes no member reads yet, for Michael's roster
 * (docs/designs/settings-links-in-replies.md): added in Settings but not given
 * to anyone, so he names who should read one instead of asking the owner to
 * connect it again. Null when every mailbox has a reader.
 */
export function unheldMailboxesLine(cfg: {
  mailboxes?: Array<{ id: string; address: string }>;
  agentCapabilities?: Record<string, { email?: { enabled?: boolean; mailboxes?: string[] } } | undefined>;
}, present?: (agentId: string) => boolean): string | null {
  // An archived or deleted member keeps its settings but reads nothing.
  const held = new Set(Object.entries(cfg.agentCapabilities ?? {})
    .flatMap(([id, c]) => (c?.email?.enabled && (present?.(id) ?? true) ? c.email.mailboxes ?? [] : [])));
  const free = (cfg.mailboxes ?? []).filter((m) => !held.has(m.id)).map((m) => m.address);
  if (!free.length) return null;
  return `Mailboxes nobody reads yet: ${free.join(', ')}. Only the owner gives one to a member, on their Access tab, Email: link it as [<name>, Access, Email](dbm:member/<id>/access/email).`;
}

/** Michael's roster line while WhatsApp is not connected
 *  (docs/designs/whatsapp-setup-review.md, E1), so he can answer "how do I
 *  connect WhatsApp" with the steps. Null once it is connected, and always null
 *  in a build without WhatsApp. */
export function whatsappSetupLine(cfg: { whatsapp?: unknown }, show: boolean = SHOW_WHATSAPP): string | null {
  if (!show || cfg.whatsapp) return null;
  return 'WhatsApp: not connected (Settings, Connections, WhatsApp).';
}

/** Ends the setup line in a session that had it, the way SOLO_ENDED ends the solo rules. */
export const WHATSAPP_CONNECTED_LINE = 'WhatsApp is connected now: the WhatsApp setup line no longer applies.';

export interface WhatsAppLineDelivered { sessionId: string | null; line: string | null }

/**
 * Whether the setup line goes out on this prompt (eng review ENG-1, OVE-6): once
 * per session and again when it changes, for team and solo offices alike. When
 * WhatsApp gets connected in a session that had the line, the closing line goes
 * out once. Returns the text to append (or null) and the record to keep.
 */
export function whatsappLineDelivery(prev: WhatsAppLineDelivered | undefined, line: string | null, sessionId: string | null, sessionStart: boolean): { text: string | null; next: WhatsAppLineDelivered } {
  const same = !!prev && prev.sessionId === sessionId && !sessionStart;
  let text: string | null = null;
  if (line) text = !same || prev!.line !== line ? line : null;
  else if (same && prev!.line) text = WHATSAPP_CONNECTED_LINE;
  return { text, next: { sessionId, line } };
}

export function accessLine(items: AccessItem[]): string | null {
  const parts: string[] = [];
  for (const i of items) {
    if (i.kind === 'mailbox') parts.push(`mailbox ${i.address} (connected in Settings, Connections, Mailboxes; ${sendingWords(i.sending)}, set on their Access tab, Email, Sending)`);
    // Michael's routing guess for outreach (S2): who may write as an address.
    if (i.kind === 'whatsapp') parts.push('WhatsApp, reads chats and suggests replies (Settings, Connections, WhatsApp; set on their Access tab)');
    if (i.kind === 'google') parts.push(`Google ${i.email}: ${GOOGLE_SERVICES.filter((s) => i.levels[s]).map((s) => `${s === 'calendar' ? 'Calendar' : 'Drive'} ${i.levels[s] === 'change' ? 'read and change' : 'read only'}`).join(', ')} (Settings, Connections, Google; set on their Access tab)`);
    if (i.kind === 'send-only') parts.push(`sends only from ${i.address} (Settings, Connections, Mailboxes; ${sendingWords(i.sending)}, set on their Access tab, Email${i.paused ? '; paused: nobody reads it now' : ''})`);
  }
  const connectors = items.flatMap((i) => (i.kind === 'connector' ? [i.key] : i.kind === 'quickbooks' ? [`QuickBooks ${i.changes ? 'with changes' : 'read only'}`] : []));
  if (connectors.length) parts.push(`${connectors.join(', ')} (Settings, Connections, Google)`);
  return parts.length ? parts.join('; ') : null;
}
