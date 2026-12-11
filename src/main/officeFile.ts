/**
 * `<harnessHome>/office.json`, the office's own record (src/shared/officeRecord.ts).
 *
 * Plain node:fs, no electron import, so it tests as a node module.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import {
  configMatchesRegistry,
  describesBusiness,
  isOfficeId,
  officeRecordFromConfig,
  officeRecordFromRegistry,
  parseOfficeRecord,
  sameOfficeRecord,
  withOfficeId,
  type OfficeConfigFields,
  type OfficeRecord,
  type RegistryAgentFields
} from '../shared/officeRecord';
import { expandTilde } from './fs';
import { makerRoleId } from '../shared/makerCrews';
import type { Project } from '../shared/projects';
import { homeFolderStatus } from './homeFolder';
import type { FolderLayout } from '../shared/folderAccess';
import { claudeProjectsRoot, engineHistoryFile } from './transcript';
import { claudeJsonFile } from './claudeHome';

export function officeRecordPath(home: string): string {
  return join(home, 'office.json');
}

/** The record in this office folder, or null when there is none (or it is unreadable). */
export function readOfficeRecord(home: string): OfficeRecord | null {
  try {
    const p = officeRecordPath(home);
    if (!existsSync(p)) return null;
    return parseOfficeRecord(JSON.parse(readFileSync(p, 'utf8')));
  } catch {
    return null;
  }
}

/** Write the record: temp file then rename, so a crash never leaves half a file. */
export function writeOfficeRecord(home: string, rec: OfficeRecord): void {
  const p = officeRecordPath(home);
  const tmp = `${p}.tmp`;
  try {
    mkdirSync(home, { recursive: true });
    writeFileSync(tmp, JSON.stringify(rec, null, 2), 'utf8');
    renameSync(tmp, p);
  } catch (e) {
    try { rmSync(tmp, { force: true }); } catch { /* noop */ }
    throw e;
  }
}

/**
 * Keep office.json in step with the config: written when setup has finished and
 * the office's description changed, left alone otherwise. Returns whether it
 * wrote. Never throws: a record that cannot be saved must not break a config save.
 */
export function syncOfficeRecord(cfg: OfficeConfigFields): boolean {
  const rec = officeRecordFromConfig(cfg);
  const home = cfg.harnessHome;
  if (!rec || !home) return false;
  // A save that switches offices only (harnessHome) never gets here: callers
  // sync on saves that touch the office's own fields (touchesOffice).
  // Only an office that exists gets a record. Setup makes the home folder
  // before it saves, and a missing office must not be recreated as a stray file.
  if (!existsSync(home)) return false;
  try {
    // The office's id outlives every description of it: keep it.
    const existing = readOfficeRecord(home);
    const next = withOfficeId(rec, existing?.id);
    if (sameOfficeRecord(existing, next)) return false;
    writeOfficeRecord(home, next);
    return true;
  } catch (e) {
    console.error('[office] could not save office.json:', e);
    return false;
  }
}

/**
 * At launch: give an office set up before office.json existed its record, but
 * only when the config's team really is this office's team (its registry has
 * each member in the same folder). Several offices share one config, so
 * without that check a switch between them could label one with another's team.
 */
export function backfillOfficeRecord(cfg: OfficeConfigFields): boolean {
  const home = cfg.harnessHome;
  // A record holding only the office's id still needs its description.
  if (!home || !existsSync(home) || describesBusiness(readOfficeRecord(home))) return false;
  const caseInsensitive = process.platform === 'darwin' || process.platform === 'win32';
  if (!configMatchesRegistry(cfg, readRegistryAgents(home), caseInsensitive)) return false;
  return syncOfficeRecord(cfg);
}

/**
 * May the app switch to the office in `newHome` keeping the settings it has now?
 *
 * Several offices share one config, and a switch changes only the folder: the
 * business name, mailboxes, schedules, grants and connectors stay. Opening
 * another business's office would hand it this business's settings, and a new
 * empty office would start with them. Until each office keeps its own settings
 * (docs/designs/separate-businesses.md, step one), such a switch is refused.
 *
 * - 'ok': setup has not finished (nothing to carry over), or `newHome` is this
 *   business's office: its registry has this team in the same folders (the
 *   check backfillOfficeRecord uses), or its office.json names the same
 *   business folder. A business with no team yet and an office with no record
 *   and no members outside the hive cannot be told apart, so it is allowed.
 * - 'otherBusiness': `newHome` holds an office that is not this business.
 * - 'newBusiness': `newHome` holds no office, so a new one would start there.
 *
 * A move (the same office copied to an empty folder) never asks: it is the
 * same business.
 */
export type OfficeSwitchGuard = 'ok' | 'otherBusiness' | 'newBusiness';

