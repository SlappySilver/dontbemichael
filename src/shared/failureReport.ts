/**
 * Automatic failure reports: what is reported, how it is described, and how an
 * issue is written and read back (docs/designs/auto-report-failures.md).
 *
 * Only failures the repo owners can fix in code are reported (owner, D11);
 * anything the owner or an agent can fix (sign in, credit, a wrong route) is
 * never filed. A report holds closed fields only: no message text, no log
 * line, no name, no path outside the app's own bundle.
 *
 * This file imports nothing on purpose: the reports repo's promotion Action
 * fetches it by release tag and runs it on its own (eng review OV5).
 */

/** The private repo the app files into. The shipped key reaches only this
 *  repo, and the sender refuses any other target (SR2). */
export const REPORTS_REPO = 'dontbemichael-reports/failures';

export const FAILURE_KINDS = [
  'main-uncaught', 'main-rejection', 'screen-crash', 'renderer-error', 'agent-exit',
  'router-throw', 'loop-messages', 'loop-agent', 'outbox-bad', 'research-inbox',
  'canary', 'proxy-degraded', 'owner-outbox-unrouted', 'hook-server', 'cmd-fallback',
  'bridge-install', 'hidden-call-failed', 'trust-check-failed', 'hive-setup'
] as const;
export type FailureKind = (typeof FAILURE_KINDS)[number];

/** `repo` is reported; `owner` is for the owner or an agent to fix and is
 *  never reported; `none` is not a failure. */
export type FailureClass = 'repo' | 'owner' | 'none';

/** The canary proves the pipeline works after a release; it is never promoted. */
export const KIND_CLASS: Readonly<Record<FailureKind, FailureClass>> = Object.fromEntries(
  FAILURE_KINDS.map((k) => [k, k === 'canary' ? 'none' : 'repo'])
) as Record<FailureKind, FailureClass>;

/** The engines a report can name. Kept here rather than imported from
 *  agentProvider.ts so this file stays standalone; a test fails when the two
 *  lists differ. */
export const ENGINES = ['claude', 'codex', 'gemini'] as const;

/** The background check callers. Each logs the check's error verbatim as
 *  `reason`, so the class comes from that text (eng E-R1). */
export const HIDDEN_CALL_KINDS = [
  'hire-check-fallback', 'work-style-fallback', 'work-style-revise-failed', 'focus-check-skipped',
  'standing-check-unread', 'foundation-file-check-unread', 'run-compare-failed'
] as const;

/** Every literal error a background check can end with, and its code side
 *  class, or null when it cannot tell a bug from sign in, credit or a slow
 *  network (never reported). Dynamic or unknown text is never reported. */
export const HIDDEN_ERRORS: Readonly<Record<string, string | null>> = {
  'could not submit background check': 'submit-failed',
  'could not prepare background check': 'prepare-failed',
  'background answer too large': 'answer-too-large',
  'empty prompt': 'empty-prompt',
  // The callers' own words for an answer that came back but did not parse.
  'unreadable': 'answer-unparseable',
  // A Work style change's answer, by the check it failed (issue 676).
  'unreadable: json': 'answer-not-json',
  'unreadable: shape': 'answer-wrong-shape',
  'unreadable: opening': 'answer-wrong-opening',
  // 0.5.7 and earlier sent all three as missing-part (#792).
  'unreadable: missing-part': 'answer-missing-part',
  'unreadable: missing-instructions': 'answer-missing-instructions',
  'unreadable: missing-plain': 'answer-missing-plain',
  'unreadable: missing-summary': 'answer-missing-summary',
  'unreadable: question': 'answer-bad-question',
  'unreadable: home': 'answer-unasked-home',
  // A Work style change that ended with nothing written, or whose call threw
  // (owner, 2026-11-13): a retry never clears either, so the app hears of it.
  'ended without an answer': 'session-ended',
  // ...and the startup question or error its screen showed (issue 712). A
  // sign in is the owner's to fix, never a report.
  'ended without an answer: trust-folder': 'session-ended-trust-folder',
  'ended without an answer: bypass-warning': 'session-ended-bypass-warning',
  'ended without an answer: unknown-option': 'session-ended-unknown-option',
  'ended without an answer: not-found': 'session-ended-not-found',
  'ended without an answer: stopped': 'session-ended-stopped',
  'ended without an answer: engine-crash': 'session-ended-engine-crash',
  'ended without an answer: signed-out': null,
  'threw': 'call-threw',
  'empty': 'answer-unparseable',
  'no verdict': 'answer-unparseable',
  // The hire check's answer, by the check it failed (issue 677).
  'no verdict: json': 'answer-not-json',
  'no verdict: verdict': 'answer-no-verdict',
  'engine unavailable': null,
  'cancelled': null,
  'hidden session timed out': null,
  'background check failed': null,
  'no assistant response': null,
  'no assistant response found in transcript': null,
  'hidden session never took the prompt (signed out, or a screen is waiting)': null,
  'picture path has control characters': null,
  'request unreadable (no name or no change)': null,
  'failed': null
};

