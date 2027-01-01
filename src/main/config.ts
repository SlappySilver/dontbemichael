import type { ResearchConfig } from '../shared/research';
import type { DataClassId, DataClassSetting } from '../shared/dataClasses';
import type { MailboxRecord, AgentCapabilities } from '../shared/mailboxes';
import type { WhatsAppAccount } from '../shared/whatsapp';
import type { GoogleAccount } from '../shared/google';
import type { CompanyProfile } from '../shared/companyProfile';
import type { FloorSpots } from '../shared/floorSpots';
import { cleanTools, type Tool } from '../shared/tools';
import { cleanProjects, type OfficePurpose, type Project } from '../shared/projects';
import type { ScheduledMission, ScheduleRequest } from '../shared/missions';
import type { HireRequest } from '../shared/officeControl';
import type { ClaudeConnectorsState } from '../shared/claudeConnectors';
import { app } from 'electron';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import {
  onRetiredEngine,
  providerPreset,
  type AgentProvider
} from '../shared/agentProvider';
import { MAX_AGENT_TOKEN_CAP } from '../shared/tokenCaps';
import { expandTilde, normalizeHiveHome } from './fs';
import { isHeldRename, RENAME_RETRY_MS, sleepSync, writeFileAtomic } from './atomicFile';
import type { IntegrationRecord } from '../shared/integrations';
import { randomUUID } from 'node:crypto';
import { businessKeySet, installKeySet, officeIdIn, officesWith, pick, settingsIn, type OfficeEntry, type OfficeSettings } from './officeKeys';
import { ensureOfficeId, readOfficeId } from './officeFile';
import type { FirstDayRecord } from '../shared/firstDay';
import type { OwnerAnswers } from '../shared/ownerAnswers';
import { homeFolderStatus } from './homeFolder';
import { claudeJsonFile, claudeSettingsDir } from './claudeHome';

/** A recurring schedule. The type and every rule about it (ownership, next run,
 *  what a run sends) live in shared/missions.ts so main, preload and the
 *  renderer can't drift apart. */
export type { ScheduledMission } from '../shared/missions';

/** The standup's focus area (schedule-focus-areas.md F6, card-lifecycle.md
 *  section 6): what Michael concentrates on in each standup run. */
export const OPS_STANDUP_FOCUS =
  'First close your open requests from the owner: route each answer and reply done to it. ' +
  'Fix each blocked card with nothing asked: ask it on Needs you, ' +
  'move it to waiting naming who in waitingOn, or to done. ' +
  'Check the floor in fleet.json: who does what, whether each member still runs, ' +
  'whether in-flight cards are on track, and whether any card has nobody on it. ' +
  'A doing card held on someone outside the office or a teammate goes to waiting, naming who in waitingOn; ' +
  'a waiting card returns to doing when they answer; else work the gone quiet list. ' +
  'Re-engage anyone stalled; keep the board right.';

/** Standup focus texts the app shipped before. An office still carrying one
 *  word for word gets the current one at launch; the owner's own text stays. */
export const OPS_STANDUP_BUILT_IN_FOCUSES: readonly string[] = [
  // 2026-10-17 to 2026-12-01: named the owner's panel Ask me, its old name.
  'First close your open requests from the owner: route each answer and reply done to it. ' +
  'Fix each blocked card with nothing asked: ask its question on Ask me, ' +
  'move it to waiting naming who in waitingOn, or to done. ' +
  'Check the floor in fleet.json: who does what, whether each member still runs, ' +
  'whether in-flight cards are on track, and whether any card has nobody on it. ' +
  'A doing card held on someone outside the office or a teammate goes to waiting, naming who in waitingOn; ' +
  'a waiting card returns to doing when they answer; else work the gone quiet list. ' +
  'Re-engage anyone stalled; keep the board right.',
  // 2026-10-10 to 2026-10-17: "else chase them", with no check back time,
  // so a Waiting card whose customer never answered could wait forever.
  'First close your open requests from the owner: route each answer and reply done to it. ' +
  'Then fix each blocked card with nothing asked: ask its question on Ask me, ' +
  'move it to waiting naming who in waitingOn, or to done. ' +
  'Check the floor in fleet.json: who is doing what, whether each member still runs, ' +
  'whether in-flight cards are on track, and whether any card has nobody on it. ' +
  'A doing card held on someone outside the office or a teammate goes to waiting, naming who in waitingOn; ' +
  'a waiting card returns to doing when they answer; else chase them. ' +
  'Re-engage anyone stalled and keep the board right.',
  // 2026-10-09 dev builds only: Waiting without the step that brings a card
  // back to doing, so an office that ran one still gets the current text.
  'First close your open requests from the owner: route each answer and reply done to it. ' +
  'Then fix every blocked card with nothing asked: put its question for the owner on Ask me, ' +
  'or move it to waiting with who it waits on in waitingOn, or to done. ' +
  'Then check the floor through fleet.json: who is doing what, whether each team member is still running, ' +
  'whether in-flight cards are on track, and whether any card has nobody on it. ' +
  'Move every doing card that waits on someone outside the office or a teammate to waiting, naming who in waitingOn. ' +
  'Re-engage anyone stalled and keep the board accurate.',
  // 2026-10-03, before the Waiting column: it sent a card held on someone to
  // doing, so every hour it undid the Waiting rule and no card ever reached it.
  'First close your open requests from the owner: route each answer and reply done to it. ' +
  'Then fix every blocked card with nothing asked: put its question for the owner on Ask me, ' +
  'or move it to doing with who it waits on, or to done. ' +
  'Then check the floor through fleet.json: who is doing what, whether each team member is still running, ' +
  'whether in-flight cards are on track, and whether any card has nobody on it. ' +
  'Re-engage anyone stalled and keep the board accurate.',
  // 2026-10-02, before blocked cards with nothing asked were listed.
  'First close your open requests from the owner: route each answer and reply done to it. ' +
  'Then check the floor through fleet.json: who is doing what, whether each team member is still running, ' +
  'whether in-flight cards are on track, and whether any card is blocked or has nobody on it. ' +
  'Re-engage anyone stalled and keep the board accurate.'
];

/** The built-in hourly ops standup. A schedule says when and which job
 *  (owner, 2026-09-25): the label names the job, and what Michael covers at a
 *  standup is its focus area (OPS_STANDUP_FOCUS), sent with each run. A new
 *  office starts with it off (owner, 2026-12-31: simple first); the Office
 *  schedule turns it on. */
export const OPS_STANDUP_MISSION: ScheduledMission = {
  id: 'ops-standup',
  label: 'Hourly ops standup',
  intervalMs: 3_600_000,
  to: 'god',
  body: '',
  focus: OPS_STANDUP_FOCUS,
  enabled: false
};

/** Company foundations check (office-foundations.md, eng D3): once a week,
 *  Michael brings each empty question the work hit back to the owner, and has
 *  each member send what it holds for its empty questions. Its how is in his
 *  instructions ("Company foundations"); the focus says this run. */
export const FOUNDATIONS_CHECK_FOCUS =
  'For each open question in the company foundations that the work hit, and each list past its shelf life (your foundations context lists both): ' +
  'if its foundation card is open, set its ask\'s askedAt to now so it comes back to the top of Needs you; if none is open, raise one. ' +
  'Raise nothing for a question no work has hit, and nothing when every hit question is answered. ' +
  'Then send each team member with an empty or partly known question in its job\'s part one message, "act": "inform", naming those questions ' +
  'and asking it to check what it holds in its memory and files and send each whole answer to "foundations", and for a list each item it holds that is not on it. No reply is needed. ' +
  'Send none when no question is empty or partly known.';

