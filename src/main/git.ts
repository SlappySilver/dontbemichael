import { spawn } from 'node:child_process';

/** Run git in `cwd` with `args`. Returns stdout text or an error. Exported
 *  for its UTF-8 test (test/git-utf8-output.test.cjs). */
export function runGit(cwd: string, args: string[], timeoutMs = 8000): Promise<{
  ok: true; stdout: string;
} | { ok: false; error: string }> {
  return new Promise((resolve) => {
    const proc = spawn('git', args, { cwd });
    // Decoded once at the end, not per chunk: a pipe chunk (64 KB) can end in
    // the middle of a multi-byte character, and decoding the halves apart
    // turns it into U+FFFD. A Hindi or Chinese file name in a large status
    // then names a file that doesn't exist, and an unchanged file shows a
    // changed line in its diff.
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    const timer = setTimeout(() => {
      try { proc.kill('SIGKILL'); } catch { /* noop */ }
    }, timeoutMs);
    proc.stdout.on('data', (d: Buffer) => { out.push(d); });
    proc.stderr.on('data', (d: Buffer) => { err.push(d); });
    proc.on('error', e => {
      clearTimeout(timer);
      resolve({ ok: false, error: e.message });
    });
    proc.on('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve({ ok: true, stdout: Buffer.concat(out).toString('utf8') });
      else resolve({ ok: false, error: Buffer.concat(err).toString('utf8').trim() || `git exited ${code}` });
    });
  });
}

export interface GitBranchInfo {
  current: string | null;
  detached: boolean;
}
export async function getBranch(cwd: string): Promise<GitBranchInfo | { error: string }> {
  const head = await runGit(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (!head.ok) return { error: head.error };
  const name = head.stdout.trim();
  if (name === 'HEAD') return { current: null, detached: true };
  return { current: name, detached: false };
}

/** Best-effort detect: is `cwd` actually a git repo? */
export async function isRepo(cwd: string): Promise<boolean> {
  const res = await runGit(cwd, ['rev-parse', '--is-inside-work-tree']);
  return res.ok && res.stdout.trim() === 'true';
}
