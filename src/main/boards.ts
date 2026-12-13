/**
 * Boards: the work a manager's helpers post (docs: the dbm4 contract). A job's
 * board is `<manager's folder>/boards/<job-slug>/` with plan.md, scout-<n>.md,
 * builder-<n>.md and report.md. This lists them, read only, newest first; the
 * Boards view then opens a file as a file tab, where main checks the folders
 * again (fs:readAskFile), so nothing here decides what may be read.
 */
import { lstat, readdir } from 'fs/promises';
import { join } from 'path';

export interface BoardMember { id: string; cwd: string; /** The member's own folder in the office (agents/<id>): a second place for boards/. */ home?: string }
export interface BoardFile { name: string; path: string; role: 'plan' | 'scout' | 'builder' | 'report'; size: number; mtime: number }
export interface BoardJob {
  manager: string;
  slug: string;
  files: BoardFile[];
  hasReport: boolean;
  /** Newest file change (or the folder's own), ms. */
  mtime: number;
}

const FILE_RE = /^(plan|report|scout-[\w.-]+|builder-[\w.-]+)\.md$/;

export async function listBoards(members: readonly BoardMember[]): Promise<BoardJob[]> {
  const jobs: BoardJob[] = [];
  for (const m of members) {
    if (!m.cwd) continue;
    for (const base of new Set([join(m.cwd, 'boards'), ...(m.home ? [join(m.home, 'boards')] : [])])) {
    let slugs: string[];
    try {
      // A boards folder that is itself a link could lead out of the member's folder.
      if (!(await lstat(base)).isDirectory()) continue;
      slugs = await readdir(base);
    } catch { continue; }
    for (const slug of slugs) {
      const dir = join(base, slug);
      let st;
      try { st = await lstat(dir); } catch { continue; }
      if (!st.isDirectory()) continue; // a link or a file is not a job
      const files: BoardFile[] = [];
      try {
        for (const name of await readdir(dir)) {
          const hit = FILE_RE.exec(name);
          if (!hit) continue;
          const fs = await lstat(join(dir, name)).catch(() => null);
          if (!fs || !fs.isFile()) continue;
          const role = hit[1] === 'plan' || hit[1] === 'report' ? hit[1] : hit[1].startsWith('scout') ? 'scout' : 'builder';
          files.push({ name, path: join(dir, name), role, size: fs.size, mtime: fs.mtimeMs });
        }
      } catch { continue; }
      const order = { plan: 0, scout: 1, builder: 2, report: 3 };
      files.sort((a, b) => order[a.role] - order[b.role] || a.name.localeCompare(b.name, undefined, { numeric: true }));
      jobs.push({ manager: m.id, slug, files, hasReport: files.some((f) => f.role === 'report'), mtime: Math.max(st.mtimeMs, ...files.map((f) => f.mtime)) });
    }
    }
  }
  return jobs.sort((a, b) => b.mtime - a.mtime);
}
