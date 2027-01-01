/**
 * Files an Ask me question names (docs/designs/ask-me-open-file.md; owner,
 * 2026-10-04: a question that asks the owner to review a saved file should open
 * it, not leave them hunting for the path).
 *
 * Michael writes paths as code spans, and also amounts, emails and domains, so
 * only a span ending in a known file extension counts (eng review R1): a "dot
 * and a short ending" rule matched 37 non-files of 54 spans in a real ledger
 * (`$1,234.50`, `billing@example.com`, `example-client.com`).
 *
 * Shared by the renderer (rows and their kind word) and main, which decides on
 * its own whether a file opens (OPEN_EXTENSIONS) and never trusts the renderer.
 */
import { ownValue } from './ownValue';

/** Extensions that make a code span a file row. */
const DETECT_EXTENSIONS = new Set([
  'md', 'markdown', 'txt', 'csv', 'tsv', 'xlsx', 'xls', 'docx', 'pptx', 'pdf',
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'json', 'zip'
]);

/** Documents that open in the owner's default app (design D1). No format here
 *  can carry Office macros, so `xls` only shows in Finder (eng review R2); any
 *  other file is shown in Finder too. */
export const OPEN_EXTENSIONS: ReadonlySet<string> = new Set([
  'md', 'markdown', 'txt', 'csv', 'tsv', 'xlsx', 'docx', 'pptx', 'pdf',
  'png', 'jpg', 'jpeg', 'gif', 'webp'
]);

/** A filesystem path's extension, lower case, or '' without one. Only the
 *  last segment counts (split on / and \), a leading dot is a name and not an
 *  extension (`.env`), and `?` or `#` stay part of the name: they are legal in
 *  file names. Shared by Ask me, terminal path tokens and main's file checks;
 *  a URL uses `urlExtensionOf` (imageTypes.ts). */
export function extensionOf(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** Whether a code span reads as a file path. */
export function isFileSpan(span: string): boolean {
  const s = span.trim();
  if (!s || s.startsWith('$') || s.includes('@') || /[\r\n`]/.test(s)) return false;
  return DETECT_EXTENSIONS.has(extensionOf(s));
}

/** Whether a code span reads as a folder (owner, 2026-11-02: an ask saying
 *  where to save files listed its folders as raw paths): a full path whose last
 *  part has no ending, with two parts at least after a leading `/`, so a slash
 *  command such as `/compact` stays code. Main decides whether it is a folder
 *  inside the office; anything else stays as written (FileText). */
export function isFolderSpan(span: string): boolean {
  const s = span.trim();
  if (!s || s.startsWith('$') || s.includes('@') || /[\r\n`]/.test(s) || !isAbsolutePathText(s)) return false;
  const parts = s.split(/[\\/]/).filter((p) => p && p !== '~' && !/^[A-Za-z]:$/.test(p));
  if (!parts.length || (s.startsWith('/') && parts.length < 2)) return false;
  return extensionOf(s.replace(/[\\/]+$/, '')) === '';
}

/** A folder chip's name: the folder's own name, dots and all. */
export function folderTitle(path: string): string {
  return path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? path;
}

/** Files a tab can show inside the office (docs/designs/open-file-tab.md, R3):
 *  Markdown, text, JSON, CSV and images, and the words of a Word, Excel,
 *  PowerPoint or PDF file (R3a); the tab's Open in app button still reaches the
 *  file itself. JSON is here but not on OPEN_EXTENSIONS: it reads in a tab and
 *  never launches an app. */
export const TAB_EXTENSIONS: ReadonlySet<string> = new Set([
  'md', 'markdown', 'txt', 'json', 'csv', 'tsv', 'png', 'jpg', 'jpeg', 'gif', 'webp',
  'docx', 'xlsx', 'pptx', 'pdf'
]);

/** A full path written in plain text (open-file-tab.md, R1): it starts with
 *  `/`, `~/` or a drive letter, and is not the tail of a URL, a word or a
 *  relative path (nothing path-like or word-like right before it). It stops at
 *  the first space, quote or bracket, so a path with spaces needs backticks. */
const PLAIN_PATH = /(?<![\w:/.~\\$@-])(?:~[\\/]|\/|[A-Za-z]:[\\/])[^\s`'"<>()[\]{}|*]+/g;

/** Sentence punctuation after a path belongs to the sentence. */
const TRAILING_PUNCTUATION = /[.,;:!?]+$/;

/** Whether text is a full path (not one relative to a folder). */
export function isAbsolutePathText(s: string): boolean {
  return /^(?:~[\\/]|\/|[A-Za-z]:[\\/])/.test(s);
}

/** The full paths with a known file ending that plain text names, with where
 *  each starts and ends in `text`. */
export function plainFilePaths(text: string): Array<{ path: string; start: number; end: number }> {
  const out: Array<{ path: string; start: number; end: number }> = [];
  for (const m of text.matchAll(PLAIN_PATH)) {
    const path = m[0].replace(TRAILING_PUNCTUATION, '');
    if (!DETECT_EXTENSIONS.has(extensionOf(path))) continue;
    out.push({ path, start: m.index ?? 0, end: (m.index ?? 0) + path.length });
  }
  return out;
}

/** A link to a full file path with spaces, written without the <angle
 *  brackets> Markdown needs for that ("[the form](/Users/me/Email
 *  attachments/Compliance Certification.pdf)"), so it showed as raw text
 *  (owner, 2026-11-12). The target must start like a full path, end in a
 *  known file ending right before the ")", and hold no brackets or newline.
 *  One class, the space checked after: two lazy runs around the space took
 *  seconds on a long line with no ")" (ship review, 2026-11-13). */
const SPACED_PATH_LINK = /\]\(((?:~[\\/]|\/|[A-Za-z]:[\\/])[^\n<>()]*)\)/g;

/** Such links given their angle brackets, so they parse as links (and become
 *  file chips) like any other. Code spans and fences are left as written. */
export function bracketSpacedPathLinks(text: string): string {
  if (!text.includes('](')) return text;
  return text
    .split(/(```[\s\S]*?```|`[^`\n]+`)/)
    .map((part, i) => (i % 2 === 1 ? part : part.replace(SPACED_PATH_LINK, (whole, target: string) =>
      /\s/.test(target) && DETECT_EXTENSIONS.has(extensionOf(target)) && !/\s$/.test(target) ? `](<${target}>)` : whole)))
    .join('');
}

