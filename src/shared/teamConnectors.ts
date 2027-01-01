/**
 * The app's two connectors, Google and GitHub (owner, 2027-01-01: "have only
 * simple connectors for google and github"). Each is one Connect button in
 * Settings, Connections, and the whole team has it, whoever joins later too.
 * Research holds neither (issue #230).
 *
 * Google is the app's own sign in, with as many accounts as the owner adds
 * (shared/google.ts). GitHub is the sign in already on this computer, or a
 * token the owner pastes; the broker adds it to each call.
 *
 * Every other MCP server, a connector on the owner's Claude account included,
 * is refused: agents start without them, and the hook refuses each call.
 *
 * Pure: no fs, no electron.
 */
import { RESEARCH_ID } from './research';
import { MAX_REPOS, type GitHubCapability, type ListedRepo } from './github';
import { hasGoogleTools, type GoogleAccount } from './google';

/** Where the GitHub token is kept, encrypted. */
export const GITHUB_SECRET_REF = 'int:github-mcp';

/** The app's own MCP servers, the only ones an agent may call. */
export const GIT_MCP_SERVER = 'md-git';
export const GOOGLE_MCP_SERVER = 'md-google';
export const GITHUB_MCP_SERVER = 'md-github';
const OWN_SERVERS = [GIT_MCP_SERVER, GOOGLE_MCP_SERVER, GITHUB_MCP_SERVER];

export const isGitHubTool = (toolName: string): boolean => toolName.startsWith(`mcp__${GITHUB_MCP_SERVER}__`);

/** Claude Code's own tools for MCP resources. */
export const MCP_RESOURCE_TOOLS: ReadonlySet<string> = new Set(['ListMcpResourcesTool', 'ReadMcpResourceTool']);

/** An MCP tool, or Claude Code's tools for MCP resources. */
export const isMcpCall = (toolName: string | undefined): boolean =>
  /^mcp__/.test(toolName ?? '') || MCP_RESOURCE_TOOLS.has(toolName ?? '');

export const CONNECTOR_UNDECIDED = 'Connector blocked: the app could not confirm access. Try again in a moment; if it keeps happening, tell Michael.';

/** Why this MCP call is refused, or null when it goes to one of the app's own
 *  servers, whose own rules (repos, Google accounts) decide next. */
export function mcpRefusal(agentId: string | undefined, toolName: string): string | null {
  if (!agentId) return 'Connector tools are only for the team. Tell Michael what you need.';
  if (MCP_RESOURCE_TOOLS.has(toolName)) return 'The office\'s own servers have no resources to read. Tell Michael what you need.';
  if (OWN_SERVERS.some((s) => toolName.startsWith(`mcp__${s}__`))) return null;
  return 'The office connects only Google and GitHub, so you cannot use that. Tell Michael what you need.';
}

export interface TeamConnectorConfig {
  google?: GoogleAccount[];
  /** The GitHub account the owner connected, and the repos it reaches. */
  teamGithub?: { login: string; repos: ListedRepo[] };
}

/** The repos a member may use: every one the account reaches, and every write
 *  to one waits for the owner's card. Null without GitHub. */
export function githubFor(cfg: TeamConnectorConfig, agentId: string): GitHubCapability | null {
  if (!cfg.teamGithub || agentId === RESEARCH_ID) return null;
  return { repos: cfg.teamGithub.repos.slice(0, MAX_REPOS).map((r) => ({ repo: r.repo, seen: r.visibility })) };
}

/** What a member reaches, in plain names, for its profile's "Uses" row and the
 *  foundations. */
export function connectedServices(cfg: TeamConnectorConfig, agentId: string): string[] {
  return [
    ...(hasGoogleTools(cfg, agentId) ? cfg.google!.map((a) => `Google ${a.email}`) : []),
    ...(githubFor(cfg, agentId) ? ['GitHub'] : [])
  ];
}
