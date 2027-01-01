/**
 * A stand in for the app's preload bridge (window.cth), with a small fictional
 * office (Harbor & Pine), so the studio renders without Electron. Any `on…`
 * subscription is recorded in window.__L so the lab can fire the same events
 * the app listens to; anything else resolves to null.
 */
// Sandboxed on the website (a unique origin) the browser refuses storage, and
// the app's saved choices (theme, Pulse's period) would fall back to their
// defaults. A page lifetime store keeps them, so the page plays as it does
// opened from disk.
try { localStorage.getItem('cth.theme'); } catch {
  const kept = new Map<string, string>();
  const memory: Storage = {
    get length() { return kept.size; },
    key: (i) => [...kept.keys()][i] ?? null,
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => { kept.set(k, String(v)); },
    removeItem: (k) => { kept.delete(k); },
    clear: () => kept.clear()
  };
  try { Object.defineProperty(window, 'localStorage', { value: memory, configurable: true }); } catch { /* left as it is */ }
}
try { localStorage.setItem('cth.theme', location.hash.includes('dark') ? 'dark' : 'light'); } catch { /* private window */ }

const now = new Date().toISOString();
const ago = (h: number) => new Date(Date.now() - h * 3600e3).toISOString();
const tasks = { tasks: [
  { id: 'T112', title: 'Refund for Northwind Cafe, Invoice #4471', status: 'blocked', assignee: 'kelly', priority: 4, createdAt: now, notes: 'Maria at Northwind Cafe was charged twice for September. Refund $240 or explain.', humanQA: [{ q: 'Refund it, or tell Kelly what to say?', askedAt: now, raisedBy: 'god' }] },
  { id: 'T118', title: 'Build sales pipeline and first forecast', status: 'blocked', assignee: 'dwight', createdAt: now, humanQA: [{ q: '**Two deals passed their 30 Sep close date and are still open in the CRM. Where does each stand?**\n\n1. `Lakeview Dental`, website refresh, `$10,000`, last contact 21 Sep.\n2. `Bayside Books`, training, `$8,000`, last contact 31 Aug.\n\nFor each: won, lost, or a new close date.', askedAt: ago(1), raisedBy: 'god' }] },
  { id: 'T119', title: 'Pipeline report', status: 'todo', assignee: 'dwight', dependsOn: ['T118'] },
  { id: 'T121', title: 'Close September support tickets', status: 'todo', assignee: 'kelly', dependsOn: ['T112'] },
  { id: 'T115', title: 'Reply to Maria', status: 'doing', assignee: 'kelly' },
  { id: 'T116', title: 'Returns', status: 'waiting', waitingOn: 'customer Maria', assignee: 'kelly' },
  { id: 'T114', title: 'Lakeview follow up', status: 'doing', assignee: 'dwight' },
  { id: 'T113', title: 'Match payments', status: 'doing', assignee: 'oscar' },
  { id: 'T120', title: 'Billing email sign in', status: 'blocked', assignee: 'oscar', humanQA: [{ q: 'Sign in again?', askedAt: ago(5), raisedBy: 'god' }] },
  ...([['Board packet for Lakeview', 'pam'], ['Quarterly referral note', 'ryan'], ['Rotate shared passwords', 'nick'], ['Update PTO policy draft', 'toby'], ['Order printer toner', 'pam']] as const)
    .map(([title, assignee], i) => ({ id: `T${130 + i}`, title, status: 'todo', assignee })),
  ...([['August close', 'oscar'], ['3 lead follow ups', 'dwight'], ['Standup notes', 'god'], ['Website uptime report', 'nick'], ['Timesheet reminder', 'toby'], ['Weekly LinkedIn post', 'ryan'],
    ['Sort ceo@ inbox', 'pam'], ['Reply to Bayside Books', 'kelly'], ['Vendor invoice batch', 'oscar'], ['Renew domain', 'nick'], ['New hire checklist', 'toby'], ['Lakeview proposal', 'dwight']] as const)
    .map(([title, assignee], i) => ({ id: `T${140 + i}`, title, status: 'done', assignee }))
] };
const pairs: [string, string, string, number][] = [['god', 'kelly', 'request', 9], ['god', 'dwight', 'request', 7], ['god', 'pam', 'request', 4], ['god', 'oscar', 'request', 3], ['dwight', 'oscar', 'query', 6], ['kelly', 'god', 'query', 2], ['god', 'nick', 'request', 2], ['god', 'ryan', 'request', 1], ['god', 'toby', 'request', 1], ['pam', 'oscar', 'inform', 2]];
/** What each pair talks about, so the graph's topics read like a real week. */
const topics: Record<string, string> = {
  'god>kelly': 'Invoice #4471', 'god>dwight': 'Lakeview Dental', 'god>pam': 'Board packet', 'god>oscar': 'September close',
  'dwight>oscar': 'Pricing question for Lakeview Dental', 'kelly>god': 'Refund over $200', 'god>nick': 'Website uptime',
  'god>ryan': 'LinkedIn post', 'god>toby': 'Timesheets', 'pam>oscar': 'Board packet numbers'
};
const log = [
  ...Array.from({ length: 38 }, () => ({ kind: 'message', from: 'god', to: 'kelly', act: 'request', created_at: now, subject: topics['god>kelly'] })),
  ...pairs.flatMap(([f, t, a, n]) => Array.from({ length: n }, () => ({ kind: 'message', from: f, to: t, act: a, created_at: now, subject: topics[`${f}>${t}`] ?? 'Work' })))
];
const noop = () => () => {};
const w = window as unknown as Record<string, any>;