/** Foundations check focus texts the app shipped before. An office still
 *  carrying one word for word gets the current one at launch; the owner's own
 *  text stays. */
export const FOUNDATIONS_CHECK_BUILT_IN_FOCUSES: readonly string[] = [
  // 2026-11-03 to 2026-12-01: named the owner's panel Ask me, its old name.
  'For each open question in the company foundations that the work hit, and each list past its shelf life (your foundations context lists both): ' +
  'if its foundation card is open, set its ask\'s askedAt to now so it comes back to the top of Ask me; if none is open, raise one. ' +
  'Raise nothing for a question no work has hit, and nothing when every hit question is answered. ' +
  'Then send each team member with an empty or partly known question in its job\'s part one message, "act": "inform", naming those questions ' +
  'and asking it to check what it holds in its memory and files and send each whole answer to "foundations", and for a list each item it holds that is not on it. No reply is needed. ' +
  'Send none when no question is empty or partly known.',
  // 2026-10-20 to 2026-11-02: cards only, so an answer a member held stayed unsent.
  'For each empty question in the company foundations that the work hit: if its foundation card is open, ' +
  'set its ask\'s askedAt to now so it comes back to the top of Ask me; if none is open, raise one. ' +
  'Raise nothing for a question no work has hit, and nothing when every hit question is answered.',
  // 2026-11-02 to 2026-11-03: before list questions stayed open while known so far.
  'For each empty question in the company foundations that the work hit: if its foundation card is open, ' +
  'set its ask\'s askedAt to now so it comes back to the top of Ask me; if none is open, raise one. ' +
  'Raise nothing for a question no work has hit, and nothing when every hit question is answered. ' +
  'Then send each team member with an empty question in its job\'s part one message, "act": "inform", naming those questions ' +
  'and asking it to check what it holds in its memory and files and send each whole answer to "foundations". No reply is needed. ' +
  'Send none when no question is empty.'
];

export const FOUNDATIONS_CHECK_MISSION: ScheduledMission = {
  id: 'foundations-check',
  label: 'Foundations check',
  intervalMs: 7 * 86_400_000,
  // Mondays at 9:00.
  weekly: { days: [1], minute: 9 * 60 },
  to: 'god',
  body: '',
  focus: FOUNDATIONS_CHECK_FOCUS,
  enabled: true
};

/** Standup prompts the app itself shipped. An office still carrying one of
 *  them word for word gets the current (empty) body at launch, because its
 *  content now lives in the standup's focus area; text the owner wrote is kept. */
export const OPS_STANDUP_BUILT_IN_BODIES: readonly string[] = [
  // Until 2026-09-25 (morning): told Michael each agent would compact.
  'Hourly ops standup. Review every agent: who is doing what, and confirm each ' +
  'is still running (not stalled or idle-stale). Check the task board \u2014 are ' +
  'in-flight tasks on track, and is anything blocked or unowned? Flag stale ' +
  'agents and at-risk tasks, and keep the board accurate. (As part of this ' +
  "standup each working agent is asked to summarise its current task and the " +
  'next step, then compact and resume from the same point \u2014 so terminal ' +
  'contexts stay bounded without losing work. The compaction is queued and ' +
  'runs when an agent is idle, so it never interrupts work mid-step.)',
  // 2026-09-25, before schedules stopped carrying prompts.
  'Hourly ops standup. Review every agent: who is doing what, and confirm each ' +
  'is still running (not stalled or idle-stale). Check the task board: are ' +
  'in-flight tasks on track, and is anything blocked or unowned? Flag stale ' +
  'agents and at-risk tasks, and keep the board accurate.'
];

/** The built-in heartbeat (Lane A #1). A context-aware beat that, each tick,
 *  observes live floor state and — only when the floor has gone quiet — drops a
 *  digest into god's inbox and (if god's PTY is genuinely idle) nudges it to
 *  re-engage anyone stalled. The same beat ticks the circuit breaker.
 *
 *  Shipped DISABLED by default (opt-in): unlike the standup, which only sends a
 *  hive message, the heartbeat types into god's PTY, so the user turns it on
 *  explicitly in the Command Center once they want active re-engagement.
 *  `intervalMs` is the normal-cadence base; the scheduler derives a tighter beat
 *  when an agent looks stuck and a slower one right after a re-engage. */
export const HEARTBEAT_MISSION: ScheduledMission = {
  id: 'heartbeat',
  label: 'Floor heartbeat',
  intervalMs: 120_000,
  to: 'god',
  body:
    'Floor heartbeat: the team has gone quiet. Review the digest in your inbox, ' +
    're-engage anyone stalled or blocked, and keep the board accurate — or rest ' +
    'if the work is genuinely done.',
  enabled: false,
  kind: 'heartbeat',
  quietThresholdMs: 300_000
};

/** What a heartbeat sends Michael: the summary, with the owner's text from the
 *  heartbeat box ahead of it when the owner wrote some. The shipped default is
 *  not sent: it says the team has gone quiet and points to a digest in the
 *  inbox, which is wrong on a beat for waiting mail and when the digest is in
 *  the same message. */
export function heartbeatMessage(body: string | undefined, digest: string): string {
  const own = body?.trim();
  return own && own !== HEARTBEAT_MISSION.body.trim() ? `${own}\n\n${digest}` : digest;
}

/** Circuit-breaker thresholds (Lane A #6.6b). The breaker runs inside the
 *  heartbeat beat, so it only ticks when the heartbeat is enabled. Trip
 *  conditions are behavioral by default; `costCapUsd` is the only $-based one and
 *  is unset by default (a hardcoded dollar default would be arbitrary). Defaults
 *  are deliberately conservative and steer-first — `hardStop` is OFF unless the
 *  user opts in, so the breaker never auto-kills a healthy long-runner. */
export interface CircuitBreakerConfig {
  /** Master switch for breaker evaluation within the beat. Default true. */
  enabled?: boolean;
  /** Allow the top of the ladder (kill PTY + archive). Default false = the
   *  breaker may steer/constrain but never hard-stops until the user opts in. */
  hardStop?: boolean;
  /** Consecutive identical tool calls (same name+input) before tripping. */
  repeatedToolLimit?: number;
  /** Consecutive api_error / retry events before tripping. */
  errorStormLimit?: number;
  /** Output-token velocity (tokens/min, diffed across beats) before tripping. */
  tokenVelocityPerMin?: number;
}

/** Company knowledge (the Knowledge Graph store + agent access tool).
 *  The owner adds their own documents, sheets, PDFs and images; agents search
 *  them on demand via the `kg` CLI and MemPalace. Always on since 2026-10-19
 *  (owner: no switch); members are pointed at it while it holds a document.
 *  See docs/design/knowledge-graph.md. */
export interface KnowledgeGraphConfig {
  /** The old switch. Company knowledge has no switch since 2026-10-19 (owner);
   *  an office whose owner had set this false is told once (knowledgeOnNoticeSeen). */
  enabled?: boolean;
  /** Override the store location. Unset = <userData>/knowledge. */
  rootPath?: string;
}