/** The classes above that are bugs in the app, not sign in, credit or network. */
/** On Windows a background check that stalls is reported too (issue 784): a
 *  hire or job change there "hangs" with no report, and the Windows question
 *  path is the suspect. Elsewhere a stall stays unreported, since it cannot
 *  tell sign in, credit or a slow network from a bug. An office break (sign
 *  in, credit, limit) still reports nothing on any platform. */
export const WINDOWS_STALLS: Readonly<Record<string, string>> = {
  'hidden session timed out': 'timed-out',
  'hidden session never took the prompt (signed out, or a screen is waiting)': 'prompt-not-taken'
};

const CODE_SIDE: readonly string[] = [...new Set([
  ...Object.values(HIDDEN_ERRORS).filter((c): c is string => c !== null),
  ...Object.values(WINDOWS_STALLS)
])];

export function hiddenErrorClass(reason: unknown, platform?: string): string | null {
  if (typeof reason !== 'string') return null;
  if (platform === 'win32' && Object.prototype.hasOwnProperty.call(WINDOWS_STALLS, reason)) return WINDOWS_STALLS[reason];
  return Object.prototype.hasOwnProperty.call(HIDDEN_ERRORS, reason) ? HIDDEN_ERRORS[reason] : null;
}

/** Every drop reason the router logs, with its class. */
export const DROP_REASON_CLASS: Readonly<Record<string, FailureClass>> = {
  'hop-cap': 'repo',
  'malformed-json': 'repo',
  'outbox-not-a-file': 'repo',
  // A folder under agents/ that is no team member's: an agent made it.
  'outbox-not-a-member': 'repo',
  'owner-outbox-not-routed': 'repo',
  'unstamped-research-inbox': 'repo',
  'research-unchecked': 'repo',
  // Bounced so the agent or Michael fixes the route.
  'no-inbox': 'owner',
  'reply-to-system-sender': 'owner',
  // The owner's Research setting, by design.
  'research-off': 'owner',
  'research-held': 'owner'
};

/** Every kind the office log writes, with its class. A kind written anywhere
 *  in src/main and missing here fails a test, so a new failure cannot slip in
 *  unclassed. `drop` and the background check kinds are classed per event. */
export const LOG_KIND_CLASS: Readonly<Record<string, FailureClass>> = {
  'agent-exit': 'repo', 'drop': 'repo', 'proxy-degraded': 'repo', 'hook-server-error': 'repo',
  'trust-check-failed': 'repo',
  ...Object.fromEntries(HIDDEN_CALL_KINDS.map((k) => [k, 'repo'])),
  // The office break is the owner's account (credit, sign in, limit).
  'office-break': 'owner',
  // An unreadable team list is left as it is and the owner is told at the
  // member's start; its usual cause is outside the app (a member's shell, the disk).
  'roster-unreadable': 'owner',
  // A frame without its secret is refused by design.
  'hook-frame-rejected': 'none',
  // A business's own moves: its settings moved, a switch, its first open.
  'office-first-open': 'none', 'office-settings-moved': 'none', 'office-switch': 'none',
  // The case study screen shows its own outcome to the owner (docs/designs/case-study.md).
  'case-study-draft': 'none', 'case-study-logo': 'none', 'case-study-pdf': 'none', 'case-study-send': 'none', 'case-study-sent': 'none',
  'agent-hold': 'none', 'app-start': 'none', 'archive': 'none', 'card-reopen': 'none', 'clear': 'none',
  'clear-cancelled': 'none', 'clear-handoff-asked': 'none', 'closed-by-owner': 'none', 'compact': 'none',
  'distinct-check': 'none', 'drain': 'none', 'file-handed-over': 'none', 'files-handed-over': 'none', 'foundations': 'none', 'ontology': 'none', 'member-deleted': 'none',
  'memory-read': 'none', 'memory-reset': 'none', 'memory-reset-start': 'none', 'memory-tidy': 'none',
  'memory-tidy-abort': 'none', 'message': 'none', 'message-held-for-trust-layer': 'none',
  'message-held-not-reporting': 'none', 'outbox-repair': 'none', 'owner-reply-unmatched': 'none',
  'office-control': 'none', 'owner-request-closed': 'none', 'rename': 'none', 'reroute': 'none', 'research-reply-flagged': 'none',
  'role': 'none', 'run-compare-held': 'none', 'schedule-request': 'none', 'session': 'none',
  'session-restored': 'none', 'silent-auto-restart': 'none', 'spawn': 'none', 'tasks': 'none',
  'terminal-handoff': 'none', 'trust-checked': 'none', 'trust-denied': 'none', 'trust-held': 'none',
  'trust-layer': 'none', 'trust-retry': 'none', 'trust-dropped-allowed': 'none', 'trust-wait': 'none', 'upkeep-to-research': 'none',
  'work-style-handoff-written': 'none',
  // The failure sender's own state changes.
  'failure-report-stopped': 'none', 'failure-report-waiting': 'none', 'failure-report-dropped': 'none',
  'failure-report-held': 'none',
  // Kept in the office log for support, never sent (docs/designs/separate-businesses.md, Section 8).
  'office-name-mismatch': 'none'
};

