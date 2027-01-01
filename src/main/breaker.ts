/**
 * Circuit breaker — runaway/cost guardrail policy (Lane A #6.6b).
 *
 * Claude Code exposes `--max-turns` but NO dollar ceiling, so we enforce one
 * ourselves. This module owns the POLICY only — trip conditions + the
 * steer → constrain → stop escalation ladder. It has no side effects: it reads
 * signals and returns decisions; the caller (the heartbeat beat in index.ts)
 * performs the enforcement (send a corrective message, notify, kill+archive) and
 * emits BreakerState on the separate `control:breakerState` channel (Seam 2 with
 * Oscar/#7, whose avatar adapter gives breaker level precedence over hook status).
 *
 * Inputs aggregate three sources:
 *   (a) Oscar's usage samples via UsageProvider [Seam 1] — for cost + token velocity;
 *   (b) hook events (repeated identical tool calls, api_error storms) — fed in by
 *       HookServer through recordToolUse/recordError;
 *   (c) file-mtime no-progress — passed per-agent by the beat as `progressing`
 *       (coordination files) and `lastWorkAt` (the agent's own workspace).
 *
 * Velocity is the DIFF of consecutive cumulative samples (Δoutput/Δt), never a
 * single sample treated as an increment.
 *
 * Safe by construction: steer-first, one level per beat (never jump to a kill),
 * de-escalates a level per healthy beat (recovery), and `hardStop` is OFF by
 * default — without it the ladder caps at `constrained` and never kills.
 */

import { createHash } from 'node:crypto';
import type { CircuitBreakerConfig } from './config';
import type { AgentUsageSample } from './usage';

export type BreakerLevel = 'healthy' | 'steering' | 'constrained' | 'stopped';

/** Emitted on control:breakerState (Seam 2). One per agent per beat so Oscar's
 *  dashboard/avatars stay live; `level` takes precedence over hook-derived status. */
export interface BreakerState {
  agentId: string;
  level: BreakerLevel;
  reason: string;
  ts: number;
}

/** What the beat should do this tick for one agent. `action` fires only when the
 *  level ESCALATES (so a durable steer message isn't re-sent every beat). */
export type BreakerAction = 'none' | 'steer' | 'constrain' | 'stop';

export interface BreakerDecision {
  state: BreakerState;
  action: BreakerAction;
  /** True when level changed since the previous beat (escalation OR recovery). */
  changed: boolean;
}

/** Per-agent input for one beat. */
export interface BreakerInput {
  agentId: string;
  /** Cumulative usage snapshot, or null when unknown (skips cost/velocity trips). */
  sample: AgentUsageSample | null;
  /** Did the agent make coordination progress recently (file-mtime signal)? */
  progressing: boolean;
  /** When the agent's own WORKING DIRECTORY last changed, or omitted when the
   *  caller cannot tell. Coordination and work are different things: an agent
   *  can spend twenty minutes editing files, running a build and committing
   *  without touching a single hive message, and `progressing` answers only
   *  the first question. Optional, so a caller with no workspace notion for an
   *  agent omits it and nothing about that agent changes. */
  lastWorkAt?: number;
}

const LEVELS: BreakerLevel[] = ['healthy', 'steering', 'constrained', 'stopped'];
const rank = (l: BreakerLevel): number => LEVELS.indexOf(l);
const actionFor = (l: BreakerLevel): BreakerAction =>
  l === 'steering' ? 'steer' : l === 'constrained' ? 'constrain' : l === 'stopped' ? 'stop' : 'none';

/** Total tokens in a cumulative sample (all kinds), 0 when unknown. The figure
 *  for display and cost, and the one the floor budget (costCapTokens) sums. */
const tokensOf = (s: AgentUsageSample | null): number =>
  s ? s.input + s.output + s.cacheRead + s.cacheCreation : 0;

/** Tokens an agent's own WORK put through the model — prompt input, generated
 *  output, context newly written to the cache — 0 when unknown. Excludes
 *  cacheRead: cached context is re-billed on every request, so that part of the
 *  total grows with the request count against a large fixed context, not with
 *  what the agent does (#189: 98.6% and 99.2% of the counted figure at the rows
 *  where two agents crossed a 4M cap, 4–6 minutes into a session). A per-agent
 *  BUDGET is tested against this; tokensOf() stays the display/cost figure. */
const workTokensOf = (s: AgentUsageSample | null): number =>
  s ? s.input + s.output + s.cacheCreation : 0;

