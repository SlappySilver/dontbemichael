import type { StoppedMember } from '../shared/agentExit';
import type { DegradedNotice } from '../shared/degradedNotices';
import type { Period } from '../shared/teamPerformance';
import type { FirstDayDetail, FirstDayRecord, FirstDayStep } from '../shared/firstDay';
import type { JobRun, RunSuggestion } from '../shared/runCompare';
import type { HeldRow } from '../shared/heldRecord';
import type { LearnedNote } from '../shared/teamLearning';
import type { CheckedList } from '../shared/checkedRecord';
import type { OrganizedList } from '../shared/organizedRecord';
import type { PulseView } from '../shared/pulseView';
import type { CaseDraftResult, CaseInput, CaseOpen, CasePrep, CaseSaveResult, CaseSendOutcome } from '../shared/caseStudy';
import type { FoundationsView } from '../shared/foundations';
import type { OntologyView } from '../shared/ontology';
import type { ResearchConfig } from '../shared/research';
import type { DataClassId, DataClassSetting } from '../shared/dataClasses';
import type { ResearchKept } from '../shared/researchKept';
import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';

/** Which office the renderer's saved state belongs to. */
const OFFICE_STAMP_KEY = 'cth.officeId';
import type { OfficeRecord } from '../shared/officeRecord';
import type { MailboxRecord, AgentCapabilities, MailProvider, MailServer } from '../shared/mailboxes';
import type { OpenAttachmentResult, OriginalResult } from '../shared/emailLink';
import type { ClaudeConnectorsState } from '../shared/claudeConnectors';
import type { ScheduledMission, ScheduleRequest } from '../shared/missions';
import type { HireRequest } from '../shared/officeControl';
import type { MailProposal, ProposalDecision, StandingApproval } from '../shared/mailProposals';
import type { WhatsAppAccount } from '../shared/whatsapp';
import type { GoogleAccount } from '../shared/google';
import type { GitHubCapability, HeldWrite } from '../shared/github';
import type { OwnerDock } from '../shared/ownerRequests';
import type { AgentProvider } from '../shared/agentProvider';
import type { EngineSetupStatus } from '../shared/engineSetup';
import type { HireManifest } from '../shared/hire';
export type { HireManifest } from '../shared/hire';
import type { IntegrationRecord, IntegrationTemplate } from '../shared/integrations';
export type { IntegrationRecord, IntegrationTemplate } from '../shared/integrations';
import type { UpdateStatus } from '../shared/updateState';
import type { CliUpdateStatus } from '../shared/cliUpdate';
import type { OfficeBreakView } from '../shared/officeBreak';
import type { SilentEpisode } from '../shared/silentEngine';
export type { UpdateStatus } from '../shared/updateState';
import type { ToolStatus } from '../shared/toolCatalog';
export type { ToolStatus } from '../shared/toolCatalog';
import type { HeroPayload } from '../shared/heroPayload';
export type { HeroPayload } from '../shared/heroPayload';
import type { ModelCatalog } from '../shared/modelCatalogPayload';
export type { ModelCatalog, CatalogModel } from '../shared/modelCatalogPayload';
import type { HookEvent } from '../shared/hookEvents';
export type { HookEvent } from '../shared/hookEvents';
import type { OfficePack, PackOrigin } from '../shared/officePack';
export type { OfficePack, PackOrigin } from '../shared/officePack';

/** Renderer-visible integration record: the secretRef handle is redacted to a
 *  presence boolean. Matches main `integrations.listRecordsRedacted()` — the
 *  write-only secret contract (spec §2): a secret value is NEVER returned over IPC. */
export type IntegrationRecordView = Omit<IntegrationRecord, 'secretRef'> & { hasSecret: boolean };

// Injected at build time from package.json (see electron.vite.config.ts).
declare const __APP_VERSION__: string;

/** The renderer's roster as mirrored to `<harnessHome>/roster.json`. The agent
 *  entries stay `unknown` here for the same reason main leaves them opaque: the
 *  store owns that shape, and repeating it in the bridge would mean editing two
 *  files every time an agent gains a field. */
export interface RosterSnapshot {
  version: 1;
  savedAt: string;
  agents: unknown[];
  archived: unknown[];
  restorable: unknown[];
  queues: Record<string, unknown[]>;
  selectedId: string | null;
}

export interface HiveAgentMeta {
  id: string;
  name: string;
  /** Which CLI this agent runs on (claude/codex/gemini); defaults claude. */
  provider?: AgentProvider;
  role?: string;
  /** The pack card the member was hired from ("makers/webbuilder"). */
  roleKey?: string;
  capabilities?: string[];
  cwd: string;
  isGod?: boolean;
  /** Michael's prep assistant — send-only; enriches prompts and forwards them. */
  isAssistant?: boolean;
}

export interface HiveMessage {
  id: string;
  conversation: string;
  in_reply_to: string | null;
  from: string;
  to: string;
  act: 'request' | 'inform' | 'propose' | 'query' | 'agree' | 'refuse' | 'done';
  subject: string;
  body: string;
  hops: number;
  requires_reply: boolean;
  needs_human: boolean;
  created_at: string;
}

/** A hive message as the Messages tab reads it (`hive:history`). `subject` and
 *  `body` are REDACTED in the main process before crossing this boundary: the
 *  renderer never receives a raw body or a secret. Mirror of `RedactedMessage`
 *  in src/main/hive.ts. */
export interface RedactedMessage {
  id: string;
  conversation: string;
  from: string;
  to: string;
  act: HiveMessage['act'];
  subject: string;
  body: string;
  requires_reply: boolean;
  direction: 'inbox' | 'outbox';
  owner: string;
  archived: boolean;
  created_at: string;
}

export interface HiveRegistry {
  godId: string | null;
  /** `archived` agents have had their terminal closed — retained + flagged, not
   *  deleted; only live-PTY agents are 'active'. */
  agents: Record<string, HiveAgentMeta & {
    status: string;
    lastSeen: number;
    archived?: boolean;
    /** The owner closed this agent on purpose; its schedules were paused. */
    closedByOwner?: boolean;
    sessionId?: string;
  }>;
}

/** One question→answer exchange with the human, recorded ON the task card. */
export interface HumanQA {
  q: string;
  a?: string;
  askedAt?: string;
  answeredAt?: string;
  dismissedAt?: string;
}

/** A card on the task kanban, persisted to hive/tasks.json. */
export interface HiveTask {
  id: string;
  title: string;
  description?: string;
  assignee?: string;
  status: 'triage' | 'todo' | 'doing' | 'waiting' | 'blocked' | 'done';
  /** Who a Waiting card waits on (Michael writes it). */
  waitingOn?: string;
  dependsOn: string[];
  priority: number;
  createdAt: string;
  /** First-class human feedback: god appends {q}, the harness UI fills {a};
   *  the full history stays on the card. */
  humanQA?: HumanQA[];
  /** Outcome summary: the card's result when it is done. */
  result?: string;
  /** Ended by the owner's decision, not finished work (card-lifecycle.md D2). */
  closedBy?: 'owner';
  closedAt?: string;
  closedReason?: string;
}

/** A message the router just delivered, with its resolved recipient ids. Drives
 *  the envelope-handoff animation on the office floor. `needsHuman` is always
 *  false since Michael's replies to the owner land in his conversation dock
 *  (docs/designs/michael-replies.md); kept so older floor code still reads it. */
export interface HiveRouteEvent {
  id: string;
  from: string;
  to: string;
  act: 'request' | 'inform' | 'propose' | 'query' | 'agree' | 'refuse' | 'done';
  subject: string;
  targets: string[];
  needsHuman: boolean;
}

/** A direct hive message addressed to a provider that cannot drain hive inbox.
 *  The renderer turns this into a queued terminal work order for that agent. */
export interface HiveTerminalHandoffEvent {
  id: string;
  from: string;
  to: string;
  act: 'request' | 'inform' | 'propose' | 'query' | 'agree' | 'refuse' | 'done';
  subject: string;
  body: string;
  requiresReply: boolean;
  createdAt: string;
}

export interface SpawnPtyOptions {
  id: string;
  cwd: string;
  command: string;
  /** Which CLI to spawn; usually inferred from `command` in the main process. */
  provider?: AgentProvider;
  args?: string[];
  cols?: number;
  rows?: number;
  /** When present, the agent is provisioned in the hive at spawn. */
  hive?: HiveAgentMeta;
  /** When true (and cwd is a git repo), spawn the agent in its own git worktree. */
  isolate?: boolean;
  /** When true, continue the agent's prior CLI session if one was recorded
   *  (provider-aware: Claude/Gemini `--resume`, Codex `resume`). For
   *  Claude the main process looks up the session id from the hive registry and
   *  seeds its transcript into the cwd's project dir (#1 — restore on restart). */
  resume?: boolean;
  /** Fail before spawning when a requested resume cannot be attached. */
  requireResume?: boolean;
  /** Explicit Claude session id to resume (#2 — Add Agent "resume session"). The
   *  main process seeds that session's `.jsonl` into the target cwd's project dir
   *  (copying it from wherever it lives) and launches `claude --resume <id>`. */
  resumeSessionId?: string;
}

export interface PtyExit { exitCode: number; signal?: number | undefined }

/** A recurring schedule; the type lives in shared/missions.ts. */
export type { ScheduledMission, ScheduleRequest } from '../shared/missions';
export type { MailProposal, ProposalDecision, StandingApproval } from '../shared/mailProposals';
export type { OwnerDock, DockItem, DockQuestion, DockReply } from '../shared/ownerRequests';

/** Company knowledge config. Mirrors src/main/config.ts. */
export interface KnowledgeGraphConfig {
  enabled?: boolean;
  rootPath?: string;
}

/** Circuit-breaker thresholds (Lane A #6.6b). Mirrors src/main/config.ts. */
export interface CircuitBreakerConfig {
  enabled?: boolean;
  hardStop?: boolean;
  repeatedToolLimit?: number;
  errorStormLimit?: number;
  tokenVelocityPerMin?: number;
}

export interface HarnessConfig {
  onboardingComplete: boolean;
  /** Where the owner dragged each cubicle (src/shared/floorSpots.ts). */
  floorSpots?: import('../shared/floorSpots').FloorSpots;
  /** The tools open so far (src/shared/tools.ts). */
  tools?: import('../shared/tools').Tool[];
  /** Onboarding audience ('technical' | 'non-technical'). No longer asked during
   *  onboarding; still read by Settings. Mirrors src/main/config.ts. */
  audience?: 'technical' | 'non-technical';
  /** The Office Pack picked on the first onboarding screen, plus the business's
   *  own name and city. Mirrors src/main/config.ts. */
  businessType?: string;
  businessName?: string;
  businessCity?: string;
  /** Michael's folder: the business folder holding every team member's. */
  businessFolder?: string;
  /** Key facts about the business (src/shared/companyProfile.ts). */
  companyProfile?: import('../shared/companyProfile').CompanyProfile;
  /** Before 2026-09-25: the retired shared Office folder. */
  officeFolder?: string;
  /** The starter team picked during onboarding, each with the ABSOLUTE folder it
   *  works in (Decisions 44, 47). The running office starts agents from this. */
  businessTeam?: Array<{ agentId: string; folder: string }>;
  /** Set once the onboarding team has been started, so it is started once. */
  businessTeamStarted?: boolean;
  /** Research, the one team member on the internet (shared/research.ts). */
  research?: ResearchConfig;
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
   *  writes started, main records each step. Per office. */
  firstDay?: FirstDayRecord;
  /** Owner decisions on offered job description updates (shared/workStyleUpdates.ts). */
  workStyleUpdatesDecided?: Record<string, 'use' | 'keep'>;
  harnessHome: string | null;
  /** Recently-opened hive home folders (most-recent first). Mirrors src/main/config.ts. */
  recentHives?: string[];
  registeredRepos: string[];
  officePurpose?: 'projects' | 'business' | 'both';
  owner?: { name?: string; kind?: string; uses?: string[] };
  projects?: Array<{ id: string; name: string; folder: string; goal: string; members?: string[] }>;
  autoMode: boolean;
  defaultCommand: string;
  defaultModel?: string;
  /** Which provider+model powers the GOD orchestrator ("Michael"). Default
   *  'claude' / 'claude-opus-5-5'. Mirrors src/main/config.ts. */
  godProvider?: AgentProvider;
  godModel?: string;
  mailboxes?: MailboxRecord[];
  whatsapp?: WhatsAppAccount;
  /** Google accounts signed in with the app's own Google sign-in
   *  (shared/google.ts). Metadata only; each refresh token lives in the
   *  secret store under `google:<id>`. */
  google?: GoogleAccount[];
  agentCapabilities?: { [agentId: string]: AgentCapabilities };
  /** The QuickBooks row's switch under Settings > Connections > Claude connectors.
   *  Off or absent refuses everyone. Mirrors src/main/config.ts. */
  quickbooksClaude?: boolean;
  /** Connectors on the owner's Claude account, as last read. Mirrors src/main/config.ts. */
  claudeConnectors?: ClaudeConnectorsState;
  /** The connectors the owner turned on, by key (QuickBooks: quickbooksClaude). */
  connectorsOn?: { [key: string]: boolean };
  /** Connector keys the owner has seen in Settings. */
  connectorsSeen?: string[];
  /** The connector carry-over ran; a new office sets it at setup. */
  connectorsMigrated?: boolean;
  embeddingModel: 'minilm' | 'embeddinggemma';
  missions?: ScheduledMission[];
  opsStandupSeeded?: boolean;
  heartbeatSeeded?: boolean;
  notifications?: boolean;
  /** Opt-in strong keep-alive (prevent-display-sleep). Mirrors main + renderer
   *  HarnessConfig so updateConfig({ strongKeepalive }) is typed across the bridge. */
  strongKeepalive?: boolean;
  /** @deprecated Ignored since 2026-10-02: updates are always checked. */
  autoUpdate?: boolean;
  costCapUsd?: number;
  costCapTokens?: number;
  agentTokenCaps?: Record<string, number>;
  autoDeliveryPausedAgents?: string[];
  maxTurns?: number;
  circuitBreaker?: CircuitBreakerConfig;
  /** Company knowledge (the Knowledge Graph store). Default ON. */
  knowledgeGraph?: KnowledgeGraphConfig;
  /** Terminal theme, mirrored into each agent's per-session Claude settings. */
  terminalTheme?: 'light' | 'dark';
  /** TV-show office themes feature flag (Settings picker + switch flow). Default OFF. */
  tvShowOffices?: boolean;
  /** Per-CLI-provider default model slug, used to pre-fill the model picker. */
  providerDefaultModels?: Partial<Record<AgentProvider, string>>;
}