export function officeSwitchGuard(cfg: OfficeConfigFields, newHome: string): OfficeSwitchGuard {
  const mine = officeRecordFromConfig(cfg);
  if (!mine) return 'ok';
  if (!homeFolderStatus(newHome).hasOffice) return 'newBusiness';
  const caseInsensitive = process.platform === 'darwin' || process.platform === 'win32';
  const agents = readRegistryAgents(newHome);
  if (mine.team.length > 0 && configMatchesRegistry(cfg, agents, caseInsensitive)) return 'ok';
  const norm = (p: string) => {
    const t = resolve(p).replace(/[\\/]+$/, '');
    return caseInsensitive ? t.toLowerCase() : t;
  };
  const read = readOfficeRecord(newHome);
  const theirs = describesBusiness(read) ? read : null;
  if (theirs?.businessFolder && mine.businessFolder && norm(theirs.businessFolder) === norm(mine.businessFolder)) return 'ok';
  if (mine.team.length === 0 && !theirs) {
    const inside = norm(newHome) + sep;
    const members = Object.values(agents ?? {}).filter((a) => typeof a?.cwd === 'string' && a.cwd && !(norm(a.cwd) + sep).startsWith(inside));
    if (members.length === 0) return 'ok';
  }
  return 'otherBusiness';
}

/** The office's lasting id from its office.json, or null when it has none yet. */
export function readOfficeId(home: string | null | undefined): string | null {
  if (!home) return null;
  const id = readOfficeRecord(home)?.id;
  return isOfficeId(id) ? id : null;
}

/**
 * The office's lasting id, made and saved in its office.json the first time.
 * An office with no record gets one holding only the id, which setup and the
 * launch backfill still treat as no description (describesBusiness). Null when
 * the folder holds no office, or the id could not be saved: an id that is not
 * on disk would be a different one next launch.
 */
export function ensureOfficeId(home: string | null | undefined, preferred?: string): string | null {
  if (!home || !homeFolderStatus(home).hasOffice) return null;
  const existing = readOfficeRecord(home);
  if (isOfficeId(existing?.id)) return existing!.id!;
  return setOfficeId(home, isOfficeId(preferred) ? preferred : randomUUID());
}

/** Give the office in this folder this id, keeping the rest of its record.
 *  The id back once it is on disk, else null. */
export function setOfficeId(home: string, id: string): string | null {
  if (!isOfficeId(id) || !homeFolderStatus(home).hasOffice) return null;
  try {
    writeOfficeRecord(home, withOfficeId(readOfficeRecord(home) ?? { version: 1, team: [] }, id));
  } catch (e) {
    console.error('[office] could not save the office id:', e);
    return null;
  }
  return readOfficeId(home) === id ? id : null;
}

function readRegistryAgents(home: string): Record<string, RegistryAgentFields> | undefined {
  try {
    const p = join(home, 'hive', 'registry.json');
    if (!existsSync(p)) return undefined;
    const reg = JSON.parse(readFileSync(p, 'utf8')) as { agents?: unknown };
    return reg.agents && typeof reg.agents === 'object'
      ? (reg.agents as Record<string, RegistryAgentFields>)
      : undefined;
  } catch {
    return undefined;
  }
}

export interface FoundOffice {
  path: string;
  hasOffice: boolean;
  /** How the office describes itself, or null when there is no team to continue. */
  record: OfficeRecord | null;
  /** Where the record came from: its own file, or its hive registry. */
  source: 'file' | 'registry' | null;
}

/** Folders an office record may never send an agent into, whatever it says:
 *  the disk root, the home folder itself, and the places that hold keys and
 *  app settings. A record is a file in a folder that could have been copied or
 *  synced from elsewhere, so its folders are checked before setup offers them.
 *  On a Mac, Dropbox, Google Drive, OneDrive and Box keep the owner's files in
 *  ~/Library/CloudStorage and iCloud Drive in ~/Library/Mobile Documents
 *  (a ~/Dropbox link leads there too), so those stay usable inside ~/Library. */
export function isUsableTeamFolder(folder: string, home = homedir()): boolean {
  if (!isAbsolute(folder)) return false;
  // Follow links (a folder that is a link into ~/.ssh is ~/.ssh), and compare
  // ignoring case where the disk does: on macOS and Windows ~/LIBRARY is ~/Library.
  const fold = process.platform === 'darwin' || process.platform === 'win32'
    ? (p: string) => p.toLowerCase()
    : (p: string) => p;
  const real = (p: string) => {
    try { return fold(realpathSync.native(resolve(p))); } catch { return fold(resolve(p)); }
  };
  const f = real(folder);
  const h = real(home);
  // A disk root is its own parent. Comparing with resolve(sep) missed it on
  // Windows, where `f` is lowercased and the root is not ("c:\" vs "C:\").
  if (dirname(f) === f || f === h) return false;
  const cloud = join(h, fold('Library/CloudStorage'));
  const iCloud = join(h, fold('Library/Mobile Documents/com~apple~CloudDocs'));
  if (f.startsWith(cloud + sep) || f === iCloud || f.startsWith(iCloud + sep)) return true;
  for (const kept of ['.ssh', '.claude', '.config', '.gnupg', 'Library']) {
    const k = join(h, fold(kept));
    if (f === k || f.startsWith(k + sep)) return false;
  }
  return true;
}