const DEFAULTS = {
  enabled: true,
  hardStop: false,
  repeatedToolLimit: 8,
  errorStormLimit: 5,
  tokenVelocityPerMin: 60_000 // output tokens/min — coarse backstop, deliberately high
};

/** Safety cap on the PreCompact exemption: if PostCompact never arrives (crash,
 *  or a Claude build that doesn't emit it), the Δoutput trips re-arm on their own. */
const COMPACT_GRACE_MS = 5 * 60_000;
/** Trailing grace after PostCompact: the compaction burst lands in the NEXT
 *  beat's cumulative diff, so the exemption must outlive the compaction itself. */
const POST_COMPACT_GRACE_MS = 90_000;
/** How recent a DISTINCT tool call must be to count as progress for the
 *  no-progress arm. Mirrors the beat's file-mtime progress window (300s). */
const PROGRESS_TOOL_WINDOW_MS = 300_000;
/** Consecutive tripping beats the no-progress arm needs before it fires — a
 *  one-beat blip (inbox ack, statusline burst) never steers on its own. */
const NO_PROGRESS_BEATS = 2;
/** The beat runs every 30 s. A longer gap than three beats means the beats
 *  stopped: the Mac slept (it can wake for two seconds, run one beat and sleep
 *  again), or the app stalled. Beats either side of a gap are not consecutive,
 *  and every progress window expired in the sleep, so the no-progress run
 *  starts over (issue 674: a steer and a constrain 908 s apart, each in a dark
 *  wake, held a member back and reported a loop). */
const BEAT_GAP_MS = 90_000;
/** The loop check reads each string of a call's input only up to here (see
 *  toolKey). The hook program cuts a big save's input to the same length, so
 *  a trimmed call keys exactly as the whole one would. */
export const TOOL_KEY_STRING_CAP = 4096;

interface AgentBreakerState {
  level: BreakerLevel;
  reason: string;
  lastSample: AgentUsageSample | null;
  /** Consecutive identical tool calls (same name+input). */
  repeatKey: string | null;
  repeatCount: number;
  /** Consecutive api_error events with no intervening progress. */
  errorCount: number;
  /** The query_source of the last counted api_error (main loop, compaction, a
   *  subagent, a side call): only a success from the same source ends the run. */
  errorSource?: string;
  /** Δoutput-based trips are exempt until this instant (compaction in flight,
   *  set on PreCompact; PostCompact shortens it to a trailing grace). */
  compactingUntil: number;
  /** When the last DISTINCT (name+input) tool call ran. A varied tool stream is
   *  work — background workflows / interactive sessions whose output lands
   *  outside the hive files (git, Jira) must not read as "no progress". A true
   *  single-call loop never refreshes this; an alternating loop that would is
   *  still backstopped by the velocity trip. */
  lastDistinctToolAt: number;
  /** When a human last submitted a prompt to this agent (UserPromptSubmit).
   *  A live conversation is work that touches neither hive files nor tools —
   *  prose in, prose out — so the no-progress arm reads it via this third
   *  progress clock (#376). A clock, not an exemption: it expires on its own,
   *  and a runaway loop (one prompt, then many tool calls) never refreshes it. */
  lastUserPromptAt: number;
  /** Consecutive beats the no-progress condition held (debounce counter). */
  noProgressBeats: number;
  /** When this agent's last beat ran, 0 before its first (BEAT_GAP_MS). */
  lastBeatAt: number;
}

export class CircuitBreaker {
  private agents = new Map<string, AgentBreakerState>();

  constructor(private getConfig: () => CircuitBreakerConfig & { costCapUsd?: number; costCapTokens?: number; agentTokenCaps?: Record<string, number> }) {}

  private cfg() {
    const c = this.getConfig() ?? {};
    // A limit of 0 (Settings takes it) or below would trip every member on the
    // next beat, idle or not: `0 >= 0` is always true. Like an empty field it
    // means the default, the way 0 means no limit for the token budget.
    const limit = (v: number | undefined, d: number) => (typeof v === 'number' && v > 0 ? v : d);
    return {
      enabled: c.enabled ?? DEFAULTS.enabled,
      hardStop: c.hardStop ?? DEFAULTS.hardStop,
      repeatedToolLimit: limit(c.repeatedToolLimit, DEFAULTS.repeatedToolLimit),
      errorStormLimit: limit(c.errorStormLimit, DEFAULTS.errorStormLimit),
      tokenVelocityPerMin: limit(c.tokenVelocityPerMin, DEFAULTS.tokenVelocityPerMin),
      costCapUsd: c.costCapUsd,
      costCapTokens: c.costCapTokens,
      agentTokenCaps: c.agentTokenCaps
    };
  }

