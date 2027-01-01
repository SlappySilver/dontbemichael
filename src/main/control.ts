/**
 * ControlRegistry — operator control over running agents (#7C.1–7C.3).
 *
 * Holds per-agent control state that the HookServer reads when deciding what to
 * return from a hook. This is how the floor exerts control WITHOUT typing into
 * the PTY: the decision rides Claude Code's own hook-return protocol.
 *
 *   - pause (#7C.1) → PreToolUse returns permissionDecision:'deny'
 *     (race-free, immediate — no renderer round-trip, so it can't hit the shim
 *     timeout). Slow human APPROVAL deliberately rides Claude's native prompt
 *     instead, per the spec's latency mitigation.
 *   - steer (#7C.2) → the next UserPromptSubmit/PostToolUse returns
 *     additionalContext, injecting guidance into the agent's context once.
 *   - halt (#7C.3) → the next hook boundary returns { continue:false } so the
 *     agent stops CLEANLY (vs killing the PTY). Overrides the inbox-drain.
 *
 * Runs in the Electron main process; no electron import (unit-testable).
 */

/** Max steer notes queued per agent before the OLDEST is dropped. Each note
 *  rides the next hook's additionalContext; a stalled/halted agent never drains
 *  the queue, so without a cap a burst of steers (closing-time loop, a stuck
 *  caller) would grow memory forever. The latest instruction wins: when full we
 *  drop from the front (FIFO) so a busy agent still hears the most recent note. */
const MAX_PENDING_STEERS = 20;

export interface AgentControlSnapshot {
  paused: boolean;
  halted: boolean;
  pendingSteers: number;
}

interface AgentControl {
  paused: boolean;
  halted: boolean;
  steerQueue: string[];
}

export class ControlRegistry {
  private readonly map = new Map<string, AgentControl>();
  /** A steer some agents take another way: true means it was handled there
   *  (Research's go through its trust layer, ship review D6.3). */
  private divert: ((id: string, text: string) => boolean) | null = null;
  setSteerDivert(fn: ((id: string, text: string) => boolean) | null): void { this.divert = fn; }

  private ensure(id: string): AgentControl {
    let c = this.map.get(id);
    if (!c) {
      c = {
        paused: false,
        halted: false,
        steerQueue: []
      };
      this.map.set(id, c);
    }
    return c;
  }

  // ─── Operator actions (wired to IPC) ───────────────────────────────────────

  pause(id: string, on: boolean): void { this.ensure(id).paused = on; }
  steer(id: string, text: string): void {
    const t = text.trim();
    if (!t) return;
    if (this.divert?.(id, t.slice(0, 10000))) return;
    const q = this.ensure(id).steerQueue;
    if (q.length >= MAX_PENDING_STEERS) {
      // Drop the oldest so the newest instruction still reaches the next hook
      // boundary. Log a breadcrumb so a note silently falling off the front is
      // diagnosable — a full queue means the agent has been unreachable for a long time.
      console.warn(`[control] ${id}: steer queue full (${MAX_PENDING_STEERS}) — dropping oldest note`);
      q.shift(); // keep the newest note, drop the oldest
    }
    q.push(t.slice(0, 10000)); // hook additionalContext cap
  }
  /** Drop the queued copies of one note, leaving the agent's other notes. */
  removeSteer(id: string, text: string): void {
    const q = this.map.get(id)?.steerQueue;
    if (!q) return;
    const t = text.trim().slice(0, 10000);
    for (let i = q.length - 1; i >= 0; i--) if (q[i] === t) q.splice(i, 1);
  }
  /** Request a graceful stop at the next hook boundary. */
  halt(id: string): void { this.ensure(id).halted = true; }
  /** Drop all queued-but-undelivered steer notes (e.g. closing time cancelled
   *  before a busy agent's next hook boundary consumed the instruction). */
  clearSteers(id: string): void { const c = this.map.get(id); if (c) c.steerQueue.length = 0; }
  /** Clear pause + halt (lets a paused/halted agent run again). */
  resume(id: string): void { const c = this.ensure(id); c.paused = false; c.halted = false; }

  // ─── Reads (used by HookServer) ────────────────────────────────────────────

  shouldHalt(id: string): boolean { return this.map.get(id)?.halted ?? false; }

  /** Whether a tool call should be denied (a paused agent). */
  toolDecision(id: string): { deny: boolean; reason?: string } {
    if (this.map.get(id)?.paused) return { deny: true, reason: 'Paused by operator. Resume from the floor to continue.' };
    return { deny: false };
  }

  /** Dequeue one pending steer note for delivery, or undefined. */
  takeSteer(id: string): string | undefined { return this.map.get(id)?.steerQueue.shift(); }

  snapshot(id: string): AgentControlSnapshot {
    const c = this.map.get(id);
    return {
      paused: c?.paused ?? false,
      halted: c?.halted ?? false,
      pendingSteers: c?.steerQueue.length ?? 0
    };
  }
}