const ERROR_CODE = /^([A-Z][A-Z0-9_]{1,23}|none)$/;
const DETAIL: Readonly<Record<FailureKind, (d: string) => boolean>> = {
  'main-uncaught': (d) => ERROR_CODE.test(d),
  'main-rejection': (d) => ERROR_CODE.test(d),
  'screen-crash': (d) => ERROR_CODE.test(d),
  'renderer-error': (d) => ERROR_CODE.test(d),
  'router-throw': (d) => ERROR_CODE.test(d),
  'hive-setup': (d) => ERROR_CODE.test(d),
  'bridge-install': (d) => ERROR_CODE.test(d),
  'hook-server': (d) => ERROR_CODE.test(d),
  'agent-exit': (d) => /^(SIG[A-Z0-9]{2,8}|code-([1-9]\d?|1\d\d|2[0-4]\d|25[0-5])|ntstatus-[89A-F][0-9A-F]{7}|other)(:(unknown-option|signed-out|not-found|engine-crash|stopped|other))?$/.test(d),
  'loop-messages': (d) => d === 'hop-cap',
  'loop-agent': (d) => /^(repeat|error-storm|velocity|no-progress):(constrained|stopped)$/.test(d),
  'outbox-bad': (d) => d === 'malformed-json' || d === 'outbox-not-a-file' || d === 'outbox-not-a-member',
  'owner-outbox-unrouted': (d) => d === 'owner-outbox-not-routed',
  'research-inbox': (d) => d === 'unstamped-research-inbox' || d === 'research-unchecked',
  'proxy-degraded': (d) => d === 'proxy-bind',
  // Bare `multiline` is what 0.5.5 and earlier sent; the reason came with issue 781.
  'cmd-fallback': (d) => /^multiline(:(not-a-shim|unknown-shape|target-missing|no-interpreter|interpreter-not-exe))?$/.test(d),
  'canary': (d) => d === 'release',
  'hidden-call-failed': (d) => {
    const [kind, cls] = d.split(':');
    return (HIDDEN_CALL_KINDS as readonly string[]).includes(kind) && CODE_SIDE.includes(cls);
  },
  'trust-check-failed': (d) => {
    const [kind, cls] = d.split(':');
    return kind === 'trust-check-failed' && CODE_SIDE.includes(cls);
  }
};

/** Error codes the owner fixes (a full disk or quota), never a report (D11). */
export const OWNER_ERROR_CODES: readonly string[] = ['ENOSPC', 'EDQUOT'];

/** A Node error code as a detail, or `none`. */
export function errorCodeDetail(code: unknown): string {
  return typeof code === 'string' && ERROR_CODE.test(code) ? code : 'none';
}

/** A Windows crash code as a detail (`ntstatus-C0000005`), or null. Windows
 *  has no signals: a process that crashes ends with an NTSTATUS code, which
 *  node-pty hands over as a signed 32 bit number (0xC0000005 arrives as
 *  -1073741819). Before this, every one of them read `other` (#790), so an
 *  access violation, a stack overflow and a Bun panic looked the same. Only
 *  codes with the top bit set qualify; a plain exit code stays as it was. */
export function windowsStatus(code: number | null, platform?: string): string | null {
  if (platform !== 'win32' || code === null || !Number.isInteger(code)) return null;
  if (code < -0x80000000 || code > 0xffffffff) return null;
  const u = code >>> 0;
  if (u < 0x80000000) return null;
  return `ntstatus-${u.toString(16).toUpperCase().padStart(8, '0')}`;
}

/** What an office log event reports, if anything. `signalName` turns a
 *  node-pty signal number into its name (main passes os.constants.signals). */