/**
 * The folders an office's access rules are built from (src/shared/folderAccess.ts).
 *
 * `folders` is every team member's working folder as recorded (config and
 * registry), which can differ in case from the disk ("SunriseBakery" for
 * "SunRiseBakery"), so each is resolved to its real path: the OS sandbox matches
 * real paths. Folders that aren't a team member's own place are dropped: the
 * home folder and the app's kept folders, the app's own folder, and anything
 * that contains Michael's folder (an agent started in ~/Documents is not a
 * reason to hide ~/Documents).
 */
export function folderLayoutFor(businessFolder: string | undefined, folders: string[], harnessHome?: string): FolderLayout {
  const onDisk = (p: string) => {
    try { return realpathSync.native(resolve(p)); } catch { return resolve(p); }
  };
  // A record the engine hasn't written yet takes its folder's real path.
  const recordOnDisk = (p: string) => {
    try { return realpathSync.native(resolve(p)); } catch { return join(onDisk(dirname(p)), basename(p)); }
  };
  const fold = process.platform === 'darwin' || process.platform === 'win32'
    ? (p: string) => p.toLowerCase()
    : (p: string) => p;
  const within = (parent: string, child: string) => {
    const a = fold(parent); const b = fold(child);
    return a === b || b.startsWith(a.endsWith(sep) ? a : a + sep);
  };
  const business = businessFolder && isUsableTeamFolder(businessFolder) ? onDisk(businessFolder) : undefined;
  const app = harnessHome ? onDisk(harnessHome) : undefined;
  const teamFolders: string[] = [];
  for (const raw of folders) {
    if (!raw || !isAbsolute(raw) || !isUsableTeamFolder(raw)) continue;
    const f = onDisk(raw);
    if (app && (within(app, f) || within(f, app))) continue;
    if (business && within(f, business)) continue;
    if (teamFolders.some((t) => fold(t) === fold(f))) continue;
    teamFolders.push(f);
  }
  // The app's private folder (issue #63), whatever the layout: nobody opens it.
  // Its program and settings folders (issue 100): nobody changes them.
  // Every session's record: nobody's tools open it.
  return {
    business, teamFolders,
    ...(app ? { appPrivate: join(app, 'private'), appLocked: [join(app, 'hive', 'bin'), join(app, 'agent-settings')] } : {}),
    engineRecords: { projects: recordOnDisk(claudeProjectsRoot()), history: recordOnDisk(engineHistoryFile()) },
    credentialFiles: credentialFiles().map(recordOnDisk)
  };
}

/** What projectFoldersFor reads of a member: the registry's own fields. */
type ProjectMate = { cwd?: string; role?: string; roleKey?: string; isGod?: boolean; isAssistant?: boolean };

/**
 * The project folders this member may work in besides its own: those of the
 * projects it is on (its folder is inside, or the owner put it on one). As
 * written and as the real folder on disk, so a link is judged by where it goes.
 *
 * A folder too wide to be one project opens nothing: a disk root, the home
 * folder, one holding Michael's folder or the app's own, one inside the app's
 * own, or one holding the folder of a member who is neither a maker nor on the
 * project (a Finance folder stays private).
 */
export function projectFoldersFor(
  cfg: { projects?: Project[]; businessFolder?: string; harnessHome?: string | null },
  agents: Record<string, ProjectMate>,
  id: string,
  home = homedir()
): string[] {
  const me = agents[id];
  if (!me || me.isGod || me.isAssistant || !cfg.projects?.length) return [];
  const real = (p: string) => {
    const r = resolve(expandTilde(p));
    try { return realpathSync.native(r); } catch { return r; }
  };
  const fold = (p: string) => (process.platform === 'linux' ? p : p.toLowerCase());
  const within = (parent: string, child: string) => {
    const a = fold(parent); const b = fold(child);
    return a === b || b.startsWith(a.endsWith(sep) ? a : a + sep);
  };
  const app = cfg.harnessHome ? real(cfg.harnessHome) : undefined;
  const holds = [home, cfg.businessFolder, cfg.harnessHome].filter((f): f is string => !!f).map(real);
  const out: string[] = [];
  for (const p of cfg.projects) {
    const asked = expandTilde(p.folder);
    if (!isUsableTeamFolder(asked, home)) continue;
    const f = real(asked);
    if (holds.some((h) => within(f, h)) || (app && within(app, f))) continue;
    const on = (mate: string) => !!p.members?.includes(mate);
    if (!on(id) && !(me.cwd && within(f, real(me.cwd)))) continue;
    if (Object.entries(agents).some(([mate, a]) => mate !== id && !a.isGod && !a.isAssistant && a.cwd && !on(mate)
      && !makerRoleId(a.roleKey, (a.role ?? '').split(': ')[0]) && within(f, real(a.cwd)))) continue;
    out.push(resolve(asked), f);
  }
  return [...new Set(out)];
}

