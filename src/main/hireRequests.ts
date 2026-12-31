// Michael asks before he hires (owner, 2026-12-31): his hire request waits here
// as a card on Needs you, with who and why, and nobody is added until the owner
// approves it there. The approved hire then runs through runOfficeControl.
import { randomBytes } from 'node:crypto';
import type { HireRequest, OfficeControlBy, OfficeControlRequest } from '../shared/officeControl';
import { hireClash, type OfficeControlMember } from './officeControl';

export interface HireRequestDeps {
  readConfig: () => { hireRequests?: HireRequest[] };
  writeConfig: (patch: { hireRequests: HireRequest[] }) => void;
  agents: () => Record<string, OfficeControlMember>;
  run: (req: OfficeControlRequest, by: OfficeControlBy) => Promise<string>;
  /** Mail to Michael from "control". */
  tell: (body: string) => void;
  /** The owner's notification that Michael asks. */
  toast: (role: string, reason: string) => void;
  updated: () => void;
  now?: () => number;
}

export function makeHireRequests(deps: HireRequestDeps): {
  ask: (req: OfficeControlRequest) => string;
  decide: (id: string, approve: boolean) => Promise<{ ok: boolean; error?: string }>;
} {
  const waiting = (): HireRequest[] => deps.readConfig().hireRequests ?? [];
  const save = (list: HireRequest[]): void => { deps.writeConfig({ hireRequests: list }); deps.updated(); };
  const same = (r: HireRequest, q: OfficeControlRequest): boolean =>
    r.role.toLowerCase() === (q.role ?? '').toLowerCase() && r.member.toLowerCase() === q.member.toLowerCase();
  const running = new Set<string>();

  return {
    ask(req) {
      const who = `Control hire${req.member ? ` ${req.member}` : ''}`;
      if (!req.reason) return `${who}: refused. Give a "reason": one or two short sentences the owner reads before deciding.`;
      const clash = hireClash(deps.agents(), req.member);
      if (clash) return `${who}: refused. ${clash}`;
      const list = waiting();
      if (list.some((r) => same(r, req))) return `${who}: waiting. The owner already has this request; you get mail when they decide.`;
      const at = (deps.now ?? Date.now)();
      const { member, reason, role = '', job = '', card } = req;
      save([...list, { id: `hr_${at.toString(36)}_${randomBytes(3).toString('hex')}`, member, role, job, card, reason, createdAt: at }]);
      deps.toast(role, reason);
      return `${who}: waiting. The owner was asked and nobody is hired yet; you get mail when they decide. Carry on with what you can do meanwhile.`;
    },
    async decide(id, approve) {
      const r = waiting().find((x) => x.id === id);
      if (!r || running.has(id)) return { ok: false, error: 'not waiting' };
      const done = (): void => save(waiting().filter((x) => x.id !== id));
      if (!approve) {
        done();
        deps.tell(`The owner declined hiring ${r.member || 'someone'} as ${r.role}. Do not ask for this hire again unless the owner brings it up; do the work with the team you have, or tell the owner what cannot be done without it.`);
        return { ok: true };
      }
      running.add(id);
      try {
        const answer = await deps.run({ action: 'hire', member: r.member, reason: r.reason, role: r.role, job: r.job, card: r.card }, 'michael');
        // Nobody was added (the window was busy, a folder could not be made): the card stays, so the owner can try again.
        const why = /: failed\. Nobody was hired: (.*?)\. Look at the team/.exec(answer);
        if (why) return { ok: false, error: why[1] };
        done();
        deps.tell(`The owner approved. ${answer}`);
        return { ok: true };
      } finally { running.delete(id); }
    }
  };
}
