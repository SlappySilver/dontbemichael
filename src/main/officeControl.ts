// runOfficeControl: the one path for Michael's outbox requests, the owner's
// buttons and, later, the phone. Start, stop, pause, resume a team member.
// Main-process logic with its doors passed in, so a test can use fakes.
import { randomBytes } from 'node:crypto';
import { officeControlReply, type OfficeControlBy, type OfficeControlRequest, type OfficeControlResult } from '../shared/officeControl';

export interface OfficeControlMember { name?: string; isGod?: boolean; closedByOwner?: boolean; onHold?: boolean }

export interface OfficeControlDeps {
  /** Every member on the roster, by id. */
  agents(): Record<string, OfficeControlMember>;
  godId(): string;
  running(id: string): boolean;
  /** Printing right now, so a stop would cut a turn in half. */
  midTurn(id: string): boolean;
  openCards(id: string): number;
  /** Clean stop: the process ends, the worktree and the member stay. Never marks him closed by the owner. */
  stop(id: string): void;
  /** Asks the office screen to start him the way Restore team does; answers or times out. */
  start(id: string): Promise<{ ok: boolean; error?: string }>;
  pause(id: string, on: boolean): void;
  /** Mail to the member; waits in his inbox when he is stopped. */
  tell(id: string, subject: string, body: string): void;
  log(entry: Record<string, unknown>): void;
  /** How long a stop lets a turn in progress finish. */
  graceMs?: number;
}

/** The member an id or a name means, or why none does, in words Michael can act on. */
export function findMember(agents: Record<string, OfficeControlMember>, raw: string): { id: string } | { why: string } {
  if (Object.hasOwn(agents, raw)) return { id: raw };
  const key = raw.trim().toLowerCase();
  const ids = Object.keys(agents);
  const byId = ids.filter((k) => k.toLowerCase() === key);
  const hits = byId.length ? byId : ids.filter((k) => (agents[k].name ?? '').trim().toLowerCase() === key);
  if (hits.length === 1) return { id: hits[0] };
  const list = (some: string[]): string => some.map((k) => `${agents[k].name ?? k} (id "${k}")`).join(', ');
  if (hits.length) return { why: `"${raw}" fits more than one team member; use the id: ${list(hits)}.` };
  return { why: `There is no team member "${raw}". The team: ${list(ids.filter((k) => !agents[k].isGod)) || 'nobody yet'}.` };
}

/** The window a start is asked of: the part of Electron's WebContents used here. */
export interface StartScreen {
  send(channel: string, payload: unknown): void;
  once(event: 'destroyed' | 'did-start-loading', cb: () => void): unknown;
  removeListener(event: 'destroyed' | 'did-start-loading', cb: () => void): unknown;
}

/** Asks the office screen to start a member and waits for its answer, its closing, or the time limit. */
export function makeScreenStart(screen: () => StartScreen | null, waitMs = 60_000): { start: OfficeControlDeps['start']; answered: (raw: unknown) => void } {
  const waiting = new Map<string, (r: { ok: boolean; error?: string }) => void>();
  return {
    start: (id) => new Promise((resolve) => {
      const wc = screen();
      if (!wc) { resolve({ ok: false, error: 'the office window is not open' }); return; }
      const requestId = randomBytes(8).toString('hex');
      const gone = (): void => finish({ ok: false, error: 'the office window closed or reloaded; ask again' });
      const finish = (r: { ok: boolean; error?: string }): void => {
        clearTimeout(timer);
        waiting.delete(requestId);
        wc.removeListener('destroyed', gone);
        wc.removeListener('did-start-loading', gone);
        resolve(r);
      };
      const timer = setTimeout(() => finish({ ok: false, error: 'the office window did not answer in time; ask again' }), waitMs);
      waiting.set(requestId, finish);
      wc.once('destroyed', gone);
      wc.once('did-start-loading', gone);
      try { wc.send('office:start', { requestId, id }); } catch { gone(); }
    }),
    answered: (raw) => {
      const o = raw as { requestId?: unknown; ok?: unknown; error?: unknown } | null;
      if (!o || typeof o.requestId !== 'string') return;
      waiting.get(o.requestId)?.({ ok: o.ok === true, error: typeof o.error === 'string' ? o.error : undefined });
    }
  };
}