/** Markdown backslash escapes undone (`\_` reads `_`): how a path written in
 *  plain text arrives in the parsed text, which the chip matches against. */
export function unescapeMarkdown(s: string): string {
  return s.replace(/\\([!-/:-@[-`{-~])/g, '$1');
}

/** The endings tried, in this order, for a file named without one (owner,
 *  2026-10-19): the documents a team writes most, then the rest the office
 *  can open. `zip` and `xls` are left out: neither ever opens. */
export const NAME_ENDINGS: readonly string[] = ['md', 'docx', 'xlsx', 'pdf', 'csv', 'txt', 'pptx', 'json', 'tsv', 'markdown', 'png', 'jpg', 'jpeg', 'gif', 'webp'];

/** At most this many names are looked up per text: each tries every ending. */
export const MAX_NAMES = 10;

/** Whether a code span may name a file without its ending, such as
 *  `First contact follow up draft 2026-10-19`: a few words with a letter, no
 *  known file ending, and nothing that reads as an amount, address, link or
 *  command. Only a file of that name in the office's folders makes it a chip. */
export function isNameSpan(span: string): boolean {
  const s = span.trim();
  if (s.length < 3 || s.length > 160 || isFileSpan(s)) return false;
  if (/^[$€£¥₹]|[@`\r\n]|:\/\/|^[-./~]|\.\.|\\/.test(s)) return false;
  return /\p{L}/u.test(s);
}

/** The code spans a text names that may be files without their ending, in
 *  order, each once, outside code fences (see askFilePaths). */
export function askFileNames(text: string): string[] {
  const prose = text.replace(/```[\s\S]*?```/g, (m) => ' '.repeat(m.length));
  const out: string[] = [];
  for (const m of prose.matchAll(/`([^`\n]+)`/g)) {
    const name = m[1].trim();
    if (isNameSpan(name) && !out.includes(name)) out.push(name);
    if (out.length >= MAX_NAMES) break;
  }
  return out;
}

/** The text with each found name's code span written as its file's path, so
 *  it draws as a chip like any other file. Code fences are left as they are.
 *  Every span is looked up, so only a name `found` holds itself counts: a span
 *  such as `constructor` or `toString` stays as written. */
export function withNamedFiles(text: string, found: Readonly<Record<string, string>>): string {
  if (!Object.keys(found).length) return text;
  return text.split(/(```[\s\S]*?```)/g).map((part, i) => (i % 2 ? part : part.replace(/`([^`\n]+)`/g, (m, inner: string) => {
    const path = ownValue(found, inner.trim());
    return path ? `\`${path}\`` : m;
  }))).join('');
}

export type AskFileKind = 'markdown' | 'text' | 'json' | 'csv' | 'excel' | 'word' | 'powerpoint' | 'pdf' | 'image' | 'file';

/** The kind word a row shows next to the name (design D6). */
export function kindOf(path: string): AskFileKind {
  const ext = extensionOf(path);
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  if (ext === 'txt') return 'text';
  if (ext === 'json') return 'json';
  if (ext === 'csv' || ext === 'tsv') return 'csv';
  if (ext === 'xlsx' || ext === 'xls') return 'excel';
  if (ext === 'docx') return 'word';
  if (ext === 'pptx') return 'powerpoint';
  if (ext === 'pdf') return 'pdf';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)) return 'image';
  return 'file';
}

/** The row's name: the file name without its folder or extension. */
export function fileTitle(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? path;
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/** What main found for one named path. */
export type AskFileVerdict = 'open' | 'reveal' | 'missing';

/** Main's full answer for one named path: the verdict, whether the office can
 *  show it in a tab (TAB_EXTENSIONS, inside the folders), and the path it
 *  really lands on, which keys the tab so two spellings of a file share one. */
export interface AskFileCheck {
  verdict: AskFileVerdict;
  tab: boolean;
  path: string;
}