export function classifyLogEvent(
  e: Record<string, unknown>,
  signalName: (n: number) => string | undefined = () => undefined,
  platform?: string
): { kind: FailureKind; detail: string } | null {
  const kind = typeof e.kind === 'string' ? e.kind : '';
  if (kind === 'drop') {
    const reason = typeof e.reason === 'string' ? e.reason : '';
    if (DROP_REASON_CLASS[reason] !== 'repo') return null;
    if (reason === 'hop-cap') return { kind: 'loop-messages', detail: reason };
    if (reason === 'malformed-json' || reason === 'outbox-not-a-file' || reason === 'outbox-not-a-member') return { kind: 'outbox-bad', detail: reason };
    if (reason === 'owner-outbox-not-routed') return { kind: 'owner-outbox-unrouted', detail: reason };
    return { kind: 'research-inbox', detail: reason };
  }
  if (kind === 'agent-exit') {
    const sig = typeof e.signal === 'number' && e.signal !== 0 ? signalName(e.signal) : undefined;
    const code = typeof e.exitCode === 'number' ? e.exitCode : null;
    const detail = sig && /^SIG[A-Z0-9]{2,8}$/.test(sig) ? sig
      : code !== null && Number.isInteger(code) && code >= 1 && code <= 255 ? `code-${code}`
      : windowsStatus(code, platform) ?? 'other';
    // What its output said (agentExit.ts), so each cause is its own report
    // (owner, 2026-10-30: "code-1" alone could not tell an unknown option from
    // a sign in).
    const cause = typeof e.cause === 'string' && /^(unknown-option|signed-out|not-found|engine-crash|stopped|other)$/.test(e.cause) ? `:${e.cause}` : '';
    return { kind: 'agent-exit', detail: detail + cause };
  }
  if (kind === 'proxy-degraded') return { kind: 'proxy-degraded', detail: 'proxy-bind' };
  if (kind === 'hook-server-error') {
    if (typeof e.code === 'string' && OWNER_ERROR_CODES.includes(e.code)) return null;
    return { kind: 'hook-server', detail: errorCodeDetail(e.code) };
  }
  if ((HIDDEN_CALL_KINDS as readonly string[]).includes(kind) || kind === 'trust-check-failed') {
    // trust-check-failed logs `error`, the callers log `reason` (eng OV3).
    const cls = hiddenErrorClass(e.reason ?? e.error, platform);
    if (!cls) return null;
    return { kind: kind === 'trust-check-failed' ? 'trust-check-failed' : 'hidden-call-failed', detail: `${kind}:${cls}` };
  }
  return null;
}

/** The breaker arm a trip reason names, for `loop-agent`; null for the
 *  owner's own caps (token limit, cost cap, token cap), which are not bugs.
 *  The reason words are breaker.ts's (plainBreakerReason reads the same). */
export function breakerArm(reason: unknown): 'repeat' | 'error-storm' | 'velocity' | 'no-progress' | null {
  if (typeof reason !== 'string') return null;
  if (reason.startsWith('looping:')) return 'repeat';
  if (reason.startsWith('error storm:')) return 'error-storm';
  if (reason.startsWith('token velocity')) return 'velocity';
  if (reason.startsWith('no-progress:')) return 'no-progress';
  return null;
}

/** The `loop-agent` detail for one breaker decision, or null: a steer is
 *  only a nudge, and the owner's own caps are not bugs. */
export function loopAgentDetail(action: string, reason: unknown): string | null {
  const arm = breakerArm(reason);
  if (!arm || (action !== 'constrain' && action !== 'stop')) return null;
  return `${arm}:${action === 'stop' ? 'stopped' : 'constrained'}`;
}

/* ── Context ──────────────────────────────────────────────────────────────── */
// The facts that tell one cause of a failure from another, still closed values
// only: a word from a fixed list, a whole number, or a time bucket. Context is
// not in the fingerprint, so a failure groups the same whatever its context.
// (Issue 661: an error storm report said which arm tripped and nothing else,
// so it could not tell an owner's limit of 0 from an agent that recovered.)

/** How long since something happened, never the time itself. */
export const AGO = ['under-1m', '1-5m', '5-15m', '15-60m', '1-4h', 'over-4h', 'never'] as const;

/** The bucket for `ms` ago, or `never` when it never happened (0 or less). */
export function agoBucket(ms: number | null | undefined): (typeof AGO)[number] {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return 'never';
  const m = ms / 60_000;
  return m < 1 ? 'under-1m' : m < 5 ? '1-5m' : m < 15 ? '5-15m' : m < 60 ? '15-60m' : m < 240 ? '1-4h' : 'over-4h';
}

/** Claude Code's own tools. Any other tool name (an MCP tool names its server,
 *  which can be the owner's) is only `mcp` or `other`. */
export const BUILTIN_TOOLS = [
  'Bash', 'Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Glob', 'Grep', 'LS', 'WebFetch',
  'WebSearch', 'Task', 'TodoWrite', 'AskUserQuestion', 'ExitPlanMode', 'BashOutput', 'KillShell'
] as const;

export function toolClass(name: unknown): string {
  if (typeof name !== 'string' || !name) return 'other';
  if ((BUILTIN_TOOLS as readonly string[]).includes(name)) return name;
  return name.startsWith('mcp__') ? 'mcp' : 'other';
}

const oneOf = (...xs: readonly string[]) => (v: string) => xs.includes(v);
const whole = (max: number) => (v: string) => /^\d{1,8}$/.test(v) && Number(v) <= max;
const ago = oneOf(...AGO);

/** Keys any kind may carry: which kind of member it was and how long the app
 *  had been running. */
