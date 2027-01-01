/**
 * Google through the app's own sign in (owner, 2027-01-01: several accounts,
 * "app side rather than claude side").
 *
 * The owner signs in to one or more Google accounts in Settings, Connections,
 * with a Google key of their own. Each account keeps its refresh token in the
 * secret store (`google:<id>`); config holds only what is shown here. Every
 * account is for the whole team but Research. The broker and Claude's
 * PreToolUse hook both check every call with `googleAccess`.
 *
 * Shared by the main process and the renderer: no node or electron imports.
 */
import { RESEARCH_ID } from './research';

export type GoogleService = 'gmail' | 'calendar' | 'drive';

/** In the order screens list them. Docs, Sheets and Slides come with Drive. */
export const GOOGLE_SERVICES: readonly GoogleService[] = ['gmail', 'calendar', 'drive'];

/** The OAuth scope each service needs. Google has no scope for "drafts but
 *  never send": that line is held here, no tool sends. */
export const GOOGLE_SCOPES: Record<GoogleService, string> = {
  gmail: 'https://www.googleapis.com/auth/gmail.modify',
  calendar: 'https://www.googleapis.com/auth/calendar',
  drive: 'https://www.googleapis.com/auth/drive'
};

/** Asked with every sign-in, to learn which account signed in. */
export const GOOGLE_IDENTITY_SCOPES = ['openid', 'email'] as const;

/** A signed in Google account. Metadata only: the refresh token lives in the
 *  secret store under `google:<id>`. */
export interface GoogleAccount {
  /** Stable id; also the secret handle `google:<id>`. */
  id: string;
  email: string;
  /** The services Google granted (the owner may untick one on Google's screen). */
  services: GoogleService[];
  /** Which Google key made this sign-in, so after a change of key the account
   *  asks to sign in again instead of failing. Never the key itself. */
  keyFingerprint: string;
  status: 'connected' | 'needs-attention';
  /** Plain words for the owner when status is needs-attention. */
  statusReason?: string;
  createdAt: number;
  updatedAt: number;
}

export interface GoogleAccessConfig { google?: GoogleAccount[] }

/** Each md-google tool and its service: the broker and the hook check against
 *  this one map, and nothing here sends, shares or deletes. No prototype, so
 *  "constructor" is never a known tool. */
export const GOOGLE_TOOLS: Record<string, GoogleService | null> = Object.assign(Object.create(null) as Record<string, GoogleService | null>, {
  list_accounts: null,
  gmail_search: 'gmail',
  gmail_read_thread: 'gmail',
  gmail_save_draft: 'gmail',
  calendar_list_calendars: 'calendar',
  calendar_list_events: 'calendar',
  calendar_get_event: 'calendar',
  calendar_free_busy: 'calendar',
  calendar_create_event: 'calendar',
  calendar_update_event: 'calendar',
  drive_list_files: 'drive',
  drive_read_file: 'drive',
  drive_create_file: 'drive',
  drive_update_file: 'drive',
  sheets_read: 'drive',
  sheets_write: 'drive',
  sheets_append: 'drive'
} as const);

const SERVICE_WORDS: Record<GoogleService, string> = { gmail: 'Gmail', calendar: 'Google Calendar', drive: 'Google Drive' };

export type GoogleAccessResult =
  | { ok: true; account?: GoogleAccount }
  | { ok: false; reason: string };

/** Whether a member gets the md-google tools when they start. */
export const hasGoogleTools = (cfg: GoogleAccessConfig, agentId: string): boolean => agentId !== RESEARCH_ID && !!cfg.google?.length;

/**
 * The one access rule. `account` is what the call named: an account's email
 * or id; left out, the only account with that service is used. Fails closed on
 * an unknown tool or account. Reasons are read by the agent.
 */
export function googleAccess(cfg: GoogleAccessConfig, agentId: string, toolName: string, args: Record<string, unknown> = {}): GoogleAccessResult {
  const service = GOOGLE_TOOLS[toolName];
  if (service === undefined) return { ok: false, reason: 'You can\'t do that in Google. Nothing here sends, shares, invites or deletes: leave a draft, and tell Michael what is ready so the owner can do the last step.' };
  if (agentId === RESEARCH_ID) return { ok: false, reason: 'Research holds no office data, so it has no Google access.' };
  const all = cfg.google ?? [];
  if (!all.length) return { ok: false, reason: 'No Google account is connected. Tell Michael what you need it for.' };
  if (!service) return { ok: true };
  if (args.notify_attendees || (Array.isArray(args.attendees) ? args.attendees.length : args.attendees)) {
    return { ok: false, reason: 'You can\'t invite or email people from the calendar. Make the event without guests and tell Michael who to invite.' };
  }
  const words = SERVICE_WORDS[service];
  const named = typeof args.account === 'string' ? args.account.trim().toLowerCase() : '';
  const fits = named ? all.filter((a) => a.id.toLowerCase() === named || a.email.toLowerCase() === named) : all.filter((a) => a.services.includes(service));
  if (!fits.length) {
    return { ok: false, reason: named ? `There is no Google account ${named.slice(0, 120)} in this office. Call list_accounts to see them.` : `The owner did not allow ${words} on any account. Tell Michael; the owner can allow it in Settings.` };
  }
  if (fits.length > 1) return { ok: false, reason: `The office has ${words} on more than one account. Say which with "account": ${fits.map((a) => a.email).join(', ')}. If the work does not say which, ask Michael.` };
  const acct = fits[0];
  if (acct.status === 'needs-attention') return { ok: false, reason: `${acct.email} needs the owner to sign in to Google again in Settings. Tell Michael.` };
  if (!acct.services.includes(service)) return { ok: false, reason: `The owner did not allow ${words} when signing in ${acct.email}. Tell Michael; the owner can allow it in Settings.` };
  return { ok: true, account: acct };
}

export function secretRefForGoogle(id: string): string {
  return `google:${id}`;
}

/** The services a granted scope string covers. */
export function servicesFromScopes(scope: string | undefined): GoogleService[] {
  const got = new Set((scope ?? '').split(/\s+/).filter(Boolean));
  return GOOGLE_SERVICES.filter((s) => got.has(GOOGLE_SCOPES[s]));
}

/** What every sign in asks for. */
export const googleScopes = (): string[] => [...GOOGLE_IDENTITY_SCOPES, ...GOOGLE_SERVICES.map((s) => GOOGLE_SCOPES[s])];

/** True when this member can read mail: a working account with Gmail. */
export function canReadMail(cfg: { google?: GoogleAccount[] }, agentId: string): boolean {
  return hasGoogleTools(cfg, agentId) && (cfg.google ?? []).some((a) => a.status === 'connected' && a.services.includes('gmail'));
}