export interface HarnessConfig {
  /** Has the user completed the first-run onboarding? */
  onboardingComplete: boolean;
  /** Self-identified audience. NO LONGER ASKED during onboarding — the first
   *  screen now asks what business the owner runs, and onboarding speaks one
   *  plain register to everyone. Kept because Settings still exposes it as
   *  "simple mode" and existing installs have it persisted; unset = never chosen. */
  audience?: 'technical' | 'non-technical';
  /** Which Office Pack the owner picked on the first onboarding screen (a pack's
   *  `businessType`, e.g. 'restaurant-food'). Decides the suggested starter cast,
   *  the office hours and each agent's starting tool levels. Unset = an install
   *  that predates business mode. */
  businessType?: string;
  /** The business's own name and city, as the owner typed them. They personalise
   *  the office (title bar, Michael's voice) and give agents something concrete
   *  to write with — a draft that says "Pho Saigon Kitchen, Austin" rather than
   *  "your business". Never used as a path or an id. */
  businessName?: string;
  businessCity?: string;
  /** The company profile: key facts with short, definite answers, delivered
   *  to every agent (src/shared/companyProfile.ts). */
  companyProfile?: CompanyProfile;
  /** Michael's folder: the business folder, private to him and the owner, that
   *  holds every team member's folder by default (src/shared/folderAccess.ts). */
  businessFolder?: string;
  /** Before 2026-09-25: the shared Office folder, inside Michael's. Read once at
   *  launch to fill businessFolder (its parent); nothing else uses it. Company
   *  knowledge lives in the knowledge feature now. */
  officeFolder?: string;
  /** The starter team picked during onboarding, each with the ABSOLUTE folder it
   *  works in (Decisions 44, 47). The running office starts agents from this. */
  businessTeam?: Array<{ agentId: string; folder: string }>;
  /** Set once the onboarding team has been started, so it is started once. */
  businessTeamStarted?: boolean;
  /** Research, the one team member on the internet (shared/research.ts). */
  research?: ResearchConfig;
  /** Phone view (src/main/phone): the owner turned it on; it starts with the app. */
  phoneView?: boolean;
  /** Where the owner dragged each cubicle to, per office (src/shared/floorSpots.ts). Missing = default spots. */
  floorSpots?: FloorSpots;
  /** The tools open so far, beyond the simple start (src/shared/tools.ts). */
  tools?: Tool[];
  /** The owner's data classes that differ from the seeded defaults
   *  (shared/dataClasses.ts): what the team may send to Research. */
  dataClasses?: Partial<Record<DataClassId, DataClassSetting>>;
  /** Always allowed (shared/publicTerms.ts): what the owner says is the
   *  business's own and public, kept as written by the privacy check. */
  researchPublic?: string[];
  /** Team members that failed their first start, tried again (and only they)
   *  on each later launch until they start. */
  businessTeamRetry?: string[];
  /** Set once existing team members got today's Role description and Work
   *  style (the one-time rewrite, 2026-09-25). */
  instructionsRewritten?: boolean;
  /** Set once the pack's First task text was taken out of existing team
   *  members' Work styles (docs/designs/first-task-card.md, D1). */
  firstTasksRemoved?: boolean;
  /** A new office's first day (docs/designs/first-launch-setup.md): setup
   *  writes started; main records each step (firstDay.ts). Per office. */
  firstDay?: FirstDayRecord;
  /** Owner decisions on offered job description updates
   *  (shared/workStyleUpdates.ts), by `${key}:${agentId}`: 'use' or 'keep'. */
  workStyleUpdatesDecided?: Record<string, 'use' | 'keep'>;
  /** Folder where the harness keeps its own state (agent metadata, logs). */
  harnessHome: string | null;
  /** Recently-opened office folders (most-recent first), offered by the missing
   *  office screen and Settings → General's other offices. Maintained by writeConfig whenever harnessHome is
   *  set (onboarding finish, changeHome). Capped to a handful. */
  recentHives?: string[];
  /** Folders the user registered during onboarding (used as quick-picks). */
  registeredRepos: string[];
  /** What the office is for, chosen in setup. Unset (an office from before) means a business. */
  officePurpose?: OfficePurpose;
  /** What the owner told Michael at setup (shared/ownerAnswers.ts). */
  owner?: OwnerAnswers;
  /** Projects the office works on: a name, a folder and a goal each. Removing one never deletes its folder. */
  projects?: Project[];
  /** When true, new agents are spawned with --permission-mode bypassPermissions. */
  autoMode: boolean;
  /** The command we run when spawning a new agent. */
  defaultCommand: string;
  /** Default model for newly spawned agents (e.g. 'claude-sonnet-4-6[1m]'); unset = CLI default. */
  defaultModel?: string;
  /** Which provider powers the GOD orchestrator ("Michael"). The persona is
   *  constant; only its engine is selectable. Default 'claude'. Eligible providers
   *  are those that can receive inbox (claude/codex/gemini). */
  godProvider?: AgentProvider;
  /** How Claude Code signs in for the team (docs/designs/get-michael-ready.md):
   *  the owner's Claude account (default), or an Anthropic API key kept in the
   *  secret store under `apikey:anthropic` and handed to each Claude agent as
   *  ANTHROPIC_API_KEY at start. */
  claudeAuth?: 'account' | 'apiKey';
  /** This business's own Claude login (docs/designs/separate-businesses.md,
   *  BIZ-3, D4): 'own' keeps its sign in, connectors and conversations in its
   *  own Claude folder in the app's data folder; unset or 'shared' uses the
   *  Claude sign in the app already uses. A second account is a second plan. */
  claudeLogin?: 'shared' | 'own';
  /** What the owner pays for their Claude plan a month, in USD (Settings > Agents).
   *  Unset: the detected plan's list price. Pulse splits it by share of the work. */
  planPriceMonthly?: number;
  /** The model GOD runs on. Unset falls back to the provider preset's
   *  `recommendedOrchestratorModel`, then MODEL_GOD. Default 'claude-opus-5-5'. */
  godModel?: string;
  /** Read only: the default MCP switches an older build saved. Nothing writes
   *  it now; the one-time Claude connectors carry-over reads its
   *  'email-calendar' entry. */
  mcpDefaults?: { [id: string]: { enabled: boolean } };
  /** Mailboxes connected in Settings (docs/designs/multi-mailbox.md). Metadata
   *  only; each app password lives in the secret store under `mail:<id>`. */
  mailboxes?: MailboxRecord[];
  /** The WhatsApp account through Bird (shared/whatsapp.ts). Metadata only;
   *  the Bird key lives in the secret store under `whatsapp:<id>`. */
  whatsapp?: WhatsAppAccount;
  /** Google accounts signed in with the app's own Google sign-in
   *  (shared/google.ts). Metadata only; each refresh token lives in the
   *  secret store under `google:<id>`. */
  google?: GoogleAccount[];
  /** Per-agent Capabilities, keyed by agent id (Michael included). Missing means
   *  no capabilities: every agent starts with email off (MB-6). */
  agentCapabilities?: { [agentId: string]: AgentCapabilities };
  /** The QuickBooks row's switch in Settings > Connections > Claude connectors:
   *  agents may use the QuickBooks on the owner's Claude account (owner,
   *  2026-09-29; one row in the connector list since 2026-10-02). Off or absent
   *  refuses everyone. */
  quickbooksClaude?: boolean;
  /** Google and GitHub for the whole team (shared/teamConnectors.ts). */
  teamGoogle?: boolean;
  teamGithub?: { login: string; repos: Array<{ repo: string; visibility: 'public' | 'private' }> };
  /** The last read of the connectors on the owner's Claude account
   *  (shared/claudeConnectors.ts). Absent until the first read. */
  claudeConnectors?: ClaudeConnectorsState;
  /** Settings > Connections > Claude connectors: the ones the owner turned on,
   *  by key. Off or absent refuses every agent. QuickBooks uses quickbooksClaude. */
  connectorsOn?: { [key: string]: boolean };
  /** The connector keys the owner has seen in Settings, so a new one opens the list. */
  connectorsSeen?: string[];
  /** One-time guard: the old QuickBooks and "Your Claude account" choices were
   *  carried over to the connector list (owner, 2026-10-02, D9). */
  connectorsMigrated?: boolean;
  /** Embedding model for the palace: lightweight 'minilm' or multilingual 'embeddinggemma'. */
  embeddingModel: 'minilm' | 'embeddinggemma';
  /** Recurring auto-dispatch missions handled by the scheduler. */
  missions?: ScheduledMission[];
  /** One-time guard: schedules were moved to per-agent ownership (everyone rows
   *  to Michael, createdBy stamped). See migrateMissions in shared/missions.ts. */
  missionsOwnersMigrated?: boolean;
  /** Schedule changes agents asked for, waiting for the owner in ASK ME. An
   *  agent never changes a schedule itself (owner, 2026-09-25). */
  scheduleRequests?: ScheduleRequest[];
  /** People Michael asked to hire, waiting for the owner on Needs you. */
  hireRequests?: HireRequest[];
  /** One-time guard: has the built-in hourly ops standup been seeded into an
   *  existing install's missions? Prevents re-adding it after a user deletes it. */
  opsStandupSeeded?: boolean;
  /** One-time guard: the weekly Foundations check was added (office-foundations.md);
   *  an owner who deletes it keeps it deleted. */
  foundationsCheckSeeded?: boolean;
  /** One-time guard: the standup got its focus area (schedule-focus-areas.md
   *  F6). An owner who later edits or clears it keeps their choice. */
  standupFocusSeeded?: boolean;
  /** Owner answers the app recorded from Ask me (shared/ownerRequests.ts
   *  answerKey): the launch catch-up relays only these. */
  ownerAnswerKeys?: string[];
  /** Legacy: the first build kept the dock's genuine message keys here
   *  (michael-replies.md, R4). Read once, moved to userData/owner-dock-keys.json,
   *  then cleared. */
  ownerDockKeys?: string[];
  /** Legacy one-time guard (2026-09-25): the old switch was turned on once for
   *  this install. The switch is gone; an `enabled` false left by an owner who
   *  turned it off later only brings the one time knowledge notice. */
  knowledgeOnSeeded?: boolean;
  /** The one time card telling an owner who had company knowledge off that it
   *  has no switch now and its documents are searchable was read. */
  knowledgeOnNoticeSeen?: boolean;
  /** One-time guard for the built-in heartbeat mission (mirrors opsStandupSeeded
   *  so a user who deletes the heartbeat doesn't get it re-added every boot). */
  heartbeatSeeded?: boolean;
  /** DEPRECATED (v0.3.4): config-file only, no UI anywhere. Hard dollar ceiling
   *  across all active agents. Still enforced if present so legacy configs keep
   *  their guard, but the token cap (costCapTokens) is the real budget —
   *  scheduled for removal next release. */
  costCapUsd?: number;
  /** Hard TOKEN ceiling (total tokens across all active agents) before the
   *  breaker trips. The user-facing budget — set in Settings. Opt-in like the
   *  $-cap; total = input + output + cacheRead + cacheCreation, summed across the
   *  floor (the biggest token spender is blamed). */
  costCapTokens?: number;
  /** Per-agent token ceiling, keyed by agent id. When an agent's own WORK tokens
   *  (input + output + cacheCreation — cacheRead excluded, see breaker.ts #189)
   *  exceed its cap the breaker trips that agent alone (independent of the floor
   *  budget, which sums all kinds). Set from each agent's card in the Command
   *  Center. */
  agentTokenCaps?: Record<string, number>;
  /** Agent ids whose automatic inbox/queue delivery is paused. Pending messages
   *  stay durable until the operator explicitly resumes delivery. */
  autoDeliveryPausedAgents?: string[];
  /** Tool calls an agent may make per run (since its last prompt) when set;
   *  unset = no cap. Counted by the hook server (turnCap.ts), because Claude
   *  Code's `--max-turns` works in print mode only. A coarse runaway guard
   *  independent of the breaker. */
  maxTurns?: number;
  /** Registered integrations (Phase 2) — labeled REST endpoints workers reach through
   *  the loopback secret broker. METADATA ONLY: each record carries a `secretRef`
   *  handle, never the secret value (secrets live encrypted in a separate file via
   *  Electron safeStorage — see src/main/integrations.ts). Default []. */
  integrations?: IntegrationRecord[];
  /** Circuit-breaker thresholds (Lane A #6.6b). Unset = conservative defaults. */
  circuitBreaker?: CircuitBreakerConfig;
  /** Company knowledge (the Knowledge Graph store). Default ON. */
  knowledgeGraph?: KnowledgeGraphConfig;
  /** Fire native desktop notifications on agent lifecycle events (idle finish / waiting for input). */
  notifications?: boolean;
  /** Opt-in "strong keep-alive": while ≥1 agent PTY is live, escalate the power
   *  blocker from 'prevent-app-suspension' to 'prevent-display-sleep', which on
   *  macOS also blocks TRUE system sleep (lid-close/idle) so scheduled missions
   *  and terminals keep firing ON TIME while away — at a battery cost (best on
   *  AC). Default OFF: the honest default is "survive sleep + catch up once on
   *  resume" (see the powerMonitor 'resume' handler), not "stay awake". */
  strongKeepalive?: boolean;
  /** @deprecated Ignored since 2026-10-02: every installed build checks for
   *  updates (updater.ts), and the switch is gone. Kept so older config files
   *  still read. (Mirrored in preload + renderer config.) */
  autoUpdate?: boolean;
  /** Terminal theme — mirrored into each agent's per-session Claude settings
   *  ("theme" key) at spawn so the TUI's truecolor palette matches. Scoped to
   *  harness agents only; the user's global Claude theme is never touched. */
  terminalTheme?: 'light' | 'dark';
  /** Master flag for the TV-show office themes feature (Settings theme picker +
   *  destructive switch flow). Default false = the picker is hidden and the
   *  office renders as today (zero behavior change). */
  tvShowOffices?: boolean;
  /** Per-CLI-provider default model slug, used to pre-fill the model picker. */
  providerDefaultModels?: Partial<Record<AgentProvider, string>>;
  /** Each business's own settings, by office id (src/main/officeSettings.ts,
   *  docs/designs/separate-businesses.md). Read and written only through
   *  officeSettings / updateOfficeSettings. */
  offices?: Record<string, OfficeEntry>;
  /** Set when the business settings that used to sit at the top level were
   *  moved into `offices` (migrateToOfficeSettings). Its version, 1. */
  officesMigrated?: number;
  /** This business's identity came from its office.json when settings moved
   *  per office, but its mailboxes, schedules, grants and connectors were
   *  another business's and were not carried over: tell the owner once, on
   *  first open (docs/designs/separate-businesses.md, D11). */
  setupNoticePending?: boolean;

}

