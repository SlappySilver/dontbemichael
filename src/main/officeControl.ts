// runOfficeControl: the one path for Michael's outbox requests, the owner's
// buttons and, later, the phone. Start, stop, pause, resume or hire a team member.
// Main-process logic with its doors passed in, so a test can use fakes.
import { randomBytes } from 'node:crypto';
import { officeControlReply, type OfficeControlBy, type OfficeControlRequest, type OfficeControlResult } from '../shared/officeControl';

export interface OfficeControlMember { name?: string; role?: string; isGod?: boolean; closedByOwner?: boolean; onHold?: boolean }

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
  /** Asks the office screen to add him as the Add agent dialog would and start him. `id` comes back once he exists, started or not. */
  hire(spec: { member: string; role: string; job: string; card?: string }): Promise<{ ok: boolean; id?: string; name?: string; error?: string }>;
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

/** Why nobody can be hired under this name: it is someone on the team. */
export function hireClash(team: Record<string, OfficeControlMember>, member: string): string | null {
  const name = member.trim().toLowerCase();
  const same = name && Object.keys(team).find((k) => k.toLowerCase() === name || (team[k].name ?? '').trim().toLowerCase() === name);
  if (!same) return null;
  return `"${member}" is already on the team (id "${same}"); use start ${same} instead.${team[same].closedByOwner ? ' The owner closed that member, so only the owner can bring them back; hire under another name.' : ''}`;
}

/** The window a start is asked of: the part of Electron's WebContents used here. */
export interface StartScreen {
  send(channel: string, payload: unknown): void;
  once(event: 'destroyed' | 'did-start-loading', cb: () => void): unknown;
  removeListener(event: 'destroyed' | 'did-start-loading', cb: () => void): unknown;
}

/** Asks the office screen to start a member and waits for its answer, its closing, or the time limit. */
export function makeScreenStart(screen: () => StartScreen | null, waitMs = 60_000): { start: OfficeControlDeps['start']; hire: OfficeControlDeps['hire']; answered: (raw: unknown) => void } {
  type Answer = { ok: boolean; id?: string; name?: string; error?: string };
  const waiting = new Map<string, (r: Answer) => void>();
  const ask = (channel: 'office:start' | 'office:hire', payload: Record<string, unknown>, windowTime = waitMs): Promise<Answer> => new Promise((resolve) => {
      const wc = screen();
      if (!wc) { resolve({ ok: false, error: 'the office window is not open' }); return; }
      const requestId = randomBytes(8).toString('hex');
      const gone = (): void => finish({ ok: false, error: 'the office window closed or reloaded; ask again' });
      const finish = (r: Answer): void => {
        clearTimeout(timer);
        waiting.delete(requestId);
        wc.removeListener('destroyed', gone);
        wc.removeListener('did-start-loading', gone);
        resolve(r);
      };
      const timer = setTimeout(() => finish({ ok: false, error: 'the office window did not answer in time; ask again' }), windowTime);
      waiting.set(requestId, finish);
      wc.once('destroyed', gone);
      wc.once('did-start-loading', gone);
      try { wc.send(channel, { requestId, ...payload }); } catch { gone(); }
  });
  return {
    start: (id) => ask('office:start', { id }),
    // A hire also makes the folder and then starts him, so it may take longer than a start.
    hire: (spec) => ask('office:hire', { spec }, waitMs * 2),
    answered: (raw) => {
      const o = raw as { requestId?: unknown; ok?: unknown; error?: unknown; id?: unknown; name?: unknown } | null;
      if (!o || typeof o.requestId !== 'string') return;
      const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
      waiting.get(o.requestId)?.({ ok: o.ok === true, id: str(o.id), name: str(o.name), error: str(o.error) });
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
        // The window reloaded or answered too late, but he did come up.
        if (!r.ok && deps.running(id)) r = { ok: true };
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
      case 'hire': return refused('A hire names no existing member.');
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
  // Hires go one at a time; the same request again (a repeat of the file) is answered, not hired twice.
  const hired = new Map<string, string>();
  const hireNow = async (req: OfficeControlRequest): Promise<OfficeControlResult> => {
    const role = req.role ?? '';
    const name = req.member.trim().toLowerCase();
    const team = deps.agents();
    const clash = hireClash(team, req.member);
    if (clash) return refused(clash);
    const key = JSON.stringify([name, role.toLowerCase(), req.job ?? '', req.card ?? '']);
    const before = hired.get(key);
    if (before && team[before] && !team[before].closedByOwner) return refused(`This hire was already made: ${team[before]?.name ?? before} (id "${before}"). If they are stopped, use start ${before}.`);
    const known = new Set(Object.keys(team));
    let r: { ok: boolean; id?: string; name?: string; error?: string };
    try { r = await deps.hire({ member: req.member, role, job: req.job ?? '', card: req.card }); } catch (e) { r = { ok: false, error: e instanceof Error ? e.message : String(e) }; }
    if (!r.id) {
      // No answer (a reload, a slow start), but he may be on the team by now: never say nobody was hired, or the next try makes a second one.
      const now = deps.agents();
      const made = Object.keys(now).find((k) => !known.has(k) && (name ? (now[k].name ?? '').trim().toLowerCase() === name : (now[k].role ?? '').startsWith(role)));
      if (made) r = { ...r, id: made, name: now[made].name };
    }
    if (r.id && !r.ok && deps.running(r.id)) r = { ...r, ok: true };
    if (r.id) { hired.set(key, r.id); req.member = r.name ?? r.id; } // the log names who was hired
    const who = r.name ?? r.id ?? req.member;
    if (r.ok && r.id) {
      deps.pause(r.id, false);
      return done(`Hired and started ${who}, ${role}. The id is "${r.id}": use it as "assignee" and in "to".`);
    }
    if (r.id) return { ok: false, status: 'failed', message: `Hired ${who} (id "${r.id}"), but they did not start: ${r.error ?? 'no answer'}. They are on the team, stopped; send start ${r.id} to try again.` };
    return { ok: false, status: 'failed', message: `Nobody was hired: ${r.error ?? 'no answer'}. Look at the team before asking again.` };
  };
  return async (req, by) => {
    let r: OfficeControlResult;
    const logged = { ...req }; // a hire without a name gets one here, for the log
    try {
      if (req.action === 'hire') r = await inTurn('\0hire', () => hireNow(logged));
      else {
      const found = findMember(deps.agents(), req.member);
      r = 'why' in found ? refused(found.why) : await inTurn(found.id, () => run(found.id, req, by));
      }
    } catch (e) { r = { ok: false, status: 'failed', message: e instanceof Error ? e.message : String(e) }; }
    // The owner's activity log: who asked, what, why, and how it ended.
    try { deps.log({ kind: 'office-control', by, action: req.action, member: logged.member, ...(req.role ? { role: req.role } : {}), reason: req.reason, status: r.status, message: r.message }); } catch { /* the log is best-effort */ }
    return officeControlReply(req, r);
  };
}