  private get(agentId: string): AgentBreakerState {
    let s = this.agents.get(agentId);
    if (!s) {
      s = {
        level: 'healthy', reason: '', lastSample: null, repeatKey: null, repeatCount: 0,
        errorCount: 0, compactingUntil: 0, lastDistinctToolAt: 0, lastUserPromptAt: 0,
        noProgressBeats: 0,
        lastBeatAt: 0
      };
      this.agents.set(agentId, s);
    }
    return s;
  }

  /** Drop all state for an agent (call on archive/kill so it can't leak/zombie). */
  forget(agentId: string): void {
    this.agents.delete(agentId);
  }

  /** Current breaker level for an agent (for the live fleet snapshot). */
  levelFor(agentId: string): BreakerLevel {
    return this.agents.get(agentId)?.level ?? 'healthy';
  }

  // ── event-driven inputs (fed by HookServer) ──────────────────────────────

  /** A tool call ran. A NEW (name+input) key counts as forward progress (resets
   *  the repeat + error counters and stamps the distinct-tool clock the
   *  no-progress arm reads); the SAME key in a row is the loop signal. */
  recordToolUse(agentId: string, toolName: string | undefined, toolInput: unknown, now = Date.now()): void {
    const s = this.get(agentId);
    const key = this.toolKey(toolName, toolInput);
    if (key === s.repeatKey) {
      s.repeatCount += 1;
    } else {
      s.repeatKey = key;
      s.repeatCount = 1;
      s.errorCount = 0; // a distinct tool call = progress; clear the error storm
      s.lastDistinctToolAt = now;
    }
  }

  /** An api_error occurred (no forward progress). Claude Code logs one only
   *  after it gives up on a request. `querySource` is the record's
   *  query_source, kept so recordApiSuccess can tell which calls were failing. */
  recordError(agentId: string, querySource?: string): void {
    const s = this.get(agentId);
    s.errorCount += 1;
    s.errorSource = querySource;
  }

  /** The errors so far were the account refusing this agent's turn (the office
   *  stopped on it), not a storm of its own. */
  clearErrors(agentId: string): void {
    const s = this.get(agentId);
    s.errorCount = 0;
    s.errorSource = undefined;
  }

  /** A request got through. A later api_request is how Claude Code's docs tell
   *  a recovered session from a stalled one (a request re-issued after a
   *  streaming failure starts `attempt` again at 1, so one turn can log several
   *  api_errors and then succeed). It ends the run only when it came from the
   *  same query_source as the errors: compaction, a subagent or a side call can
   *  succeed while the main loop keeps failing, and that must not hold the
   *  storm off for good. */
  recordApiSuccess(agentId: string, querySource?: string): void {
    const s = this.get(agentId);
    if (s.errorCount > 0 && s.errorSource === querySource) this.clearErrors(agentId);
  }

  /** A human submitted a prompt to this agent (UserPromptSubmit hook). Stamps
   *  the conversation progress clock the no-progress arm reads (#376). Only
   *  that arm gains a way to see this work — the loop, error-storm, velocity
   *  and cap arms are unchanged. */
  recordUserPrompt(agentId: string, now = Date.now()): void {
    this.get(agentId).lastUserPromptAt = now;
  }

  /** Compaction started (PreCompact hook). Exempt the Δoutput-based trips —
   *  compaction burns output tokens while touching no coordination file, which
   *  is exactly the false-positive shape of upstream issue #109 (the harness's
   *  own auto-compact mission tripping its own breaker on idle agents). */
  recordCompactStart(agentId: string, now = Date.now()): void {
    this.get(agentId).compactingUntil = now + COMPACT_GRACE_MS;
  }

  /** Compaction finished (PostCompact, or any SessionStart). Shortens the
   *  exemption to a trailing grace — the burst still lands in the next beat's
   *  cumulative diff. A no-op when no compaction is in flight, so a plain
   *  session start never grants an exemption. */
  recordCompactEnd(agentId: string, now = Date.now()): void {
    const s = this.get(agentId);
    if (s.compactingUntil > now) s.compactingUntil = now + POST_COMPACT_GRACE_MS;
  }