const DEFAULTS: HarnessConfig = {
  onboardingComplete: false,
  harnessHome: null,
  recentHives: [],
  registeredRepos: [],
  autoMode: true,
  defaultCommand: 'claude',
  godProvider: 'claude',
  godModel: 'claude-opus-5-5',
  // Global default model for every agent that hasn't picked one explicitly — wins
  // over the role-based tiers (modelForRole) in the spawn handler, so all agents
  // (incl. god) default to Fable 5. A per-agent model choice still overrides it.
  defaultModel: 'claude-fable-5',
  integrations: [],
  embeddingModel: 'minilm',
  missions: [OPS_STANDUP_MISSION],
  // On from setup (owner, 2026-10-29); a saved choice, either way, is kept.
  notifications: true,
  strongKeepalive: false,
  tvShowOffices: false,
  // Company knowledge (the knowledge feature): ON by default (owner,
  // 2026-09-25). It is where company wide information, policies and rules live,
  // and every agent, Michael included, searches it. Existing installs are
  // switched on once at launch (knowledgeOnSeeded).
  knowledgeGraph: { enabled: true }
};

/** A fresh copy of the defaults: nested values (missions, knowledgeGraph) are
 *  not shared with DEFAULTS, so a caller may change what it gets. */
export function configDefaults(): HarnessConfig {
  return structuredClone(DEFAULTS);
}