const CONTEXT_ANY: Readonly<Record<string, (v: string) => boolean>> = {
  role: oneOf('michael', 'member', 'research'),
  uptime: ago
};

/** Keys per kind, each with the only values it may hold. */
/** Where a main process error came from, read from its first stack frame
 *  (issue 675): `node` or `electron` internals, the app's own bundle, one of
 *  its packages as `pkg:<name>`, `other` for anything else, `none` with no
 *  stack. A package name counts only inside the app bundle, so no folder of
 *  the owner's can reach a report. */
export const ORIGIN_RE = /^(node|electron|app|other|none|pkg:(@[a-z0-9][a-z0-9._-]{0,40}\/)?[a-z0-9][a-z0-9._-]{0,60})$/;
/** The system calls a crash report may name: Node's file and network calls,
 *  each a fixed word. `spawn` stands for Node's `spawn <command>`, whose
 *  command is never sent. */
export const SYSCALLS = [
  'access', 'chmod', 'chown', 'close', 'copyfile', 'fchmod', 'fdatasync', 'fstat', 'fsync', 'ftruncate', 'futime',
  'link', 'lstat', 'lutime', 'mkdir', 'mkdtemp', 'open', 'opendir', 'read', 'readdir', 'readlink', 'realpath',
  'rename', 'rm', 'rmdir', 'scandir', 'stat', 'statfs', 'symlink', 'unlink', 'utime', 'watch', 'write',
  'bind', 'connect', 'getaddrinfo', 'listen', 'spawn', 'kill'
] as const;

const crashContext: Readonly<Record<string, (v: string) => boolean>> = {
  origin: (v) => ORIGIN_RE.test(v),
  // What was thrown or rejected: a real Error, a string, another object, nothing.
  reason: oneOf('error', 'string', 'object', 'none', 'other'),
  // The system call that failed, for an error with no stack (#795).
  syscall: oneOf(...SYSCALLS)
};

const CONTEXT: Partial<Record<FailureKind, Readonly<Record<string, (v: string) => boolean>>>> = {
  'main-uncaught': crashContext,
  'main-rejection': crashContext,
  // The component the screen crashed in (componentFromStack).
  'screen-crash': { component: (v) => COMPONENT_RE.test(v) },
  'loop-agent': {
    // The limit the arm tripped at, and where it came from: `invalid` is a
    // value Settings kept that the breaker cannot use (0 or below).
    limit: whole(10_000_000),
    limitSet: oneOf('default', 'custom', 'invalid'),
    // What reached the limit: repeats, errors, tokens a minute or quiet beats.
    hits: whole(10_000_000),
    hardStop: oneOf('on', 'off'),
    sinceTool: ago,
    tool: oneOf(...BUILTIN_TOOLS, 'mcp', 'other'),
    // Error storm: the last HTTP statuses counted, how long the run lasted,
    // and whether a request got through after it started.
    codes: (v) => /^(none|[1-5]\d\d(-[1-5]\d\d){0,4})$/.test(v),
    errorSpan: ago,
    sinceSuccess: ago
  }
};

/** A React component's name, as the app's code spells it: a code identifier,
 *  never anything the owner typed. */
export const COMPONENT_RE = /^[A-Z][A-Za-z0-9_$]{0,60}$/;

/** The component a screen crashed in (issue 779): the innermost named one in
 *  React's component stack, which is where the throw happened. A screen crash
 *  otherwise says only bundle line numbers, which need a rebuild of that exact
 *  release to read. Null when there is none. */
