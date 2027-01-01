'use strict';

/**
 * Multi-mailbox UI wiring (docs/designs/multi-mailbox.md, design review):
 * Capabilities is a tab after Profile on every agent and on Michael (D2, E3);
 * Mailboxes leads Settings > Connections with the Team email switch (1A, 2A);
 * the Email & Calendar row left the server list; a new office never gets the
 * upgrade note (4A); the restart-on-enable watcher has its 10 minute ceiling (E5).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (rel) => fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8');

test('Capabilities is the tab after Profile, for team members and for Michael', () => {
  const side = read('src/renderer/src/components/SidebarTabs.tsx');
  assert.ok(side.indexOf("key: 'capabilities'") > side.indexOf("key: 'profile'"));
  assert.ok(side.indexOf("key: 'capabilities'") < side.indexOf("key: 'messages'"));
  assert.match(read('src/renderer/src/components/AgentDetailPanel.tsx'), /sidebarTab === 'capabilities' && \(\s*<CapabilitiesTab agent=\{agent\} \/>/);
  const cc = read('src/renderer/src/components/CommandCenterPanel.tsx');
  // On Michael, ASK ME stays second (owner, 2026-09-25); Capabilities follows it.
  assert.ok(cc.indexOf("key: 'capabilities'") > cc.indexOf("key: 'human'") && cc.indexOf("key: 'capabilities'") < cc.indexOf("key: 'terminal'"));
  assert.match(cc, /tab === 'capabilities' && <CapabilitiesTab agent=\{agent\} \/>/);
});

test('no Ask me card announces per-member email (owner, 2026-09-26)', () => {
  assert.doesNotMatch(read('src/main/index.ts'), /Email is now set per team member|email-per-team-member/);
});

test('md-mail is attached at spawn only for agents with email, as the last arguments', () => {
  const main = read('src/main/index.ts');
  const at = main.indexOf("opts.args = [...(opts.args ?? []), '--mcp-config', file];");
  assert.ok(at > 0);
  assert.ok(at < main.indexOf('const res = ptyManager.spawn(opts, owner);', at), 'right before the spawn');
  assert.match(main, /const wantsMail = SHOW_MAILBOXES && hasMailTools\(cfg\.agentCapabilities\?\.\[agentId\]\);/, 'own mailbox or a Send only grant, never with mailboxes hidden');
  assert.match(main, /mdMailMcpPath\(home, agentId\)/, 'token file under harnessHome/private (#63)');
  assert.match(read('electron-builder.yml'), /from: resources\/md-mail-mcp\.cjs/);
});

test('schedules live in Capabilities, closed by default (owner, 2026-09-26)', () => {
  const cap = read('src/renderer/src/components/CapabilitiesTab.tsx');
  assert.match(cap, /<AgentSchedules key=\{agent\.id\} agentId=\{agent\.id\} agentName=\{name\} businessType=\{config\.businessType\} sourceCard=\{agent\.sourceCard\} \/>/);
  assert.match(cap, /const \[open, setOpen\] = useState\(false\);/, 'starts closed');
  assert.match(read('src/renderer/src/components/triggers/ui.tsx'), /aria-expanded=\{open\}/);
  assert.doesNotMatch(read('src/renderer/src/components/SidebarTabs.tsx'), /key: 'schedules'/);
  assert.doesNotMatch(read('src/renderer/src/components/AgentDetailPanel.tsx'), /sidebarTab === 'schedules'/);
});

test('the office schedule lists Michael\'s jobs too, as plain rows', () => {
  const store = read('src/renderer/src/store/store.ts');
  assert.match(store, /if \(v === 'schedules'\) return 'capabilities';/, 'a saved Schedules tab opens Capabilities');
  // Office schedule rows are plain text: no arrow, no jump (owner, 2026-09-26).
  assert.doesNotMatch(store, /openAgentSchedule|scheduleFocus/);
  assert.doesNotMatch(read('src/renderer/src/components/triggers/ScheduleList.tsx'), /onJump|openAgentSchedule/);
  assert.match(read('src/renderer/src/components/triggers/ScheduleList.tsx'), /const others = missions\.filter\(\(m\) => m\.enabled\);/, 'only jobs that are on');
  assert.doesNotMatch(read('src/renderer/src/components/triggers/TriggersTab.tsx'), /AgentSchedules/);
});

test('every section on every agent tab starts closed (owner, 2026-09-26)', () => {
  const comps = path.resolve(__dirname, '../src/renderer/src/components');
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith('.tsx')) files.push(p); } };
  walk(comps);
  for (const f of files) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /<TriggerCard[^>]*\sdefaultOpen(\s|>|=\{true\})/, `${path.basename(f)} opens a section by default`);
  const cc = read('src/renderer/src/components/CommandCenterPanel.tsx');
  assert.match(cc, /useState<\{ card: AdvancedCard \| null; seq: number \}>\(\{ card: null, seq: 0 \}\)/, 'Advanced opens with no card open');
});

test('a schedule row shows it opens and closes, and the editor has a way out (owner, 2026-09-26)', () => {
  const ui = read('src/renderer/src/components/triggers/ui.tsx');
  assert.match(ui, /export function Disclosure/);
  assert.match(ui, /<Disclosure open=\{open\} \/>/, 'sections use the shared sign');
  const rows = read('src/renderer/src/components/triggers/ScheduleList.tsx');
  assert.match(rows, /\{!readOnly && <Disclosure open=\{open\} \/>\}/, 'editable rows show the sign');
  assert.match(rows, /\{dirty \? t\('common\.cancel'\) : t\('common\.close'\)\}/, 'cancel or close beside save');
});

test('the office schedule is the one section on its tab, so it does not fold (owner, 2026-09-26)', () => {
  const tab = read('src/renderer/src/components/triggers/TriggersTab.tsx');
  assert.match(tab, /<Muted>\{t\('triggersTab\.officeBlurb', \{ godName \}\)\}<\/Muted>\s*<OfficeSchedules \/>/);
  assert.doesNotMatch(tab, /title=\{t\('schedulesSection\.officeSchedule'\)\}/);
});

test('the schedule picker offers 4h between 2h and 6h (owner, 2026-09-27)', () => {
  const ui = read('src/renderer/src/components/triggers/ui.tsx');
  assert.match(ui, /label: '2h' \},\s*\{ ms: 4 \* HOUR, label: '4h' \},\s*\{ ms: 6 \* HOUR, label: '6h' \}/);
});

// Value: protects=the 10 minute restart ceiling (E5) never resets when a second reason arrives, while the newer reason and Restart now still apply; fails_when=setPendingRestart overwrites the entry (an agent kept busy by repeated grant changes never restarts) or keeps the old entry whole (Restart now on a waiting email restart is lost); why_new=the only check of setPendingRestart is a regex over store.ts; seam=none
test('a second restart reason keeps the first queued time but takes the new reason and Restart now (E5, connectors D2)', () => {
  const { execFileSync } = require('node:child_process');
  const script = `
    const mem = {};
    const storage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
    globalThis.window = { localStorage: storage, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
    globalThis.localStorage = storage;
    const store = require(${JSON.stringify(path.join(__dirname, 'load-ts.cjs'))})('src/renderer/src/store/store.ts').useStore;
    const s = () => store.getState();
    s().setPendingRestart('pam', { at: 1000, reason: 'email' });
    s().setPendingRestart('pam', { at: 9000, reason: 'connectors', now: true });
    s().setPendingRestart('oscar', { at: 5000, reason: 'connectors' });
    const both = JSON.parse(JSON.stringify(s().pendingRestart));
    s().setPendingRestart('pam', undefined);
    s().setPendingRestart('pam', { at: 7000, reason: 'email' });
    process.stdout.write(JSON.stringify({ both, after: s().pendingRestart }));`;
  const r = JSON.parse(execFileSync(process.execPath, ['-e', script], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' }));
  assert.deepEqual(r.both, { pam: { at: 1000, reason: 'connectors', now: true }, oscar: { at: 5000, reason: 'connectors' } });
  assert.deepEqual(r.after, { oscar: { at: 5000, reason: 'connectors' }, pam: { at: 7000, reason: 'email' } }, 'once cleared, a new queue starts its own clock');
});