w.cth = new Proxy({
  hiveTasks: async () => (w.__extraDone ? { tasks: [...tasks.tasks, ...w.__extraDone] } : tasks),
  hiveLog: async () => log,
  listScheduleRequests: async () => [],
  onScheduleRequestsUpdated: noop,
  listMissions: async () => [{ id: 'm1', label: 'Weekly LinkedIn post', to: 'ryan', enabled: true, intervalMs: 0, weekly: { days: [2], minute: 14 * 60 }, body: '' }],
  onMissionsUpdated: noop,
  onConfigChanged: noop,
  packsList: async () => ({ packs: [], core: null }),
  quickbooksRoleDefaults: async () => ['oscar'],
  // Custom integrations (the Access tab): none in this office, a list as the bridge returns.
  integrationsList: async () => [],
  // Needs you's suggestion cards: none, until a play or a shot sets some.
  // Claude set up, unless a shot says otherwise (get-michael-ready.md).
  engineSetupStatus: async () => w.__engine ?? { applies: true, installed: true, signedIn: true, needed: false }
}, {
  get: (t: Record<string, unknown>, k: string) => (k in t ? t[k]
    : /^on[A-Z]/.test(k) ? ((cb: unknown) => { ((w.__L ??= {})[k] ??= []).push(cb); return () => {}; })
    : k.endsWith('Sync') ? (() => null)
    : (async () => null))
});


/* ── The office: Harbor & Pine's people and settings ─────────────────────── */

type Seed = { id: string; name: string; character: string; status: string; action?: string; extra?: Record<string, unknown> };
export const agent = ({ id, name, character, status, action = '', extra = {} }: Seed) =>
  ({ id, name, character, status, action, description: '', accent: 'sky', project: '', cwd: '/tmp', progress: 3, ...extra });

/** Everyone on a normal mid-morning: most at work, a few idle. */
export const roster = () => [
  agent({ id: 'god', name: 'Michael', character: 'michael', status: 'working', action: 'Routing 2 new support emails', extra: { isGod: true, contextTokens: 84000, contextLimit: 200000 } }),
  agent({ id: 'pam', name: 'Pam', character: 'pam', status: 'working', action: 'Sorting 4 ceo@ emails' }),
  agent({ id: 'kelly', name: 'Kelly', character: 'kelly', status: 'working', action: 'Replying to Invoice #4471', extra: { progress: 6 } }),
  agent({ id: 'erin', name: 'Erin', character: 'erin', status: 'idle', extra: { sourceCard: 'pro-services/kelly' } }),
  agent({ id: 'dwight', name: 'Dwight', character: 'dwight', status: 'working', action: 'Lakeview Dental follow up' }),
  agent({ id: 'oscar', name: 'Oscar', character: 'oscar', status: 'working', action: 'Matching Sept payments' }),
  agent({ id: 'ryan', name: 'Ryan', character: 'ryan', status: 'idle' }),
  agent({ id: 'toby', name: 'Toby', character: 'toby', status: 'idle' }),
  agent({ id: 'nick', name: 'Nick', character: 'nick', status: 'thinking', action: 'Checking website uptime' })
];

export const officeConfig = {
  agentCapabilities: {
    pam: {},
    kelly: { connectors: ['HubSpot'] },
    dwight: {},
    oscar: {}
  },
  // Connectors on the owner's Claude account (docs/designs/claude-connectors.md),
  // so the Access tab shows the Claude connectors card.
  claudeConnectors: {
    list: [
      { key: 'Gmail', url: 'https://gmailmcp.googleapis.com/mcp/v1', status: 'connected' },
      { key: 'Google Drive', url: 'https://drivemcp.googleapis.com/mcp/v1', status: 'connected' },
      { key: 'HubSpot', url: 'https://mcp.hubspot.com/anthropic', status: 'connected' },
      { key: 'Intuit QuickBooks', url: 'https://ai-inc.quickbooks.intuit.com/v1/mcp', status: 'connected' }
    ],
    servers: [],
    readAt: 1
  },
  connectorsOn: { HubSpot: true, 'Google Drive': true },
  connectorsSeen: ['Gmail', 'Google Drive', 'HubSpot', 'Intuit QuickBooks']
};
