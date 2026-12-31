/**
 * What changed in a project's folder, for the Changes view: work not committed
 * yet, and the latest commits. Read only: nothing here writes to the project,
 * and no diff or text tool the repository names is started.
 */
import { lstat, open, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { newFileDiff, parseDiff, type DiffFile, type ProjectChanges, type ProjectCommit } from '../shared/diff';
import { getBranch, isRepo, runGit } from './git';

const SAFE = ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', '--no-optional-locks'];
const PLAIN = ['--no-ext-diff', '--no-textconv', '--no-color', '--src-prefix=a/', '--dst-prefix=b/', '--relative'];
/** Git's name for a folder with nothing in it: what a first commit is compared with. */
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const MAX_DIFF = 3_000_000;
const MAX_NEW_FILES = 200;
const MAX_NEW_FILE = 300_000;

async function readNew(folder: string, path: string): Promise<DiffFile | null> {
  const full = join(folder, path);
  // A link could point anywhere on the computer, so it is named and never read.
  const st = await lstat(full).catch(() => null);
  if (!st) return null;
  const blank: DiffFile = { path, state: 'new', binary: true, added: 0, removed: 0, lines: [] };
  if (!st.isFile() || st.size > MAX_NEW_FILE) return blank;
  const h = await open(full, 'r').catch(() => null);
  if (!h) return blank;
  try {
    const buf = await h.readFile();
    return buf.includes(0) ? blank : newFileDiff(path, buf.toString('utf8'));
  } catch { return blank; } finally { await h.close(); }
}

/** `hash`: one commit instead of the work not committed yet. */
export async function projectChanges(folder: string, hash?: string): Promise<ProjectChanges> {
  if (!(await stat(folder).then((s) => s.isDirectory(), () => false))) return { ok: false, why: 'no-folder' };
  if (!(await isRepo(folder))) return { ok: false, why: 'no-git' };
  const git = (args: string[]) => runGit(folder, [...SAFE, ...args], 20_000);
  const hasHead = (await git(['rev-parse', '--verify', '--quiet', 'HEAD'])).ok;

  if (hash !== undefined) {
    if (!/^[0-9a-f]{7,64}$/.test(hash)) return { ok: false, why: 'failed', error: 'bad commit' };
    const one = await git(['show', '--format=', '--first-parent', '-m', ...PLAIN, hash, '--', '.']);
    if (!one.ok) return { ok: false, why: 'failed', error: one.error };
    return { ok: true, branch: null, files: parseDiff(one.stdout.slice(0, MAX_DIFF)), commits: [], cut: one.stdout.length > MAX_DIFF };
  }

  const [diff, fresh, log, branch] = await Promise.all([
    git(['diff', ...PLAIN, hasHead ? 'HEAD' : EMPTY_TREE, '--', '.']),
    git(['ls-files', '--others', '--exclude-standard', '-z', '--', '.']),
    hasHead ? git(['log', '-n', '30', '--format=%H%x1f%s%x1f%an%x1f%ct', '--', '.']) : Promise.resolve({ ok: true as const, stdout: '' }),
    getBranch(folder)
  ]);
  if (!diff.ok) return { ok: false, why: 'failed', error: diff.error };
  const names = fresh.ok ? fresh.stdout.split('\0').filter(Boolean) : [];
  const added = (await Promise.all(names.slice(0, MAX_NEW_FILES).map((n) => readNew(folder, n)))).filter((f): f is DiffFile => !!f);
  const commits: ProjectCommit[] = log.ok ? log.stdout.split('\n').filter(Boolean).map((l) => {
    const [h, subject, author, at] = l.split('\x1f');
    return { hash: h, subject, author, at: Number(at) * 1000 };
  }) : [];
  return {
    ok: true,
    branch: 'current' in branch ? branch.current : null,
    files: [...parseDiff(diff.stdout.slice(0, MAX_DIFF)), ...added].sort((a, b) => a.path.localeCompare(b.path)),
    commits,
    cut: diff.stdout.length > MAX_DIFF || names.length > MAX_NEW_FILES
  };
}