export interface MemoryStatus {
  available: boolean;
  enabled: boolean;
  active: boolean;
  initialized: boolean;
  palacePath: string | null;
  model: 'minilm' | 'embeddinggemma';
  bin: string | null;
}

/** Enterprise Knowledge Graph — corpus status, one document, and a search hit. */
export interface KnowledgeStatus {
  root: string;
  docCount: number;
  chunkCount: number;
  byModality: Record<string, number>;
}
export interface KnowledgeDoc {
  id: string;
  title: string;
  source: string;
  modality: string;
  mime: string | null;
  origExt: string;
  bytes: number;
  tags: string[];
  caption: string | null;
  chunkCount: number;
  addedAt: string;
  extractor: string;
  truncated: boolean;
  /** When an edit the owner saved was last read in. */
  updatedAt?: string;
}
export interface KnowledgeIngestResult {
  ok: boolean;
  results: Array<{ ok: boolean; srcPath: string; docId?: string; chunkCount?: number; error?: string }>;
  error?: string;
}

/** Real token usage + estimated USD cost summed from an agent's Claude Code
 *  transcripts under ~/.claude/projects. Reconciler/fallback path — now priced
 *  PER MODEL (not Sonnet-for-everyone). The live path uses AgentUsageSample. */
export interface AgentUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  estimatedCostUsd: number;
  /** Most-recently-seen model id (normalized), if any priced record was found. */
  model?: string;
}

/** Live cumulative cost/token snapshot from the OTel collector (the locked
 *  cross-lane seam). PII-free by construction. Mirrors telemetry.ts. */
export interface AgentUsageSample {
  agentId: string;
  sessionId: string;
  ts: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheCreation: number;
  model: string;
  usd: number;
}

/** One tool invocation for the per-agent span waterfall (#7B.2). Ephemeral. */
export interface ToolSpan {
  agentId: string;
  sessionId: string;
  ts: number;
  tool: string;
  success: boolean;
  durationMs: number;
  decision?: 'accept' | 'reject';
  error?: string;
}

/** Power-resume signal (mirrors the emitter in src/main). Fired after the Mac
 *  wakes from sleep / unlocks: `dead` lists PTY ids that were live before sleep
 *  but emitted nothing after resume (wedged terminals); `total` is how many were
 *  checked. The renderer auto-respawns exactly the `dead` ids. */
export interface PowerResumeEvent {
  reason: string;
  awayMs: number | null;
  dead: string[];
  total: number;
}

/** Closing-time progress event (mirrors src/main/closingTime.ts). */
export interface ClosingTimeEvent {
  phase: 'started' | 'progress' | 'complete' | 'timeout' | 'cancelled';
  /** Workers that have ACKed so far / every worker closing time started
   *  with, including any later closed without or whose terminal ended (see
   *  `waiting` for who is still waited on). */
  acked: number;
  total: number;
  /** Team members who confirmed. */
  confirmed: string[];
  /** Team members still being waited on. */
  waiting: string[];
  /** Team members the owner chose to close without. */
  excused: string[];
  /** Michael's id, for his own row. */
  godId: string;
  /** False once Michael's terminal has ended. */
  godLive: boolean;
  /** The app reopens itself after closing. */
  relaunch: boolean;
  /** Closing to open another business: "Closing <from> to open <to>" (to is
   *  null for a business with no name yet). */
  switching?: { from: string; to: string | null };
}

/** Per-agent operator-control state (#7C.1–7C.3). */
export interface AgentControlSnapshot {
  paused: boolean;
  halted: boolean;
  autoDeliveryPaused: boolean;
  gatedTools: string[];
  pendingSteers: number;
}

/** Circuit-breaker state (Lane A #6 → this lane's avatars/meter). */
export interface BreakerState {
  agentId: string;
  level: 'healthy' | 'steering' | 'constrained' | 'stopped';
  reason: string;
  ts: number;
}

/** Live telemetry push payload (channel `telemetry:event`). */
export type TelemetryEvent =
  | { kind: 'usage'; sample: AgentUsageSample }
  | { kind: 'tool_result'; span: ToolSpan }
  | { kind: 'api_error'; agentId: string; sessionId: string; ts: number; error: string };

/** Cold-start backfill from the collector. */
export interface TelemetrySnapshot {
  usage: AgentUsageSample[];
  spans: Record<string, ToolSpan[]>;
}

/** A GitHub issue, normalized for the renderer (labels/assignees flattened to names). */
export interface GHIssue {
  number: number;
  title: string;
  body: string;
  url: string;
  labels: string[];
  assignees: string[];
}