const done = (message: string): OfficeControlResult => ({ ok: true, status: 'done', message });
const refused = (message: string): OfficeControlResult => ({ ok: false, status: 'refused', message });

export function makeOfficeControl(deps: OfficeControlDeps): (req: OfficeControlRequest, by: OfficeControlBy) => Promise<string> {
  const run = async (id: string, req: OfficeControlRequest, by: OfficeControlBy): Promise<OfficeControlResult> => {
    const m = deps.agents()[id];
    if (!m) return refused(`There is no team member "${req.member}".`);
    const who = m.name ?? id;
    const michael = by === 'michael';
    const running = deps.running(id);
    // Michael's own limits. The owner and the phone are not held to them.
    if (michael && id === deps.godId() && req.action !== 'resume') return refused('You cannot stop, start or pause yourself.');
    if (michael && req.action === 'start') {
      if (m.closedByOwner) return refused(`The owner closed ${who}; only the owner can bring ${who} back.`);
      if (m.onHold) return refused(`${who} is on hold with the owner; wait until the hold ends.`);
    }
    switch (req.action) {
      case 'start': {
        if (running) return done(`${who} is already running; no second copy was started.`);
        let r: { ok: boolean; error?: string };
        try { r = await deps.start(id); } catch (e) { r = { ok: false, error: e instanceof Error ? e.message : String(e) }; }
        // A pause from before the stop would leave him up but unable to do anything.
        if (r.ok) deps.pause(id, false);
        return r.ok ? done(`Started ${who}; mail that waited for ${who} arrives now.`) : { ok: false, status: 'failed', message: `${who} did not start: ${r.error ?? 'no answer'}.` };
      }
      case 'stop': {
        if (!running) return done(`${who} is already stopped.`);
        const mid = deps.midTurn(id);
        if (michael && (m.onHold || mid) && !req.reason) return refused(`${who} ${m.onHold ? 'is talking with the owner' : 'is in the middle of a turn'}; give a reason to stop ${who}.`);
        // The turn gets a short while to finish. One that is cut off all the same
        // leaves the reason in his inbox, read when he starts again.
        const end = Date.now() + (deps.graceMs ?? 20_000);
        while (deps.midTurn(id) && Date.now() < end) await new Promise((r) => setTimeout(r, 250));
        const cards = deps.openCards(id);
        if (deps.midTurn(id)) deps.tell(id, 'You were stopped', `You were stopped in the middle of a turn${req.reason ? `: ${req.reason}` : ''}. Your work and cards are still yours; pick up where you left off.`);
        deps.stop(id);
        return done(`Stopped ${who}; ${who} keeps memory, folder and ${cards} open card${cards === 1 ? '' : 's'}, and mail waits until ${who} starts.`);
      }
      case 'pause':
      case 'resume':
        if (req.action === 'pause' && !running) return refused(`${who} is stopped, so there is nothing to pause.`);
        deps.pause(id, req.action === 'pause');
        return done(`${who} is ${req.action === 'pause' ? 'paused' : 'resumed'}.`);
    }
  };
  // One request at a time per member, so two starts at once never make two copies.
  const queue = new Map<string, Promise<unknown>>();
  const inTurn = (id: string, job: () => Promise<OfficeControlResult>): Promise<OfficeControlResult> => {
    const mine = (queue.get(id) ?? Promise.resolve()).then(job, job);
    queue.set(id, mine);
    const clear = (): void => { if (queue.get(id) === mine) queue.delete(id); };
    mine.then(clear, clear);
    return mine;
  };
  return async (req, by) => {
    let r: OfficeControlResult;
    try {
      const found = findMember(deps.agents(), req.member);
      r = 'why' in found ? refused(found.why) : await inTurn(found.id, () => run(found.id, req, by));
    } catch (e) { r = { ok: false, status: 'failed', message: e instanceof Error ? e.message : String(e) }; }
    // The owner's activity log: who asked, what, why, and how it ended.
    try { deps.log({ kind: 'office-control', by, action: req.action, member: req.member, reason: req.reason, status: r.status, message: r.message }); } catch { /* the log is best-effort */ }
    return officeControlReply(req, r);
  };
}
