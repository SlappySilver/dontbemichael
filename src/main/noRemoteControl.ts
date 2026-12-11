import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { expandTilde } from './fs';

/** The two settings that keep every conversation the app starts or continues out of
 *  the owner's Claude app. Measured on the real program 2.1.345 (2026-12-11): a new
 *  conversation with remoteControlAtStartup false stays out, but the SAME conversation
 *  continued with only that key reconnects to its old link; with disableRemoteControl
 *  true as well it does not. Passed in the session's own --settings only, never written
 *  to the owner's files. */
export const NO_REMOTE_CONTROL = { remoteControlAtStartup: false, disableRemoteControl: true } as const;

/** The start args with both keys in every `--settings`, or added when there is none.
 *  The app's own file has them already. One the owner typed in a start command (JSON or
 *  a file) goes through a copy at `copyPath`, so nothing in it lands on the command line.
 *  Throws when it can't be read: starting without his settings could drop his own limits. */
export function withNoRemoteControl(args: string[], cwd: string, copyPath: string): string[] {
  const out: string[] = [];
  let copies = 0;
  let seen = false;
  for (let i = 0; i < args.length; i++) {
    const joined = args[i].startsWith('--settings=');
    if (!joined && args[i] !== '--settings') { out.push(args[i]); continue; }
    seen = true;
    let value = joined ? args[i].slice('--settings='.length) : args[++i] ?? '';
    const text = value.trim().startsWith('{') ? value : readFileSync(resolve(cwd, expandTilde(value)), 'utf8');
    const own = JSON.parse(text.replace(/^\uFEFF/, '')) as Record<string, unknown> | null;
    if (!own || typeof own !== 'object' || Array.isArray(own)) throw new Error('--settings is not a JSON object');
    if (own.remoteControlAtStartup !== false || own.disableRemoteControl !== true) {
      value = copies++ ? `${copyPath}.${copies}` : copyPath;
      mkdirSync(dirname(value), { recursive: true });
      writeFileSync(value, JSON.stringify({ ...own, ...NO_REMOTE_CONTROL }), { mode: 0o600 });
    }
    out.push('--settings', value);
  }
  return seen ? out : ['--settings', JSON.stringify(NO_REMOTE_CONTROL), ...out];
}
