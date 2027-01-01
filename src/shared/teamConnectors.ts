/**
 * The app's two connectors, Google and GitHub (owner, 2027-01-01: "have only
 * simple connectors for google and github"). Each is one Connect button in
 * Settings, Connections, and the whole team has it, whoever joins later too.
 *
 * Google is the Google connectors on the owner's Claude account. GitHub is the
 * sign in already on this computer. This writes the per member grants the
 * hook, the broker and local git already check, and takes every other one away.
 *
 * Pure: no fs, no electron.
 */
import { RESEARCH_ID } from './research';
import { MAX_REPOS, type GitHubCapability, type ListedRepo } from './github';
import type { ConnectorConfig } from './claudeConnectors';

export const GITHUB_INTEGRATION_ID = 'github-mcp';

export interface TeamConnectorConfig extends ConnectorConfig {
  /** The owner connected Google for the team. */
  teamGoogle?: boolean;
  /** The GitHub account the owner connected, and the repos it reaches. */
  teamGithub?: { login: string; repos: ListedRepo[] };
}

export const isGoogleKey = (key: string): boolean => /^(gmail|google (calendar|drive|docs|sheets|slides))$/i.test(key.trim());

/** The Google connectors on the Claude account that are signed in. */
export const googleReady = (cfg: ConnectorConfig): string[] =>
  (cfg.claudeConnectors?.list ?? []).filter((c) => isGoogleKey(c.key) && c.status === 'connected').map((c) => c.key);

/** Every repo, and every write to one waits for the owner's card. */
export const teamRepos = (repos: ListedRepo[]): GitHubCapability => ({
  repos: repos.slice(0, MAX_REPOS).map((r) => ({ repo: r.repo, mode: 'approval', seen: r.visibility }))
});

/** What to save so these members hold the connected services and nothing else;
 *  null when they already do. Research never holds one (issue #230). */
export function teamGrants(cfg: TeamConnectorConfig, memberIds: string[]): Pick<ConnectorConfig, 'connectorsOn' | 'agentCapabilities' | 'quickbooksClaude'> | null {
  const google = cfg.teamGoogle ? (cfg.claudeConnectors?.list ?? []).filter((c) => isGoogleKey(c.key)).map((c) => c.key) : [];
  const connectorsOn = Object.fromEntries(google.map((k) => [k, true]));
  const agentCapabilities = { ...(cfg.agentCapabilities ?? {}) };
  for (const id of new Set([...Object.keys(agentCapabilities), ...memberIds])) {
    const { connectors: _c, integrations: _i, github: _g, quickbooks: _q, ...rest } = agentCapabilities[id] ?? {};
    agentCapabilities[id] = id === RESEARCH_ID ? rest : {
      ...rest,
      ...(google.length ? { connectors: google } : {}),
      ...(cfg.teamGithub ? { integrations: { [GITHUB_INTEGRATION_ID]: 'change' as const }, github: teamRepos(cfg.teamGithub.repos) } : {})
    };
  }
  const now = { connectorsOn: cfg.connectorsOn ?? {}, agentCapabilities: cfg.agentCapabilities ?? {}, quickbooksClaude: cfg.quickbooksClaude === true };
  const next = { connectorsOn, agentCapabilities, quickbooksClaude: false };
  return JSON.stringify(now) === JSON.stringify(next) ? null : next;
}

/** What the team may start a Google tool's name with; a tool added later under
 *  another word is refused until someone looks at it. */
const GOOGLE_VERBS = /^(search|list|get|read|download|suggest|create|update|copy|append|insert|batch|add|apply|label|unlabel|untrash|unmark|resolve)(_|$)/i;
/** Words that reach someone outside or lose something, wherever they are. A
 *  Gmail filter is one: it can forward mail. */
const GOOGLE_NEVER = /(^|_)(send|reply|forward|trash|delete|share|respond|permission|request|filter)(_|$)/i;
const GOOGLE_READS = /^(search|list|get|read|download)_/i;

/** Why a Google call is refused, or null. The team reads, writes documents and
 *  drafts; what leaves the office or can't be undone is the owner's to do. */
export function googleRefusal(tool: string, input: unknown): string | null {
  if (GOOGLE_READS.test(tool)) return null;
  const args = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  if (Object.entries(args).some(([k, v]) => /attendee|guest/i.test(k) && (Array.isArray(v) ? v.length > 0 : !!v))) {
    return 'You can\'t invite or remove people: it would email them. Make the event without guests and tell Michael who to invite.';
  }
  if (!GOOGLE_VERBS.test(tool) || GOOGLE_NEVER.test(tool)) {
    return 'You can\'t send, share or delete in Google. For an email, leave a draft in Gmail. Tell Michael what is ready, so the owner can do the last step.';
  }
  // Google emails the guests an event already has unless told not to.
  if (/^update_event$/i.test(tool) && args.notificationLevel !== 'NONE') {
    return 'Changing an event emails its guests. If it has none, send this again with notificationLevel "NONE". If it has guests, tell Michael what to change, so the owner can do it.';
  }
  return null;
}
