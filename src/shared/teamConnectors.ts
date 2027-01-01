/**
 * The app's two connectors, Google and GitHub (owner, 2027-01-01: "have only
 * simple connectors for google and github"). Each is one Connect button in
 * Settings, Connections, and the whole team has it, whoever joins later too.
 *
 * Google is the app's own sign in, with as many accounts as the owner adds
 * (shared/google.ts); the whole team has every one, so it needs no grants here.
 * GitHub is the sign in already on this computer. This writes the per member
 * grants the broker and local git already check, and takes every other one away.
 *
 * Pure: no fs, no electron.
 */
import { RESEARCH_ID } from './research';
import { MAX_REPOS, type GitHubCapability, type ListedRepo } from './github';
import type { ConnectorConfig } from './claudeConnectors';

export const GITHUB_INTEGRATION_ID = 'github-mcp';

export interface TeamConnectorConfig extends ConnectorConfig {
  /** The GitHub account the owner connected, and the repos it reaches. */
  teamGithub?: { login: string; repos: ListedRepo[] };
}

/** Every repo, and every write to one waits for the owner's card. */
export const teamRepos = (repos: ListedRepo[]): GitHubCapability => ({
  repos: repos.slice(0, MAX_REPOS).map((r) => ({ repo: r.repo, mode: 'approval', seen: r.visibility }))
});

/** What to save so these members hold the connected services and nothing else;
 *  null when they already do. Research never holds one (issue #230). */
export function teamGrants(cfg: TeamConnectorConfig, memberIds: string[]): Pick<ConnectorConfig, 'connectorsOn' | 'agentCapabilities' | 'quickbooksClaude'> | null {
  const agentCapabilities = { ...(cfg.agentCapabilities ?? {}) };
  for (const id of new Set([...Object.keys(agentCapabilities), ...memberIds])) {
    const { connectors: _c, integrations: _i, github: _g, quickbooks: _q, google: _old, ...rest } = (agentCapabilities[id] ?? {}) as Record<string, unknown>;
    agentCapabilities[id] = id === RESEARCH_ID ? rest : {
      ...rest,
      ...(cfg.teamGithub ? { integrations: { [GITHUB_INTEGRATION_ID]: 'change' as const }, github: teamRepos(cfg.teamGithub.repos) } : {})
    };
  }
  const now = { connectorsOn: cfg.connectorsOn ?? {}, agentCapabilities: cfg.agentCapabilities ?? {}, quickbooksClaude: cfg.quickbooksClaude === true };
  const next = { connectorsOn: {}, agentCapabilities, quickbooksClaude: false };
  return JSON.stringify(now) === JSON.stringify(next) ? null : next;
}