const api = {
  version: __APP_VERSION__,

  // ─── Office Packs ────────────────────────────────────────────────────────
  /** The business types onboarding offers, each with its core agents already
   *  merged in. `problems` names any pack that could not be read — the list is
   *  never empty because of one bad file, so the first screen always has
   *  something to click. */
  packsList: (): Promise<{
    packs: Array<{ pack: OfficePack; origin: PackOrigin }>;
    problems: Array<{ file: string; reason: string }>;
    core?: OfficePack;
  }> => ipcRenderer.invoke('packs:list'),

  // ─── Agent folders (Decisions 44, 45) ───────────────────────────────────
  /** Default `~/Documents/<Business>/<Folder>` paths for the team screen, or
   *  under `root` when the owner picked Michael's folder. Creates nothing. */
  foldersSuggest: (businessName: string, folders: string[], root?: string): Promise<{
    home: string; root: string; byFolder: Record<string, string>; rootRefused?: boolean;
  }> => ipcRenderer.invoke('folders:suggest', { businessName, folders, root }),
  /** Which of `names` already exist as folders under `root`. Reads only. */
  foldersExist: (root: string, names: string[]): Promise<Record<string, boolean>> =>
    ipcRenderer.invoke('folders:exists', { root, names }),
  /** The hire wizard's distinct job check against every teammate (design D6). */
  hireCheckDistinct: (
    job: { name: string; title: string; routing: string; workStyle?: string; mailbox?: string },
    team: Array<{ name: string; title: string; routing: string; workStyle?: string; mailbox?: string }>,
    requestId?: string,
    /** 'change' from Edit agent: handoffs between them are not an overlap. */
    mode?: 'hire' | 'change',
    /** For a change: which job this reads, the one before it or after (logged). */
    phase?: 'before' | 'after'
  ): Promise<{ distinct: boolean; overlapsWith: string[]; why: string; suggestion?: string; source: 'ai' | 'rules' }> =>
    ipcRenderer.invoke('hire:checkDistinct', { job, team, requestId, mode, phase }),
  /** Stop a check the owner moved past (another job picked, or back a step). */
  hireCheckStop: (requestId: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('hire:checkStop', requestId),
  /** Rewrite a work style: the agent's instructions as the owner's plain
   *  description, or the owner's description as instructions. */
  workStyleConvert: (req: {
    to: 'plain' | 'instructions';
    text: string;
    ctx: { name: string; title?: string; business?: { name?: string; city?: string }; manager?: string };
    previous?: string;
  }): Promise<{ text: string; source: 'ai' | 'rules' }> => ipcRenderer.invoke('workStyle:convert', req),
  /** "What should change?": the owner's change requests applied to a job (or
   *  a new job written from one description): the new instructions, plain
   *  words and "What X handles" (null when the duties didn't change), or one
   *  question for the owner. Rides the convert channel; stop it with
   *  workStyleConvertStop and the same request id. */
  workStyleRevise: (req: {
    requestId?: string;
    ctx: { name: string; title?: string; business?: { name?: string; city?: string }; manager?: string };
    current: { instructions: string; handles: string };
    changes: string[];
    answer?: { question: string; answer: string };
    /** Every answer the owner gave this change, oldest first (a clash and
     *  where tracked numbers live). */
    answers?: Array<{ question: string; answer: string }>;
    lead?: boolean;
    /** How the owner says the work splits with the teammates the overlap
     *  check named (`teammates`), and the member's live handoffs that a change
     *  may take back (overlap split plan). */
    explanation?: string;
    teammates?: Array<{ id: string; name: string; title?: string }>;
    handoffList?: Array<{ toId: string; scope: string; line: string; toTitle?: string }>;
    /** Edit agent only: ask where tracked numbers live when the job doesn't say. */
    askHome?: boolean;
    /** A pack update worked into the member's current job (WORK_STYLE_UPDATES). */
    update?: boolean;
  }): Promise<
    | { kind: 'ok'; instructions: string; plain: string; handles: string | null; summary: string[]; oneTimeTask?: string;
      handoffs?: Array<{ toId: string; scope: string }>; drops?: Array<{ toId: string; scope: string }> }
    | { kind: 'question'; question: string; choices: Array<{ label: string; suggested?: boolean }> }
    | { kind: 'home'; question: string }
    | { kind: 'error'; reason: 'no-name' | 'not-started' | 'slow' | 'unreadable' | 'engine' | 'stopped' | 'failed' | 'cancelled' }
  > => ipcRenderer.invoke('workStyle:convert', { ...req, to: 'revise' }),
  /** Where a rewrite is (starting, reading, writing) and what it has written
   *  so far, by its request id. Returns the unsubscribe. */
  onWorkStyleProgress: (
    requestId: string,
    cb: (p: { stage: 'starting' | 'reading' | 'writing'; preview?: { summary: string[]; plain: string; question: string } }) => void
  ): (() => void) => {
    const channel = `workStyle:progress:${requestId}`;
    const listener = (_e: IpcRendererEvent, p: Parameters<typeof cb>[0]) => cb(p);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  /** Stop a rewrite still running (the dialog closed, or Stop). */
  workStyleConvertStop: (requestId: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('workStyle:convertStop', requestId),
  /** Check a job's focus area against the Work style and the agent's other
   *  jobs (schedule-focus-areas.md, FA3). `checked: false` when it couldn't run. */
  workStyleCheckFocus: (req: {
    agentId?: string; name: string; job: string; focus: string; workStyle: string; others: Array<{ job: string; focus: string }>;
  }): Promise<{ checked: boolean; conflict?: string }> => ipcRenderer.invoke('workStyle:checkFocus', req),
  /** Create each folder if it's missing. Never touches an existing folder's contents. */
  foldersEnsure: (paths: string[]): Promise<Array<
    { ok: true; path: string; created: boolean } | { ok: false; path: string; reason: string }
  >> => ipcRenderer.invoke('folders:ensure', paths),

  // ─── PTY ─────────────────────────────────────────────────────────────────
  /** `cwd` in the result is the TILDE-EXPANDED absolute path main actually spawned
   *  into — the renderer stores that, not the raw `~/…` the user typed. */
  spawnPty: (opts: SpawnPtyOptions): Promise<{ ok: boolean; error?: string; cwd?: string; worktreePath?: string; resumeNotFound?: boolean; resumed?: boolean; name?: string }> =>
    ipcRenderer.invoke('pty:spawn', opts),
  writePty: (id: string, data: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('pty:write', id, data),
  resizePty: (id: string, cols: number, rows: number): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('pty:resize', id, cols, rows),
  redrawPty: (id: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('pty:redraw', id),
  /** A terminal still drawn past its box after a fit: sizes only, to the office log. */
  logTerminalOverflow: (info: Record<string, number | string>): void =>
    ipcRenderer.send('terminal:overflow', info),
  /** `restart`: the same member starts again at once, so its isolated
   *  worktree stays (ship review 2026-10-17: a restart deleted it). */
  killPty: (id: string, opts?: { restart?: boolean }): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('pty:kill', id, opts),
  listPtys: (): Promise<Array<{
    id: string;
    cwd: string;
    command: string;
    pid: number;
    lastOutputAt: number;
    hasOutput: boolean;
  }>> =>
    ipcRenderer.invoke('pty:list'),
  /** Resolve a Claude session id to the cwd it originally ran in (Add Agent
   *  resume auto-fill), or null if the id is invalid/unknown. */
  resolveSessionCwd: (sessionId: string): Promise<string | null> =>
    ipcRenderer.invoke('session:resolveCwd', sessionId),
  onPtyData: (id: string, cb: (data: string) => void): (() => void) => {
    const channel = `pty:data:${id}`;
    const listener = (_e: IpcRendererEvent, data: string) => cb(data);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  onPtyExit: (id: string, cb: (info: PtyExit) => void): (() => void) => {
    const channel = `pty:exit:${id}`;
    const listener = (_e: IpcRendererEvent, info: PtyExit) => cb(info);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  /** Fires when an agent is auto restart-and-continued into this SAME pty after a
   *  first-time engine-CLI install. The terminal should re-arm in place (clear the
   *  "process exited" line + re-enable input) so the relaunched CLI paints clean. */
  onPtyRelaunch: (id: string, cb: () => void): (() => void) => {
    const channel = `pty:relaunch:${id}`;
    const listener = () => cb();
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },

  // ─── Dialog ──────────────────────────────────────────────────────────────
  chooseFolder: (): Promise<{ ok: true; path: string } | { ok: false; error: string }> =>
    ipcRenderer.invoke('dialog:chooseFolder'),

  // ─── Terminal.app ────────────────────────────────────────────────────────
  openTerminalAt: (cwd: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('terminal:openAtFolder', cwd),

  // ─── Clipboard ─────────────────────────────────────────────────────────────
  copyToClipboard: (text: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('app:copyToClipboard', text),
  /** The file tab's Copy: text, and HTML when given, in one clipboard write. */
  copyRich: (data: { text: string; html?: string }): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('app:copyRich', data),
  /** The file tab's Copy for a picture: PNG bytes drawn from the shown picture. */
  copyImage: (png: Uint8Array): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('app:copyImage', png),
  /** Report a problem: a picture of the window, the prefilled bug report, then
   *  the picture shown in Downloads. Answers once the report page opened. */
  reportProblem: (): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('app:reportProblem'),
  /** A screen crash or renderer error, for automatic failure reports. Main
   *  scrubs and checks it again; no message text is sent, only the name and
   *  the stack (docs/designs/auto-report-failures.md). */
  reportFailure: (f: { kind: 'screen-crash' | 'renderer-error'; name: string; stack: string; component?: string }): void =>
    ipcRenderer.send('failure:report', f),
  /** The right-click "Copy link address" label, in the app language. */
  setCopyLinkLabel: (label: string): void =>
    ipcRenderer.send('app:setCopyLinkLabel', label),
  /** Read the system clipboard as plain text ('' when empty/unreadable). */
  readClipboard: (): Promise<string> =>
    ipcRenderer.invoke('app:readClipboard'),
  /** Clipboard text, read SYNCHRONOUSLY. Only for the terminal's paste shortcut,
   *  where an async read loses a race against dictation tools that restore the
   *  previous clipboard right after sending the paste key.
   *
   *  TRADEOFF, stated plainly because sendSync blocks the renderer until main
   *  answers: this app has a history of main-thread stalls (iCloud-evicted files
   *  wedging a spawnSync git call), and during such a stall this call freezes the
   *  paste keystroke rather than merely delaying it. Accepted because a clipboard
   *  read is a memory lookup with no I/O, and because the async alternative is
   *  measurably WRONG — it pastes the user's previous clipboard. Do not reach for
   *  sendSync elsewhere on this reasoning; it is justified by the race, not by
   *  convenience. */
  readClipboardSync: (): string => {
    try { return ipcRenderer.sendSync('app:readClipboardSync') ?? ''; } catch { return ''; }
  },

  // ─── Config ──────────────────────────────────────────────────────────────
  getConfig: (): Promise<HarnessConfig> =>
    ipcRenderer.invoke('config:get'),
  /** Where the copy of an unreadable settings file is kept, or null (issue 98). */
  damagedConfigCopy: (): Promise<string | null> =>
    ipcRenderer.invoke('config:damagedCopy'),
  updateConfig: (patch: Partial<HarnessConfig>): Promise<HarnessConfig> =>
    ipcRenderer.invoke('config:update', patch),
  /** The dragged cubicle spots of the open office ({} = all default). */
  getFloorSpots: (): Promise<import('../shared/floorSpots').FloorSpots> =>
    ipcRenderer.invoke('floor:spots'),
  /** Move one cubicle (spot = its layout key, x/y = box top-left, whole grid units). Saved per office; config:changed follows. */
  setFloorSpot: (spot: string, x: number, y: number): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('floor:setSpot', spot, x, y),
  /** Put one cubicle back on its default spot. */
  resetFloorSpot: (spot: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('floor:resetSpot', spot),
  /** Set or clear one per-agent token ceiling against main's latest config. */
  setAgentTokenCap: (agentId: string, tokenCap?: number): Promise<HarnessConfig> =>
    ipcRenderer.invoke('config:setAgentTokenCap', agentId, tokenCap),
  ensureHarnessHome: (path: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('config:ensureHome', path),
  /** Change the harness home folder. 'move' copies the existing hive + palace
   *  into the new folder (old kept as a safety net); 'fresh' just re-points and
   *  bootstraps an empty home. On success the app relaunches (never resolves);
   *  on failure (e.g. copy error) returns { ok: false, error }. */
  /** Resolves ok with `closing` when the switch waits for closing time (the
   *  closing bar takes over; the app reopens on the other office when it ends). */
  changeHome: (newHome: string, mode: 'move' | 'fresh'): Promise<{ ok: boolean; error?: string; guard?: 'otherBusiness' | 'newBusiness'; closing?: boolean }> =>
    ipcRenderer.invoke('config:changeHome', { newHome, mode }),
  /** Switch now from the closing bar, without waiting for the team (D20). */
  switchNow: (): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('office:switchNow'),
  /** Every business on this install for the business menu (DT1); perOffice is
   *  false before settings are per office, when there is one business and no menu. */
  listBusinesses: (): Promise<{ perOffice: boolean; businesses: Array<{ id: string; home: string; name: string | null; state: 'open' | 'closed' | 'missing' | 'setup'; closedAt?: number }> }> =>
    ipcRenderer.invoke('office:list'),
  /** Find it: point a business whose folder went missing at its folder (only the same office). */
  relocateBusiness: (id: string, path: string): Promise<{ ok: boolean; error?: 'notFound' | 'notThatOffice' }> =>
    ipcRenderer.invoke('office:relocate', id, path),
  /** Add a business (DT3): file the wizard's answers under the new business's
   *  own entry, never the open one's; the renderer then switches to it. */
  addBusiness: (p: { id?: string; home: string; settings: Record<string, unknown>; install?: Record<string, unknown> }): Promise<{ ok: boolean; id?: string; error?: string }> =>
    ipcRenderer.invoke('office:addBusiness', p),
  /** Back to office from Add a business: keep what was typed as Setup not finished. */
  saveBusinessDraft: (p: { id?: string; home: string; step: string; settings: Record<string, unknown> }): Promise<string | null> =>
    ipcRenderer.invoke('office:saveDraft', p),
  /** A business left before the end of its setup, to reopen the wizard where it stopped. */
  businessDraft: (id: string): Promise<{ id: string; home: string; step: string; settings: Record<string, unknown> } | null> =>
    ipcRenderer.invoke('office:draft', id),
  /** Back up everything on this computer to a file the owner picks, secrets
   *  sealed with `password` (docs/designs/backup-restore.md). */
  backupCreate: (password: string): Promise<{ ok: boolean; error?: string; path?: string; files?: number; bytes?: number }> =>
    ipcRenderer.invoke('backup:create', password),
  /** Pick a backup file and read what is in it, before anything is restored. */
  backupPick: (): Promise<{ ok: boolean; error?: string; path?: string; summary?: { createdAt: number; appVersion: string; businesses: string[]; hasSecrets: boolean; fromOtherHome: boolean } }> =>
    ipcRenderer.invoke('backup:pick'),
  /** Restore it: replaces what is on this computer, then the app reopens. */
  backupRestore: (path: string, password: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('backup:restore', path, password),
  /** After a restore that stopped partway: reopen the app on what came back. */
  backupReopen: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('backup:reopen'),
  onBackupProgress: (cb: (p: { files: number; bytes: number }) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, p: { files: number; bytes: number }) => cb(p);
    ipcRenderer.on('backup:progress', listener);
    return () => ipcRenderer.removeListener('backup:progress', listener);
  },
  /** Address suggestions for what was typed in the street field (Photon,
   *  OpenStreetMap). ok false: none this time; the fields are typed by hand. */
  suggestAddress: (typed: string, lang?: string): Promise<{ ok: boolean; suggestions?: Array<{ label: string; address: { street?: string; city?: string; region?: string; postalCode?: string; country?: string } }> }> =>
    ipcRenderer.invoke('address:suggest', typed, lang),
  /** Remove a business whose setup was never finished (not the open one). */
  removeUnfinishedBusiness: (id: string): Promise<boolean> => ipcRenderer.invoke('office:removeUnfinished', id),
  /** Remove a finished business whose folder is gone, with its saved passwords and history. */
  removeMissingBusiness: (id: string): Promise<boolean> => ipcRenderer.invoke('office:removeMissing', id),
  /** Whether a folder (default: the current home) exists and holds an office. */
  homeStatus: (path?: string): Promise<{ path: string | null; exists: boolean; hasOffice: boolean }> =>
    ipcRenderer.invoke('config:homeStatus', path),
  /** What is in a folder: an office, and if so its business and team, read from
   *  its office.json or, for an older office, its hive registry. Setup uses it
   *  to continue an existing office by folder, never by business name. */
  officeFind: (path: string): Promise<{
    path: string | null;
    hasOffice: boolean;
    record: OfficeRecord | null;
    source: 'file' | 'registry' | null;
  }> => ipcRenderer.invoke('office:find', path),
  /** Start an empty office at the current home path after it went missing.
   *  Relaunches on success (never resolves); returns { ok: false } on failure. */
  startOverHere: (): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('config:startOverHere'),

  // ─── Filesystem (sandboxed to cwd) ───────────────────────────────────────
  /** Raw bytes for files the text reader refuses (images). The renderer has no way to
   *  load them off disk — the CSP allows no `file:` source and no file protocol
   *  is registered — so images travel as bytes and become a `blob:` URL in the
   *  renderer, which `img-src` already permits. Root-confined and size-capped in
   *  the main process; `mime` is derived from the extension. */
  readBinary: (root: string, rel: string): Promise<
    // `Uint8Array<ArrayBuffer>`, not the bare alias: structured clone always
    // hands the renderer a view over a plain ArrayBuffer, and saying so is what
    // lets the value go straight into `new Blob([...])` — the default
    // `ArrayBufferLike` admits SharedArrayBuffer, which BlobPart rejects.
    { ok: true; bytes: Uint8Array<ArrayBuffer>; mime: string; path: string; size: number }
    | { ok: false; error: string }
  > => ipcRenderer.invoke('fs:readBinary', root, rel),
  /** v0.3.4: existence check for an absolute path (expands ~) — backs the
   *  terminal ⌘-click markdown flow. Metadata only, never contents. */
  statAbs: (p: string): Promise<{ exists: boolean; isFile: boolean; path: string }> =>
    ipcRenderer.invoke('fs:statAbs', p),
  /** Show a path in the OS file browser (Finder / Explorer / the Linux default).
   *  Backs ⌘-click on a terminal path we have no viewer for. Reveals only — main
   *  never launches a file's default application, because the path came from
   *  agent output. */
  revealPath: (p: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('fs:revealPath', p),
  /** The Profile tab's Open folder: the agent's work folder as the app has it
   *  on record, opened. Main looks the folder up itself. */
  openAgentFolder: (id: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('fs:openAgentFolder', id),
  /** The files an Ask me question names: whether each opens in its default
   *  app, is only shown in Finder, or is missing. Main decides
   *  (docs/designs/ask-me-open-file.md). */
  askFiles: (paths: string[], who: { raisedBy?: string; assignee?: string }): Promise<Array<{ verdict: 'open' | 'reveal' | 'missing'; tab: boolean; path: string }>> =>
    ipcRenderer.invoke('fs:askFiles', paths, who),
  /** Files a question names without their ending: the ones found in the
   *  office's folders, by name, each with its full path (owner, 2026-10-19). */
  askFileNames: (names: string[], who: { raisedBy?: string; assignee?: string }): Promise<Record<string, { verdict: 'open' | 'reveal' | 'missing'; tab: boolean; path: string }>> =>
    ipcRenderer.invoke('fs:askFileNames', names, who),
  /** Read a named file for its office tab (docs/designs/open-file-tab.md). Main
   *  checks the folders again; `place` is 'office' or a team member's id. */
  readAskFile: (p: string, who: { raisedBy?: string; assignee?: string }): Promise<
    | { ok: true; path: string; kind: 'markdown' | 'text' | 'json' | 'csv' | 'sheet' | 'image' | 'document'; text?: string; bytes?: Uint8Array; mime?: string; size: number; place: string; folder: string[] }
    | { ok: false; error: 'not found' | 'too large' | 'unreadable' }
  > => ipcRenderer.invoke('fs:readAskFile', p, who),
  /** Watch an open file tab's file; `onAskFileChanged` fires with its id. */
  watchAskFile: (id: string, p: string, who: { raisedBy?: string; assignee?: string }): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('fs:watchAskFile', id, p, who),
  unwatchAskFile: (id: string): Promise<void> => ipcRenderer.invoke('fs:unwatchAskFile', id),
  onAskFileChanged: (cb: (id: string) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, id: string) => cb(id);
    ipcRenderer.on('fs:askFileChanged', listener);
    return () => ipcRenderer.removeListener('fs:askFileChanged', listener);
  },
  /** Every job on the boards (main/boards.ts), newest first. */
  listBoards: (): Promise<Array<{ manager: string; slug: string; hasReport: boolean; mtime: number; files: Array<{ name: string; path: string; role: 'plan' | 'scout' | 'builder' | 'report'; size: number; mtime: number }> }>> =>
    ipcRenderer.invoke('boards:list'),
  /** Open (or, when main says so, show in Finder) one file an Ask me question names. */
  openAskFile: (p: string, who: { raisedBy?: string; assignee?: string }): Promise<{ ok: boolean; action?: 'opened' | 'revealed'; error?: string }> =>
    ipcRenderer.invoke('fs:openAskFile', p, who),

  // ─── Git ─────────────────────────────────────────────────────────────────
  gitIsRepo: (cwd: string): Promise<boolean> => ipcRenderer.invoke('git:isRepo', cwd),

  /** What changed in a project: work not committed yet, or one commit (main/projectChanges.ts). */
  readChanges: (projectId: string, hash?: string): Promise<import('../shared/diff').ProjectChanges> => ipcRenderer.invoke('changes:read', projectId, hash),

  // ─── Hive (multi-agent coordination) ─────────────────────────────────────
  hiveRegistry: (): Promise<HiveRegistry> => ipcRenderer.invoke('hive:registry'),
  /** A member hired but not started: on the team list as stopped, so Michael can start them. */
  hiveAddStopped: (m: { id: string; name: string; cwd: string; role?: string; roleKey?: string; provider?: string }): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('hive:addStopped', m),
  /** Persist a hire/job role to hive registry.json + identity.md (no respawn). */
  hivePatchAgentRole: (id: string, role: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('hive:patchAgentRole', id, role),
  /** A new office's first day: record a step (main/firstDay.ts). */
  firstDayStep: (step: FirstDayStep, detail?: FirstDayDetail): Promise<{ ok: boolean; record?: FirstDayRecord }> =>
    ipcRenderer.invoke('firstDay:step', step, detail ?? {}),
  /** A hire's first task: its card, and a request to Michael to hand it out.
   *  Once per hire; `sent` is false when there was nothing to send, and `ok`
   *  is false when the card could not go on the board, so the words are kept. With
   *  `edited`, the words are an owner's edited First task from an older Work
   *  style (sourceCard may then be empty: a hire with no pack card). */
  hiveFirstTask: (sourceCard: string | undefined, agentId: string, name: string, edited?: { ask: string; role?: string; existing?: boolean }): Promise<{ ok: boolean; sent?: boolean; error?: string }> =>
    ipcRenderer.invoke('hive:firstTask', { sourceCard, agentId, name, ...(edited ? { ask: edited.ask, role: edited.role, existing: edited.existing } : {}) }),
  /** Rename an agent's display name. Its id, hive directory, and PTY are unchanged. */
  hiveRenameAgent: (id: string, name: string): Promise<{ ok: boolean; name?: string; error?: string }> =>
    ipcRenderer.invoke('hive:renameAgent', id, name),
  /** Put an agent on hold (the human has them 1:1) or take it off. Held agents
   *  keep running; Michael is told to stop routing work to them. */
  hiveSetAgentHold: (id: string, hold: boolean): Promise<{ ok: boolean; onHold?: boolean; error?: string }> =>
    ipcRenderer.invoke('hive:setAgentHold', id, hold),
  hiveBoard: (): Promise<string> => ipcRenderer.invoke('hive:board'),
  hiveTasks: (): Promise<unknown> => ipcRenderer.invoke('hive:tasks'),
  hiveLog: (n?: number, kind?: string, since?: number): Promise<unknown[]> => ipcRenderer.invoke('hive:log', n ?? 200, kind, since),
  /** When the app last cleared this agent's conversation, or null. */
  hiveClearedState: (id: string): Promise<{ at: number; oldSession: string; tokensBefore: number } | null> =>
    ipcRenderer.invoke('hive:clearedState', id),
  /** Undo a clear: restart the agent into its earlier conversation. */
  restoreConversation: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('agent:restoreConversation', id),
  /** Copies files the owner attached into the folder of the agent they go to. */
  copyOwnerFiles: (agentId: string, files: Array<{ path: string; name: string }>): Promise<
    { ok: true; files: Array<{ path: string; name: string }>; failed: string[] } | { ok: false }
  > => ipcRenderer.invoke('ownerFiles:copy', agentId, files),
  /** Keep the owner's Ask me answer as an owner note for the raising agent's memory. */
  hiveRememberOwnerAnswer: (p: { agentId: string; task: string; taskId: string; q: string; a: string }): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('hive:rememberOwnerAnswer', p),
  hiveMemoryDetail: (id: string): Promise<{ index: string; waiting: number }> => ipcRenderer.invoke('hive:memoryDetail', id),
  hiveProcedure: (id: string, slug: string): Promise<string | null> => ipcRenderer.invoke('hive:procedure', id, slug),
  hiveInbox: (id: string): Promise<HiveMessage[]> => ipcRenderer.invoke('hive:inbox', id),
  // Mailboxes and Capabilities (docs/designs/multi-mailbox.md). A password
  // crosses the bridge only once, to be tested and stored in main.
  mailSave: (input: { id?: string; provider: MailProvider; address: string; password: string; imap?: MailServer; smtp?: MailServer }): Promise<{ ok: true; record: MailboxRecord } | { ok: false; kind: string; reason: string }> =>
    ipcRenderer.invoke('mail:save', input),
  mailRemove: (id: string): Promise<{ ok: boolean; affected: string[] }> => ipcRenderer.invoke('mail:remove', id),
  /** Keep mail in the inbox on one mailbox (docs/designs/keep-mail-in-inbox.md). */
  mailSetKeepInInbox: (id: string, keep: boolean): Promise<{ ok: boolean }> => ipcRenderer.invoke('mail:setKeepInInbox', id, keep),
  /** `move: true` confirms taking a mailbox another agent holds (one agent per
   *  mailbox); without it main answers `heldBy` and changes nothing. */
  mailSetCapabilities: (agentId: string, caps: AgentCapabilities & { move?: boolean }): Promise<{ ok: boolean; restartNeeded: boolean; heldBy?: string; movedFrom?: string }> =>
    ipcRenderer.invoke('mail:setCapabilities', agentId, caps),
  /** A member's Send only grant from another member's mailbox, or null to
   *  remove it (docs/designs/shared-mailboxes.md). */
  mailSetSendOnly: (agentId: string, grant: { mailbox: string; sending: 'send' | 'approval' | 'draft' } | null): Promise<{ ok: boolean; restartNeeded: boolean }> =>
    ipcRenderer.invoke('mail:setSendOnly', agentId, grant),
  /** The owner's email tab (docs/designs/original-email-view.md): the email an
   *  `email:` link names, as it came, from the owner's own mailbox. */
  mailOriginal: (href: string): Promise<OriginalResult> => ipcRenderer.invoke('mail:original', href),
  /** Open one of an email's attachments in its own app (source-attachments.md); index from 0 in the tab's list. */
  mailOpenAttachment: (href: string, index: number): Promise<OpenAttachmentResult> => ipcRenderer.invoke('mail:openAttachment', href, index),
  /** Its pictures from the web, fetched by main, as data URIs. */
  mailOriginalPictures: (href: string): Promise<{ pictures: Record<string, string>; failed: number }> => ipcRenderer.invoke('mail:originalPictures', href),
  /** The tab closed: stop an open still running. */
  mailOriginalCancel: (href: string): Promise<void> => ipcRenderer.invoke('mail:originalCancel', href),
  /** Read the connectors on the owner's Claude account again (a few seconds). */
  connectorsRefresh: (why?: string): Promise<void> => ipcRenderer.invoke('connectors:refresh', why),
  /** Whether a read is running now. */
  connectorsReading: (): Promise<boolean> => ipcRenderer.invoke('connectors:reading'),
  onConnectorsReading: (cb: (reading: boolean) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, reading: boolean) => cb(reading);
    ipcRenderer.on('connectors:reading', listener);
    return () => ipcRenderer.removeListener('connectors:reading', listener);
  },
  /** The owner's switch for one connector. */
  connectorsSetOn: (key: string, on: boolean): Promise<{ ok: boolean }> => ipcRenderer.invoke('connectors:setOn', key, on),
  /** Give or take one connector from one agent. */
  connectorsSetGrant: (agentId: string, key: string, granted: boolean): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('connectors:setGrant', agentId, key, granted),
  /** Forget a connector that left the Claude account. */
  connectorsClear: (key: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('connectors:clear', key),
  /** The owner saw the list: nothing in it is new any more. */
  connectorsSeen: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('connectors:seen'),
  /** Research, the one team member on the internet (shared/research.ts). */
  researchStatus: (): Promise<{ on: boolean; live: boolean; waiting: number; notice: boolean }> => ipcRenderer.invoke('research:status'),
  /** What the privacy check kept back from team members' questions (shared/researchKept.ts). */
  researchKept: (): Promise<ResearchKept[]> => ipcRenderer.invoke('research:kept'),
  /** Add words to the business's Always allowed list (the owner's click on Ask me). */
  researchAllow: (term: string): Promise<{ ok: boolean; full?: boolean }> => ipcRenderer.invoke('research:allow', term),
  /** Takes one piece back off the Always allowed list (the owner's Keep private on an allowed piece). */
  researchDisallow: (term: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('research:disallow', term),
  /** Keep one kept back piece private on its card, or take that back. */
  researchKeptPrivate: (id: string, part: string, on: boolean): Promise<{ ok: boolean }> => ipcRenderer.invoke('research:keptPrivate', id, part, on),
  /** Done on the card: ask again through the check, or send nothing; the card goes either way.
   *  'later' (Done for now) asks again and leaves the card for what is undecided. */
  researchKeptDecide: (id: string, action: 'again' | 'keep' | 'later'): Promise<{ ok: boolean }> => ipcRenderer.invoke('research:keptDecide', id, action),
  researchPrepare: (): Promise<{ ok: true; cwd: string } | { ok: false }> => ipcRenderer.invoke('research:prepare'),
  researchOff: (): Promise<{ ok: boolean; returned: number }> => ipcRenderer.invoke('research:off'),
  researchNoticeSeen: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('research:noticeSeen'),
  /** Company knowledge has no switch now: whether this owner, who had turned it off, is still to be told. */
  kgNotice: (): Promise<{ notice: boolean }> => ipcRenderer.invoke('kg:notice'),
  kgNoticeSeen: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('kg:noticeSeen'),
  officeSetupNotice: (): Promise<{ notice: boolean }> => ipcRenderer.invoke('office:setupNotice'),
  officeSetupNoticeSeen: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('office:setupNoticeSeen'),
  /** Members that started with something missing: Michael's report cards on Ask me. */
  degradedNotices: (): Promise<DegradedNotice[]> => ipcRenderer.invoke('degraded:list'),
  degradedDismiss: (agentId: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('degraded:dismiss', agentId),
  onDegradedChanged: (cb: (list: DegradedNotice[]) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, list: DegradedNotice[]) => cb(Array.isArray(list) ? list : []);
    ipcRenderer.on('degraded:changed', listener);
    return () => ipcRenderer.removeListener('degraded:changed', listener);
  },
  /** Agents whose connectors changed since they started (missed pushes). */
  connectorsPendingRestarts: (): Promise<string[]> => ipcRenderer.invoke('connectors:pendingRestarts'),
  /** An agent's connectors changed since it started: restart it when idle. */
  onConnectorsRestartNeeded: (cb: (p: { agentId: string }) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, p: { agentId: string }) => cb(p);
    ipcRenderer.on('connectors:restartNeeded', listener);
    return () => ipcRenderer.removeListener('connectors:restartNeeded', listener);
  },
  /** Members whose engine isn't reporting to the app (issue #326). */
  silentList: (): Promise<SilentEpisode[]> => ipcRenderer.invoke('silent:list'),
  onSilentChanged: (cb: (episodes: SilentEpisode[]) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, episodes: SilentEpisode[]) => cb(Array.isArray(episodes) ? episodes : []);
    ipcRenderer.on('silent:changed', listener);
    return () => ipcRenderer.removeListener('silent:changed', listener);
  },
  silentRestart: (agentIds: string[]): Promise<void> => ipcRenderer.invoke('silent:restart', agentIds),
  silentKeep: (agentIds: string[]): Promise<void> => ipcRenderer.invoke('silent:keep', agentIds),
  silentCheckAgain: (agentId: string): Promise<void> => ipcRenderer.invoke('silent:checkAgain', agentId),
  /** The not reporting watch (or the owner on its card) asks for a restart. */
  onAgentRestartSilent: (cb: (p: { agentId: string }) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, p: { agentId: string }) => cb(p);
    ipcRenderer.on('agent:restartSilent', listener);
    return () => ipcRenderer.removeListener('agent:restartSilent', listener);
  },
  /** A click on the not reporting desktop notice: show Needs you. */
  onSilentOpen: (cb: () => void): (() => void) => {
    const listener = () => cb();
    ipcRenderer.on('silent:open', listener);
    return () => ipcRenderer.removeListener('silent:open', listener);
  },
  /** A member stopped on a prompt: restart it now (hooks.ts stuckOnPrompt). */
  onAgentRestartStuck: (cb: (p: { agentId: string }) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, p: { agentId: string }) => cb(p);
    ipcRenderer.on('agent:restartStuck', listener);
    return () => ipcRenderer.removeListener('agent:restartStuck', listener);
  },
  /** Agents that may use QuickBooks, Read only, before the owner chooses (Oscar). */
  quickbooksRoleDefaults: (): Promise<string[]> => ipcRenderer.invoke('quickbooks:roleDefaults'),
  /** Save one agent's QuickBooks capability (through the owner's Claude account).
   *  Refused for an id not on the team, unless `hiring` says it is a new hire's. */
  quickbooksSetAccess: (agentId: string, cap: { enabled: boolean; changes: boolean }, opts?: { hiring?: boolean }): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('quickbooks:setAccess', agentId, cap, opts),
  /** Received and sent messages for an agent's Messages tab, newest first, redacted. */
  hiveHistory: (id: string): Promise<Array<RedactedMessage & { dir: 'in' | 'out' }>> => ipcRenderer.invoke('hive:history', id),

  // ─── Semantic memory (MemPalace CLI) ─────────────────────────────────────
  memoryStatus: (): Promise<MemoryStatus> => ipcRenderer.invoke('hive:memoryStatus'),
  /** Which external tools (uv, mempalace, git, each agent engine) are actually
   *  present on this machine, with a platform-resolved install command each. */
  toolsStatus: (): Promise<ToolStatus[]> => ipcRenderer.invoke('tools:status'),
  // ─── Get Michael ready (docs/designs/get-michael-ready.md) ────────────────
  /** Where Claude stands: installed, signed in. `provider` is setup's pick
   *  before it is saved; otherwise Michael's saved engine. */
  engineSetupStatus: (provider?: AgentProvider): Promise<EngineSetupStatus> => ipcRenderer.invoke('engineSetup:status', provider),
  /** Run Claude's standalone installer in the `engine-setup-install` terminal. */
  engineSetupInstall: (): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('engineSetup:install'),
  /** Run `claude auth login` (opens the browser) in the `engine-setup-signin` terminal. */
  engineSetupSignIn: (): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('engineSetup:signIn'),
  /** Use an Anthropic API key instead of a Claude account: checked with
   *  Anthropic, then kept write only in the secret store. Never read back. */
  engineSetupUseApiKey: (key: string): Promise<{ ok: boolean; error?: 'invalid' | 'rejected' | 'refused' | 'workspace' | 'busy' | 'unreachable' | 'store'; reason?: string }> =>
    ipcRenderer.invoke('engineSetup:useApiKey', key),
  /** A setup terminal ended, or an agent could not start for want of Claude. */
  onEngineSetupChanged: (cb: (e: { id: string; exitCode: number | null }) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, info: { id: string; exitCode: number | null }): void => cb(info);
    ipcRenderer.on('engineSetup:changed', listener);
    return () => ipcRenderer.removeListener('engineSetup:changed', listener);
  },
  /** Settings hero payload — plan + sponsor, fetched from the repo and cached. */
  heroPayload: (force?: boolean): Promise<{ hero: HeroPayload; fetchedAt: number; stale: boolean }> =>
    ipcRenderer.invoke('hero:payload', force),
  /** The remote model catalog — the agent model presets, fetched from the repo
   *  and cached, so a new model needs a JSON edit rather than a release. A null
   *  catalog means the renderer keeps the list compiled into the build. */
  modelCatalog: (force?: boolean): Promise<{
    catalog: ModelCatalog | null; fetchedAt: number; stale: boolean;
  }> => ipcRenderer.invoke('models:catalog', force),

  // ─── Enterprise Knowledge Graph (multimodal context for agents) ───────────
  kgStatus: (): Promise<KnowledgeStatus> => ipcRenderer.invoke('kg:status'),
  kgList: (): Promise<KnowledgeDoc[]> => ipcRenderer.invoke('kg:list'),
  kgRemove: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('kg:remove', id),
  /** Open a document in the owner's own app; a save there is read in again.
   *  Company foundations opens as a read only copy. */
  kgOpen: (id: string): Promise<{ ok: true; readOnly: boolean } | { ok: false; error: string }> => ipcRenderer.invoke('kg:open', id),
  /** A document was read in again after a save, or could not be (`error`). */
  onKgChanged: (cb: (e: { id: string; error?: string }) => void): (() => void) => {
    const listener = (_e: unknown, payload: { id: string; error?: string }): void => cb(payload);
    ipcRenderer.on('kg:changed', listener);
    return () => ipcRenderer.removeListener('kg:changed', listener);
  },
  /** Open an OS file picker and ingest the chosen artifacts in one round-trip. */
  kgAddFiles: (): Promise<KnowledgeIngestResult> => ipcRenderer.invoke('kg:addFiles'),

  // ─── Composer attachments (images + files, sent to agents by PATH) ─────────
  /** Open an OS picker for images/files; returns chosen absolute paths + names. */
  attachFiles: (): Promise<
    { ok: true; files: { path: string; name: string }[] } | { ok: false; error: string }
  > => ipcRenderer.invoke('dialog:attachFiles'),
  /** Resolve a dropped File's absolute path (Electron 32 removed File.path). */
  pathForFile: (file: File): string => webUtils.getPathForFile(file),
  /** Write the current clipboard image to a temp PNG and return its path (paste-to-attach). */
  saveClipboardImage: (): Promise<
    { ok: true; file: { path: string; name: string } } | { ok: false; error: string }
  > => ipcRenderer.invoke('clipboard:saveImage'),

  // ─── Command history (SQLite — every prompt submitted to an agent) ─────────
  /** Record one submitted prompt. Fire-and-forget from the prompt-detection hook. */
  hiveSend: (msg: Partial<HiveMessage>, from?: string): Promise<{ ok: boolean; error?: string; message?: HiveMessage }> =>
    ipcRenderer.invoke('hive:send', msg, from),
  /** Michael's open requests from the owner, oldest first (card-lifecycle.md). */
  hiveOwnerRequests: (): Promise<Array<{ id: string; taskId: string; subject: string; createdAt: string }>> =>
    ipcRenderer.invoke('hive:ownerRequests'),

  onHiveHookEvent: (
    cb: (e: HookEvent) => void
  ): (() => void) => {
    const listener = (_e: IpcRendererEvent, payload: HookEvent) => cb(payload);
    ipcRenderer.on('hive:hookEvent', listener);
    return () => ipcRenderer.removeListener('hive:hookEvent', listener);
  },
  /** Push-based context accounting from the status line: live tokens + the
   *  session's EXACT context-window size. Same pattern as onHiveHookEvent. */
  onHiveContextUpdate: (
    cb: (e: { agentId: string; tokens: number; limit: number }) => void
  ): (() => void) => {
    const listener = (_e: IpcRendererEvent, payload: { agentId: string; tokens: number; limit: number }) => cb(payload);
    ipcRenderer.on('hive:contextUpdate', listener);
    return () => ipcRenderer.removeListener('hive:contextUpdate', listener);
  },
  onHiveMessage: (cb: (e: HiveRouteEvent) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, payload: HiveRouteEvent) => cb(payload);
    ipcRenderer.on('hive:message', listener);
    return () => ipcRenderer.removeListener('hive:message', listener);
  },
  /** Register a listener for terminal work-order handoffs (#53) — hive mail to a
   *  hookless provider that can't drain an inbox; the renderer types it into the
   *  agent's REPL as a work order. */
  onHiveTerminalHandoff: (cb: (e: HiveTerminalHandoffEvent) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, payload: HiveTerminalHandoffEvent) => cb(payload);
    ipcRenderer.on('hive:terminalHandoff', listener);
    return () => ipcRenderer.removeListener('hive:terminalHandoff', listener);
  },

  // ─── Phone view ────────────────────────────────────────────────────────────
  onPhoneSay: (cb: (r: { id: string; text: string }) => void): (() => void) => {
    const l = (_e: IpcRendererEvent, r: { id: string; text: string }) => cb(r);
    ipcRenderer.on('phone:say', l);
    return () => ipcRenderer.removeListener('phone:say', l);
  },
  onPhoneAnswered: (cb: () => void): (() => void) => {
    const l = () => cb();
    ipcRenderer.on('phone:answered', l);
    return () => ipcRenderer.removeListener('phone:answered', l);
  },
  onPhoneWanted: (cb: (on: boolean) => void): (() => void) => {
    const l = (_e: IpcRendererEvent, on: boolean) => cb(on === true);
    ipcRenderer.on('phone:wanted', l);
    return () => ipcRenderer.removeListener('phone:wanted', l);
  },
  phoneSaid: (r: { id: string; ok: boolean; error?: string }): void => ipcRenderer.send('phone:said', r),
  phoneLive: (list: unknown[]): void => ipcRenderer.send('phone:live', list),
  phoneStatus: (): Promise<import('../main/phone/phoneMain').PhoneStatus> => ipcRenderer.invoke('phone:status'),
  phoneEnable: (on: boolean): Promise<import('../main/phone/phoneMain').PhoneStatus> => ipcRenderer.invoke('phone:enable', on),
  phoneNewCode: (): Promise<{ ok: boolean; svg?: string; url?: string; code?: string; expiresAt?: number; away?: boolean }> => ipcRenderer.invoke('phone:newCode'),
  phoneAppLink: (): Promise<{ ok: boolean; svg?: string; url?: string }> => ipcRenderer.invoke('phone:appLink'),
  phoneDisconnect: (id: string): Promise<import('../main/phone/phoneMain').PhoneStatus> => ipcRenderer.invoke('phone:disconnect', id),

  // ─── Shareable hires (deep link / file import) ────────────────────────────
  /** Fired when a validated hire manifest arrives via the dontbemichael://
   *  deep link. The renderer opens the Add-Agent modal pre-filled — import
   *  never spawns anything by itself. */
  onHireImport: (cb: (manifest: HireManifest) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, manifest: HireManifest) => cb(manifest);
    ipcRenderer.on('hire:import', listener);
    return () => ipcRenderer.removeListener('hire:import', listener);
  },
  /** Fired when a deep-linked manifest failed validation/fetch. */
  onHireError: (cb: (info: { error: string }) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, info: { error: string }) => cb(info);
    ipcRenderer.on('hire:error', listener);
    return () => ipcRenderer.removeListener('hire:error', listener);
  },
  /** Signal readiness and pull any queued deep-linked manifests (cold-start
   *  links, links that arrived during load). Resolves the queued list. */
  drainPendingHires: (): Promise<HireManifest[]> =>
    ipcRenderer.invoke('hire:drainPending'),
  /** Open a multi-file picker and validate every selected hire manifest. */
  importHireFiles: (): Promise<{
    ok: boolean;
    manifests: HireManifest[];
    errors: string[];
    error?: string;
  }> =>
    ipcRenderer.invoke('hire:openFile'),

  // ─── Config changes ──────────────────────────────────────────────────────
  /** Fired whenever a setting is saved, with the full updated config. */
  onConfigChanged: (cb: (config: HarnessConfig) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, config: HarnessConfig) => cb(config);
    ipcRenderer.on('config:changed', listener);
    return () => ipcRenderer.removeListener('config:changed', listener);
  },

  // ─── Quit confirmation ───────────────────────────────────────────────────
  onCloseRequested: (cb: (info: { ptyCount: number }) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, info: { ptyCount: number }) => cb(info);
    ipcRenderer.on('app:closeRequested', listener);
    return () => ipcRenderer.removeListener('app:closeRequested', listener);
  },
  /** Quit the way Cmd-Q does: closing time when terminals are running. */
  requestQuit: (): Promise<void> => ipcRenderer.invoke('app:requestQuit'),
  confirmClose: (): Promise<void> => ipcRenderer.invoke('app:confirmClose'),
  cancelClose: (): Promise<void> => ipcRenderer.invoke('app:cancelClose'),

  // ─── Power / wake (auto-revive wedged PTYs after sleep/lock) ────────────────
  /** Subscribe to the main-process power-resume signal; returns an unsubscribe
   *  fn. The main process catches up after a sleep/unlock and reports the PTY
   *  ids that wedged across it in `dead` — the renderer respawns ONLY those
   *  (empty `dead[]` = no-op). Same main→renderer push pattern as onClosingTime. */
  onPowerResume: (cb: (e: PowerResumeEvent) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, payload: PowerResumeEvent) => cb(payload);
    ipcRenderer.on('power:resume', listener);
    return () => ipcRenderer.removeListener('power:resume', listener);
  },

  // ─── Closing time (graceful shutdown via the hive) ─────────────────────────
  /** Start the closing-time protocol: the god broadcasts shutdown, every worker
   *  saves its memory and ACKs, the god concludes — then the app quits itself.
   *  Resolves with ok:false (+ error) when no god agent is running. */
  startClosingTime: (opts?: { relaunch?: boolean }): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('app:startClosingTime', opts),
  /** Abort an in-progress closing time and tell the floor to resume work. */
  cancelClosingTime: (): Promise<void> => ipcRenderer.invoke('app:cancelClosingTime'),
  /** Re-send the closing-time note to one agent (Michael included). */
  closingTimeRemind: (id: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('app:closingTimeRemind', id),
  /** Close without one team member: stop waiting on it; it is back tomorrow. */
  closingTimeExcuse: (id: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('app:closingTimeExcuse', id),
  /** The last thing each of these agents said, one safe line each, and when (ms). */
  closingTimeSaid: (ids: string[]): Promise<Record<string, { text: string; at?: number }>> => ipcRenderer.invoke('app:closingTimeSaid', ids),
  /** Progress events for the quit dialog: started → progress → complete (the
   *  app tears down moments later) | timeout | cancelled. Each carries the ACK
   *  counts and the rows: who confirmed, who is still waited on, who the owner
   *  closed without, and Michael's id. Progress also fires on Close without
   *  them and when a waited-on terminal ends. */
  onClosingTime: (cb: (ev: ClosingTimeEvent) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, ev: ClosingTimeEvent) => cb(ev);
    ipcRenderer.on('app:closingTime', listener);
    return () => ipcRenderer.removeListener('app:closingTime', listener);
  },

  // ─── Reset ─────────────────────────────────────────────────────────────────
  /** Wipe all hive data + the memory palace, reset config, and relaunch the app
   *  into onboarding. The process exits, so this promise never resolves. */
  resetAll: (): Promise<void> => ipcRenderer.invoke('app:resetAll'),
  /** Every team member forgets and starts as on its first day; the app relaunches. */
  resetMemory: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('app:resetMemory'),
  /** The folders whose Claude Code notes a memory reset erases, for its confirm. */
  memoryResetFolders: (): Promise<string[]> => ipcRenderer.invoke('app:memoryResetFolders'),

  // ─── Token telemetry (real usage + est. cost from CC transcripts) ──────────
  /** Current context size (tokens) of an agent's live session, read from the
   *  last assistant message of its transcript. Null until the agent's hooks
   *  have fired at least once (the transcript path is learned from them). */
  agentContext: (agentId: string): Promise<{ tokens: number; limit?: number } | null> =>
    ipcRenderer.invoke('hive:agentContext', agentId),

  // ─── Live telemetry (OTel collector — the usage-provider seam + spans) ──────
  /** Cold-start backfill of all agents' usage + recent spans. */
  telemetrySnapshot: (): Promise<TelemetrySnapshot> =>
    ipcRenderer.invoke('telemetry:snapshot'),
  /** Subscribe to live telemetry pushes; returns an unsubscribe fn. */
  onTelemetryEvent: (cb: (e: TelemetryEvent) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, payload: TelemetryEvent) => cb(payload);
    ipcRenderer.on('telemetry:event', listener);
    return () => ipcRenderer.removeListener('telemetry:event', listener);
  },

  // ─── Circuit breaker (Lane A #6 state → avatars/meter) ──────────────────────
  /** Subscribe to breaker-state changes; returns an unsubscribe fn. */
  onBreakerState: (cb: (s: BreakerState) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, payload: BreakerState) => cb(payload);
    ipcRenderer.on('control:breakerState', listener);
    return () => ipcRenderer.removeListener('control:breakerState', listener);
  },

  // ─── Operator control over agents (#7C.1–7C.3) ──────────────────────────────
  /** Pause/unpause an agent — paused → its tool calls are denied at PreToolUse. */
  controlPause: (agentId: string, on: boolean): Promise<AgentControlSnapshot | null> =>
    ipcRenderer.invoke('control:pause', agentId, on),
  /** Pause/resume automatic inbox and queued-message delivery for one agent. */
  controlAutoDelivery: (agentId: string, paused: boolean): Promise<AgentControlSnapshot | null> =>
    ipcRenderer.invoke('control:autoDelivery', agentId, paused),
  /** Clear pause + halt so the agent can run again. */
  controlResume: (agentId: string): Promise<AgentControlSnapshot | null> =>
    ipcRenderer.invoke('control:resume', agentId),
  /** Queue a steer note — injected as context on the agent's next hook (#7C.2). */
  controlSteer: (agentId: string, text: string): Promise<AgentControlSnapshot | null> =>
    ipcRenderer.invoke('control:steer', agentId, text),
  /** Request a graceful stop at the next hook boundary (#7C.3). */
  controlHalt: (agentId: string): Promise<AgentControlSnapshot | null> =>
    ipcRenderer.invoke('control:halt', agentId),
  /** Read an agent's current control snapshot. */
  controlSnapshot: (agentId: string): Promise<AgentControlSnapshot | null> =>
    ipcRenderer.invoke('control:snapshot', agentId),

  // ─── Task kanban (hive/tasks.json) ───────────────────────────────────────
  /** Record the owner's Ask me answer to question `index` on one card, merged
   *  against the card on disk. `landed`: it was added to that question, still
   *  open there. */
  hivePatchTask: (
    id: string,
    patch: Partial<Omit<HiveTask, 'id'>>,
    index: number
  ): Promise<{ ok: boolean; landed?: boolean; error?: string }> => ipcRenderer.invoke('hive:patchTask', id, patch, index),
  /** The owner moves a card; Done is their decision to end it. Michael is told. */
  hiveMoveTask: (id: string, status: HiveTask['status'], reason?: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('hive:moveTask', id, status, reason),
  /** The owner ends a card: Done, marked "Closed by owner", never deleted. */
  hiveCloseTask: (id: string, reason?: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('hive:closeTask', id, reason),

  // ─── Business dictionary (docs/designs/office-ontology.md) ─────────────────
  /** Approved items, drafts waiting for the owner, and history. */
  ontologyGet: (): Promise<OntologyView | null> => ipcRenderer.invoke('ontology:get'),
  /** The owner's decision on a draft: approve (with any edits), reject, or merge into an approved term. */
  ontologyDecide: (draftId: string, action: 'approve' | 'reject' | 'merge', fields?: Record<string, unknown>, into?: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('ontology:decide', draftId, action, fields, into),
  /** The owner adds an item in Settings: approved at once. */
  ontologyAdd: (kind: 'term' | 'relation' | 'rule', fields: Record<string, unknown>): Promise<{ ok: boolean; id?: string; error?: string }> => ipcRenderer.invoke('ontology:add', kind, fields),
  /** The owner edits or renames an approved item. */
  ontologyEdit: (id: string, fields: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('ontology:edit', id, fields),
  ontologyRetire: (id: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('ontology:retire', id),
  /** Two terms are one: `fromId` becomes an alias of `intoId`. */
  ontologyMerge: (fromId: string, intoId: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('ontology:merge', fromId, intoId),
  onOntologyChanged: (cb: () => void): (() => void) => {
    const listener = (): void => cb();
    ipcRenderer.on('ontology:changed', listener);
    return () => ipcRenderer.removeListener('ontology:changed', listener);
  },

  // ─── Company foundations (docs/designs/office-foundations.md) ─────────────
  /** The record as the foundation card reads it: answers, drafts, Not now and hits. */
  foundationsGet: (): Promise<FoundationsView> => ipcRenderer.invoke('foundations:get'),
  /** The owner's answer from a foundation card; it always wins. */
  foundationsAnswer: (id: string, text: string, added?: string[]): Promise<{ ok: boolean; error?: string; complete?: boolean }> => ipcRenderer.invoke('foundations:answer', id, text, added),
  /** A seen item on a list card: Not ours, Decide later, or an undo of either. */
  foundationsSeen: (id: string, seenId: string, action: 'add' | 'undoAdd' | 'notOurs' | 'undoNotOurs' | 'later' | 'undoLater'): Promise<{ ok: boolean; text?: string; error?: 'too-long' }> => ipcRenderer.invoke('foundations:seen', id, seenId, action),
  /** One file for a foundation card, from the OS picker. */
  foundationsPickFile: (): Promise<{ ok: true; path: string; name: string } | { ok: false; error: string }> => ipcRenderer.invoke('foundations:pickFile'),
  /** Read, check and add a card's file to company knowledge (nothing is added
   *  unless the check says it fits). */
  foundationsAddFile: (id: string, path: string): Promise<{ ok: true; docId: string; name: string } | { ok: false; error: 'unknown' | 'no-office' | 'no-file' | 'unreadable' | 'picture-type' | 'picture-engine' | 'misfit' | 'unchecked'; reason?: string }> =>
    ipcRenderer.invoke('foundations:addFile', id, path),
  /** The owner's answer from a file added with foundationsAddFile. */
  foundationsAnswerFile: (id: string, docId: string, words: string, added?: string[]): Promise<{ ok: true; text: string } | { ok: false; error: string }> =>
    ipcRenderer.invoke('foundations:answerFile', id, docId, words, added),
  /** One folder for a foundation card, from the OS picker. */
  foundationsPickFolder: (): Promise<{ ok: true; path: string; name: string } | { ok: false; error: string }> => ipcRenderer.invoke('foundations:pickFolder'),
  /** Check a card's folder before the card is answered (nothing is written). */
  foundationsCheckFolder: (id: string, path: string): Promise<{ ok: true; path: string; name: string } | { ok: false; error: 'unknown' | 'no-office' | 'no-folder' | 'too-wide' | 'app-folder' | 'member-folder' | 'empty' | 'too-long' }> =>
    ipcRenderer.invoke('foundations:checkFolder', id, path),
  /** The owner's answer naming a folder; the members whose job uses it read it. */
  foundationsAnswerFolder: (id: string, path: string, words: string, added?: string[]): Promise<{ ok: true; text: string } | { ok: false; error: string }> =>
    ipcRenderer.invoke('foundations:answerFolder', id, path, words, added),
  /** Have the member draft it: the draft comes back into the card. */
  foundationsDraft: (id: string, memberId: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('foundations:draft', id, memberId),
  /** Not now: out of Needs you for a week. */
  foundationsSnooze: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('foundations:snooze', id),
  onFoundationsChanged: (cb: () => void): (() => void) => {
    const listener = (): void => cb();
    ipcRenderer.on('foundations:changed', listener);
    return () => ipcRenderer.removeListener('foundations:changed', listener);
  },

  // ─── Pulse (docs/designs/team-performance.md) ─────────────────────────────
  /** What the Pulse view shows for a period. */
  pulseSnapshot: (period: Period, compare: boolean): Promise<PulseView> => ipcRenderer.invoke('pulse:snapshot', period, compare),
  pulseHeld: (fromMs: number, toMs: number): Promise<HeldRow[]> => ipcRenderer.invoke('pulse:held', fromMs, toMs),
  /** The new notes behind Learning's number, for two local days (YYYY-MM-DD). */
  pulseLearned: (from: string, to: string): Promise<LearnedNote[]> => ipcRenderer.invoke('pulse:learned', from, to),
  pulseChecked: (fromMs: number, toMs: number, way: 'in' | 'out'): Promise<CheckedList> => ipcRenderer.invoke('pulse:checked', fromMs, toMs, way),
  /** The emails organized in a span, all members or one (owner, 2026-10-21). */
  pulseOrganized: (fromMs: number, toMs: number, agentId?: string): Promise<OrganizedList> => ipcRenderer.invoke('pulse:organized', fromMs, toMs, agentId),
  /** The Claude plan found in the owner's Claude account, and its list price a month. */
  claudePlan: (): Promise<{ label: string | null; listMonthly: number | null }> => ipcRenderer.invoke('claude:plan'),
  /** The owner's Apply on a way to save. A model change comes back for the store to make. */
  pulseApply: (id: string, expected: unknown): Promise<{ ok: true; kind: 'schedule'; appliedId: number } | { ok: true; kind: 'model'; agentId: string; to: string; from: string | null } | { ok: false; error: 'stale' | 'unavailable' | 'failed' }> =>
    ipcRenderer.invoke('pulse:apply', id, expected),
  /** After the store set a model from a suggestion: record it for savings and Undo. */
  pulseModelApplied: (id: string, agentId: string, from: string | null, to: string): Promise<number> =>
    ipcRenderer.invoke('pulse:modelApplied', id, agentId, from, to),
  pulseUndo: (appliedId: number): Promise<{ ok: true; kind: 'schedule' } | { ok: true; kind: 'model'; agentId: string; to: string | null } | { ok: false; error: 'stale' | 'unavailable' }> =>
    ipcRenderer.invoke('pulse:undo', appliedId),
  pulseDismiss: (id: string): Promise<boolean> => ipcRenderer.invoke('pulse:dismiss', id),
  // ─── Case study (docs/designs/case-study.md) ──────────────────────────────
  /** The office's facts for the page, the fonts and the mailboxes; null with no office. */
  caseStudyOpen: (input: CaseInput): Promise<CaseOpen | null> => ipcRenderer.invoke('caseStudy:open', input),
  caseStudyDraft: (input: CaseInput): Promise<CaseDraftResult> => ipcRenderer.invoke('caseStudy:draft', input),
  /** Main builds the page and the PDF from its own draft (no words from the
   *  screen, case-study-tab.md D2); `openMailApp` opens the mail app after saving. */
  caseStudySavePdf: (input: CaseInput, openMailApp: boolean): Promise<CaseSaveResult> => ipcRenderer.invoke('caseStudy:savePdf', input, openMailApp),
  /** Sends to the fixed address only; the screen names the mailbox and ticks permission. */
  caseStudySend: (input: CaseInput, mailbox: string, permission: boolean): Promise<CaseSendOutcome> => ipcRenderer.invoke('caseStudy:send', input, mailbox, permission),
  caseStudyDismissInvite: (): Promise<boolean> => ipcRenderer.invoke('caseStudy:dismissInvite'),
  /** Starts preparing the case study in the background (or says where it stands). */
  caseStudyPrepare: (input: CaseInput): Promise<CasePrep> => ipcRenderer.invoke('caseStudy:prepare', input),
  caseStudyStatus: (): Promise<CasePrep> => ipcRenderer.invoke('caseStudy:status'),
  /** The prepared case study is ready. */
  onCaseStudyReady: (cb: () => void): (() => void) => {
    const h = (): void => cb();
    ipcRenderer.on('caseStudy:ready', h);
    return () => { ipcRenderer.removeListener('caseStudy:ready', h); };
  },
  /** A prepared case study no longer waits on Ask me (opened, Later, or the screen was open). */
  caseStudySeen: (): Promise<boolean> => ipcRenderer.invoke('caseStudy:seen'),
  /** Whether a prepared case study waits on Ask me changed: read the status again. */
  onCaseStudyWaiting: (cb: () => void): (() => void) => {
    const h = (): void => cb();
    ipcRenderer.on('caseStudy:waiting', h);
    return () => { ipcRenderer.removeListener('caseStudy:waiting', h); };
  },
  /** The owner clicked the desktop notice: open the screen. */
  onCaseStudyShow: (cb: () => void): (() => void) => {
    const h = (): void => cb();
    ipcRenderer.on('caseStudy:show', h);
    return () => { ipcRenderer.removeListener('caseStudy:show', h); };
  },
  /** Each of a member's jobs with its last finished run and any "Went wrong" on it (shared/runCompare.ts). */
  runCompareLastRuns: (agentId: string): Promise<Array<{ run: JobRun; suggestion: RunSuggestion | null }>> =>
    ipcRenderer.invoke('runCompare:lastRuns', agentId),
  /** The owner's "Went wrong": compares the run with an earlier good one; resolves when done. */
  runCompareWentWrong: (p: { runId: number; agentId: string; note?: string; workStyle: string; previousWorkStyle?: string; changes?: Array<{ text: string; at: string }> }): Promise<RunSuggestion | null> =>
    ipcRenderer.invoke('runCompare:wentWrong', p),
  /** Suggestions ready for Pulse. */
  runCompareSuggestions: (): Promise<RunSuggestion[]> => ipcRenderer.invoke('runCompare:suggestions'),
  /** Not now on a suggestion. */
  runCompareDismiss: (runId: number): Promise<boolean> => ipcRenderer.invoke('runCompare:dismiss', runId),
  /** Fires when new telemetry was folded, so an open Pulse view refreshes. */
  onPulseUpdated: (cb: () => void): (() => void) => {
    const listener = (): void => cb();
    ipcRenderer.on('pulse:updated', listener);
    return () => ipcRenderer.removeListener('pulse:updated', listener);
  },

  // ─── Scheduled missions (recurring auto-dispatch) ──────────────────────────
  listMissions: (): Promise<ScheduledMission[]> => ipcRenderer.invoke('missions:list'),
  /** One schedule per call, applied by main to the current list (eng review R2). */
  upsertMission: (mission: ScheduledMission): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('missions:upsert', mission),
  deleteMission: (id: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('missions:delete', id),
  setMissionEnabled: (id: string, on: boolean): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('missions:setEnabled', id, on),
  /** Run one job now, as its clock would (docs/designs/schedule-run-now.md).
   *  `error` is 'just ran' within a minute of its last run. */
  runMissionNow: (id: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('missions:runNow', id),
  /** Schedule changes agents asked for, waiting for the owner in ASK ME. */
  listScheduleRequests: (): Promise<ScheduleRequest[]> => ipcRenderer.invoke('scheduleRequests:list'),
  decideScheduleRequest: (id: string, approve: boolean): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('scheduleRequests:decide', id, approve),
  /** People Michael asked to hire, waiting for the owner on Needs you. */
  listHireRequests: (): Promise<HireRequest[]> => ipcRenderer.invoke('hireRequests:list'),
  decideHireRequest: (id: string, approve: boolean): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('hireRequests:decide', id, approve),
  onHireRequestsUpdated: (cb: () => void): (() => void) => {
    const listener = (): void => cb();
    ipcRenderer.on('hireRequests:updated', listener);
    return () => ipcRenderer.removeListener('hireRequests:updated', listener);
  },
  /** Office control: main asks this screen to start one member; it answers with officeStartDone. */
  onOfficeStart: (cb: (r: { requestId: string; id: string }) => void): (() => void) => {
    const listener = (_e: unknown, r: { requestId: string; id: string }): void => cb(r);
    ipcRenderer.on('office:start', listener);
    return () => ipcRenderer.removeListener('office:start', listener);
  },
  /** Office control: main asks this screen to hire and start a member; it answers with officeStartDone (with his id). */
  onOfficeHire: (cb: (r: { requestId: string; spec: { member: string; role: string; job: string; card?: string } }) => void): (() => void) => {
    const listener = (_e: unknown, r: { requestId: string; spec: { member: string; role: string; job: string; card?: string } }): void => cb(r);
    ipcRenderer.on('office:hire', listener);
    return () => ipcRenderer.removeListener('office:hire', listener);
  },
  /** Office control stopped this member: his card leaves the floor. */
  onOfficeStopped: (cb: (r: { id: string }) => void): (() => void) => {
    const listener = (_e: unknown, r: { id: string }): void => cb(r);
    ipcRenderer.on('office:stopped', listener);
    return () => ipcRenderer.removeListener('office:stopped', listener);
  },
  officeStartDone: (r: { requestId: string; ok: boolean; id?: string; name?: string; error?: string }): void => { ipcRenderer.send('office:startDone', r); },
  /** The owner's start/stop/pause/resume buttons: the same path Michael uses. */
  officeControl: (req: { action: string; member: string; reason: string }): Promise<string> => ipcRenderer.invoke('office:control', req),
  onScheduleRequestsUpdated: (cb: () => void): (() => void) => {
    const listener = (): void => cb();
    ipcRenderer.on('scheduleRequests:updated', listener);
    return () => ipcRenderer.removeListener('scheduleRequests:updated', listener);
  },
  /** The owner's conversation with Michael (docs/designs/michael-replies.md). */
  ownerAsk: (p: { text: string; inReplyTo?: string; conversation?: string }): Promise<{ ok: boolean; id?: string; workOrder?: string }> => ipcRenderer.invoke('owner:ask', p),
  ownerConversation: (): Promise<OwnerDock> => ipcRenderer.invoke('owner:conversation'),
  ownerDelivered: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('owner:delivered', id),
  ownerWithdraw: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('owner:withdraw', id),
  ownerNotSent: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('owner:notSent', id),
  ownerRetry: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('owner:retry', id),
  ownerRead: (ids: string[]): Promise<{ ok: boolean }> => ipcRenderer.invoke('owner:read', ids),
  ownerNudge: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('owner:nudge', id),
  ownerDockVisible: (on: boolean): Promise<{ ok: boolean }> => ipcRenderer.invoke('owner:dockVisible', on),
  onOwnerChanged: (cb: () => void): (() => void) => {
    const listener = (): void => cb();
    ipcRenderer.on('owner:changed', listener);
    return () => ipcRenderer.removeListener('owner:changed', listener);
  },
  onOwnerOpenDock: (cb: (questionId: string) => void): (() => void) => {
    const listener = (_e: unknown, id: string): void => cb(id);
    ipcRenderer.on('owner:openDock', listener);
    return () => ipcRenderer.removeListener('owner:openDock', listener);
  },
  /** "Got it" on a report card (14A). */
  ackReport: (taskId: string, index: number): Promise<{ ok: boolean }> => ipcRenderer.invoke('hive:ackReport', taskId, index),
  /** "Don't show me these" on a notice card (owner-items-reach-ask-me.md D2). */
  skipNotice: (taskId: string, index: number): Promise<{ ok: boolean }> => ipcRenderer.invoke('hive:skipNotice', taskId, index),
  /** Send on approval: emails waiting for the owner on Ask me, and the owner's decision. */
  /** GitHub repos and modes (docs/designs/github-connector-modes.md). */
  githubCheckRepo: (typed: string): Promise<{ repo: string | null; visibility: 'public' | 'private' | 'unknown' }> => ipcRenderer.invoke('github:checkRepo', typed),
  /** git on this computer, for members' local git (null when missing). */
  gitVersion: (again: boolean): Promise<{ version: string | null }> => ipcRenderer.invoke('git:version', again),
  githubListRepos: (integrationId: string): Promise<{ ok: boolean; repos: Array<{ repo: string; visibility: 'public' | 'private' }>; status?: number }> => ipcRenderer.invoke('github:listRepos', integrationId),
  githubVisibility: (repos: string[]): Promise<Record<string, 'public' | 'private' | 'unknown'>> => ipcRenderer.invoke('github:visibility', repos),
  githubSetRepos: (agentId: string, cap: GitHubCapability): Promise<{ ok: boolean; github?: GitHubCapability }> => ipcRenderer.invoke('github:setRepos', agentId, cap),
  onGitHubVisibility: (cb: () => void): (() => void) => {
    const listener = (): void => cb();
    ipcRenderer.on('github:visibility', listener);
    return () => ipcRenderer.removeListener('github:visibility', listener);
  },
  listGitHubHeld: (): Promise<HeldWrite[]> => ipcRenderer.invoke('githubHeld:list'),
  decideGitHubHeld: (id: string, decision: 'approve' | 'decline' | 'changes', note?: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('githubHeld:decide', id, decision, note),
  onGitHubHeldUpdated: (cb: () => void): (() => void) => {
    const listener = (): void => cb();
    ipcRenderer.on('githubHeld:updated', listener);
    return () => ipcRenderer.removeListener('githubHeld:updated', listener);
  },
  listMailProposals: (): Promise<MailProposal[]> => ipcRenderer.invoke('mailProposals:list'),
  decideMailProposal: (id: string, decision: ProposalDecision, edit: { subject?: string; body?: string; files?: number[] }, note?: string, standing?: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('mailProposals:decide', id, decision, edit, note, standing),
  /** One file on an email card, opened in its own app from the copy the app kept (agent-attach-files.md). */
  openMailProposalFile: (id: string, index: number): Promise<{ ok: boolean; reason?: 'gone' | 'failed' }> => ipcRenderer.invoke('mailProposals:openFile', id, index),
  /** The owner's choice on a WhatsApp suggestion (docs/designs/whatsapp-channel.md). */
  decideWhatsApp: (id: string, how: 'send' | 'copy' | 'changes' | 'decline', body?: string, note?: string): Promise<{ ok: boolean; error?: string; opened?: boolean }> =>
    ipcRenderer.invoke('whatsapp:decide', id, how, body, note),
  /** The WhatsApp account (no key) and who holds it. */
  /** Google through the app's own sign in (docs/designs/google-workspace.md). */
  googleGet: (): Promise<{ available: boolean; accounts: GoogleAccount[] }> => ipcRenderer.invoke('google:get'),
  googleSignIn: (services?: string[], loginHint?: string): Promise<{ ok: true; account: GoogleAccount } | { ok: false; reason: string; cancelled?: boolean }> =>
    ipcRenderer.invoke('google:signIn', services, loginHint),
  /** Opens the waiting sign in's page again, after its tab was closed. */
  googleReopen: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('google:reopen'),
  googleRemove: (accountId: string): Promise<{ ok: boolean; revoked: boolean; affected: string[]; keptElsewhere?: boolean }> => ipcRenderer.invoke('google:remove', accountId),
  googleSetCapability: (agentId: string, accountId: string, service: string, level: 'read' | 'change' | null): Promise<{ ok: boolean; restartNeeded: boolean; reason?: string }> =>
    ipcRenderer.invoke('google:setCapability', agentId, accountId, service, level),
  whatsappGet: (): Promise<{ account: WhatsAppAccount | null; holder: string | null }> => ipcRenderer.invoke('whatsapp:get'),
  /** Tests a Bird key and saves it. */
  whatsappSave: (key: string): Promise<{ ok: true; account: WhatsAppAccount } | { ok: false; reason: string }> => ipcRenderer.invoke('whatsapp:save', key),
  whatsappRemove: (): Promise<{ ok: boolean; affected: string[] }> => ipcRenderer.invoke('whatsapp:remove'),
  /** "Can check WhatsApp" for one member; one holder per office. */
  whatsappSetCapability: (agentId: string, enabled: boolean, move?: boolean): Promise<{ ok: boolean; restartNeeded: boolean; heldBy?: string; movedFrom?: string; reason?: string }> =>
    ipcRenderer.invoke('whatsapp:setCapability', agentId, enabled, move),
  /** Standing approvals: kinds of email an agent may send without asking. */
  listMailStanding: (agentId: string): Promise<StandingApproval[]> => ipcRenderer.invoke('mailStanding:list', agentId),
  /** A Send only member's latest sends from that mailbox, newest first (at most 5). */
  mailRecentSends: (agentId: string, mailbox: string): Promise<Array<{ to: string; subject: string; sentAt: number }>> => ipcRenderer.invoke('mail:recentSends', agentId, mailbox),
  revokeMailStanding: (id: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('mailStanding:revoke', id),
  onMailProposalsUpdated: (cb: () => void): (() => void) => {
    const listener = (): void => cb();
    ipcRenderer.on('mailProposals:updated', listener);
    return () => ipcRenderer.removeListener('mailProposals:updated', listener);
  },
  /** The owner is closing this agent: pause its schedules and mark it closed. */
  closeAgentByOwner: (id: string): Promise<{ ok: boolean; paused: number }> =>
    ipcRenderer.invoke('agent:closedByOwner', id),
  /** The owner deleted this team member for good: withdraw their open asks and tell Michael. */
  memberDeleted: (id: string): Promise<{ withdrawn: number; cards: number }> =>
    ipcRenderer.invoke('agent:deleted', id),
  /** Fires when the scheduler stamps a mission's lastFiredAt (a beat/dispatch),
   *  so the SCHEDULES panel can refresh "last fired" without a reload. */
  onMissionsUpdated: (cb: () => void): (() => void) => {
    const listener = (): void => cb();
    ipcRenderer.on('missions:updated', listener);
    return () => ipcRenderer.removeListener('missions:updated', listener);
  },

  // ─── Full-text search across hive files (board, tasks, memory) ─────────────
  textSearch: (q: string): Promise<{ ok: boolean; results: Array<{ source: string; excerpt: string }> }> =>
    ipcRenderer.invoke('hive:textSearch', q),

  // ─── GitHub issue ingestion (gh CLI) ───────────────────────────────────────
  /** List up to 30 open issues in the repo at `cwd` via the `gh` CLI. Returns
   *  `{ ok: false, error }` if `gh` is missing/unauthenticated or `cwd` isn't a repo. */
  githubIssues: (cwd: string): Promise<{ ok: boolean; issues?: GHIssue[]; error?: string }> =>
    ipcRenderer.invoke('github:issues', cwd),

  // ─── Desktop notifications ───────────────────────────────────────────────────
  /** Toggle native desktop notifications for agent lifecycle events. */
  setNotifications: (v: boolean): Promise<HarnessConfig> =>
    ipcRenderer.invoke('app:setNotifications', v),

  // ─── Reliability / OS integration (onboarding permissions step) ──────────────
  /** Open a System Settings deep-link (or https URL) in the OS handler. Main
   *  restricts the scheme; the renderer just points at the pane. */
  openExternal: (url: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('app:openExternal', url),

  // ─── Agent lifecycle (archival) ─────────────────────────────────────────────
  /** Archive/unarchive a hive agent in the registry. Closing a terminal tab
   *  archives it automatically via pty:kill; this is the explicit primitive. */
  hiveSetArchived: (id: string, archived: boolean): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('hive:setArchived', id, archived),

  // ─── Integrations registry (Phase 2 — labeled REST endpoints via the secret broker) ──
  // Bridges the §6 IPC surface for the Settings UI. WRITE-ONLY secret contract end to
  // end: `integrationsList` returns records with secretRef redacted to `hasSecret`;
  // `integrationsSetSecret` takes a secret ONE WAY (never echoed); NO method ever
  // returns a secret value to the renderer. Method names match registryClient's
  // feature-detection (camelCase ↔ colon-channel), so its real path activates as-is.
  integrationsList: (): Promise<IntegrationRecordView[]> =>
    ipcRenderer.invoke('integrations:list'),
  integrationsTemplates: (): Promise<IntegrationTemplate[]> =>
    ipcRenderer.invoke('integrations:templates'),
  integrationsUpsert: (record: IntegrationRecord, opts?: { isNew?: boolean }): Promise<{ ok: true; record: IntegrationRecord } | { ok: false; error: string }> =>
    ipcRenderer.invoke('integrations:upsert', record, opts),
  integrationsCanStoreSecrets: (): Promise<{ ok: true } | { ok: false; error: string }> =>
    ipcRenderer.invoke('integrations:canStoreSecrets'),
  integrationsSetSecret: (req: { id: string; secret: string }): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('integrations:setSecret', req),
  integrationsSetAccess: (agentId: string, id: string, level: 'read' | 'change' | null): Promise<{ ok: boolean; restartNeeded: boolean }> =>
    ipcRenderer.invoke('integrations:setAccess', agentId, id, level),
  integrationsRemove: (req: { id: string }): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('integrations:remove', req),
  integrationsTest: (req: { id: string; path?: string }): Promise<{ ok: boolean; status?: number; error?: string }> =>
    ipcRenderer.invoke('integrations:test', req),
  /** The app version, and whether this is an installed build (Settings → Updates). */
  appInfo: (): Promise<{ version: string; packaged?: boolean }> =>
    ipcRenderer.invoke('app:info'),
  // ─── Roster mirror (agents + notes + queues, shared dev ↔ packaged) ─────────
  /** Read the roster file beside the hive. SYNCHRONOUS on purpose: the zustand
   *  store is created at module load, so an async read would arrive after the
   *  first render and the floor would flash empty. One blocking round trip at
   *  boot. `null` = no file (or unreadable) — the caller then uses localStorage. */
  rosterReadSync: (): RosterSnapshot | null => {
    try { return ipcRenderer.sendSync('roster:readSync') ?? null; } catch { return null; }
  },
  /** Which hive is open, synchronously — same boot-time constraint as
   *  `rosterReadSync`, and read in the same breath: the store has to know which
   *  hive its localStorage keys belong to before it decides to trust them. */
  harnessHomeSync: (): string | null => {
    try { return ipcRenderer.sendSync('config:homeSync') ?? null; } catch { return null; }
  },
  /** Mirror the roster to disk. Debounced by the caller; main keeps the previous
   *  contents as a backup and refuses a first write that would empty a full file. */
  rosterWrite: (snap: RosterSnapshot): Promise<{ ok: boolean; skipped?: string; error?: string }> =>
    ipcRenderer.invoke('roster:write', snap),
  /** Copy roster.json into roster-backups/ now, before a change the app makes
   *  on its own (the instructions rewrite). */
  rosterBackup: (reason: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('roster:backup', reason),

  // ─── Auto-update (v0.3.4; full state model v0.3.7) ──────────────────────────
  /** Push channel from main's updater — every stage of the pipeline, so the
   *  toolbar badge can show "checking", download progress, and the staged
   *  "restart to update" rather than only the terminal states. */
  onUpdateStatus: (cb: (status: UpdateStatus) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, payload: UpdateStatus) => cb(payload);
    ipcRenderer.on('update:status', listener);
    return () => ipcRenderer.removeListener('update:status', listener);
  },
  /** The last known status — a reloaded window subscribes AFTER main may have
   *  already emitted, so it pulls the current state instead of waiting 6h. */
  updateCurrent: (): Promise<UpdateStatus> => ipcRenderer.invoke('update:current'),
  /** The release notes of the version this install runs, fetched from its
   *  GitHub release when you click What's new in Settings. `notes` is
   *  undefined when the release could not be read (offline, no release). */
  updateReleaseNotes: (): Promise<{ version: string; notes?: string; url: string }> =>
    ipcRenderer.invoke('update:releaseNotes'),

  // ─── Claude Code updated underneath the team (src/shared/cliUpdate.ts) ──────
  /** Pushed when live agents fall behind the installed Claude Code, or catch up
   *  (null). */
  onCliUpdateStatus: (cb: (status: CliUpdateStatus | null) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, payload: CliUpdateStatus | null) => cb(payload);
    ipcRenderer.on('cliUpdate:status', listener);
    return () => ipcRenderer.removeListener('cliUpdate:status', listener);
  },
  /** The last known status, for a window that subscribed after the push. */
  cliUpdateCurrent: (): Promise<CliUpdateStatus | null> => ipcRenderer.invoke('cliUpdate:current'),
  /** Members whose terminal ended by itself, until they start again (agentExit.ts). */
  agentsStopped: (): Promise<StoppedMember[]> => ipcRenderer.invoke('agents:stopped'),
  onAgentsStopped: (cb: (list: StoppedMember[]) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, list: unknown): void => cb(Array.isArray(list) ? list as StoppedMember[] : []);
    ipcRenderer.on('agents:stopped', listener);
    return () => ipcRenderer.removeListener('agents:stopped', listener);
  },
  /** The office break (issue 124): null while the office works. */
  officeBreakView: (): Promise<OfficeBreakView | null> => ipcRenderer.invoke('office:breakView'),
  /** Try again on a stop card (office-stopped-account.md): check now. */
  officeRetry: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('office:retry'),
  /** Add credit: main opens the Anthropic billing page (a fixed address). */
  officeAddCredit: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('office:addCredit'),
  /** The team's Claude sign in changed: these Claude terminals restart, resumed. */
  onOfficeRestartClaude: (cb: (ptyIds: string[]) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, ids: unknown): void => cb(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []);
    ipcRenderer.on('office:restartClaude', listener);
    return () => ipcRenderer.removeListener('office:restartClaude', listener);
  },
  onOfficeBreak: (cb: (view: OfficeBreakView | null) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, payload: OfficeBreakView | null) => cb(payload);
    ipcRenderer.on('office:break', listener);
    return () => ipcRenderer.removeListener('office:break', listener);
  },
  /** Quit and install the downloaded update — only ever called from an explicit
   *  "restart to update" click. */
  updateRestartAndInstall: (): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('update:restartAndInstall'),
  /** Manual re-check. */
  updateCheckNow: (): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('update:checkNow'),
  /** Start the download for an already-detected update (autoDownload normally
   *  beats the user to it; this is the explicit one-click path). */
  updateDownload: (): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('update:download'),
  /** Open the project's releases page for a notify-only update. */
  updateOpenRelease: (url?: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('update:openRelease', url),
  /** Which OS this window runs on, for platform-specific copy. */
  platform: process.platform as string,
  arch: process.arch as string,
  /** DEV ONLY — fabricate an update status so the update card can be inspected without
   *  cutting a release. Refused (`{ok:false}`) in a packaged build; see the
   *  handler in updater.ts. Call it from the devtools console:
   *    await window.cth.updateSimulate()                       // Michael's Download card on Ask me
   *    await window.cth.updateSimulate({ state: 'downloaded' }) // Michael's Restart card on Ask me */
  updateSimulate: (opts?: {
    state?: 'downloaded' | 'available-manual';
    version?: string;
    notes?: string;
  }): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('update:simulate', opts)
};

// The renderer's saved state (localStorage `cth.*`: cards, selection, queues,
// floor view) belongs to the business it was saved in. Before the page's own
// code reads it, check it is the open business's, whatever way the app got
// here (separate-businesses.md). State from before settings were per office
// has no stamp and is the open office's own, so it is stamped, not cleared.
keepRendererStateWithItsOffice();

function keepRendererStateWithItsOffice(): void {
  try {
    const id: unknown = ipcRenderer.sendSync('office:currentIdSync');
    if (typeof id !== 'string' || !id) return;
    const was = window.localStorage.getItem(OFFICE_STAMP_KEY);
    if (was && was !== id) {
      const keys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith('cth.')) keys.push(k);
      }
      for (const k of keys) window.localStorage.removeItem(k);
    }
    if (was !== id) window.localStorage.setItem(OFFICE_STAMP_KEY, id);
  } catch { /* no storage, or an older main: nothing to check */ }
}

contextBridge.exposeInMainWorld('cth', api);

export type CthApi = typeof api;
