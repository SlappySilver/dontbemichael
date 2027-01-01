'use strict';

/**
 * Surfaces this build hides from business owners and parts taken out for good.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const read = (rel) => fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8');

test('the agent sidebar has no GIT or TRACES tab; saved ones open elsewhere', () => {
  // Value: protects=a tab saved by an older build opens a tab that exists; fails_when=the mapping goes and the panel opens on nothing; why_new=the git tab was removed; seam=none
  assert.doesNotMatch(read('src/renderer/src/components/SidebarTabs.tsx'), /'git'|'traces'/);
  assert.match(read('src/renderer/src/store/store.ts'), /if \(v === 'traces'\) return 'profile';/);
  assert.match(read('src/renderer/src/store/store.ts'), /if \(v === 'git'\) return 'terminal';/);
});

test('a file link in a terminal shows the file in Finder and never opens it', () => {
  // Value: protects=a path an agent prints is only ever revealed, never launched; fails_when=activatePath opens the file or hands it to another viewer; why_new=kept from the IDE test when the IDE was removed; seam=source pin (terminalPool imports xterm)
  const pool = read('src/renderer/src/components/terminalPool.ts');
  const at = pool.indexOf('async function activatePath(abs: string): Promise<void> {');
  assert.ok(at > 0, 'activatePath takes only the path');
  const body = pool.slice(at, pool.indexOf('\n}\n', at));
  assert.match(body, /void window\.cth\.revealPath\(hit\)/);
  assert.doesNotMatch(body, /openPath|openExternal|openFile|openAskFile/);
  assert.match(pool, /void activatePath\(abs\);/);
});

test('a ⌘-click on an unchecked quoted path only reveals, and reveals only through activatePath or revealPath', () => {
  // Value: protects=the click on an unchecked quoted match (no underline yet) is held to reveal only, like activatePath (re-review of #687 at 49b13c14, smaller item 1); fails_when=activateUnchecked calls any window.cth bridge but revealPath, calls revealPath more than once or on anything but res.path, or reveals the name inside without activatePath's disk check; why_new=the pin above read only activatePath's body, and a stray revealPath(nameAbs) kept the same set of calls (re-review of #687 at f7311548, test note B); seam=source pin (terminalPool imports xterm)
  const pool = read('src/renderer/src/components/terminalPool.ts');
  const at = pool.indexOf('async function activateUnchecked(abs: string, nameAbs: string | null): Promise<void> {');
  assert.ok(at > 0, 'activateUnchecked takes the path and the one name inside it');
  const body = pool.slice(at, pool.indexOf('\n}\n', at));
  const bridges = [...body.matchAll(/window\.cth\.(\w+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(bridges)], ['revealPath'], 'the only bridge it calls is revealPath');
  const calls = [...body.matchAll(/\b(?:await|void)\s+([\w.]+)\(/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(calls)].sort(), ['activatePath', 'pathStats.lookForClick', 'window.cth.revealPath'], 'it looks, reveals, or hands the name to activatePath, nothing else');
  const reveals = [...body.matchAll(/window\.cth\.revealPath\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(reveals, ['res.path'], 'it reveals once, only the path the disk check answered, never the name inside');
  assert.doesNotMatch(body, /openPath|openExternal|openFile|openAskFile/);
});

/**
 * ORGANISATION is gone (owner, 2026-09-24 hid it; removed 2026-11-11): it was
 * configuration only and nothing read the key.
 */
