/**
 * Writes a file from outside a member's folder into it: one the owner attached
 * to an answer, or one a teammate handed over. Nothing here trusts its name: it
 * lands in one known subfolder, never replaces anything and is never executable.
 */

import { closeSync, constants, fstatSync, lstatSync, mkdirSync, readSync, realpathSync, rmSync, writeFileSync, type Stats } from 'node:fs';
import { openNoFollow } from './noFollow';
import { basename, join, resolve } from 'node:path';
import { isSameOrInside } from './pathInside';
import { extensionOf } from '../shared/askFiles';
import { cleanFolderName } from '../shared/folderName';

/** The biggest file copied for a member. */
export const ATTACHMENT_MAX_BYTES = 25 * 1024 * 1024;

/** Where files a teammate handed over from its own folder land, inside the
 *  receiving member's folder (agent-attach-files.md, teammate hand-off). */
export const TEAMMATE_FILES_FOLDER = 'From teammates';

/** Where files the owner attached to an Ask me answer land, inside the asking
 *  member's folder. A member reads only its own folders, so a path in the
 *  owner's Dropbox or Downloads was out of its reach (owner, 2026-12-07). */
export const OWNER_FILES_FOLDER = 'From the owner';

const COPIES_MAX = 50;

export class AttachmentSaveError extends Error {}

/** The file's name without its ending, safe on every system. */
export function attachmentStem(name: string): string {
  const base = basename(name.replace(/\\/g, '/')).replace(/\.[^.]*$/, '');
  return cleanFolderName(base, 'attachment');
}

/** The subfolder when it is a plain folder of the member's own, else null. A
 *  member's shell writes its folder, so a link here could lead anywhere. */
function plainAttachmentsDir(realFolder: string, sub: string): string | null {
  const dir = join(realFolder, sub);
  const st = lstatSync(dir);
  return st.isDirectory() && !st.isSymbolicLink() && realpathSync(dir) === dir ? dir : null;
}

/** The subfolder, made if need be. Refused when anything on the way is a link
 *  that leads out of the member's folder. */
function attachmentsDir(folder: string, sub: string): string {
  let real: string;
  try { real = realpathSync(folder); } catch { throw new AttachmentSaveError('Your folder could not be found.'); }
  const dir = join(real, sub);
  try {
    mkdirSync(dir, { recursive: true });
    if (plainAttachmentsDir(real, sub)) return dir;
  } catch (e) {
    throw new AttachmentSaveError(`The ${sub} folder could not be made: ${(e as NodeJS.ErrnoException).code ?? 'unknown error'}.`);
  }
  throw new AttachmentSaveError(`${sub} in your folder is not a plain folder, so nothing was saved.`);
}

/** Saves the bytes under a name of their own and returns its path. The same
 *  file saved again returns the first copy, so a retry leaves no duplicates. */
export function saveAttachmentFile(input: { folder: string; name: string; ending: string; bytes: Buffer; subfolder: string }): string {
  const dir = attachmentsDir(input.folder, input.subfolder);
  const stem = attachmentStem(input.name);
  for (let n = 1; n <= COPIES_MAX; n++) {
    const path = join(dir, `${stem}${n === 1 ? '' : ` (${n})`}${input.ending ? `.${input.ending}` : ''}`);
    let fd: number;
    try {
      // Exclusive and no following a link: nothing already there is touched.
      fd = openNoFollow(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw new AttachmentSaveError(`The file could not be saved: ${(e as NodeJS.ErrnoException).code ?? 'unknown error'}.`);
      try {
        const same = readPlainFile(path);
        if (same?.bytes.equals(input.bytes)) return path;
      } catch { /* try the next name */ }
      continue;
    }
    let failed: NodeJS.ErrnoException | undefined;
    try {
      writeFileSync(fd, input.bytes);
    } catch (e) { failed = e as NodeJS.ErrnoException; } finally { closeSync(fd); }
    if (failed) {
      // Half a file under this name would pass for the attachment.
      rmSync(path, { force: true });
      throw new AttachmentSaveError(`The file could not be saved: ${failed.code ?? 'unknown error'}.`);
    }
    return path;
  }
  throw new AttachmentSaveError(`Too many files with this name in your ${input.subfolder} folder.`);
}

/** A file's bytes and identity through one open handle. Null when it is not a
 *  plain file with one name. Never blocks: a named pipe with no writer would
 *  otherwise stop the whole app. */
function readPlainFile(path: string): { bytes: Buffer; st: Stats } | null {
  let fd: number;
  try { fd = openNoFollow(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0)); } catch { return null; }
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.nlink !== 1) return null;
    if (st.size > ATTACHMENT_MAX_BYTES) throw new AttachmentSaveError('That file is too big to send on.');
    const bytes = Buffer.alloc(st.size);
    let got = 0;
    while (got < st.size) {
      const n = readSync(fd, bytes, got, st.size - got, got);
      if (n === 0) break;
      got += n;
    }
    return { bytes: bytes.subarray(0, got), st };
  } finally { closeSync(fd); }
}

