/**
 * Feeds the app's own office picture (StudioStage) from the phone snapshot, the way
 * tools/studio-lab does for its fictional team: the store holds the agents, and a
 * stand-in for the desktop bridge (window.cth) answers the few calls the picture makes.
 */
import { TOOLS } from '@shared/tools';
import type { PhoneLive, PhoneSnapshot } from '@shared/phoneApi';
import { useStore } from '@/store/store';
import { useSyncExternalStore } from 'react';

const w = window as unknown as Record<string, any>;
let tasks: unknown[] = [];

w.cth = new Proxy({
  hiveTasks: async () => ({ tasks }),
  hiveLog: async () => [],
  listScheduleRequests: async () => [],
  listHireRequests: async () => [],
  listMissions: async () => [],
  listMailProposals: async () => [],
  packsList: async () => ({ packs: [], core: null }),
  integrationsList: async () => [],
  engineSetupStatus: async () => ({ applies: true, installed: true, signedIn: true, needed: false })
}, {
  get: (t: Record<string, unknown>, k: string) => (k in t ? t[k]
    : /^on[A-Z]/.test(k) ? (() => () => {})
    : k.endsWith('Sync') ? (() => null)
    : (async () => null))
});

const STATUS: Record<PhoneLive, string> = { working: 'working', idle: 'idle', waiting: 'waiting', blocked: 'blocked', paused: 'ghost', offline: 'ghost' };

const base = { mailboxes: [], agentCapabilities: {}, connectorsOn: {}, connectorsSeen: [] };
/** The StudioStage config: a new object whenever the PC's floor arrangement changes, so the stage redraws. Read it with useOfficeConfig(). */
export let officeConfig = { ...base, floorSpots: {} } as never;
const listeners = new Set<() => void>();
export const useOfficeConfig = () => useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => officeConfig);
let spotsKey = '{}';

export function feedOffice(s: PhoneSnapshot) {
  const key = JSON.stringify(s.floorSpots ?? {});
  if (key !== spotsKey) { spotsKey = key; officeConfig = { ...base, floorSpots: s.floorSpots ?? {} } as never; listeners.forEach((f) => f()); }
  tasks = s.tasks.map((t) => ({
    id: t.id, title: t.title, status: t.status === 'checking' ? 'doing' : t.status, assignee: t.assignee, createdAt: new Date().toISOString(),
    humanQA: s.questions.filter((q) => q.taskId === t.id).map((q) => ({ q: q.q, askedAt: q.askedAt ?? new Date().toISOString(), raisedBy: 'god' }))
  }));
  useStore.setState({
    agents: s.members.map((m) => ({
      id: m.id, name: m.name, character: m.look, status: STATUS[m.live], action: m.doing, description: m.role,
      accent: 'sky', project: '', cwd: '', progress: 3, isGod: !!m.boss
    })) as never,
    floorView: 'office',
    tools: [...TOOLS],
    godStatus: s.michaelRunning ? 'ready' : 'booting'
  } as never);
}