  private toolKey(toolName: string | undefined, toolInput: unknown): string {
    // Truncating replacer: a Write/Edit tool_input carries the whole file body
    // (up to MBs), and this runs synchronously inside the hook reply path on
    // EVERY PostToolUse — serializing it all only to keep a short key was a
    // multi-MB transient allocation per large write. Capping each string field
    // bounds the work.
    //
    // The key is a HASH of that capped serialization, not a slice of it (#377):
    // the old `inp.slice(0, 200)` collided on Bash commands sharing a long
    // identical preamble (absolute paths, a cd, an interpreter invocation) —
    // nine DIFFERENT measurements in a row read as nine identical calls and
    // constrained the agent. The per-string cap is 4096 so late-differing
    // inputs still reach the hash with something to distinguish; a cap of 250
    // would make two commands first differing at char 312 hash identically.
    // Genuinely identical calls still key identically, so every real loop
    // caught before is still caught.
    let inp = '';
    try {
      inp = JSON.stringify(toolInput, (_k, v) =>
        typeof v === 'string' && v.length > TOOL_KEY_STRING_CAP ? v.slice(0, TOOL_KEY_STRING_CAP) : v) ?? '';
    } catch { inp = String(toolInput); }
    return `${toolName ?? '?'}:${createHash('sha256').update(inp).digest('hex')}`;
  }

  // ── periodic evaluation (called by the heartbeat beat) ────────────────────

  /** Evaluate every agent for this beat and return a decision per agent. The
   *  caller emits each state (keeps the dashboard live) and enforces `action`
   *  when present. */
  tick(inputs: BreakerInput[], nowMs: number): BreakerDecision[] {
    const cfg = this.cfg();
    const decisions: BreakerDecision[] = [];
    if (!cfg.enabled) {
      // Breaker off: report healthy for everyone, take no action.
      for (const { agentId } of inputs) {
        const s = this.get(agentId);
        const changed = s.level !== 'healthy';
        s.level = 'healthy'; s.reason = '';
        decisions.push({ state: { agentId, level: 'healthy', reason: '', ts: nowMs }, action: 'none', changed });
      }
      return decisions;
    }

    // Cost cap is floor-wide: sum cumulative usd, blame the single biggest spender
    // so one runaway doesn't trip the whole floor.
    let topSpender: string | null = null;
    if (typeof cfg.costCapUsd === 'number' && cfg.costCapUsd > 0) {
      let total = 0; let max = -1;
      for (const i of inputs) {
        const usd = i.sample?.usd ?? 0;
        total += usd;
        if (usd > max) { max = usd; topSpender = i.agentId; }
      }
      if (total <= cfg.costCapUsd) topSpender = null; // under cap — nobody blamed
    }

    // Token cap (the user-facing budget): same floor-wide logic on total tokens.
    let topTokenSpender: string | null = null;
    if (typeof cfg.costCapTokens === 'number' && cfg.costCapTokens > 0) {
      let total = 0; let max = -1;
      for (const i of inputs) {
        const tok = tokensOf(i.sample);
        total += tok;
        if (tok > max) { max = tok; topTokenSpender = i.agentId; }
      }
      if (total <= cfg.costCapTokens) topTokenSpender = null; // under cap
    }

    for (const input of inputs) {
      const s = this.get(input.agentId);
      if (s.lastBeatAt > 0 && nowMs - s.lastBeatAt > BEAT_GAP_MS) s.noProgressBeats = 0;
      s.lastBeatAt = nowMs;
      const trip = this.evaluate(
        input, s, cfg, nowMs,
        input.agentId === topSpender, cfg.costCapUsd,
        input.agentId === topTokenSpender, cfg.costCapTokens
      );
      // remember the cumulative baseline for next beat's velocity diff
      if (input.sample) s.lastSample = input.sample;

      const ceiling: BreakerLevel = cfg.hardStop ? 'stopped' : 'constrained';
      let target = s.level;
      if (trip.tripping) {
        target = LEVELS[Math.min(rank(s.level) + 1, rank(ceiling))];
      } else {
        target = LEVELS[Math.max(rank(s.level) - 1, 0)]; // recover one level
      }
      const changed = target !== s.level;
      const escalated = rank(target) > rank(s.level);
      s.level = target;
      s.reason = trip.tripping ? trip.reason : (changed ? 'recovering: signals cleared' : s.reason);

      decisions.push({
        state: { agentId: input.agentId, level: target, reason: s.reason, ts: nowMs },
        action: escalated ? actionFor(target) : 'none',
        changed
      });
    }
    return decisions;
  }