export function componentFromStack(componentStack: unknown): string | null {
  if (typeof componentStack !== 'string') return null;
  for (const line of componentStack.split('\n').slice(0, 50)) {
    const m = /^\s*at ([^\s(]+)/.exec(line);
    if (m && COMPONENT_RE.test(m[1])) return m[1];
  }
  return null;
}

/** What kind of thing was thrown or rejected. */
export function reasonKind(reason: unknown): 'error' | 'string' | 'object' | 'none' | 'other' {
  if (reason instanceof Error) return 'error';
  if (typeof reason === 'string') return 'string';
  if (reason === null || reason === undefined) return 'none';
  return typeof reason === 'object' ? 'object' : 'other';
}

/** Where an error came from, by its first stack frame (ORIGIN_RE). */
export function errorOrigin(stack: unknown): string {
  if (typeof stack !== 'string') return 'none';
  for (const raw of stack.split('\n')) {
    const m = raw.match(/^\s*at (?:.+? \()?(.+?)(?::\d+:\d+)?\)?\s*$/);
    if (!m) continue;
    const path = m[1].replace(/\\/g, '/');
    if (/^node:electron\b|\/electron\.asar\/|electron\/js2c\//.test(path)) return 'electron';
    if (/^(node:|internal\/)/.test(path) || !path.includes('/')) return 'node';
    const pkg = /\/app\.asar(?:\.unpacked)?\/node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(path);
    if (pkg) { const v = `pkg:${pkg[1].toLowerCase()}`; return ORIGIN_RE.test(v) ? v : 'other'; }
    return path.includes('/out/') ? 'app' : 'other';
  }
  return 'none';
}

/** The context of a main process crash or unhandled rejection (issue 675). */
export function crashContextFor(err: unknown): Record<string, string> {
  const stack = err && typeof err === 'object' ? (err as { stack?: unknown }).stack : undefined;
  const syscall = syscallOf(err);
  return { origin: errorOrigin(stack), reason: reasonKind(err), ...(syscall ? { syscall } : {}) };
}

/** The failed system call as a fixed word, or null: an async file error has
 *  no stack, so this is all that says which call it was (#795). */
export function syscallOf(err: unknown): string | null {
  const raw = err && typeof err === 'object' ? (err as { syscall?: unknown }).syscall : undefined;
  if (typeof raw !== 'string') return null;
  const word = raw.startsWith('spawn ') ? 'spawn' : raw;
  return (SYSCALLS as readonly string[]).includes(word) ? word : null;
}

/** What the breaker knows when it trips one arm (CircuitBreaker.diagnosis).
 *  Times are epoch ms, 0 when it never happened. */
export interface BreakerFacts {
  limit: number;
  limitSet: 'default' | 'custom' | 'invalid';
  hits: number;
  hardStop: boolean;
  lastDistinctToolAt: number;
  /** The tool a repeat names, as the breaker saw it. */
  tool?: string;
  /** The HTTP statuses of the errors counted, oldest first (at most 5). */
  errorCodes: number[];
  errorRunStartedAt: number;
  lastErrorAt: number;
  /** The last request that got through, from any part of the engine. */
  lastApiSuccessAt: number;
}

/** The `loop-agent` context for one trip. Only what the arm tells apart:
 *  error details for an error storm, the tool for a repeat. */
export function loopAgentContext(arm: string, f: BreakerFacts, now: number): Record<string, string> {
  const since = (t: number) => agoBucket(t > 0 ? now - t : -1);
  const out: Record<string, string> = {
    limit: String(Math.max(0, Math.round(f.limit))),
    limitSet: f.limitSet,
    hits: String(Math.max(0, Math.round(f.hits))),
    hardStop: f.hardStop ? 'on' : 'off',
    sinceTool: since(f.lastDistinctToolAt)
  };
  if (arm === 'repeat') out.tool = toolClass(f.tool);
  if (arm === 'error-storm') {
    const codes = f.errorCodes.filter((c) => Number.isInteger(c) && c >= 100 && c <= 599).slice(-5);
    out.codes = codes.length ? codes.join('-') : 'none';
    out.errorSpan = f.errorRunStartedAt > 0 && f.lastErrorAt >= f.errorRunStartedAt
      ? agoBucket(f.lastErrorAt - f.errorRunStartedAt) : 'never';
    // A success before the run began says nothing about this run.
    out.sinceSuccess = f.lastApiSuccessAt >= f.errorRunStartedAt && f.errorRunStartedAt > 0 ? since(f.lastApiSuccessAt) : 'never';
  }
  return cleanContext('loop-agent', out);
}

/** The valid entries of `ctx` for `kind`, keys sorted; the rest are dropped,
 *  never the report. */
export function cleanContext(kind: FailureKind, ctx: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!ctx || typeof ctx !== 'object') return out;
  const allowed = { ...CONTEXT_ANY, ...(CONTEXT[kind] ?? {}) };
  for (const k of Object.keys(ctx as object).sort()) {
    const v = (ctx as Record<string, unknown>)[k];
    const check = Object.prototype.hasOwnProperty.call(allowed, k) ? allowed[k] : undefined;
    if (check && typeof v === 'string' && check(v)) out[k] = v;
  }
  return out;
}

/** Where each kind is noticed, for whoever picks the issue up. */
export const KIND_SOURCE: Readonly<Record<FailureKind, string>> = {
  'main-uncaught': 'src/main/index.ts (uncaughtException)',
  'main-rejection': 'src/main/index.ts (unhandledRejection)',
  'screen-crash': 'src/renderer/src/components/ErrorBoundary.tsx',
  'renderer-error': 'src/renderer/src/main.tsx (window error listeners)',
  'agent-exit': 'src/main/hive.ts (recordAgentExit)',
  'router-throw': 'src/main/hive.ts (routeOnce)',
  'hive-setup': 'src/main/index.ts (bootstrapHiveServices)',
  'loop-messages': 'src/main/hive.ts (hop-cap drop)',
  'loop-agent': 'src/main/breaker.ts (evaluate), reported from src/main/index.ts',
  'outbox-bad': 'src/main/hive.ts (outbox drop)',
  'research-inbox': 'src/main/hive.ts (research inbox drop)',
  'canary': '.github/workflows/release.yml',
  'proxy-degraded': 'src/main/hive.ts (proxy-degraded)',
  'owner-outbox-unrouted': 'src/main/hive.ts (owner outbox drop)',
  'hook-server': 'src/main/hooks.ts',
  'cmd-fallback': 'src/main/pty.ts (cmd.exe fallback)',
  'bridge-install': 'src/main/hive.ts (provider bridge install)',
  'hidden-call-failed': 'src/main/hiddenModel.ts and its callers',
  'trust-check-failed': 'src/main/index.ts (trust check)'
};

/* ── Stack frames ─────────────────────────────────────────────────────────── */

export const MAX_FRAMES = 8;
export const FRAME_RE = /^(out\/(main|preload)\/[\w.-]+\.js|out\/renderer\/assets\/[\w.-]+\.js):([A-Za-z_$][\w$.<>]{0,60}|-):\d+$/;

/** The app's own frames from a V8 stack, as `out/main/index.js:fn:line`.
 *  Only paths inside the bundle survive, so a home folder or a user name can
 *  never reach a report: anything else is dropped, not cleaned. */
export function scrubFrames(stack: unknown): string[] {
  if (typeof stack !== 'string') return [];
  const out: string[] = [];
  for (const raw of stack.split('\n')) {
    const m = raw.match(/^\s*at (?:(.+?) \()?(.+?):(\d+):\d+\)?\s*$/);
    if (!m) continue;
    const path = m[2].replace(/\\/g, '/').replace(/^file:\/\/\/?/, '/');
    const at = path.lastIndexOf('/out/');
    if (at === -1) continue;
    let file = path.slice(at + 1);
    const renderer = file.startsWith('out/renderer/assets/');
    if (renderer) file = file.replace(/-[A-Za-z0-9_-]{8}(\.js)$/, '$1');
    let fn = (m[1] ?? '').replace(/^(async|new) /, '').trim();
    if (renderer || !/^[A-Za-z_$][\w$.<>]{0,60}$/.test(fn)) fn = '-';
    const frame = `${file}:${fn}:${m[3]}`;
    if (FRAME_RE.test(frame)) out.push(frame);
    if (out.length === MAX_FRAMES) break;
  }
  return out;
}

/** A name shaped like an error class (`TypeError`, `AbortError`). Anything
 *  else could be a record's own name field and never reaches an issue title. */
export const ERROR_NAME_RE = /^(Error|[A-Z][A-Za-z]{0,30}(Error|Exception))$/;

/** The error class name of a real Error, or `Error`. */
export function errorName(err: unknown): string {
  const n = err instanceof Error ? err.name : undefined;
  return typeof n === 'string' && ERROR_NAME_RE.test(n) ? n : 'Error';
}

/** A release version, with the prerelease forms the release workflow publishes. */
export const VERSION_RE = /^\d+\.\d+\.\d+(-(alpha|beta|rc)\.\d+)?$/;

/** What the fingerprint hashes: no version and no line numbers, so a failure
 *  groups across releases and small edits. Main hashes it with sha256. */
export function fingerprintInput(kind: string, detail: string, name: string, frames: readonly string[]): string {
  return [kind, detail, name, ...frames.map((f) => f.replace(/:\d+$/, ''))].join('\n');
}

/* ── The report ───────────────────────────────────────────────────────────── */

export interface FailureReport {
  kind: FailureKind;
  detail: string;
  errorName: string;
  frames: string[];
  fingerprint: string;
  appVersion: string;
  os: 'darwin' | 'win32' | 'linux';
  osVersion: string;
  arch: 'x64' | 'arm64';
  engine: string;
  engineVersion: string;
  count: number;
  /** Closed facts for this kind (cleanContext), absent when there are none. */
  context?: Record<string, string>;
}

const FIELDS: ReadonlyArray<keyof FailureReport> = [
  'kind', 'detail', 'errorName', 'fingerprint', 'appVersion', 'os', 'osVersion', 'arch', 'engine', 'engineVersion', 'count'
];

/** The OS version as digits and dots only (a Linux kernel string keeps its
 *  leading numbers), or `0`. */
export function cleanOsVersion(v: unknown): string {
  const m = typeof v === 'string' ? v.match(/^\d+(\.\d+){0,3}/) : null;
  return m ? m[0] : '0';
}

/** Why a report is not well formed, or null. One validator for the app and
 *  the Action. */
export function validateReport(r: unknown): string | null {
  if (!r || typeof r !== 'object') return 'not an object';
  const x = r as Record<string, unknown>;
  for (const k of Object.keys(x)) if (![...FIELDS, 'frames', 'context'].includes(k as keyof FailureReport)) return `unknown field ${k}`;
  if (!(FAILURE_KINDS as readonly string[]).includes(x.kind as string)) return 'kind';
  if (x.context !== undefined) {
    const c = x.context;
    if (!c || typeof c !== 'object' || Array.isArray(c)) return 'context';
    const kept = cleanContext(x.kind as FailureKind, c);
    const keys = Object.keys(c as object);
    if (!keys.length || keys.length !== Object.keys(kept).length) return 'context';
  }
  if (typeof x.detail !== 'string' || !DETAIL[x.kind as FailureKind](x.detail)) return 'detail';
  if (typeof x.errorName !== 'string' || !ERROR_NAME_RE.test(x.errorName)) return 'errorName';
  if (!Array.isArray(x.frames) || x.frames.length > MAX_FRAMES || !x.frames.every((f) => typeof f === 'string' && FRAME_RE.test(f))) return 'frames';
  if (typeof x.fingerprint !== 'string' || !/^[0-9a-f]{12}$/.test(x.fingerprint)) return 'fingerprint';
  if (typeof x.appVersion !== 'string' || !VERSION_RE.test(x.appVersion)) return 'appVersion';
  if (!['darwin', 'win32', 'linux'].includes(x.os as string)) return 'os';
  if (typeof x.osVersion !== 'string' || !/^\d+(\.\d+){0,3}$/.test(x.osVersion)) return 'osVersion';
  if (!['x64', 'arm64'].includes(x.arch as string)) return 'arch';
  if (!([...ENGINES, 'none'] as string[]).includes(x.engine as string)) return 'engine';
  if (typeof x.engineVersion !== 'string' || !/^(\d+(\.\d+){0,3}|unknown)$/.test(x.engineVersion)) return 'engineVersion';
  if (!Number.isInteger(x.count) || (x.count as number) < 1 || (x.count as number) > 1_000_000) return 'count';
  return null;
}

/** The issue title; the fingerprint in it is what dedupe searches for. */
export function issueTitle(r: FailureReport): string {
  return `[auto] ${r.kind} ${r.errorName} (${r.fingerprint})`;
}

/** The issue body: the fields as a fixed table and the frames in a code
 *  block, so nothing in them is linkified. Rendered by code, never copied. */
export function issueBody(r: FailureReport): string {
  const rows = FIELDS.map((k) => `| ${k} | \`${String(r[k])}\` |`);
  // Only context that checks out reaches the body, whatever the row holds.
  const context = cleanContext(r.kind, r.context);
  const contextRows = Object.keys(context).map((k) => `| context.${k} | \`${context[k]}\` |`);
  return [
    'Automatic failure report. Fields only, no free text (docs/designs/auto-report-failures.md).',
    '',
    '| field | value |',
    '|---|---|',
    ...rows,
    ...contextRows,
    '',
    `Noticed in: ${KIND_SOURCE[r.kind]}`,
    '',
    'Frames:',
    '```text',
    ...(r.frames.length ? r.frames : ['(none)']),
    '```',
    ''
  ].join('\n');
}

/** Reads a body written by issueBody; null when it is not one. */
export function parseIssueBody(body: string): FailureReport | null {
  const x: Record<string, unknown> = {};
  const context: Record<string, string> = {};
  for (const line of body.split('\n')) {
    const c = line.match(/^\| context\.(\w+) \| `([^`]*)` \|$/);
    if (c) { context[c[1]] = c[2]; continue; }
    const m = line.match(/^\| (\w+) \| `([^`]*)` \|$/);
    if (m && (FIELDS as readonly string[]).includes(m[1])) x[m[1]] = m[1] === 'count' ? Number(m[2]) : m[2];
  }
  if (Object.keys(context).length) x.context = context;
  const block = body.match(/```text\n([\s\S]*?)\n```/);
  x.frames = block ? block[1].split('\n').filter((f) => f !== '(none)') : [];
  return validateReport(x) === null ? (x as unknown as FailureReport) : null;
}

/** The one line comment a later sighting adds to a known issue. */
export function seenOnLine(r: Pick<FailureReport, 'appVersion' | 'os' | 'osVersion' | 'arch' | 'engine' | 'engineVersion' | 'count'>): string {
  return `seen-on ${r.appVersion} ${r.os} ${r.osVersion} ${r.arch} ${r.engine} ${r.engineVersion} count=${r.count}`;
}

export interface SeenOn { appVersion: string; os: string; osVersion: string; arch: string; engine: string; engineVersion: string; count: number }

/** Reads a `seen-on` comment, checking every field; null when it is not one. */
export function parseSeenOn(text: string): SeenOn | null {
  const m = text.trim().match(/^seen-on (\S+) (\S+) (\S+) (\S+) (\S+) (\S+) count=(\d{1,7})$/);
  if (!m) return null;
  const s: SeenOn = { appVersion: m[1], os: m[2], osVersion: m[3], arch: m[4], engine: m[5], engineVersion: m[6], count: Number(m[7]) };
  const probe = { kind: 'canary', detail: 'release', errorName: 'Error', frames: [], fingerprint: '000000000000', ...s };
  return validateReport(probe) === null ? s : null;
}