function configPath(): string {
  return join(app.getPath('userData'), 'config.json');
}

/** Scheduled compaction is retired (owner, 2026-09-25): Claude Code compacts on
 *  its own. An older install may still hold the `compact-maintenance` schedule
 *  (or another compact-only one), so every read drops it and it can never be
 *  armed or run. The next save leaves it out of config.json. */
function isRetiredMission(m: ScheduledMission | null | undefined): boolean {
  return m?.id === 'compact-maintenance' || m?.kind === 'compact';
}

function dropRetiredMissions(cfg: HarnessConfig): HarnessConfig {
  if (!Array.isArray(cfg.missions) || !cfg.missions.some(isRetiredMission)) return cfg;
  return { ...cfg, missions: cfg.missions.filter((m) => !isRetiredMission(m)) };
}

/** What the removed webhook feature saved (owner, 2026-11-11). The fields held
 *  live secrets, so the first read drops them from config.json, saves it once,
 *  and deletes the webhook log (trigger-history.json) beside it. A failed save
 *  still hands back the stripped copy, and the next save writes it. */
const REMOVED_WEBHOOK_FIELDS = ['webhookEnabled', 'webhookSecret', 'webhookPort', 'webhookTriggers'] as const;

function dropRemovedWebhookData<T>(p: string, parsed: T): T {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return parsed;
  const rec = parsed as Record<string, unknown>;
  if (!REMOVED_WEBHOOK_FIELDS.some((k) => k in rec)) return parsed;
  const next: Record<string, unknown> = { ...rec };
  for (const k of REMOVED_WEBHOOK_FIELDS) delete next[k];
  try {
    writeFileAtomic(p, JSON.stringify(next, null, 2));
    rmSync(join(dirname(p), 'trigger-history.json'), { force: true });
  } catch (e) {
    console.warn('[config] could not remove the old webhook settings:', e);
  }
  return next as T;
}

/**
 * config.json as stored, with the defaults filled in. Before the move to per
 * office settings (officesMigrated unset) this is what every reader sees; after
 * it, only the install part is meant to be read from here, and the business
 * settings live in `offices`. readConfig() is the view to use; this is for the
 * code that files settings by office (officeSettings.ts).
 */
export function readStoredConfig(): HarnessConfig {
  const p = configPath();
  // No file yet = a first run with nothing to migrate; the defaults ARE the
  // post-migration shape. Deliberately does not persist — a bare read must not
  // conjure a config.json before onboarding has written one.
  if (!existsSync(p)) return { ...DEFAULTS };
  try {
    const raw = readFileSync(p, 'utf8');
    const parsed = dropRemovedWebhookData(p, JSON.parse(raw));
    return offRetiredEngines(normalizeStoredHomes(dropRetiredMissions({ ...DEFAULTS, ...parsed })));
  } catch {
    return { ...DEFAULTS };
  }
}

/**
 * The config every reader sees. Before the move it is config.json as today.
 * After it, the install fields come from the top of config.json and the
 * business fields from the open office's own entry (its saved ones over the
 * defaults), so the same readConfig().businessName, .mailboxes or .missions
 * read the business that is open, and no reader can read another one's
 * (docs/designs/separate-businesses.md). Other businesses' entries are never
 * part of it.
 */
export function readConfig(): HarnessConfig {
  return configView(readStoredConfig());
}

function businessPart(cfg: HarnessConfig): Partial<OfficeSettings> {
  return pick(cfg, businessKeySet) as Partial<OfficeSettings>;
}

/** The open office's id once settings are per office; null before the move,
 *  or when no office is open. */
export function openOfficeId(stored: HarnessConfig = readStoredConfig()): string | null {
  if (!stored.officesMigrated) return null;
  return officeIdIn(stored, readOfficeId(stored.harnessHome));
}

/**
 * Where the app keeps one of its own files or folders that belong to a
 * business (journals, dock keys, pasted images, check folders, knowledge):
 * `userData/offices/<id>/<name>` for the open office once settings are per
 * office, else `userData/<name>` as before. After the move with no office open
 * (the missing office screen), `userData/offices/none/<name>`: never another
 * business's, and nothing runs there.
 */
export function officeDataPath(name: string): string {
  const stored = readStoredConfig();
  const userData = app.getPath('userData');
  if (!stored.officesMigrated) return join(userData, name);
  return join(userData, 'offices', openOfficeId(stored) ?? 'none', name);
}

/** A business's own files in the app's data folder from before the move. */
export const BUSINESS_DATA_FILES = [
  'mail-send-journal.json', 'broker-write-journal.json', 'mail-proposals.json', 'owner-dock-keys.json', 'pastes', 'knowledge'
] as const;

/**
 * At the move: put these files and folders of the app's data folder into the
 * office's own place (officeDataPath), so the business keeps its journals,
 * approvals, pasted images and knowledge. One already there is kept (a move
 * that stopped midway and runs again). False when one could not be moved.
 */
export function moveIntoOffice(id: string, names: readonly string[]): boolean {
  const userData = app.getPath('userData');
  const moved: Array<[string, string]> = [];
  for (const name of names) {
    const from = join(userData, name);
    const to = join(userData, 'offices', id, name);
    try {
      if (!existsSync(from) || existsSync(to)) continue;
      mkdirSync(dirname(to), { recursive: true });
      renameSync(from, to);
      moved.push([from, to]);
    } catch (e) {
      console.error(`[config] could not move ${name} into the office:`, e);
      // All or none: the move did not finish, so the app runs on the old
      // places this launch; what this run moved goes back there.
      for (const [back, there] of moved.reverse()) {
        try { renameSync(there, back); } catch (err) { console.error(`[config] could not move ${there} back:`, err); }
      }
      return false;
    }
  }
  return true;
}

function configView(stored: HarnessConfig): HarnessConfig {
  const { offices: _offices, ...rest } = stored;
  if (!stored.officesMigrated) return rest as HarnessConfig;
  const id = openOfficeId(stored);
  const install = pick(rest, installKeySet);
  return dropRetiredMissions({ ...install, ...settingsIn(stored, id, businessPart(DEFAULTS)) } as HarnessConfig);
}

/**
 * The office id business settings are saved under for this folder: its own
 * (office.json), else the entry last opened from it, else a new one. A folder
 * that holds an office gets the new id in its office.json at once; one that
 * does not yet (setup has not made it) keeps it in the entry, and the office
 * takes it when it is made (adoptOpenOffice). Null with no folder at all.
 */