  /** Pure trip evaluation for one agent given its signals + remembered baseline. */
  private evaluate(
    input: BreakerInput,
    s: AgentBreakerState,
    cfg: ReturnType<CircuitBreaker['cfg']>,
    nowMs: number,
    isTopSpender: boolean,
    costCapUsd: number | undefined,
    isTopTokenSpender: boolean,
    costCapTokens: number | undefined
  ): { tripping: boolean; reason: string } {
    // (b) repeated identical tool calls
    if (s.repeatCount >= cfg.repeatedToolLimit) {
      return { tripping: true, reason: `looping: ${s.repeatCount}× identical tool call (${s.repeatKey?.split(':')[0] ?? '?'})` };
    }
    // (b) api_error storm
    if (s.errorCount >= cfg.errorStormLimit) {
      return { tripping: true, reason: `error storm: ${s.errorCount} consecutive api errors` };
    }
    // (a) per-agent token limit — this agent's own WORK tokens over its configured
    // cap. Measured without cacheRead (#189): tested against the all-kinds total,
    // a cap is a timer on session length — context re-read on every request
    // dominates it — and an agent stopped four minutes in for re-reads it does not
    // control learns to distrust the breaker. The reason names both figures so an
    // operator can see what tripped and what the agent cost.
    const perAgentCap = cfg.agentTokenCaps?.[input.agentId];
    if (typeof perAgentCap === 'number' && perAgentCap > 0) {
      const work = workTokensOf(input.sample);
      if (work > perAgentCap) {
        return { tripping: true, reason: `token limit: ${work.toLocaleString()} work tokens over the agent cap of ${perAgentCap.toLocaleString()} (${tokensOf(input.sample).toLocaleString()} total incl. cache reads)` };
      }
    }
    // (a) cost cap — floor total over cap, this agent is the biggest spender
    if (isTopSpender && typeof costCapUsd === 'number') {
      return { tripping: true, reason: `cost cap: floor total over $${costCapUsd} (top spender $${(input.sample?.usd ?? 0).toFixed(2)})` };
    }
    // (a) token cap — floor total tokens over cap, this agent is the biggest spender
    if (isTopTokenSpender && typeof costCapTokens === 'number') {
      return { tripping: true, reason: `token cap: floor total over ${costCapTokens.toLocaleString()} tokens (top spender ${tokensOf(input.sample).toLocaleString()})` };
    }
    // (a) token-velocity spike — diff cumulative output across consecutive beats.
    // Skipped entirely while a compaction is in flight (+ trailing grace): a
    // /compact burns output tokens with no coordination writes, which is the
    // false-positive shape of issue #109 — the auto-compact mission tripping
    // the breaker on idle agents.
    if (input.sample && s.lastSample && nowMs >= s.compactingUntil) {
      const dOut = input.sample.output - s.lastSample.output;
      const dMin = (input.sample.ts - s.lastSample.ts) / 60_000;
      if (dOut > 0 && dMin > 0) {
        const velocity = dOut / dMin;
        // Signs the agent is working, each over the same window. A recent
        // DISTINCT tool call counts — background workflows and interactive
        // sessions do real work that never touches the hive files (a
        // single-call loop never refreshes that clock, and the loop arm above
        // still backstops). A recently changed working directory counts: the
        // paths behind `progressing` are the inbox, the outbox and memory.md,
        // none of them where work lands, so an agent that edits, builds and
        // commits would otherwise read as wedged. A recent HUMAN PROMPT counts
        // (#376, #425): a live conversation is prose in, prose out, and steering
        // into it delivers a breaker message while the operator is typing. A
        // runaway is one prompt then output with none of these, so each clock
        // goes stale exactly when it should.
        const toolActive = nowMs - s.lastDistinctToolAt < PROGRESS_TOOL_WINDOW_MS;
        const workActive = typeof input.lastWorkAt === 'number' && input.lastWorkAt > 0
          && nowMs - input.lastWorkAt < PROGRESS_TOOL_WINDOW_MS;
        const humanActive = nowMs - s.lastUserPromptAt < PROGRESS_TOOL_WINDOW_MS;
        const working = input.progressing || toolActive || workActive || humanActive;
        // Speed alone is no loop (#770). One conversation cannot write anywhere
        // near the limit; only work running side by side gets there, such as a
        // member reading several web pages at once (Claude reads each fetched
        // page with Haiku) or running helper agents. Research tripped it twice
        // that way, mid task, with tool calls minutes old. So the limit holds
        // back only a member burning output with no sign of work.
        if (velocity > cfg.tokenVelocityPerMin && !working) {
          return { tripping: true, reason: `token velocity ${Math.round(velocity)}/min > ${cfg.tokenVelocityPerMin}/min` };
        }
        // (c) no-progress: burning output tokens while not working, by the
        // same signs. Debounced: fires only after NO_PROGRESS_BEATS
        // consecutive beats, so a one-beat blip never steers.
        if (!working) {
          s.noProgressBeats += 1;
          if (s.noProgressBeats >= NO_PROGRESS_BEATS) {
            return { tripping: true, reason: 'no-progress: generating tokens without coordinating (stale log/files)' };
          }
        } else {
          s.noProgressBeats = 0;
        }
      } else {
        // An idle beat (no new output) ends the run too: the arm needs
        // CONSECUTIVE burning beats, so two lone bursts an hour apart never
        // add up to a steer.
        s.noProgressBeats = 0;
      }
    }
    return { tripping: false, reason: '' };
  }
}

