/**
 * The secret store (main process): the GitHub token, Google sign-ins and API
 * keys, ENCRYPTED AT REST with Electron's `safeStorage` in a file apart from
 * config.json, decrypted only here.
 *
 * A secret is never written unless `safeStorage.isEncryptionAvailable()` (fail
 * closed, no plaintext fallback), never returned to the renderer, never logged,
 * never placed in an agent's env or transcript.
 */
import { app, safeStorage } from 'electron';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { sweepStaleTemps, writeFileAtomic } from './atomicFile';
import { openOfficeId, readStoredConfig } from './config';
import { SECRETS_FILE_UNREADABLE } from '../shared/secretStore';
import { GITHUB_SECRET_REF } from '../shared/teamConnectors';

// ─── Secret store (encrypted at rest) ────────────────────────────────────────

let tempsSwept = false;

function secretsPath(): string {
  const p = join(app.getPath('userData'), 'integration-secrets.json');
  // A crash inside a write leaves an encrypted temp file nothing reads; clear
  // those once per run, on first use.
  if (!tempsSwept) { tempsSwept = true; sweepStaleTemps(p); }
  return p;
}

function readSecretBlob(): Record<string, string> {
  const p = secretsPath();
  if (!existsSync(p)) return {};
  try {
    const parsed = JSON.parse(readFileSync(p, 'utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** The blob to change and write back. Unlike readSecretBlob, a file that is
 *  there but can't be read or parsed throws: writing back `{}` plus one new
 *  secret would erase every other saved password and key. */
function readSecretBlobForWrite(): Record<string, string> {
  const p = secretsPath();
  if (!existsSync(p)) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    parsed = undefined;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(SECRETS_FILE_UNREADABLE);
  }
  return parsed as Record<string, string>;
}

/**
 * The key a secret is stored under. Once settings are per office
 * (docs/designs/separate-businesses.md) each business's secrets are kept under
 * its office id, `@<id>/<ref>`, so two businesses with an integration
 * of the same id keep two passwords, and one never reads the other's. Keys
 * from before the move stay in the file untouched (a downgrade reads them) and
 * are never read after it; the move copies them to the business's offices
 * (copySecretsToOffices). Null after the move with no office open: nowhere to
 * keep a business's secret.
 */
function storedRef(secretRef: string): string | null {
  if (!readStoredConfig().officesMigrated) return secretRef;
  const id = openOfficeId();
  return id ? `@${id}/${secretRef}` : null;
}

/**
 * At the move: give each of these offices its own copy of every secret saved
 * before it (still encrypted; nothing is decrypted). A copy already there is
 * kept, so a move that stopped midway and runs again changes nothing it did.
 * True when the copies are in the file, or there were none to make.
 */
export function copySecretsToOffices(ids: string[]): boolean {
  try {
    const blob = readSecretBlobForWrite();
    let changed = false;
    for (const [key, cipher] of Object.entries(blob)) {
      if (key.startsWith('@')) continue;
      for (const id of ids) {
        const scoped = `@${id}/${key}`;
        if (!(scoped in blob)) { blob[scoped] = cipher; changed = true; }
      }
    }
    if (changed) writeSecretBlob(blob);
    return true;
  } catch (e) {
    console.error('[integrations] could not copy saved secrets to the offices:', e instanceof Error ? e.message : String(e));
    return false;
  }
}

/**
 * A backup (backup.ts): every saved secret, decrypted, by the key it is kept
 * under. MAIN-INTERNAL ONLY: it goes straight into the backup sealed with the
 * owner's backup password, never over IPC, never logged. One that cannot be
 * decrypted on this computer is left out.
 */
export function exportSecrets(): Record<string, string> {
  if (!canStoreSecrets()) return {};
  const out: Record<string, string> = {};
  for (const [key, cipher] of Object.entries(readSecretBlob())) {
    try { out[key] = safeStorage.decryptString(Buffer.from(cipher, 'base64')); } catch { /* not readable here */ }
  }
  return out;
}

/**
 * A restore: the secrets from a backup, locked to this computer (safeStorage),
 * replacing the file. False, with nothing written, when this computer cannot
 * keep secrets encrypted.
 */
export function importSecrets(secrets: Record<string, string>): boolean {
  if (!canStoreSecrets()) return false;
  const blob: Record<string, string> = {};
  for (const [key, plain] of Object.entries(secrets)) {
    if (typeof plain === 'string' && plain) blob[key] = safeStorage.encryptString(plain).toString('base64');
  }
  if (Object.keys(blob).length === 0) return true;
  writeSecretBlob(blob);
  return true;
}

/** A factory reset of one business: every secret kept under its office id.
 *  Another office's, and the keys from before the move, stay. True when none
 *  of them is left in the file. */
export function deleteOfficeSecrets(id: string): boolean {
  try {
    const blob = readSecretBlobForWrite();
    const prefix = `@${id}/`;
    const mine = Object.keys(blob).filter((k) => k.startsWith(prefix));
    if (mine.length === 0) return true;
    for (const k of mine) delete blob[k];
    if (Object.keys(blob).length === 0) rmSync(secretsPath(), { force: true });
    else writeSecretBlob(blob);
    return true;
  } catch {
    return false;
  }
}

/** The passwords of the removed mailboxes and WhatsApp, and the keys of the
 *  other services that could be added once (owner, 2027-01-01), in every office: nothing reads them and no screen removes them, so they go at
 *  app start. Every other secret stays as it is. */
export function dropRemovedSecrets(): void {
  try {
    const blob = readSecretBlobForWrite();
    const old = Object.keys(blob).filter((k) => /^(@[^/]+\/)?(mail|whatsapp|int):/.test(k) && !k.endsWith(GITHUB_SECRET_REF));
    if (old.length === 0) return;
    for (const k of old) delete blob[k];
    writeSecretBlob(blob);
  } catch (e) {
    console.warn('[integrations] could not remove old mailbox passwords:', (e as Error).message);
  }
}

/** Every secret lives in this one file, so a torn write would lose all of them:
 *  write it atomically (atomicFile.ts). */
function writeSecretBlob(blob: Record<string, string>): void {
  const p = secretsPath();
  mkdirSync(dirname(p), { recursive: true });
  writeFileAtomic(p, JSON.stringify(blob, null, 2), 0o600);
}

/** Whether the OS can encrypt a secret right now. Asked before a credential is
 *  tested, so one that could never be stored is refused up front, in words. */
export function canStoreSecrets(): boolean {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

/** What the owner reads when a saved key or connection could not be kept
 *  encrypted on this computer: the OS secret store (Keychain, DPAPI, or a Linux
 *  keyring) is unavailable. Says what to do, never the raw error. */
export function secretStoreUnavailableReason(platform: NodeJS.Platform = process.platform): string {
  if (platform === 'darwin') {
    return 'This Mac could not store the key safely in its keychain, so nothing was saved. If macOS asks whether this app may use your keychain, choose Allow. Then try again, and restart the Mac if it keeps happening.';
  }
  if (platform === 'linux') {
    return 'This computer could not store the key safely because no keyring is unlocked, so nothing was saved. Set up a keyring such as GNOME Keyring or KWallet, unlock it, then try again.';
  }
  return 'This computer could not store the key safely, so nothing was saved. Restart the computer, then try again.';
}

/** Store a secret ENCRYPTED. Fail closed if OS encryption is unavailable (never
 *  writes plaintext). The plaintext is used only to encrypt and is not retained. */
export function setSecret(secretRef: string, plaintext: string): { ok: boolean; error?: string } {
  if (!secretRef) return { ok: false, error: 'secretRef required' };
  if (typeof plaintext !== 'string' || plaintext === '') return { ok: false, error: 'secret required' };
  const key = storedRef(secretRef);
  if (!key) return { ok: false, error: 'No office is open to keep this for.' };
  try {
    if (!safeStorage.isEncryptionAvailable()) {
      return { ok: false, error: secretStoreUnavailableReason() };
    }
    const cipher = safeStorage.encryptString(plaintext).toString('base64');
    const blob = readSecretBlobForWrite();
    blob[key] = cipher;
    writeSecretBlob(blob);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Decrypt a secret. MAIN-INTERNAL ONLY — never expose this over IPC. Returns
 *  undefined if absent or undecryptable (the broker maps that to 503 no_secret). */
export function getSecret(secretRef: string | undefined): string | undefined {
  const key = secretRef ? storedRef(secretRef) : null;
  if (!key) return undefined;
  const cipher = readSecretBlob()[key];
  if (!cipher) return undefined;
  try {
    if (!safeStorage.isEncryptionAvailable()) return undefined;
    return safeStorage.decryptString(Buffer.from(cipher, 'base64'));
  } catch {
    return undefined;
  }
}

/** Whether a secret is stored for this ref (no decryption). */
export function hasSecret(secretRef: string | undefined): boolean {
  const key = secretRef ? storedRef(secretRef) : null;
  if (!key) return false;
  return !!readSecretBlob()[key];
}

/** Delete a stored secret. Idempotent, and never throws. True when it is not
 *  stored any more (removed now, or never there); false when it may still be
 *  in the file, because the file could not be read or written. */
export function deleteSecret(secretRef: string | undefined): boolean {
  if (!secretRef) return true;
  const key = storedRef(secretRef);
  if (!key) return true;
  try {
    // An unreadable file throws here instead of reading as empty, which
    // would report the secret gone while it is still on disk.
    const blob = readSecretBlobForWrite();
    if (!(key in blob)) return true;
    delete blob[key];
    if (Object.keys(blob).length === 0) rmSync(secretsPath(), { force: true });
    else writeSecretBlob(blob);
    return true;
  } catch {
    return false;
  }
}