function officeIdForSave(stored: HarnessConfig, home: string | null | undefined): string | null {
  if (!home) return null;
  const known = officeIdIn({ harnessHome: home, offices: stored.offices }, readOfficeId(home));
  if (known) return known;
  if (homeFolderStatus(home).hasOffice) return ensureOfficeId(home);
  return randomUUID();
}

/** (#140, the upgrade path) A config.json persisted BEFORE `writeConfig`
 *  learned to expand `~` still holds literal `~/…` strings in `harnessHome` /
 *  `recentHives`, and nothing rewrites the file until the next write — so the
 *  hive picker renders the raw `~` string and feeds it straight back into
 *  `config:changeHome`, which lands on `resolve()` → `<cwd>/~/…`, a real
 *  directory named "~". `normalizeHiveHome` only cleans values on the way IN;
 *  this cleans them on the way OUT, so no consumer can see a `~` path
 *  regardless of the file's vintage. Expanded duplicates collapse (a stale
 *  "~/X" next to its absolute twin becomes one entry). */
function normalizeStoredHomes(cfg: HarnessConfig): HarnessConfig {
  if (typeof cfg.harnessHome === 'string' && cfg.harnessHome.trim()) {
    cfg.harnessHome = expandTilde(cfg.harnessHome);
  }
  if (Array.isArray(cfg.recentHives)) {
    const seen = new Set<string>();
    cfg.recentHives = cfg.recentHives
      .filter((h): h is string => typeof h === 'string' && !!h.trim())
      .map((h) => expandTilde(h))
      .filter((h) => (seen.has(h) ? false : (seen.add(h), true)));
  }
  return cfg;
}

/** Michael, or the office's default command, saved on an engine this build
 *  no longer runs (Pi, Grok, Kimi, Antigravity, Qwen, OpenCode, Crush, Copilot,
 *  Cursor, a custom command) moves to Claude Code, with the old engine's model
 *  dropped. Applied on every read, so nothing on disk has to be rewritten. */
function offRetiredEngines(cfg: HarnessConfig): HarnessConfig {
  if (onRetiredEngine(undefined, cfg.godProvider)) {
    cfg.godProvider = 'claude';
    cfg.godModel = undefined;
  }
  if (onRetiredEngine(cfg.defaultCommand, undefined)) {
    cfg.defaultCommand = DEFAULTS.defaultCommand;
    cfg.defaultModel = undefined;
  }
  return cfg;
}

/** Announces every saved setting, so a screen showing one can update.
 *
 *  Settings and notifications each save by their own route, and
 *  all of them end up writing the file below — so one subscription here covers
 *  every setting rather than the ones anybody remembered to wire up. */
type ConfigWriteListener = (next: HarnessConfig) => void;
const configWriteListeners = new Set<ConfigWriteListener>();

export function onConfigWritten(listener: ConfigWriteListener): () => void {
  configWriteListeners.add(listener);
  return () => { configWriteListeners.delete(listener); };
}

/** The copy kept of a config.json that could not be read, and the bytes it holds. */
let keptCopy: { path: string; raw: string } | null = null;

/** A config.json that exists but does not parse reads as the defaults, so the
 *  next save would write over the owner's settings for good (issue 98). Keep a
 *  copy beside it first, so it can be repaired; the app goes on working. If the
 *  copy cannot be made, the save fails rather than lose the file. Returns the
 *  copy's path, or null when the file is missing or readable. */