// ── what the beat sends ──────────────────────────────────────────────────────

/** One hive message the beat sends for a breaker decision, from 'breaker'. */
export interface BreakerMessage {
  to: string;
  act: 'request' | 'inform';
  subject: string;
  body: string;
}

/** A trip reason in plain words, for Michael. The raw reasons are written for
 *  the dashboard ("looping: 8× identical tool call (Bash)"); Michael gets what
 *  happened. An unknown reason passes through unchanged. */
export function plainBreakerReason(reason: string): string {
  let m: RegExpMatchArray | null;
  if ((m = reason.match(/^looping: (\d+)× identical tool call \((.*)\)$/))) return `it ran the same ${m[2]} step ${m[1]} times in a row`;
  if ((m = reason.match(/^error storm: (\d+) /))) return `it hit ${m[1]} errors in a row talking to the model`;
  if (reason.startsWith('token limit:')) return 'it went over its own token allowance';
  if (reason.startsWith('cost cap:')) return 'the office went over its spending cap, and it spent the most';
  if (reason.startsWith('token cap:')) return 'the office went over its token budget, and it used the most';
  if (reason.startsWith('token velocity')) return 'it was using tokens unusually fast';
  if (reason.startsWith('no-progress:')) return 'it kept working without moving its task forward';
  return reason;
}

/**
 * What one breaker decision sends. A steer and a constrain each tell the member
 * itself, as before. A constrain also tells Michael: the member was asked to
 * send him a plan, but a member that is truly stuck may never do it, and the
 * next step (split the task, hand it to someone else, ask the owner) is his to
 * choose. A steer does not tell him: it comes first, often clears on the next
 * healthy beat, and already asks the member to report; a constrain means it
 * tripped again after that. Decisions only carry an action when the level goes
 * UP, so a member that stays held back sends nothing more. Michael is never told
 * about himself, and a stop is the beat's own (it ends the member and Michael
 * tells the owner).
 */
export function breakerMessages(d: BreakerDecision, name: string, godId: string): BreakerMessage[] {
  const id = d.state.agentId;
  const reason = d.state.reason;
  if (d.action === 'steer') {
    return [{ to: id, act: 'request', subject: 'Circuit breaker: steer',
      body: `The app noticed a problem with this task (${reason}). If you are repeating yourself or stuck, stop, and send Michael a short summary of what you tried and what you need.` }];
  }
  if (d.action !== 'constrain') return [];
  const out: BreakerMessage[] = [{ to: id, act: 'request', subject: 'Circuit breaker: constrain',
    body: `The app paused this task (${reason}). Before running more tools, send Michael a short plan of your next step and wait for his go ahead.` }];
  if (id !== godId) {
    out.push({ to: godId, act: 'inform', subject: `${name} is held back and needs your call`,
      body: `The app held ${name} (${id}) back because ${plainBreakerReason(reason)}. ${name} was asked to send you a plan and wait for your go ahead, but may be too stuck to do it. Choose the next step: split the task, hand it to another team member, or ask the owner.` });
  }
  return out;
}
