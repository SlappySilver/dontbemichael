/**
 * The PC's own Node, for the hook and status-line commands a worker runs on every
 * tool call. Starting the app's exe as Node costs about 0.2 s each time (measured:
 * tools/measure-workers.cjs); a real node.exe starts faster.
 *
 * Hooks carry the deny rules, so only a node that an administrator alone can replace is
 * used (Program Files; on a Mac or Linux, root's own), links followed: never one that a
 * worker or a project could put on PATH. That also passes over version managers' shims
 * and links (nvm, fnm, volta), which lead into the owner's own folders. It must answer
 * `-v` with 18 or newer. Otherwise the caller keeps the app's own launcher, which is
 * always there; hookCommand (hookShell.ts) also falls back to it at every call.
 */
import { existsSync, realpathSync, statSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join, sep } from 'node:path';
import { spawnSync } from 'node:child_process';

const good = new Map<string, boolean>();

export interface FastNodeDeps {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  exists?: (p: string) => boolean;
  version?: (exe: string) => string | null;
  adminOnly?: (exe: string) => boolean;
}

function askVersion(exe: string): string | null {
  const r = spawnSync(exe, ['-v'], { encoding: 'utf8', timeout: 5000, windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '' } });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** True when only an administrator can replace this file. */
function onlyAdminWrites(exe: string): boolean {
  try {
    const real = realpathSync.native(exe);
    if (process.platform === 'win32') {
      return [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].some((d) => !!d && real.toLowerCase().startsWith((d + sep).toLowerCase()));
    }
    return [real, dirname(real), dirname(exe)].every((p) => { const s = statSync(p); return s.uid === 0 && (s.mode & 0o022) === 0; });
  } catch { return false; }
}

/** Absolute path of a real node >= 18 found on PATH, or null. */
export function fastNode(d: FastNodeDeps = {}): string | null {
  const env = d.env ?? process.env;
  const win = (d.platform ?? process.platform) === 'win32';
  const exists = d.exists ?? existsSync;
  const version = d.version ?? askVersion;
  const adminOnly = d.adminOnly ?? onlyAdminWrites;
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
  for (const dir of (pathKey ? env[pathKey] ?? '' : '').split(delimiter).map((s) => s.trim().replace(/^"(.*)"$/, '$1')).filter(Boolean)) {
    const exe = join(dir, win ? 'node.exe' : 'node');
    // A relative folder is whatever folder the app happens to run in.
    if (!isAbsolute(dir) || !exists(exe) || !adminOnly(exe)) continue;
    if (!good.has(exe)) {
      const m = /^v(\d+)\./.exec(version(exe) ?? '');
      good.set(exe, !!m && Number(m[1]) >= 18);
    }
    // The first such node on PATH: take it or none.
    return good.get(exe) ? exe : null;
  }
  return null;
}