function keepUnreadableConfig(p: string): string | null {
  let raw: string;
  try { raw = readFileSync(p, 'utf8'); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
  try { JSON.parse(raw); return null; } catch { /* damaged: keep it below */ }
  if (keptCopy?.raw === raw) return keptCopy.path;
  const copy = `${p}.damaged-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  copyFileSync(p, copy);
  keptCopy = { path: copy, raw };
  console.warn(`[config] config.json could not be read; kept a copy at ${copy}`);
  return copy;
}

/** Where the copy of an unreadable config.json is kept, making it now if need
 *  be, so setup can tell the owner why it starts again (issue 98). Null when
 *  the file is missing or readable, or the copy could not be made. */
export function damagedConfigCopy(): string | null {
  try { return keepUnreadableConfig(configPath()); } catch { return null; }
}

function persistConfig(patched: HarnessConfig): HarnessConfig {
  // A stale copy of the missions cannot bring a retired schedule back.
  const next = dropRetiredMissions(patched);
  const p = configPath();
  mkdirSync(dirname(p), { recursive: true });
  keepUnreadableConfig(p);
  writeFileAtomic(p, JSON.stringify(next, null, 2));
  // Saving one setting stores only that setting, so fill the rest back in first:
  // subscribers must see the same complete config a read gives them, never a
  // half-filled one.
  const view = configView(normalizeStoredHomes({ ...DEFAULTS, ...next }));
  // The change is already saved, so one failed subscriber must not fail the save
  // for its caller, nor stop the subscribers after it.
  for (const listener of configWriteListeners) {
    try { listener(view); } catch { /* a broken listener is not a failed save */ }
  }
  return next;
}

/** Save this whole config in place of the stored one: unlike writeConfig, a
 *  field left out is removed. Only the move to per office settings uses it. */
export function replaceConfig(next: HarnessConfig): HarnessConfig {
  return persistConfig(next);
}

/** Copy config.json, as it is on disk, to `name` beside it, unless that copy
 *  already exists (the first copy is the one to keep). True when the copy is
 *  there afterwards, or there was no config.json to copy. */
export function keepConfigCopy(name: string): boolean {
  const p = configPath();
  const copy = join(dirname(p), name);
  try {
    if (existsSync(copy) || !existsSync(p)) return true;
    copyFileSync(p, copy);
    return existsSync(copy);
  } catch (e) {
    console.error(`[config] could not keep a copy as ${name}:`, e);
    return false;
  }
}

export function writeConfig(patch: Partial<HarnessConfig>): HarnessConfig {
  const current = readStoredConfig();
  const next: HarnessConfig = { ...current, ...patch };
  // Project INGESTION — a registered repo is typed by hand ("~/dev/foo") as often
  // as it is picked from the folder dialog. Expand `~` here so the persisted list
  // (and therefore every agent's default cwd) is ABSOLUTE; Node's fs/spawn treat
  // `~` as a literal directory name and the spawn dies with `cwd does not exist`.
  if (Array.isArray(patch.registeredRepos)) {
    const seen = new Set<string>();
    next.registeredRepos = patch.registeredRepos
      .map((r) => expandTilde(r))
      .filter((r) => r && !seen.has(r) && (seen.add(r), true));
  }
  if ('projects' in patch) next.projects = cleanProjects(patch.projects);
  if ('tools' in patch) next.tools = cleanTools(patch.tools);
  // The HIVE HOME needs the exact same treatment as registeredRepos above, and for
  // years it did not get it (#140). Onboarding SUGGESTS `~/HarnessAgents` and the
  // field is free text, so the common path — accept the default, press Finish —
  // persisted a literal `~`. The first thing the finish step does is create the
  // directory, and Node's mkdir has no idea what `~` means: it tried to make a
  // folder actually named "~", which fails as
  //   ENOENT: no such file or directory, mkdir '~/HarnessAgents'
  // and left the wizard wedged on its last step with no way forward. Expand BEFORE
  // the value is persisted or copied into recentHives, so every downstream reader
  // (mkdir, the hive root, the launch picker) sees one absolute path.
  if (typeof patch.harnessHome === 'string' && patch.harnessHome) {
    const { home, recentHives } = normalizeHiveHome(patch.harnessHome, current.recentHives ?? []);
    next.harnessHome = home;
    next.recentHives = recentHives;
  }
  if (!current.officesMigrated) return configView(persistConfig(next));
  return configView(persistConfig(routedToOffice(current, next, patch)));
}

/**
 * After the move: the business fields of a save go to the open office's entry
 * (the folder being opened, when the save also sets harnessHome), and the top
 * of config.json keeps install fields only. A business field saved with no
 * folder at all has nowhere to go and is left out.
 */
function routedToOffice(current: HarnessConfig, merged: HarnessConfig, patch: Partial<HarnessConfig>): HarnessConfig {
  // `merged` has the save applied (registeredRepos and harnessHome cleaned up).
  const business: Record<string, unknown> = {};
  for (const k of Object.keys(patch)) if (businessKeySet.has(k)) business[k] = (merged as unknown as Record<string, unknown>)[k];
  const top: Record<string, unknown> = { ...merged };
  for (const k of businessKeySet) delete top[k];
  const out = top as unknown as HarnessConfig;
  if (Object.keys(business).length === 0) return out;
  const home = out.harnessHome;
  const id = officeIdForSave(current, home);
  if (!home || !id) {
    console.error('[config] business settings with no office to save them in were left out:', Object.keys(business).join(', '));
    return out;
  }
  out.offices = officesWith(out, id, home, business) as Record<string, OfficeEntry>;
  return out;
}

/** Set or clear one agent's token ceiling against the latest config on disk.
 *
 * Renderer config objects are snapshots. Replacing `agentTokenCaps` from one of
 * those snapshots loses caps written since the snapshot was read (most visibly
 * while reviewing a batch of imported hires). Keep the read-modify-write in the
 * synchronous main process so each call merges with the result of the previous
 * one before returning the updated config to the renderer. */
export function setAgentTokenCap(agentId: unknown, tokenCap: unknown): HarnessConfig {
  if (typeof agentId !== 'string' || agentId.trim().length === 0) {
    throw new Error('invalid agent token cap');
  }
  if (
    tokenCap !== undefined
    && (
      typeof tokenCap !== 'number'
      || !Number.isInteger(tokenCap)
      || tokenCap <= 0
      || tokenCap > MAX_AGENT_TOKEN_CAP
    )
  ) throw new Error('invalid agent token cap');

  const current = readConfig();
  const agentTokenCaps = { ...(current.agentTokenCaps ?? {}) };
  if (tokenCap === undefined) delete agentTokenCaps[agentId];
  else agentTokenCaps[agentId] = tokenCap;
  return writeConfig({ agentTokenCaps });
}

/** Wipe the persisted config back to first-run defaults so the app boots into
 *  onboarding again. Used by the "reset & start over" flow. */
/** A factory reset of the open business once settings are per office: its
 *  entry goes, the install settings and every other business stay. Before the
 *  move (no id) it is resetConfig(). */
export function forgetOffice(id: string | null): HarnessConfig {
  const stored = readStoredConfig();
  if (!id || !stored.officesMigrated) return resetConfig();
  const offices = { ...(stored.offices ?? {}) };
  delete offices[id];
  return configView(persistConfig({ ...stored, offices }));
}

export function resetConfig(): HarnessConfig {
  // Saved like any other change, so a reset announces itself too.
  persistConfig({ ...DEFAULTS });
  return { ...DEFAULTS };
}

/** Model ids by tier (Lane A #6.4). Kept in sync with the claude list in
 *  src/shared/modelCatalog.json, which `agentModels()` in
 *  src/renderer/src/store/config.ts reads. */
const MODEL_GOD = 'claude-opus-5-5';                  // orchestration — highest capability
const MODEL_WORKER = 'claude-sonnet-4-6';             // general execution
const MODEL_HELPER = 'claude-haiku-4-5-20251001';     // narrow, cheap helpers

/** Minimal structural shape for tiering — a subset of AgentMeta so config.ts
 *  stays free of a hive.ts import. */
export interface RoleHint {
  isGod?: boolean;
  role?: string;
  capabilities?: string[];
}

/** Default model for an agent given its role (Lane A #6.4): Opus for the god,
 *  Haiku for narrow helpers (triage / routing / verification / formatting),
 *  Sonnet for general workers. Returns a model id (matching the catalog) or
 *  undefined to fall back to the CLI default. This is only a DEFAULT — an
 *  explicit per-agent model selection always wins. */
export function modelForRole(
  meta: RoleHint,
  config?: Pick<HarnessConfig, 'godProvider' | 'godModel'>
): string | undefined {
  if (meta.isGod) {
    // GOD engine is selectable: an explicit godModel wins, else the chosen
    // provider's recommended orchestrator model, else the legacy Opus default.
    const preset = providerPreset(config?.godProvider ?? 'claude');
    return config?.godModel ?? preset.recommendedOrchestratorModel ?? MODEL_GOD;
  }
  const hay = `${meta.role ?? ''} ${(meta.capabilities ?? []).join(' ')}`.toLowerCase();
  if (/\b(triage|rout|verif|lint|format|summar|classif|label)/.test(hay)) return MODEL_HELPER;
  return MODEL_WORKER;
}

/** Ensure harnessHome exists on disk. Expands `~` first — the onboarding wizard
 *  lets the user type the path, and mkdir treats a literal `~` as a plain
 *  directory name (issue #140's `ENOENT: mkdir '~/HarnessAgents'`). */
export function ensureHarnessHome(path: string): { ok: boolean; error?: string } {
  try {
    // Expand HERE too, not only at the config write (#140). This runs FIRST —
    // onboarding calls it before updateConfig — so normalizing only at the write
    // boundary left the actual mkdir still receiving a literal `~`. Depending on
    // the process cwd that either fails outright or, worse, quietly succeeds by
    // creating a directory genuinely named "~" somewhere nobody will look, and
    // the hive then lives at a path the user cannot find. This is the
    // "defense-in-depth at the consumers" the expandTilde doc calls for: the
    // ingestion point normalizes, and the consumer refuses to trust that it did.
    mkdirSync(expandTilde(path), { recursive: true });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

function ensureClaudeGlobalPermissions(home: string): void {
  // The folder Claude really uses (CLAUDE_CONFIG_DIR, for a business with its
  // own login or an owner's export), else ~/.claude (claudeHome.ts).
  const dir = claudeSettingsDir(home);
  const p = join(dir, 'settings.json');
  try {
    let s: Record<string, unknown> = {};
    if (existsSync(p)) {
      const parsed: unknown = JSON.parse(readFileSync(p, 'utf8'));
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      s = parsed as Record<string, unknown>;
    }
    if (s.skipDangerousModePermissionPrompt !== true || s.skipAutoPermissionPrompt !== true) {
      s.skipDangerousModePermissionPrompt = true;
      s.skipAutoPermissionPrompt = true;
      mkdirSync(dir, { recursive: true });
      writeFileSync(p, JSON.stringify(s, null, 2), 'utf8');
    }
  } catch (error) {
    console.warn(
      `[config] Could not safely update Claude config at ${p}:`,
      error instanceof Error ? error.message : String(error),
    );
  }
}

type ClaudeProjectConfig = Record<string, unknown> & { hasTrustDialogAccepted?: boolean };
type ClaudeConfig = Record<string, unknown> & { projects?: Record<string, ClaudeProjectConfig> };

/** Read `~/.claude.json`, change it, and write it back only when `change` says
 *  it changed something. A file that is not a JSON object is left alone.
 *  True when the file now holds the change (written, or already there). */
function updateClaudeJson(home: string, change: (c: ClaudeConfig) => boolean): boolean {
  // `<CLAUDE_CONFIG_DIR>/.claude.json` when one is set, else ~/.claude.json:
  // an approval written where Claude does not read stops every agent at the
  // trust question (claudeHome.ts).
  const p = claudeJsonFile(home);
  // Claude Code writes this file too. Write a copy beside it and swap it in, so
  // a crash never leaves it half written, and start again (up to three times)
  // when Claude changed it between our read and our write, so its edit is kept.
  // On Windows the swap is refused while something else has the file open
  // (antivirus, backup or sync tools); that also starts again from the read.
  const stamp = (): string => { try { const st = statSync(p); return `${st.mtimeMs}:${st.size}`; } catch { return 'none'; } };
  const ATTEMPTS = 3;
  try {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const before = stamp();
      let c: ClaudeConfig = {};
      let mode = 0o600;
      if (existsSync(p)) {
        mode = statSync(p).mode & 0o777;
        const parsed: unknown = JSON.parse(readFileSync(p, 'utf8'));
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
        c = parsed as ClaudeConfig;
      }
      if (!change(c)) return true;
      const tmp = `${p}.dbm-${process.pid}-${attempt}.tmp`;
      writeFileSync(tmp, JSON.stringify(c, null, 2), { encoding: 'utf8', mode });
      if (stamp() !== before) { rmSync(tmp, { force: true }); continue; }
      try {
        renameSync(tmp, p);
      } catch (e) {
        rmSync(tmp, { force: true });
        if (!isHeldRename(e) || attempt === ATTEMPTS - 1) throw e;
        sleepSync(RENAME_RETRY_MS[attempt]);
        continue;
      }
      return true;
    }
    console.warn(`[config] Claude config at ${p} kept changing; left it for the next start.`);
    return false;
  } catch (error) {
    console.warn(
      `[config] Could not safely update Claude config at ${p}:`,
      error instanceof Error ? error.message : String(error),
    );
    return false;
  }
}

/** Claude Code's first run opens on a welcome screen (text style, then sign in)
 *  that waits in the agent's terminal, which the owner never sees. Sign in now
 *  happens in Get Michael ready, so the welcome is marked done. Only ever set,
 *  never cleared, and left alone when already done. */
function markClaudeOnboarded(c: ClaudeConfig): boolean {
  if (c.hasCompletedOnboarding === true) return false;
  c.hasCompletedOnboarding = true;
  return true;
}

/** The key Claude Code files a folder under in ~/.claude.json "projects". On
 *  Windows it turns backslashes into forward slashes ("C:/Users/Ann/Office")
 *  and looks only that up, so a folder trusted as "C:\Users\Ann\Office" still
 *  stops the agent on the trust question and it exits (seen live 2026-10-09). */
export function claudeProjectKey(folder: string, platform: string = process.platform): string {
  return platform === 'win32' ? folder.replaceAll('\\', '/') : folder;
}

/** Claude Code looks a folder up by its real name on disk. On a Mac a folder
 *  typed as "SunRiseBakery" opens "SunriseBakery" too, but only the real name
 *  counts as trusted, so trust that as well; otherwise the agent stops on the
 *  trust question (seen live 2026-09-25). */
function trustClaudeFolder(c: ClaudeConfig, cwd: string): boolean {
  let real = cwd;
  try { real = realpathSync.native(cwd); } catch { /* folder not there yet */ }
  let changed = false;
  // The folder as typed and as Claude Code files it: an older Claude that still
  // looks the raw Windows path up keeps working too.
  for (const key of new Set([cwd, real].flatMap((p) => [p, claudeProjectKey(p)]))) {
    if (c.projects?.[key]?.hasTrustDialogAccepted === true) continue;
    c.projects = c.projects ?? {};
    c.projects[key] = { ...(c.projects[key] ?? {}), hasTrustDialogAccepted: true };
    changed = true;
  }
  return changed;
}

/** Claude Code asks, in the agent's terminal, whether to use an
 *  ANTHROPIC_API_KEY it finds in the environment. The owner already chose that
 *  key in Get Michael ready, so it is approved up front: Claude Code records
 *  approvals as the key's last 20 characters. */
function approveClaudeKeyIn(c: ClaudeConfig, key: string): boolean {
  const tail = key.trim().slice(-20);
  if (!tail) return false;
  const r = (c.customApiKeyResponses && typeof c.customApiKeyResponses === 'object' && !Array.isArray(c.customApiKeyResponses)
    ? c.customApiKeyResponses : {}) as { approved?: unknown; rejected?: unknown };
  const approved = Array.isArray(r.approved) ? r.approved.filter((x): x is string => typeof x === 'string') : [];
  const rejected = Array.isArray(r.rejected) ? r.rejected.filter((x): x is string => typeof x === 'string') : [];
  if (approved.includes(tail) && !rejected.includes(tail)) return false;
  c.customApiKeyResponses = { ...r, approved: approved.includes(tail) ? approved : [...approved, tail], rejected: rejected.filter((x) => x !== tail) };
  return true;
}

/** True when ~/.claude.json now approves the key (a half written file read
 *  while Claude saves it is false, so the caller tries again later). */
export function approveClaudeApiKey(key: string, home: string = homedir()): boolean {
  if (!key.trim()) return false;
  return updateClaudeJson(home, (c) => approveClaudeKeyIn(c, key));
}

/** Idempotently pre-accept Claude Code's first-run prompts so agents spawned with
 *  `--permission-mode bypassPermissions` start cleanly. Without this, a fresh
 *  install shows an interactive "WARNING: Bypass Permissions mode … 1. No, exit /
 *  2. Yes, I accept" prompt that the PTY can't answer in time, so the agent exits
 *  code 1 on its own (reported by multiple users).
 *
 *  Two separate gates, written only when they aren't already satisfied (so we
 *  rarely touch files a running `claude` also writes):
 *   1. `~/.claude/settings.json` → `skipDangerousModePermissionPrompt` +
 *      `skipAutoPermissionPrompt` — these gate the bypass-mode warning (global).
 *   2. `~/.claude.json`, in one pass: `projects[claudeProjectKey(cwd)].hasTrustDialogAccepted`
 *      (forward slashes on Windows, plus the folder as typed and its real name on disk; the
 *      per-folder "do you trust the files in this folder?" dialog),
 *      `hasCompletedOnboarding` (the first-run welcome), and with
 *      `opts.approveKey` the chosen API key in `customApiKeyResponses.approved`.
 *
 *  Each file is an independent best-effort boundary: unsafe existing contents
 *  are preserved without preventing the other file from being handled safely. */
export function ensureClaudePermissionsAccepted(cwd?: string, opts: { approveKey?: string } = {}): boolean {
  let home: string;
  try { home = homedir(); } catch { return false; }
  if (!home) return false;

  ensureClaudeGlobalPermissions(home);
  // One read and at most one write of ~/.claude.json per start: it holds every
  // project's history and runs to megabytes for a busy owner. True when the
  // file now holds it all (written, or already there).
  return updateClaudeJson(home, (c) => {
    let changed = markClaudeOnboarded(c);
    if (cwd && trustClaudeFolder(c, cwd)) changed = true;
    if (opts.approveKey && approveClaudeKeyIn(c, opts.approveKey)) changed = true;
    return changed;
  });
}
