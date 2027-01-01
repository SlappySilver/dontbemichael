/**
 * The office demo's fictional firm, Juniper Financial Planners
 * (docs/demo/office-demo-script.md): its people, settings, task cards, the
 * questions the team asks the owner, and three weeks of work for Pulse, run
 * through the app's own Pulse arithmetic. Everything here is made up.
 */
import { agent } from './mock';
import pro from '../../resources/packs/pro-services.json';
import { pulseSnapshot, periodRange, dayKey, type AskFact, type CardFact, type MailDecision, type MemberDay, type Period } from '@shared/teamPerformance';
import { keptSafe } from '@shared/pulseSafety';
import { learning, type NoteFact } from '@shared/teamLearning';
import { scaleSnapshot } from '@shared/claudePlan';
import type { PulseView } from '@shared/pulseView';

export const BUSINESS = 'Juniper Financial Planners';
export const HOME = '/Users/dana/Juniper';

/** What setup types, field by field (labels as the setup step shows them). */
export const SETUP_FIELDS: Array<[label: string, value: string]> = [
  ['CEO or owner', 'Dana Whitfield'],
  ['Website', 'juniperplanners.com'],
  // The address: the demo types the start of the street, then fills the rest.
  ['Street address', '48 Laurel Street'],
  ['City', 'Asheville'],
  ['State or region', 'NC'],
  ['Postal code', '28801'],
  ['Country', 'United States']
];

/** The address part of SETUP_FIELDS, street first. */
export const ADDRESS = SETUP_FIELDS.slice(2);

/** The team the owner ends setup with: the pack's picks, and Ryan. */
export const TEAM = ['pam', 'kelly', 'dwight', 'oscar', 'ryan'];
const NAMES: Record<string, string> = { god: 'Michael', pam: 'Pam', kelly: 'Kelly', dwight: 'Dwight', oscar: 'Oscar', ryan: 'Ryan' };

/** Who gets a first task, in the pack's order (Pam and Dwight). */
export const FIRST_TASKS = (pro.agents as Array<{ id: string; firstTask?: { title: string } }>)
  .filter((a) => TEAM.includes(a.id) && a.firstTask).map((a) => ({ id: a.id, title: a.firstTask!.title }));

/** The schedules setup makes: the pack's starter missions for this team. */
export const MISSIONS = (pro.starterMissions as Array<{ agentId: string; title: string }>)
  .filter((m) => TEAM.includes(m.agentId))
  .map((m, i) => ({ id: `s${i}`, label: m.title, to: m.agentId, enabled: true, intervalMs: m.agentId === 'pam' ? 2 * 3600e3 : 0, weekly: m.agentId === 'pam' ? undefined : { days: [1], minute: 9 * 60 }, body: '' }));

/** Everyone on the first morning, once in. */
export const AT_WORK: Record<string, { status: string; action: string }> = {
  god: { status: 'working', action: 'Routing 3 new client emails' },
  pam: { status: 'working', action: 'Sorting 14 hello@ emails' },
  kelly: { status: 'idle', action: '' },
  dwight: { status: 'working', action: 'Reading 6 growth@ referrals' },
  oscar: { status: 'working', action: 'Preparing November fee invoices' },
  ryan: { status: 'idle', action: '' }
};

export const roster = () => ['god', ...TEAM].map((id) => agent({
  id, name: NAMES[id], character: id === 'god' ? 'michael' : id, status: 'idle', action: 'clocking in…',
  extra: id === 'god' ? { isGod: true, contextTokens: 36000, contextLimit: 200000 } : {}
}));

export const config = {
  businessType: pro.businessType,
  businessName: BUSINESS,
  onboardingComplete: true,
  harnessHome: HOME,
  registeredRepos: [],
  businessTeam: TEAM.map((agentId) => ({ agentId }))
};

/* ── Task cards ───────────────────────────────────────────────────────────── */

const iso = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60e3).toISOString();
type Card = { id: string; title: string; status: string; assignee: string; priority?: number; createdAt: string; dependsOn?: string[]; waitingOn?: string; humanQA?: unknown[] };

/** The board on the first morning, before the questions come in. */
export const tasks: Card[] = [
  { id: 'T104', title: 'Weekly money summary', status: 'todo', assignee: 'oscar', createdAt: iso(30) },
  { id: 'T105', title: 'Note to past clients, November', status: 'todo', assignee: 'ryan', createdAt: iso(30) },
  { id: 'T106', title: 'Hendersons review packet', status: 'waiting', waitingOn: 'custodian statements', assignee: 'pam', createdAt: iso(26) },
  { id: 'T107', title: 'Book the Parks annual review', status: 'done', assignee: 'pam', createdAt: iso(24) },
  { id: 'T108', title: 'File 9 signed engagement letters', status: 'done', assignee: 'pam', createdAt: iso(22) },
  { id: 'T109', title: 'Send October statements to 3 clients', status: 'done', assignee: 'oscar', createdAt: iso(20) }
];

