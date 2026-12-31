/** A git diff as the Changes view shows it. */
export interface DiffLine { kind: 'add' | 'del' | 'same' | 'hunk'; text: string }
export interface DiffFile { path: string; state: 'new' | 'deleted' | 'changed'; binary: boolean; added: number; removed: number; lines: DiffLine[] }

export interface ProjectCommit { hash: string; subject: string; author: string; at: number }
export type ProjectChanges =
  | { ok: false; why: 'no-project' | 'no-folder' | 'no-git' | 'failed'; error?: string }
  | { ok: true; branch: string | null; files: DiffFile[]; commits: ProjectCommit[]; cut: boolean };

/** Lines kept per file; the rest is left out and said so. */
export const MAX_FILE_LINES = 2000;

/** Git quotes a path with special characters: "a/caf\303\251.txt". */
function unquote(p: string): string {
  if (!p.startsWith('"')) return p.replace(/\t$/, '');
  const bytes: number[] = [];
  const s = p.slice(1, p.lastIndexOf('"'));
  const esc: Record<string, number> = { n: 10, t: 9, r: 13, '"': 34, '\\': 92, a: 7, b: 8, f: 12, v: 11 };
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '\\') { bytes.push(...new TextEncoder().encode(s[i])); continue; }
    const oct = /^[0-7]{3}/.exec(s.slice(i + 1));
    if (oct) { bytes.push(parseInt(oct[0], 8)); i += 3; } else { bytes.push(esc[s[i + 1]] ?? s.charCodeAt(i + 1)); i++; }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}
const side = (p: string): string | null => { const u = unquote(p); return u === '/dev/null' ? null : u.replace(/^[ab]\//, ''); };

/** Reads `git diff` output. Lines are counted by each hunk's own header, so a removed line that reads "-- x" is never taken for a file header. */
export function parseDiff(text: string): DiffFile[] {
  const out: DiffFile[] = [];
  let f: DiffFile | null = null;
  let oldLeft = 0; let newLeft = 0;
  for (const line of text.split('\n')) {
    if (f && (oldLeft > 0 || newLeft > 0)) {
      const c = line[0];
      if (c === '\\') continue;
      const kind = c === '+' ? 'add' : c === '-' ? 'del' : 'same';
      if (kind !== 'add') oldLeft--;
      if (kind !== 'del') newLeft--;
      if (kind === 'add') f.added++;
      if (kind === 'del') f.removed++;
      if (f.lines.length < MAX_FILE_LINES) f.lines.push({ kind, text: line.slice(1).replace(/\r$/, '') });
      continue;
    }
    if (line.startsWith('diff --git ')) {
      // The two names here are the same for a change without content (a mode or an empty file); ---/+++ and rename lines correct it.
      const both = line.slice('diff --git '.length);
      const guess = both.startsWith('"') ? both.slice(0, both.indexOf('"', 1) + 1) : both.slice(0, (both.length - 1) / 2);
      f = { path: side(guess) ?? guess, state: 'changed', binary: false, added: 0, removed: 0, lines: [] };
      out.push(f);
      continue;
    }
    if (!f) continue;
    if (line.startsWith('new file mode')) f.state = 'new';
    else if (line.startsWith('deleted file mode')) f.state = 'deleted';
    else if (line.startsWith('rename to ')) f.path = unquote(line.slice(10));
    else if (line.startsWith('--- ') || line.startsWith('+++ ')) f.path = side(line.slice(4)) ?? f.path;
    else if (line.startsWith('Binary files ')) f.binary = true;
    else {
      const h = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@(.*)$/.exec(line);
      if (h) {
        oldLeft = h[1] === undefined ? 1 : Number(h[1]);
        newLeft = h[2] === undefined ? 1 : Number(h[2]);
        if (f.lines.length < MAX_FILE_LINES) f.lines.push({ kind: 'hunk', text: h[3].trim() });
      }
    }
  }
  return out;
}

/** A file git does not know yet, as all new lines. */
export function newFileDiff(path: string, content: string): DiffFile {
  const lines = content.replace(/\r?\n$/, '').split(/\r?\n/);
  const empty = content === '';
  return {
    path, state: 'new', binary: false, added: empty ? 0 : lines.length, removed: 0,
    lines: empty ? [] : lines.slice(0, MAX_FILE_LINES).map((text) => ({ kind: 'add' as const, text }))
  };
}
