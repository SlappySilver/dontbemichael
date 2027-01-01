/**
 * What the Pulse view receives (docs/designs/team-performance.md): shared by
 * main (src/main/pulse.ts builds it), preload and the renderer.
 *
 * No electron or node imports.
 */
import type { ChangeSaving, PulseSnapshot } from './teamPerformance';
import type { Advice, EarlyWatch } from './teamAdvice';
import type { KeptSafe } from './pulseSafety';
import type { Learning } from './teamLearning';
import type { FoundationsPulse } from './foundations';
import type { ScheduleWhen } from './scheduleTimes';

export interface AppliedChange { id: number; adviceId: string; agentId: string; kind: string; before: unknown; after: unknown; at: number; undoneAt: number | null }

/** One applied change still in place and what it saved (D16). `appliedId`
 *  is what Undo takes. */
export interface SavedChange {
  appliedId: number;
  agentId: string;
  at: number;
  /** `to` is the timing after the change (absent from an older main). */
  change: { kind: 'schedule'; missionId: string; toMs: number; to?: ScheduleWhen } | { kind: 'model'; to: string | null; toLabel: string };
  result: ChangeSaving;
}

/** Compare (owner, 2026-10-16): the span before, measured by the same snapshot
 *  code as the period, up to the same day (D7, D9). */
export interface PulseCompare {
  snapshot: PulseSnapshot;
  keptSafe: KeptSafe;
}

export interface PulseView {
  available: boolean;
  billing: 'account' | 'apiKey';
  collectingSince: string | null;
  /** The first day Pulse recorded as things happened (a backfill reads the
   *  weeks before it); recommendations count from here. */
  liveSince: string | null;
  snapshot: PulseSnapshot;
  advice: Advice[];
  /** Before advice can show: what the advice rules see in the live days so far,
   *  at half their evidence, shown as facts with nothing to apply (owner,
   *  2026-10-19). Empty once advice can show. Missing from an older main. */
  early?: Advice[];
  /** Each rule's count of early patterns and the member closest to a cheaper
   *  model, so the Early look shows all it watches (owner, 2026-10-26).
   *  Only while early patterns show; missing from an older main. */
  earlyWatch?: EarlyWatch;
  /** Company foundations (office-foundations.md): the strip's jobs and each
   *  member's count, from harness.db. Missing from an older main. */
  foundations?: FoundationsPulse;
  /** When suggestions start (14 days after the first record), or null once they can show. */
  adviceFrom: string | null;
  /** Every change still in place, each measured on its own (owner,
   *  2026-11-09: one signed total hid which change to keep or undo). */
  saved: { state: 'none' } | { state: 'changes'; changes: SavedChange[] };
  headroom: { usedPct: number; resetsAt: number; runsOutAt: number | null } | null;
  applied: AppliedChange[];
  /** Each member's value per week for the last four weeks, oldest first. */
  trend: Record<string, number[]>;
  /** What the trust layer and the owner's settings stopped in the period. */
  keptSafe: KeptSafe;
  /** What the team learned and asked in the period (and the span before with
   *  Compare), plus what it holds in all. */
  learning: Learning;
  /** On a Claude plan with a known price and a learned rate: every dollar
   *  above is what the member's own work cost of the plan, at the plan's rate
   *  (owner, 2026-10-29: never the whole plan, which the owner also uses);
   *  `payPerUse` is what the same work would cost per use. Null on an API key
   *  (dollars are what was spent), a plan with no known price, or while the
   *  rate is still being learned. */
  plan: { label: string | null; monthly: number; source: 'owner' | 'detected'; periodCost: number; payPerUse: number } | null;
  /** On a priced plan whose rate the weekly meter has not shown yet: the
   *  dollars above are pay per use value. */
  planLearning?: true;
  /** The span before, when Compare is on and ready; else null. */
  compare: PulseCompare | null;
  /** Whether this period can compare: its span before starts on or after the
   *  first live recorded day (D8). */
  compareReady: boolean;
  /** The first day this period can compare, for the switch's (i); null with no live records. */
  compareFrom: string | null;
}