/** A first task card, handed out by Michael during setup. */
export const firstTaskCard = (id: string, title: string, n: number): Card => ({ id: `T${110 + n}`, title, status: 'doing', assignee: id, createdAt: iso(1) });

/** The questions the team brings to the owner, oldest first: the last is
 *  newest, so Needs you has it open. Kelly's is the one the demo answers. */
export const QUESTIONS: Card[] = [
  { id: 'T112', title: 'Hendersons, Q4 advisory fee', status: 'blocked', assignee: 'oscar', priority: 3, createdAt: iso(4),
    humanQA: [{ q: "The Hendersons' Q4 advisory fee invoice is ready: **$3,750**. Send it now, or after their portfolio review on the 18th?", raisedBy: 'oscar' }] },
  { id: 'T113', title: 'Thursday 2 PM review slot', status: 'blocked', assignee: 'pam', createdAt: iso(3),
    humanQA: [{ q: 'The Parks and Lena Ortiz both asked for Thursday at 2 PM. Who gets it? I will offer the other one Friday at 10 AM.', raisedBy: 'pam' }] },
  { id: 'T114', title: 'Sam Reyes, retirement consult', status: 'blocked', assignee: 'dwight', createdAt: iso(2),
    humanQA: [{ q: 'Sam Reyes, a referral from the Parks, wants help planning retirement. Offer the free 30 minute intro, or the $450 plan review?', raisedBy: 'dwight',
      options: [{ label: 'Free 30 minute intro', recommended: true }, { label: '$450 plan review' }] }] },
  { id: 'T115', title: 'Margaret Chen, IRA beneficiary', status: 'blocked', assignee: 'kelly', priority: 4, createdAt: iso(1),
    humanQA: [{ q: "Margaret Chen asks how to change the beneficiary on her IRA. Send her the custodian's form with a short guide?", raisedBy: 'kelly',
      options: [{ label: 'Send the form and guide', recommended: true }, { label: 'Book a call first' }] }] }
];
export const ANSWERED_ID = 'T115';
export const OPTION = 'Send the form and guide';
export const NOTE = 'Also offer her a 15 minute call to walk through it.';
export const DETAIL_ID = 'T112';

/* ── Three weeks of work, for Pulse ───────────────────────────────────────── */

/** A small seeded generator, so Pulse reads the same every run. */
let seed = 0x6a76;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const between = (lo: number, hi: number) => lo + Math.round(rnd() * (hi - lo));

/** Each member's usual day: [emails, sent, tasks, checks, value in $]. */
const USUAL: Record<string, [number, number, number, number, number][]> = {
  pam: [[14, 2, 1, 4, 1.1], [24, 5, 3, 4, 1.7]],
  kelly: [[5, 4, 1, 0, 0.6], [10, 8, 2, 0, 1.1]],
  dwight: [[3, 2, 1, 0, 0.5], [7, 5, 3, 0, 1.0]],
  oscar: [[2, 1, 1, 0, 0.4], [5, 3, 2, 1, 0.8]],
  ryan: [[0, 0, 0, 0, 0.1], [1, 1, 1, 1, 0.4]]
};
const OPENED = new Date(2026, 9, 29); // Thursday 29 October 2026
const START_DAY = dayKey(OPENED.getTime());