/** The owner's login and key files (CEO D7, eng D3): gh, git, netrc, npm and
 *  Claude's account file, in both its default and CLAUDE_CONFIG_DIR places. */
export function credentialFiles(home: string = homedir()): string[] {
  const xdg = process.env.XDG_CONFIG_HOME?.trim() || join(home, '.config');
  const out = [
    join(xdg, 'gh', 'hosts.yml'),
    join(home, '.git-credentials'),
    join(xdg, 'git', 'credentials'),
    join(home, '.netrc'),
    join(home, '_netrc'),
    join(home, '.npmrc'),
    join(home, '.claude.json'),
    claudeJsonFile(home)
  ];
  return [...new Set(out)];
}

/** The deepest folder that contains every path's parent, or undefined. */
function commonDir(paths: string[]): string | undefined {
  if (paths.length === 0) return undefined;
  let dir = dirname(paths[0]);
  const fold = process.platform === 'win32'
    ? (p: string) => p.toLowerCase()
    : (p: string) => p;
  while (!paths.every((p) => fold(p) === fold(dir) || fold(p).startsWith(fold(dir + sep)))) {
    const up = dirname(dir);
    if (up === dir) return undefined;
    dir = up;
  }
  return dir;
}

/** Only usable folders, and for an office that never recorded Michael's folder,
 *  the folder its team's folders share (Documents/<Business>). */
function checkedRecord(rec: OfficeRecord): OfficeRecord {
  const team = rec.team.filter((m) => isUsableTeamFolder(m.folder));
  let businessFolder = rec.businessFolder && isUsableTeamFolder(rec.businessFolder) ? rec.businessFolder : undefined;
  // With no business folder to go on, the team's folders must share one of
  // their own. Sharing only the home folder (hires in unrelated places) is not
  // an office to continue: it would put Michael in ~ and name the business
  // after the user account.
  if (!businessFolder) {
    const parents = new Set(team.map((m) => dirname(resolve(m.folder))));
    const one = parents.size === 1 ? [...parents][0] : undefined;
    const shared = one ?? commonDir(team.map((m) => resolve(m.folder)));
    if (!shared || !isUsableTeamFolder(shared)) return { ...rec, businessFolder: undefined, team: [] };
    businessFolder = shared;
  }
  return { ...rec, businessFolder, team };
}

/** What is in this folder: an office, and if so which one and which team. */
export function findOffice(home: string): FoundOffice {
  const found = findOfficeUnchecked(home);
  return found.record ? { ...found, record: checkedRecord(found.record) } : found;
}

function findOfficeUnchecked(home: string): FoundOffice {
  const st = homeFolderStatus(home);
  if (!st.hasOffice) return { path: home, hasOffice: false, record: null, source: null };
  const fromFile = readOfficeRecord(home);
  if (fromFile && fromFile.team.length > 0) return { path: home, hasOffice: true, record: fromFile, source: 'file' };
  const fromRegistry = officeRecordFromRegistry(readRegistryAgents(home));
  if (fromRegistry) {
    // A file with the business details but no team (setup finished with nobody
    // picked, then agents were hired later) still names the business best.
    const rec = fromFile ? { ...fromRegistry, ...stripEmpty(fromFile), team: fromRegistry.team } : fromRegistry;
    return { path: home, hasOffice: true, record: rec, source: 'registry' };
  }
  // A record holding only the office's id describes nothing to continue.
  const described = describesBusiness(fromFile) ? fromFile : null;
  return { path: home, hasOffice: true, record: described, source: described ? 'file' : null };
}

function stripEmpty(rec: OfficeRecord): Partial<OfficeRecord> {
  const out: Partial<OfficeRecord> = {};
  if (rec.businessName) out.businessName = rec.businessName;
  if (rec.businessCity) out.businessCity = rec.businessCity;
  if (rec.businessType) out.businessType = rec.businessType;
  if (rec.businessFolder) out.businessFolder = rec.businessFolder;
  if (rec.companyProfile) out.companyProfile = rec.companyProfile;
  return out;
}
