import { lstat, realpath, stat } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { constants, existsSync } from 'node:fs';
import { openNoFollowAsync } from './noFollow';
import { basename, dirname, isAbsolute, join, normalize, posix, relative, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { imageMimeForExtension } from '../shared/imageTypes';
import { NAME_ENDINGS, OPEN_EXTENSIONS, TAB_EXTENSIONS, extensionOf, isNameSpan, kindOf, type AskFileVerdict } from '../shared/askFiles';
import { isSameOrInside } from './pathInside';
import { RESEARCH_ID } from '../shared/research';

/**
 * Lexical containment — pure string math, no filesystem access.
 *
 * PRIVATE on purpose. On its own this is NOT a containment guarantee: `resolve`,
 * `normalize` and `relative` know nothing about symlinks, while the read that
 * runs afterwards is resolved by the kernel, which follows them. `safeResolve`
 * is the guard every consumer must use.
 */
function lexicalJoin(root: string, rel: string): { absRoot: string; absPath: string } | null {
  const absRoot = resolve(root);
  const absPath = isAbsolute(rel) ? normalize(rel) : resolve(absRoot, rel);
  if (!isSameOrInside(absRoot, absPath)) return null;
  return { absRoot, absPath };
}

/**
 * Canonicalize `absPath` and re-check containment against the canonical root.
 *
 * `realpath` throws ENOENT for a path that does not exist yet — which is normal
 * for a write that creates a file — so the deepest EXISTING ancestor is
 * canonicalized and the not-yet-existing tail is re-attached to it. That keeps
 * "create a new file in a real workspace directory" working while still pinning
 * every existing component to where it actually lives on disk.
 */
async function canonicalize(realRoot: string, absPath: string): Promise<string | null> {
  let probe = absPath;
  const tail: string[] = [];
  for (;;) {
    try {
      const real = await realpath(probe);
      const full = tail.length ? resolve(real, ...tail) : real;
      if (!isSameOrInside(realRoot, full)) return null;
      return full;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return null;
      const parent = dirname(probe);
      if (parent === probe) return null;      // walked past the filesystem root
      tail.unshift(basename(probe));
      probe = parent;
    }
  }
}

/**
 * True if any component of `absPath` below `realRoot` is a symlink.
 *
 * Runs on the CANONICALIZED path, so every link that `realpath` could resolve is
 * already gone by the time it walks — which is exactly why an in-workspace link
 * to an existing in-workspace target is followed rather than refused.
 *
 * What is left for it to catch is the DANGLING link, and that is load-bearing: a
 * link whose target does not exist yet makes `realpath` throw ENOENT, so
 * canonicalization treats it as a to-be-created name and lets it through. A write
 * then follows the link and creates the file at its EXTERNAL target. An `lstat`
 * walk sees the link itself and refuses it regardless of where it points.
 */
async function hasSymlinkComponent(realRoot: string, absPath: string): Promise<boolean> {
  let cur = realRoot;
  for (const part of relative(realRoot, absPath).split(sep).filter(Boolean)) {
    cur = resolve(cur, part);
    try {
      if ((await lstat(cur)).isSymbolicLink()) return true;
    } catch (e) {
      // Nothing there yet — the rest of the path cannot exist either, so there is
      // no link left to find. Anything else is unreadable metadata: fail closed.
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false;
      return true;
    }
  }
  return false;
}

/**
 * Confines `rel` inside `root` and returns the CANONICAL absolute path, or null
 * on violation.
 *
 * Exported so other main-process modules (e.g. git.ts) validate caller-supplied
 * relative paths against a workspace root with the SAME guard — there is exactly
 * one path-escape policy in the app and it lives here.
 *
 * Async because containment cannot be decided without touching the filesystem.
 *
 * The boundary is the WORKSPACE, not "no symlinks at all". A link whose target
 * exists and is itself inside the workspace is followed, and what comes back is
 * the canonical path of that target — it reaches nothing the caller could not
 * already reach by its real name, and refusing it would make an ordinary
 * `node_modules` or monorepo checkout unbrowsable. What is refused is a link that
 * leaves the workspace, and a DANGLING link, whose target does not exist yet and
 * so cannot be proven to land inside it.
 */
export async function safeResolve(root: string, rel: string): Promise<string | null> {
  const lex = lexicalJoin(root, rel);
  if (!lex) return null;
  let realRoot: string;
  try {
    realRoot = await realpath(lex.absRoot);
  } catch {
    return null;
  }
  return confineCanonical(realRoot, lex.absPath);
}

/** The second half of `safeResolve`, for a caller that has already run
 *  `realpath` on the root (askFileVerdict checks many paths against the same
 *  roots). `absPath` must have passed `lexicalJoin` against that root. */
async function confineCanonical(realRoot: string, absPath: string): Promise<string | null> {
  const abs = await canonicalize(realRoot, absPath);
  if (!abs) return null;
  if (await hasSymlinkComponent(realRoot, abs)) return null;
  return abs;
}

/**
 * Open-time guards, so containment does not depend on the path still meaning the
 * same thing between the check above and the open below.
 *
 * The open refuses a link as the final component on every platform
 * (openNoFollowAsync: O_NOFOLLOW where the kernel has it, and on Windows a look
 * before and after the open). O_NONBLOCK keeps a FIFO from parking the open (and
 * with it the IPC call and the renderer's loading state) forever; it is
 * POSIX-only, and Windows has no FIFO a folder can hold.
 */
const READ_FLAGS = constants.O_RDONLY | (constants.O_NONBLOCK | 0);

/**
 * Open a path that `safeResolve` has ALREADY cleared, for reading.
 *
 * Exported, and the only way any main-process module opens a confined path,
 * because clearing a path and reading it are two separate resolutions: the guard
 * inspects the path, and then the kernel looks it up again at open time. Whatever
 * replaces the final component in between is what the read actually gets, so the
 * open has to refuse it on its own — a caller that reaches for a plain `readFile`
 * after `safeResolve` has no final-component protection at all.
 *
 * Callers still have to check `fstat` THROUGH the returned handle (not `stat` on
 * the path, which resolves it a third time) before trusting what they opened.
 */
export function openForRead(abs: string): Promise<FileHandle> {
  return openNoFollowAsync(abs, READ_FLAGS);
}

const MAX_READ_BYTES = 2 * 1024 * 1024; // 2 MB

export async function readFileText(root: string, rel: string): Promise<{
  ok: true; content: string; path: string; size: number;
} | { ok: false; error: string }> {
  const abs = await safeResolve(root, rel);
  if (!abs) return { ok: false, error: 'path escapes root' };
  let fh;
  try {
    fh = await openForRead(abs);
    const s = await fh.stat();
    if (!s.isFile()) return { ok: false, error: 'not a regular file' };
    if (s.size > MAX_READ_BYTES) {
      return { ok: false, error: `file too large (${(s.size / 1024 / 1024).toFixed(1)} MB)` };
    }
    const buf = await fh.readFile();
    // Reject obvious binary files based on null-byte sniff
    if (buf.includes(0)) return { ok: false, error: 'binary file (not displayable)' };
    return { ok: true, content: buf.toString('utf8'), path: abs, size: s.size };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  } finally {
    await fh?.close().catch(() => {});
  }
}

/**
 * Ceiling for the BINARY read. Deliberately larger than MAX_READ_BYTES (2 MB):
 * that cap is for text, and applying it to images would reject the exact files
 * people want to look at — a retina screenshot of a full 5K display is
 * routinely 3–6 MB. 10 MB covers real
 * screenshots and design assets while still refusing to hand the renderer a
 * video-sized payload over structured clone.
 */
const MAX_BINARY_READ_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * Read a file as raw BYTES, confined to `root` by the same `safeResolve` guard as
 * every other fs entry point here.
 *
 * Exists because the text path deliberately refuses binary content (the
 * null-byte sniff in readFileText), which would leave a PNG in an agent's
 * workspace unviewable inside the app. The renderer cannot reach the file
 * itself: the CSP is `default-src 'self'` with no `file:` source and
 * there is no registered file protocol, so `<img src="file://…">` silently
 * fails. Bytes therefore have to travel over IPC, and the renderer turns them
 * into a `blob:` URL (already allowed by `img-src`).
 *
 * NEVER reads unbounded: the size is checked from stat BEFORE opening, and
 * re-checked against the bytes actually read so a file that grows between the
 * two calls can't slip past the cap.
 */
export async function readFileBinary(root: string, rel: string, maxBytes = MAX_BINARY_READ_BYTES): Promise<{
  ok: true; bytes: Uint8Array<ArrayBuffer>; mime: string; path: string; size: number;
} | { ok: false; error: string }> {
  const abs = await safeResolve(root, rel);
  if (!abs) return { ok: false, error: 'path escapes root' };
  let fh;
  try {
    fh = await openForRead(abs);
    const s = await fh.stat();
    // Directories and FIFOs are the trap here: readFile on a directory throws
    // (fine) but on a FIFO it BLOCKS forever with no size to check against, which
    // would hang the IPC call and, with it, the renderer's loading state.
    if (!s.isFile()) return { ok: false, error: 'not a regular file' };
    if (s.size > maxBytes) {
      return { ok: false, error: `file too large (${(s.size / 1024 / 1024).toFixed(1)} MB)` };
    }
    const buf = await fh.readFile();
    if (buf.byteLength > maxBytes) {
      // The file grew between stat and read. Rare, but the cap is a memory
      // guarantee for the renderer, not an advisory.
      return { ok: false, error: 'file grew past the size limit while reading' };
    }
    // COPY into a freshly-allocated Uint8Array instead of forwarding the Buffer.
    // Node serves small reads out of a shared 8 KB Buffer pool, so a pooled
    // Buffer is a VIEW onto memory that also holds unrelated recently-read
    // bytes; structured-clone carries the whole backing ArrayBuffer across the
    // IPC boundary, not just the view. Copying keeps the renderer's payload
    // exactly the file and nothing else.
    const bytes = new Uint8Array(buf.byteLength);
    bytes.set(buf);
    return {
      ok: true,
      bytes,
      mime: imageMimeForExtension(extensionOf(abs)) ?? 'application/octet-stream',
      path: abs,
      size: s.size
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  } finally {
    await fh?.close().catch(() => {});
  }
}

/**
 * Expand a leading `~` to the user's home dir and return an absolute, normalized
 * path. SYNC on purpose — every consumer (spawn guards, cwd validation, config
 * writes) is synchronous.
 *
 * Only a SHELL expands `~`; Node's `fs`/`child_process` treat it as a literal
 * directory name, so a user-typed `~/dev/foo` fails every existsSync/statSync and
 * dies with `cwd does not exist`. This is applied at INGESTION (project add,
 * `pty:spawn`) so the registry only ever stores an ABSOLUTE cwd, with
 * defense-in-depth at the consumers.
 *
 * Non-tilde absolute paths are returned resolved/normalized. Anything that is
 * still RELATIVE after expansion is returned untouched (trimmed) so callers keep
 * their own "not-absolute" errors instead of it being silently resolved against
 * the Electron process cwd. Empty input passes straight through. Windows paths
 * (`C:\…`, UNC) are unaffected — they never start with `~`.
 */
export function expandTilde(p: string): string {
  if (typeof p !== 'string') return p;
  const t = p.trim();
  if (!t) return p;
  let out = t;
  if (t === '~') out = homedir();
  else if (t.startsWith('~/') || t.startsWith('~\\')) out = join(homedir(), t.slice(2));
  if (!isAbsolute(out)) return t;
  return resolve(out);
}

/**
 * Normalize the hive home and its recent-list in one place (#140).
 *
 * Onboarding SUGGESTS `~/HarnessAgents` in a free-text field, so the single most
 * common setup path — accept the default, press Finish — used to persist a literal
 * `~`. Finish immediately creates that directory, and Node's mkdir has no concept
 * of `~`: it tried to create a folder literally named "~" and died with
 * `ENOENT: no such file or directory, mkdir '~/HarnessAgents'`, wedging the wizard
 * on its last step. Expanding at the config-write boundary means every downstream
 * reader — mkdir, the hive root, the launch picker — sees one absolute path.
 *
 * `prior` is normalized too: entries written before this existed would otherwise
 * let the launch picker hand a stale `~/…` string straight back and reintroduce
 * the same failure. Deduped against the new home, newest first, capped.
 */
export function normalizeHiveHome(
  home: string,
  prior: readonly string[] = [],
  cap = 8
): { home: string; recentHives: string[] } {
  const abs = expandTilde(home);
  const seen = new Set<string>([abs]);
  const recentHives = [abs];
  for (const h of prior) {
    if (typeof h !== 'string' || !h.trim()) continue;
    const e = expandTilde(h);
    if (seen.has(e)) continue;
    seen.add(e);
    recentHives.push(e);
  }
  return { home: abs, recentHives: recentHives.slice(0, cap) };
}

/** True when looking at `p` would reach another machine: a Windows share
 *  (`\\host\share`, `//host/share`, `\\.\`), whose stat opens an SMB session
 *  that can send the user's Windows sign-in hash, or a macOS or Linux automount
 *  (`/net/host/...`, `/Network/...`), whose stat makes the computer contact
 *  that host. Paths reaching statAbs come from agent text, which can carry an
 *  email or a web page, so they never leave this computer (PR 687 review,
 *  2026-11-06). `\\?\C:\...` is a local long path and stays allowed. */
export function isNetworkPath(p: string, platform: string = process.platform): boolean {
  if (typeof p !== 'string') return false;
  const s = p.trim();
  if (/^[\\/]{2}/.test(s)) {
    return !(platform === 'win32' && /^[\\/]{2}\?[\\/][A-Za-z]:[\\/]/.test(s));
  }
  if (platform === 'win32') return false;
  // A Mac disk ignores case by default, so /NET/host reaches /net too. Since
  // Catalina the automounts live on the data volume and /net only points there,
  // so /System/Volumes/Data/net/host reaches the host the same way (PR 687
  // review, 2026-11-12).
  const n = posix.normalize(s).replace(/^\/system\/volumes\/data(?=\/|$)/i, '') || '/';
  return /^\/(net|network)(\/|$)/i.test(n);
}

/** Path checks from agent text that may wait on the disk at once. Node's file
 *  thread pool has 4 threads and a stat cannot be cancelled, so a stat on a
 *  share gone stale can hold its thread for minutes. With this cap, ⌘-clicks
 *  and link hovers on such a share always leave a thread free for the rest of
 *  the app's file reads and writes (config saves, card files, attachments). */
export const MAX_PATH_CHECKS = 3;

/** An error a check that was never made rejects with: `code` says why. */
function notChecked(code: 'ENETPATH' | 'EBUSY', why: string): NodeJS.ErrnoException {
  return Object.assign(new Error(why), { code });
}

/** Runs `look` for a path at most `max` at a time; a second check for a path
 *  already being looked at joins it. Past the cap it rejects with EBUSY at
 *  once rather than queueing behind stats that may never return. */
export function pathCheckLimiter<T>(look: (abs: string) => Promise<T>, max = MAX_PATH_CHECKS): (abs: string) => Promise<T> {
  const running = new Map<string, Promise<T>>();
  return (abs) => {
    const already = running.get(abs);
    if (already) return already;
    if (running.size >= max) return Promise.reject(notChecked('EBUSY', 'too many path checks waiting'));
    let p: Promise<T>;
    try { p = Promise.resolve(look(abs)); } catch (e) { p = Promise.reject(e); }
    const done = p.finally(() => { running.delete(abs); });
    running.set(abs, done);
    return done;
  };
}

const statLimited = pathCheckLimiter((abs: string) => stat(abs));

/** Existence/metadata check for an ABSOLUTE path (v0.3.4 — backs the terminal
 *  ⌘-click markdown flow). `~/` is expanded here (the renderer doesn't know
 *  the home dir). Read-only metadata: returns whether a regular file exists and
 *  the normalized absolute path; never file contents.
 *
 *  "Not there" (exists false) only when the disk says so: ENOENT or ENOTDIR. A
 *  check it could not make rejects, so a caller never reads it as a miss and
 *  falls back to another file, such as the one file name inside a quoted path
 *  (PR 687 review, 2026-11-13):
 *  - a network path is never looked at (isNetworkPath) and rejects ENETPATH;
 *  - past MAX_PATH_CHECKS waiting at once it rejects EBUSY;
 *  - no permission, or a share timing out, rejects with the disk's error. */
export async function statAbs(p: string): Promise<{ exists: boolean; isFile: boolean; path: string }> {
  if (isNetworkPath(p)) throw notChecked('ENETPATH', 'a network path is not looked at');
  const abs = expandTilde(p);
  if (!isAbsolute(abs)) return { exists: false, isFile: false, path: p };
  if (isNetworkPath(abs)) throw notChecked('ENETPATH', 'a network path is not looked at');
  try {
    const s = await statLimited(abs);
    return { exists: true, isFile: s.isFile(), path: abs };
  } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return { exists: false, isFile: false, path: abs };
    throw e;
  }
}

/** The registry fields `askFileRootsFor` reads. */
export interface AskFileAgent {
  cwd?: string;
  isGod?: boolean;
  isAssistant?: boolean;
}

/**
 * Where an Ask me question's files may be found and opened
 * (docs/designs/ask-me-open-file.md): the office folder, then the folder of the
 * team member who raised the question, the card's assignee, and every other
 * team member. Michael and his assistant are not team members here, the same
 * rule as the folder access layout, so their folders never widen Open; nor
 * does Research's desk, which holds raw web pages (red team, third ship). Ids
 * the registry does not know are dropped; each folder appears once.
 */
export function askFileRootsFor(
  office: string | undefined,
  agents: Record<string, AskFileAgent | undefined>,
  who: unknown
): string[] {
  const w = (who ?? {}) as { raisedBy?: unknown; assignee?: unknown };
  const member = (id: unknown): id is string => {
    const a = typeof id === 'string' ? agents[id] : undefined;
    return !!a && !a.isGod && !a.isAssistant && id !== RESEARCH_ID;
  };
  const first = [w.raisedBy, w.assignee].filter(member);
  const ids = [...first, ...Object.keys(agents).filter((id) => member(id) && !first.includes(id))];
  const roots = [office, ...ids.map((id) => agents[id]?.cwd)]
    .filter((r): r is string => typeof r === 'string' && !!r.trim())
    .map((r) => expandTilde(r));
  return [...new Set(roots)];
}

/** A root with its canonical path worked out once (null: unusable). */
export interface AskFileRoot {
  root: string;
  real: string | null;
}

/** Runs `realpath` once per root, so a batch of verdicts shares the work. */
export async function resolveAskFileRoots(roots: readonly string[]): Promise<AskFileRoot[]> {
  return Promise.all(roots.map(async (root) => {
    if (!root || !isAbsolute(root)) return { root, real: null };
    try { return { root, real: await realpath(resolve(root)) }; } catch { return { root, real: null }; }
  }));
}

/**
 * What Open may do with a file an Ask me question names
 * (docs/designs/ask-me-open-file.md). The path is agent written, so it opens in
 * the owner's default app only when `safeResolve` places it inside one of
 * `roots` (the office folder, then team members' folders) AND the canonical
 * path it lands on is a regular file with an extension on OPEN_EXTENSIONS. A
 * link named `notes.md` that resolves to `Tool.app` is judged as the app.
 * Anything else inside a root is only shown in Finder; a path outside every
 * root, or not found, is missing.
 * `roots` may come from `resolveAskFileRoots` when many paths are checked.
 */
export async function askFileVerdict(
  pathText: string,
  roots: readonly string[] | readonly AskFileRoot[]
): Promise<{ verdict: AskFileVerdict; path: string; tab: boolean; root?: string; real?: string }> {
  const resolved = roots.length && typeof roots[0] === 'string'
    ? await resolveAskFileRoots(roots as readonly string[])
    : roots as readonly AskFileRoot[];
  const p = expandTilde(pathText.trim());
  if (!p || p.includes('\0')) return { verdict: 'missing', path: pathText, tab: false };
  for (const { root, real } of resolved) {
    if (!root || !isAbsolute(root)) continue;
    let rel = p;
    if (isAbsolute(p)) {
      // Against the root as written, then as it resolves: an office reached
      // through a link is named either way.
      const inside = (base: string): string | null => {
        return isSameOrInside(base, normalize(p)) ? relative(base, normalize(p)) : null;
      };
      const r = inside(resolve(root)) ?? (real ? inside(real) : null);
      if (r === null) continue;
      rel = r;
    }
    // safeResolve(root, rel), with the root's realpath taken from the batch.
    const lex = lexicalJoin(root, rel);
    if (!lex || !real) continue;
    const abs = await confineCanonical(real, lex.absPath);
    if (!abs) continue;
    let st;
    try { st = await stat(abs); } catch { continue; }
    const file = st.isFile();
    return {
      verdict: file && OPEN_EXTENSIONS.has(extensionOf(abs)) ? 'open' : 'reveal',
      path: abs,
      // The office can show it in a tab (docs/designs/open-file-tab.md, R3),
      // judged on the canonical path like the verdict.
      tab: file && TAB_EXTENSIONS.has(extensionOf(abs)),
      root,
      real
    };
  }
  // Outside every root, or behind a link that leaves it: agent text never
  // opens or shows anything there (Codex adversarial review, 2026-10-05).
  const first = resolved.find(({ root }) => root && isAbsolute(root));
  return { verdict: 'missing', path: isAbsolute(p) || !first ? p : resolve(first.root, p), tab: false };
}

/** What a file tab gets back (docs/designs/open-file-tab.md). */
export type AskFileRead =
  | { ok: true; path: string; root: string; real: string; kind: 'markdown' | 'text' | 'json' | 'csv' | 'sheet' | 'image' | 'document'; text?: string; bytes?: Uint8Array<ArrayBuffer>; mime?: string; size: number }
  | { ok: false; error: 'not found' | 'too large' | 'unreadable' };

/**
 * A file named without its ending, such as `First contact follow up draft
 * 2026-10-19` for the `.md` in the Sales folder (owner, 2026-10-19): each
 * ending in NAME_ENDINGS is tried in turn, through the same folder check as
 * any named file, and the first that exists wins. Null when none does, so the
 * name stays plain text.
 */
export async function askFileByName(
  name: string,
  roots: readonly AskFileRoot[]
): Promise<{ verdict: AskFileVerdict; path: string; tab: boolean } | null> {
  if (!isNameSpan(name)) return null;
  // Every ending is checked at once; the first in NAME_ENDINGS order wins.
  const all = await Promise.all(NAME_ENDINGS.map((ext) => askFileVerdict(`${name.trim()}.${ext}`, roots)));
  const v = all.find((x) => x.verdict !== 'missing');
  return v ? { verdict: v.verdict, path: v.path, tab: v.tab } : null;
}

/**
 * Read a file an Ask me question or a reply names, for its tab. The same check
 * as Open runs first (`askFileVerdict`: inside the office or a team member's
 * folder, canonical path, no link leaving it), and only kinds a tab can show
 * are read: text up to 2 MB, images up to 10 MB, through the root-confined
 * readers. Anything outside the folders reads as not found, like the chip.
 * A Word, Excel, PowerPoint or PDF file shows its words: `documentText` pulls
 * them out, in a process of its own, as the file may come from outside.
 */
export async function readAskFile(
  pathText: string,
  roots: readonly string[] | readonly AskFileRoot[],
  documentText?: (path: string) => Promise<string | null>
): Promise<AskFileRead> {
  const v = await askFileVerdict(pathText, roots);
  if (v.verdict === 'missing' || !v.tab || !v.real) return { ok: false, error: 'not found' };
  const rel = relative(v.real, v.path);
  const kind = kindOf(v.path);
  const root = v.root ?? v.real;
  if (kind === 'image') {
    const r = await readFileBinary(v.real, rel);
    if (!r.ok) return { ok: false, error: /too large|grew past/.test(r.error) ? 'too large' : 'unreadable' };
    return { ok: true, path: r.path, root, real: v.real, kind, bytes: r.bytes, mime: r.mime, size: r.size };
  }
  if (kind === 'word' || kind === 'excel' || kind === 'powerpoint' || kind === 'pdf') {
    const text = await documentText?.(v.path).catch(() => null);
    if (!text) return { ok: false, error: 'unreadable' };
    const size = Buffer.byteLength(text);
    if (size > MAX_READ_BYTES) return { ok: false, error: 'too large' };
    // A workbook's text is its sheets as tab-separated rows (docText.ts),
    // which the tab shows as a table per sheet (owner, 2026-12-01: as one
    // block of monospace a CRM's long cells wrapped across every column).
    return { ok: true, path: v.path, root, real: v.real, kind: kind === 'excel' ? 'sheet' : 'document', text, size };
  }
  const r = await readFileText(v.real, rel);
  if (!r.ok) return { ok: false, error: /too large/.test(r.error) ? 'too large' : /ENOENT|escapes/.test(r.error) ? 'not found' : 'unreadable' };
  const tabKind = kind === 'markdown' || kind === 'json' || kind === 'csv' ? kind : 'text';
  return { ok: true, path: r.path, root, real: v.real, kind: tabKind, text: r.content, size: r.size };
}

/** A folder macOS treats as an app or a package, by its ending or by an app's
 *  insides: opening one launches it, so it is shown instead (owner, D12). */
const PACKAGE_DIR_RE = /\.(app|appex|bundle|framework|plugin|prefpane|kext|xpc|saver|qlgenerator|mdimporter|pkg|mpkg|workflow|action|service|scptd|pages|numbers|key|rtfd|photoslibrary|logicx|band|playground|xcodeproj|xcworkspace|xcarchive|dsym)$/i;
export function isPackageDir(dir: string): boolean {
  if (PACKAGE_DIR_RE.test(dir.replace(/[\\/]+$/, ''))) return true;
  return ['Contents/Info.plist', 'Contents/MacOS'].some((f) => existsSync(join(dir, f)));
}