/**
 * Several files saved in order (teammate hand-off). The first one that can't
 * be saved stops the rest; those already saved stay where they are and are
 * named in the answer. Nothing is ever removed: the folder is the member's own,
 * and its shell can swap it for a link at any moment, so a delete by path could
 * reach a file outside it (review, ship 2026-11-17).
 */
export function saveFilesInOrder(input: { folder: string; subfolder: string; files: Array<{ name: string; ending: string; bytes: Buffer }> }): { paths: string[]; error?: string } {
  const paths: string[] = [];
  for (const f of input.files) {
    try {
      paths.push(saveAttachmentFile({ folder: input.folder, name: f.name, ending: f.ending, bytes: f.bytes, subfolder: input.subfolder }));
    } catch (e) {
      if (!(e instanceof AttachmentSaveError)) throw e;
      return { paths, error: e.message };
    }
  }
  return { paths };
}

/** Folders under the home folder that hold keys and logins: no file in them
 *  is copied for an agent, whoever attached it (ship review, 2026-12-07). */
export const SECRET_FOLDERS = ['.ssh', '.aws', '.gnupg', '.kube', '.docker', '.azure', join('.config', 'gcloud'), join('.config', 'gh')];

/**
 * Whether a file (by its real path) is one no agent may be handed: a login
 * file, anything in `folders` (the app's private folder, Claude's own) or in
 * a secret folder of `home`. Each is compared by its own path and its real
 * path, so a login file or folder that is itself a link is still caught.
 */
export function ownerFileRefused(input: { home: string; folders: ReadonlyArray<string>; files: ReadonlyArray<string> }): (realPath: string) => boolean {
  const both = (p: string): string[] => {
    const plain = resolve(p);
    try { return [plain, realpathSync(plain)]; } catch { return [plain]; }
  };
  const dirs = [...input.folders, ...SECRET_FOLDERS.map((d) => join(input.home, d))].flatMap(both);
  const files = input.files.flatMap(both);
  // Compared as paths, not strings: Windows ignores letter case.
  return (real) => [...files, ...dirs].some((p) => isSameOrInside(p, real));
}

/**
 * Files the owner attached to an Ask me answer, copied into the asking
 * member's own folder so the member can read them wherever the owner keeps
 * them (owner, 2026-12-07: statements attached from Dropbox never reached
 * Pam). The owner chose each file, so any kind goes, under its own ending,
 * never executable. `refused` names what no agent
 * may hold (login files, the app's private folder); a file with a second name
 * (a hard link) is refused too, since the path check can't see through it. A file that can't be
 * copied keeps its own path and is named in `failed`.
 */
export function copyOwnerFiles(input: {
  folder: string;
  files: ReadonlyArray<{ path: string; name: string }>;
  refused: (realPath: string) => boolean;
}): { files: Array<{ path: string; name: string }>; failed: string[] } {
  const files: Array<{ path: string; name: string }> = [];
  const failed: string[] = [];
  for (const f of input.files) {
    try {
      const real = realpathSync(f.path);
      if (input.refused(real)) throw new AttachmentSaveError('refused');
      // One name only, as for every file the app reads for an agent: a hard
      // link a member planted in its own folder would otherwise carry a
      // login file out under an innocent name (ship review, 2026-12-07).
      const read = readPlainFile(real);
      if (!read) throw new AttachmentSaveError('not a plain file with one name');
      const ending = /^[a-z0-9]{1,10}$/.test(extensionOf(f.name)) ? extensionOf(f.name) : '';
      const path = saveAttachmentFile({ folder: input.folder, name: f.name, ending, bytes: read.bytes, subfolder: OWNER_FILES_FOLDER });
      files.push({ path, name: basename(path) });
    } catch (e) {
      console.warn('[ask me] owner file not copied:', f.name, e instanceof Error ? e.message : e);
      failed.push(f.name);
      files.push(f);
    }
  }
  return { files, failed };
}