test('the organisation trigger is gone', () => {
  assert.ok(!fs.existsSync(path.resolve(__dirname, '../src/renderer/src/components/triggers/OrgSection.tsx')));
  assert.doesNotMatch(read('src/preload/index.ts'), /'org:/);
});

/**
 * Context upkeep has no setting any more (owner, 2026-09-25): compaction is
 * Claude Code's own, and a conversation is cleared only after a finished,
 * handed-off task (safeClearer.ts), never on a clock.
 */
test('no clock-driven context upkeep is left in Settings or the Triggers tab', () => {
  assert.doesNotMatch(read('src/renderer/src/components/triggers/TriggersTab.tsx'), /ContextSection/);
  assert.doesNotMatch(read('src/renderer/src/components/SettingsModal.tsx'), /ContextSection/);
  assert.doesNotMatch(read('src/renderer/src/hooks/useHive.ts'), /onContextTrigger/);
});

/**
 * The header's "auto mode on / off" text is hidden (owner, 2026-09-24). The
 * setting itself still works and stays in Settings → Agents.
 */
test('the header hides the auto mode text', () => {
  // Design v2's top bar (shell/TopBar.tsx) has no auto mode text at all.
  for (const f of ['src/renderer/src/App.tsx', 'src/renderer/src/shell/TopBar.tsx']) {
    assert.doesNotMatch(read(f), /auto mode on/, f);
  }
});

/**
 * The close button on a team member is hidden (owner, 2026-09-24): it stopped
 * the agent mid-task and archived it with no way back in the app.
 */
/**
 * "Open a Terminal window here" is hidden everywhere (owner, 2026-09-24): the
 * open button next to edit, and the terminal icon beside each folder in
 * Michael's Command Center.
 */
/**
 * The floor-wide Auto / Pause delivery switch is hidden (owner, 2026-09-24).
 * A pause is saved per agent in the config and restored at launch, so while the
 * switch is hidden a saved pause is cleared instead: no one is left with held
 * messages and no switch to release them.
 */
/**
 * Voice is gone (owner, 2026-09-24 hid it; removed 2026-11-11): no Talk
 * toggle, no dictation mic or hold Option, no Voice tab, no voice IPC, and the
 * window never grants the microphone.
 */
test('voice is gone everywhere', () => {
  for (const f of [
    'src/renderer/src/components/RealtimeMichaelToggle.tsx', 'src/renderer/src/realtime', 'src/renderer/src/freeflow',
    'src/main/realtime.ts', 'src/main/realtimeActions.ts', 'src/main/freeflow.ts'
  ]) assert.ok(!fs.existsSync(path.resolve(__dirname, '..', f)), `${f} is gone`);
  const settings = read('src/renderer/src/components/SettingsModal.tsx');
  assert.match(settings, /\{VISIBLE_SECTIONS\.map\(\(section\) => \{/);
  assert.doesNotMatch(settings, /'Voice'/);
  const main = read('src/main/index.ts');
  assert.doesNotMatch(main, /ipcMain\.handle\('(realtime|freeflow):/);
  assert.match(main, /ses\.setPermissionRequestHandler\(\(_wc, permission, callback\) => \{\s*callback\(permission !== 'media'\);/);
  assert.match(main, /ses\.setPermissionCheckHandler\(\(_wc, permission\) => permission !== 'media'\);/);
  assert.doesNotMatch(read('src/preload/index.ts'), /realtime|freeflow/i);
});

test('the Skills page is gone, and agents keep their skills', () => {
  // Value: protects=spawn still copies bundled skills after the page went; fails_when=the page comes back or spawn stops copying skills; why_new=owners have no known use for it (2026-11-02, removed 2026-11-11); seam=none
  for (const f of ['src/main/skills.ts', 'src/renderer/src/components/SkillsTab.tsx']) assert.ok(!fs.existsSync(path.resolve(__dirname, '..', f)), `${f} is gone`);
  assert.doesNotMatch(read('src/preload/index.ts'), /'skills:/);
  assert.match(read('src/main/hive.ts'), /if \(opts\.skillsDir\) this\.copyBundledSkills\(/);
});

test('the pixel office themes are gone with the floor', () => {
  assert.doesNotMatch(read('src/renderer/src/components/SettingsModal.tsx'), /OfficeThemePicker/);
  assert.doesNotMatch(read('src/renderer/src/App.tsx'), /setOfficeTheme/);
  assert.equal(fs.existsSync(path.resolve(__dirname, '../src/renderer/src/scene/office/themeRegistry.ts')), false);
});

test('there is no automatic updates switch: every installed build checks (owner, 2026-10-02)', () => {
  const settings = read('src/renderer/src/components/SettingsModal.tsx');
  assert.doesNotMatch(settings, /autoUpdate/);
});

test('Slack is gone: no listener, no reply helper, no Settings block', () => {
  for (const f of ['src/main/slack.ts', 'src/main/slack-trigger.cjs', 'resources/md-slack-reply.cjs']) assert.ok(!fs.existsSync(path.resolve(__dirname, '..', f)), `${f} is gone`);
  assert.doesNotMatch(read('src/main/index.ts'), /startSlackServer|'slack:/);
  assert.doesNotMatch(read('src/preload/index.ts'), /'slack:/);
  assert.doesNotMatch(read('src/renderer/src/components/SettingsModal.tsx'), /SLACK_CONNECT_STEPS|startSlack/);
  assert.doesNotMatch(read('electron-builder.yml'), /md-slack-reply/);
});

test('the Default MCP servers section is gone, and no agent gets a server map Claude Code never read', () => {
  // Claude Code ignores mcpServers in the --settings file each agent starts
  // with (probe on 2.1.287), so every switch there did nothing (owner, 2026-10-01).
  assert.ok(!fs.existsSync(path.resolve(__dirname, '../src/renderer/src/components/McpDefaultsSettings.tsx')));
  assert.doesNotMatch(read('src/main/hive.ts'), /buildDefaultMcpServers|\{ mcpServers \}/);
});

test('Add Agent hides import hire and its AI prompt; the button says hire (owner, 2026-09-27)', () => {
  assert.equal(JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'src/renderer/src/i18n/locales/en.json'), 'utf8')).addAgent.spawn, 'Hire');
});

test('Add Agent groups the characters by their job in the show (owner, 2026-09-27)', () => {
  const { OFFICE_CAST, CAST_GROUPS } = loadTs('src/renderer/src/scene/office/cast.ts');
  const grouped = CAST_GROUPS.flatMap((g) => g.members);
  // Pete is the Research member's own face and no hire's (owner, third ship D4).
  assert.deepEqual([...grouped].sort(), OFFICE_CAST.map((c) => c.name).filter((n) => n !== 'pete').sort(), 'every hireable character is in exactly one group');
  assert.equal(new Set(grouped).size, grouped.length);
  assert.deepEqual(CAST_GROUPS[0], { key: 'office', members: ['michael', 'pam', 'erin'] });
  assert.deepEqual(CAST_GROUPS[1].members.slice(0, 2), ['dwight', 'jim']);
  assert.ok(CAST_GROUPS.every((g) => g.members.length >= 2), 'no group is a lone tile');
});

test('Settings, General has no Language section: the app is English only (owner, 2026-11-11)', () => {
  const modal = read('src/renderer/src/components/SettingsModal.tsx');
  assert.doesNotMatch(modal, /SHOW_LANGUAGE_PICKER|setLanguage|settings\.general\.language/);
});

test('the Danger zone is a loud red card with a filled reset button (owner, 2026-10-02)', () => {
  // It was a 10px label, grey prose and a white button: easy to miss for the
  // one action that wipes the office.
  const modal = read('src/renderer/src/components/SettingsModal.tsx');
  const zone = modal.slice(modal.indexOf('{/* Danger zone: loud on purpose'), modal.indexOf('{/* Footer */}'));
  assert.match(zone, /<div role="group" aria-labelledby="settings-danger-zone" style=\{\{[^}]*background: 'var\(--cth-coral-soft\)'/);
  assert.match(zone, /<svg width="22"[^>]*aria-hidden="true"/, 'a warning mark');
  assert.match(zone, /background: 'var\(--cth-coral-strong\)', color: 'var\(--cth-on-coral\)'/, 'a filled red button, readable in dark mode too');
  assert.match(zone, /onClick=\{\(\) => setConfirming\(true\)\}/, 'reset still asks first');
  assert.match(read('branding/DESIGN.md'), /Reset & start over inside the Danger zone card/);
});

test('what was hidden or unreachable is gone for good: no switch, button or window brings it back', () => {
  const all = (dir) => fs.readdirSync(path.resolve(__dirname, '..', dir), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.tsx?$/.test(e.name)).map((e) => fs.readFileSync(path.join(e.parentPath ?? e.path, e.name), 'utf8')).join('\n');
  const src = all('src');
  assert.ok(src.length > 1_000_000, 'the whole source was read');
  assert.doesNotMatch(src, /\bSHOW_(?!FOR_MS)[A-Z_]+\b|buildFeatures/, 'no always-off switch');
  assert.doesNotMatch(src, /AddAgentModal|openTerminalAt|control:(pause|resume|halt|autoDelivery)|electron-updater'/);
  assert.doesNotMatch(src, /autoDeliveryPaused\b|gatedTools|releaseQueuedMessage/, 'no hold that nothing can set');
});

test("What's new shows this version's notes, from the app itself (2027-01-01)", () => {
  const card = read('src/renderer/src/components/SettingsHeroCard.tsx');
  assert.equal((card.match(/v\{__APP_VERSION__\}/g) || []).length, 1, 'the version once');
  assert.match(read('src/renderer/src/components/WhatsNewPopover.tsx') + card, /__RELEASE_NOTES__/);
});