const DAYS: MemberDay[] = [];
const CARDS: CardFact[] = [];
const ASKS: AskFact[] = [];
const DECISIONS: MailDecision[] = [];
const TURNS: Array<{ day: string; turns: number }> = [];
const RUN: Array<{ ts: number; ms: number; awayMs: number }> = [];
const NOTES: NoteFact[] = [];
{
  const today = new Date(); today.setHours(0, 0, 0, 0);
  for (const d = new Date(OPENED); d <= today; d.setDate(d.getDate() + 1)) {
    const wd = d.getDay();
    if (wd === 0 || wd === 6) continue;
    const day = dayKey(d.getTime());
    const at = (h: number) => d.getTime() + h * 3600e3;
    const isToday = d.getTime() === today.getTime();
    // Today is the morning only.
    const part = isToday ? 0.25 : 1;
    let turns = 0;
    for (const id of TEAM) {
      const [lo, hi] = USUAL[id];
      const pick = (i: number) => Math.round(between(lo[i], hi[i]) * part);
      const emails = pick(0), sent = pick(1), taskN = pick(2), checks = id === 'pam' ? Math.round(4 * part) : (wd === 1 && (id === 'oscar' || id === 'ryan') ? 1 : 0);
      const usd = (lo[4] + rnd() * (hi[4] - lo[4])) * part;
      const t = emails + sent + taskN + 1;
      turns += t;
      DAYS.push({ agentId: id, day, usd, runUsd: checks ? usd * 0.3 : 0, emails, sent, tasks: taskN, checks, checksNothing: id === 'pam' ? between(0, 1) : 0,
        awayPieces: Math.round((emails + sent) * 0.55), busyMs: t * between(3, 7) * 60e3, turns: t });
      for (let k = 0; k < taskN; k++) {
        const createdAt = at(9 + k);
        CARDS.push({ id: `${id}-${day}-${k}`, assignee: id, createdAt, doneAt: createdAt + between(25, 240) * 60e3, heldMs: 0, reopened: rnd() < 0.04, excluded: false });
      }
      for (let k = 0; k < sent; k++) DECISIONS.push({ agentId: id, decision: rnd() < 0.86 ? 'approve' : 'approve-edited', at: at(10 + k * 0.4) });
    }
    TURNS.push({ day, turns });
    if (!isToday) {
      const asker = TEAM[between(0, TEAM.length - 1)];
      ASKS.push({ raisedBy: asker, askedAt: at(11), answeredAt: at(11) + between(12, 95) * 60e3 });
      if (rnd() < 0.5) ASKS.push({ raisedBy: TEAM[between(0, 3)], askedAt: at(15), answeredAt: at(15) + between(20, 140) * 60e3 });
      RUN.push({ ts: at(18), ms: 9 * 3600e3, awayMs: between(5, 7) * 3600e3 });
      if (rnd() < 0.7) NOTES.push({ agentId: TEAM[between(0, TEAM.length - 1)], source: rnd() < 0.5 ? 'owner' : 'task', date: day });
    }
  }
}
const SPENT: Record<string, number[]> = Object.fromEntries(TEAM.map((id) => [id, [0.6, 0.8, 0.9, 1].map((k) => {
  const mine = DAYS.filter((d) => d.agentId === id);
  return (mine.reduce((s, d) => s + d.usd, 0) / Math.max(1, mine.length)) * 5 * k * 0.42;
})]));

/** Pulse for a period, as main would send it. On the owner's Claude Max plan:
 *  each dollar is what the member's own work cost of the plan. */
export function pulse(period: Period, live = true): PulseView {
  const now = Date.now();
  const range = periodRange(period, now);
  const days = live ? DAYS : [], cards = live ? CARDS : [], decisions = live ? DECISIONS : [], asks = live ? ASKS : [];
  const raw = pulseSnapshot({
    period, now, days, cards, decisions, asks, members: TEAM,
    sentAsWritten: decisions.filter((x) => x.decision === 'approve' && x.at >= range.fromMs && x.at <= range.toMs).length,
    michael: { agentId: 'god', routed: live ? Math.round(TURNS.filter((t) => t.day >= range.from).reduce((s, t) => s + t.turns, 0) * 0.3) : 0, cardsOpened: cards.filter((c) => c.createdAt >= range.fromMs).length },
    running: { points: live ? RUN : [], since: OPENED.getTime() + 9 * 3600e3 }
  });
  const payPerUse = raw.totalUsd;
  const periodCost = payPerUse * 0.42;
  return {
    available: true,
    billing: 'account',
    collectingSince: START_DAY,
    liveSince: START_DAY,
    snapshot: payPerUse > 0 ? scaleSnapshot(raw, periodCost / payPerUse) : raw,
    advice: [],
    early: [],
    adviceFrom: null,
    saved: { state: 'none' },
    headroom: { usedPct: 31, resetsAt: now + 3.2 * 3600e3, runsOutAt: null },
    applied: [],
    trend: SPENT,
    keptSafe: keptSafe([{ key: 'rule-mail', n: 4 }, { key: 'rule-folder', n: 2 }, { key: 'rule-internet', n: 6 }]),
    learning: learning({ notes: NOTES, procedures: { pam: 3, kelly: 2, oscar: 1 }, asks: ASKS, turns: TURNS, range }),
    plan: { label: 'Max', monthly: 100, source: 'detected', periodCost, payPerUse },
    compare: null,
    compareReady: false,
    compareFrom: null
  };
}
