import * as pty from 'node-pty';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveCommand, userShellPath } from './shellEnv';
import { expandTilde } from './fs';
import { projectDir, projectKey } from './transcript';
import { lastAssistantText, transcriptFile } from './transcriptText';
import { ensureKilled } from './procKill';
import { Terminal } from '@xterm/headless';
import { ANSWER_MARK, screenAnswer } from './screenAnswer';
import { tokenizeCommand } from '../shared/commandLine';
import { hiddenPromptInput, pasteSafe } from '../shared/pasteSafe';
import { buildCmdCommandLine } from './pty';
import { exitCause, plainLines } from '../shared/agentExit';
import { NO_REMOTE_CONTROL } from './noRemoteControl';

/**
 * Shared helper: run a HIDDEN interactive claude session (ephemeral PTY) and
 * return the assistant's final text response.
 *
 * "Hidden" means: not added to the PtyManager, not emitted to the renderer,
 * not visible in the agent list or OfficeFloor scene. Each call spawns its own
 * session and kills it after capture — no /clear needed, no context bleed.
 *
 * Uses an interactive PTY (not `claude -p`) so calls draw from the user's
 * normal interactive plan quota, not the Agent SDK credit that moves to a
 * separate claim-required pool from 2026-06-15.
 *
 * Session lifecycle:
 *   spawn → boot-quiet detect → bracketed-paste prompt + \r → idle-settle →
 *   transcript JSONL extract (last assistant text block) → kill
 */

/** ms of PTY silence that signals the TUI is ready for input (boot complete). */
const BOOT_QUIET_MS = 1500;

export interface HiddenClaudeOptions {
  /** Model to use (e.g. 'claude-haiku-4-5'). */
  model: string;
  /** Working directory for the claude session. */
  cwd: string;
  /** Base claude command/binary. Defaults to 'claude'. */
  command?: string;
  /** Tools the session is forbidden to use. Defaults to ['Edit','Write','NotebookEdit']. */
  disallowedTools?: string[];
  /** No tools and no MCP servers at all: for a pure text transform that reads
   *  text other agents wrote (the memory tidy up), so nothing in that text can
   *  make it open files or reach the web. Overrides disallowedTools. */
  noTools?: boolean;
  /** Setting sources to load (--setting-sources), e.g. "user" so a project's
   *  settings and hooks in the folder can't change a check. */
  settingSources?: string;
  /** Settings passed with --settings (a JSON string), laid over the sources
   *  above, e.g. {"disableAllHooks": true} so no hook runs in the session. */
  settingsJson?: string;
  /** Directories added via --add-dir (for context gathering). */
  addDirs?: string[];
  /** Hard cap ms before forcing prompt send regardless of boot activity. Default 7000. */
  bootCapMs?: number;
  /** ms of PTY silence after the prompt that signals response is complete. Default 3500. */
  idleMs?: number;
  /** Total timeout ms. Default 180000. */
  timeoutMs?: number;
  /** ms after the prompt by which its transcript must exist. A session stuck
   *  on a sign-in or trust screen never takes the prompt, so the call gives up
   *  then instead of at timeoutMs. Default 20000. */
  promptTakenMs?: number;
  /** Extra env merged over the resolved shell env (e.g. the shared MemPalace). */
  env?: Record<string, string>;
  /** False for a quick judgment (the hire overlap check, the focus check):
   *  no extended thinking. Claude Code thinks by default, and on these short
   *  prompts that took Haiku 18 to 70 seconds of hidden thinking and sometimes
   *  hit the timeout; with MAX_THINKING_TOKENS=0 the same verdict comes in
   *  about a second (measured 2026-10-03). Defaults to the CLI's own setting. */
  thinking?: boolean;
  /** The answer as it is being written, read off the session's screen through
   *  a headless terminal, for a live preview (screenAnswer.ts). The result
   *  still comes from the transcript. */
  onScreenText?: (text: string) => void;
  /** The session has the prompt: it is reading, not starting any more. For a
   *  waiting screen's steps (owner, 2026-10-23). */
  onPromptSent?: () => void;
  /** Stops the call: the session is killed and the result is 'cancelled'. */
  signal?: AbortSignal;
  /** Remove this session's transcript once it ends: it holds text that must
   *  not stay where agents can read (Research's, red team third ship). */
  dropTranscript?: boolean;
  /** Run in a throwaway Claude Code settings folder, removed when the session
   *  ends: Claude Code keeps every pasted prompt in its shared history.jsonl
   *  and paste-cache, which removing the transcript does not touch. The
   *  sign in stays the owner's own (isolatedConfigDir). For text that must
   *  not stay on disk at all (a file checked by mistake, ship review
   *  2026-10-23). */
  isolateConfig?: boolean;
  /** Pictures to show the model: each absolute path is pasted on its own
   *  before the prompt, which Claude Code attaches as an image, so a check
   *  with no tools can still look at a picture (foundation card upload). */
  images?: string[];
}

/** The settings every hidden session is started with: the caller's, with
 *  Claude Code's bypass mode warning answered, as each team member's own
 *  settings answer it (hive.ts). The session runs in bypass mode and that
 *  warning's default is "No, exit", so the Enter that sends the prompt quit
 *  Claude before it wrote anything whenever the owner's ~/.claude/settings.json
 *  did not answer it (ensureClaudeGlobalPermissions leaves a file it cannot
 *  read alone): every job change on that Mac failed as "no assistant response"
 *  (owner, 2026-11-13; reproduced with Claude Code 2.1.323). Null for caller
 *  settings that are not a JSON object: the check is not run without them
 *  (they turn off hooks), never run with less. */
export function hiddenSettings(settingsJson?: string): string | null {
  let base: Record<string, unknown> = {};
  if (settingsJson) {
    try {
      const parsed: unknown = JSON.parse(settingsJson);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      base = parsed as Record<string, unknown>;
    } catch { return null; }
  }
  return JSON.stringify({ ...base, ...NO_REMOTE_CONTROL, skipDangerousModePermissionPrompt: true, skipAutoPermissionPrompt: true });
}

/** How long each pasted picture is given to attach before the next paste. */
const IMAGE_PASTE_MS = 600;

/** How long after a session ends its transcript is removed again, for a
 *  last write as the process exits. */
const DROP_AGAIN_MS = 3_000;

/** How Claude signs in for these checks, set once by the app (index.ts):
 *  the owner's API key when they chose one in Get Michael ready, else nothing. */
let hiddenClaudeAuthEnv: () => Record<string, string> = () => ({});
export function setHiddenClaudeAuthEnv(source: () => Record<string, string>): void {
  hiddenClaudeAuthEnv = source;
}

/** Why a session ended before it answered, from the screen it left, as a
 *  closed word for the office log and the failure report: a startup question
 *  it stopped on, or what agentExit reads from its last lines. */
export type HiddenExitCause = 'trust-folder' | 'bypass-warning' | ReturnType<typeof exitCause>;
export function hiddenExitCause(tail: string): HiddenExitCause {
  // Claude Code draws words with cursor moves, so the plain text has no spaces.
  const text = plainLines(tail).slice(-30).join('\n').toLowerCase().replace(/\s+/g, '');
  if (text.includes('itrustthisfolder')) return 'trust-folder';
  if (text.includes('bypasspermissionsmode') && text.includes('no,exit')) return 'bypass-warning';
  if (text.includes('selectloginmethod')) return 'signed-out';
  return exitCause(tail);
}

/** What to do about a prompt not yet seen in the session's transcript: keep
 *  waiting, stop checking as it was taken, or give up so the caller's fallback
 *  answers. A session that started on a sign in screen can never take it, so
 *  it is given up on at once. Slowness alone only at promptTakenMs. The screen
 *  read is the one from before the prompt was pasted, so words in the prompt
 *  itself never count. Trust and bypass questions are left out: the Enter
 *  answers them "No, exit" and the session ends by itself. */
export function promptWait(s: { taken: boolean; bootScreen: string; waitedMs: number; promptTakenMs: number }): { verdict: 'wait' | 'taken' | 'give-up'; exitCause?: HiddenExitCause } {
  if (s.taken) return { verdict: 'taken' };
  if (hiddenExitCause(s.bootScreen) === 'signed-out') return { verdict: 'give-up', exitCause: 'signed-out' };
  if (s.waitedMs >= s.promptTakenMs) return { verdict: 'give-up' };
  return { verdict: 'wait' };
}

/** How much of the session's output is kept for hiddenExitCause. */
const EXIT_TAIL_CHARS = 16_384;

/** How often the live preview is read off the screen. */
const SCREEN_READ_MS = 300;
/** The hidden terminal's size, shared by the PTY and the preview's screen. */
const COLS = 220;
const ROWS = 50;

/** How often a no tools call looks for its answer in its own transcript. */
const ANSWER_POLL_MS = 250;

/** How often Enter is pressed again while the prompt sits untaken. */
const ENTER_AGAIN_MS = 1_500;

export interface HiddenClaudeResult {
  ok: boolean;
  /** The assistant's final text response (stripped of any TUI framing). */
  text?: string;
  error?: string;
  /** Set when the session ended before it answered. */
  exitCause?: HiddenExitCause;
}

export { pasteSafe };

/** The name every isolated check folder starts with (isolatedSweep.ts). */
export const ISOLATED_PREFIX = 'dbm-check-';

/**
 * A fresh Claude Code settings folder for one session: the first run and
 * trust screens already answered, the bypass warning off, and the owner's API
 * key approved when they chose one (that approval lives in the real
 * ~/.claude.json, which this folder does not see). Measured 2026-10-23 on
 * Claude Code 2.1.309: with CLAUDE_CONFIG_DIR here nothing is written under
 * ~/.claude, and CLAUDE_SECURESTORAGE_CONFIG_DIR keeps the sign in pointed at
 * the owner's own (empty means the default ~/.claude). That second variable is
 * not documented: if a later Claude drops it, the session stops at sign in and
 * the call fails as "never took the prompt", so nothing leaks.
 */
function isolatedConfigDir(cwd: string, auth: Record<string, string>): { dir: string; env: Record<string, string> } {
  const dir = mkdtempSync(join(tmpdir(), ISOLATED_PREFIX));
  let real = cwd;
  try { real = realpathSync.native(cwd); } catch { /* as typed */ }
  const asKey = (f: string) => (process.platform === 'win32' ? f.replaceAll('\\', '/') : f);
  const projects = Object.fromEntries([...new Set([asKey(cwd), asKey(real)])].map((k) => [k, { hasTrustDialogAccepted: true }]));
  const key = auth.ANTHROPIC_API_KEY?.trim();
  const claudeJson = { hasCompletedOnboarding: true, projects, ...(key ? { customApiKeyResponses: { approved: [key.slice(-20)], rejected: [] } } : {}) };
  writeFileSync(join(dir, '.claude.json'), JSON.stringify(claudeJson), { mode: 0o600 });
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ skipDangerousModePermissionPrompt: true }), { mode: 0o600 });
  return {
    dir,
    env: {
      CLAUDE_CONFIG_DIR: dir,
      CLAUDE_SECURESTORAGE_CONFIG_DIR: process.env.CLAUDE_SECURESTORAGE_CONFIG_DIR ?? process.env.CLAUDE_CONFIG_DIR ?? '',
      // A fresh folder would fetch the whole plugin marketplace on every check.
      CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL: '1'
    }
  };
}

/**
 * How to launch a hidden Claude session across platforms.
 * On Windows, route non-.exe targets (such as npm's claude.cmd) through cmd.exe
 * using buildCmdCommandLine so paths with spaces survive intact (#426).
 */
export function hiddenClaudeLaunch(
  platform: NodeJS.Platform,
  exe: string,
  args: string[],
  comSpec = process.env.ComSpec || 'cmd.exe'
): { file: string; args: string | string[] } {
  const winWrap = platform === 'win32' && !/\.(exe|com)$/i.test(exe);
  const file = winWrap ? comSpec : exe;
  const launchArgs = winWrap ? buildCmdCommandLine(exe, args) : args;
  return { file, args: launchArgs };
}

export function runHiddenClaude(prompt: string, opts: HiddenClaudeOptions): Promise<HiddenClaudeResult> {
  return new Promise((resolve) => {
    if (!prompt.trim()) { resolve({ ok: false, error: 'empty prompt' }); return; }
    // A picture path is pasted as it is, so one holding a control character
    // is refused rather than changed (a changed path attaches nothing).
    if ((opts.images ?? []).some((p) => p !== pasteSafe(p) || /[\r\n\t]/.test(p))) { resolve({ ok: false, error: 'picture path has control characters' }); return; }
    // Defense-in-depth: `~` is shell syntax, not a path Node understands.
    const cwd = opts.cwd ? expandTilde(opts.cwd) : opts.cwd;
    if (!cwd || !existsSync(cwd)) {
      resolve({ ok: false, error: `cwd does not exist: ${opts.cwd}` });
      return;
    }
    opts = { ...opts, cwd };

    const binary = tokenizeCommand((opts.command || 'claude').trim())[0] || 'claude';
    const exe = resolveCommand(binary);
    const disallowed = opts.disallowedTools ?? ['Edit', 'Write', 'NotebookEdit'];
    const addDirs = (opts.addDirs ?? []).filter((d) => d && existsSync(d));

    // This call's own session: its answer is read from this transcript and no
    // other, so two hidden calls in a row can never swap answers.
    const sessionId = randomUUID();
    const args: string[] = [
      '--session-id', sessionId,
      '--model', opts.model,
      '--permission-mode', 'bypassPermissions',
      // No connector or MCP server of the owner's (docs/designs/claude-connectors.md):
      // these runs have no hook to check a call, so none is loaded at all.
      ...(opts.noTools ? ['--tools', '', '--strict-mcp-config'] : ['--strict-mcp-config', '--disallowedTools', ...disallowed]),
    ];
    if (opts.settingSources) args.push('--setting-sources', opts.settingSources);
    const settings = hiddenSettings(opts.settingsJson);
    if (settings === null) { resolve({ ok: false, error: 'could not prepare background check' }); return; }
    args.push('--settings', settings);
    for (const d of addDirs) { args.push('--add-dir', d); }
    // On Windows the question is typed as one JSON string, and a fixed note
    // Claude reads at start says how to read it (hiddenPromptInput, #772). The
    // note's own folder is named like the isolated ones so a leftover is swept.
    const input = hiddenPromptInput(prompt, process.platform);
    let askDir: string | null = null;
    const removeAsk = () => { if (askDir) { try { rmSync(askDir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* swept later */ } } };
    if (input.instructions !== null) {
      try {
        askDir = mkdtempSync(join(tmpdir(), `${ISOLATED_PREFIX}ask-`));
        const askFile = join(askDir, 'question.md');
        writeFileSync(askFile, input.instructions, { encoding: 'utf8', mode: 0o600 });
        args.push('--append-system-prompt-file', askFile);
      } catch (e) {
        removeAsk();
        resolve({ ok: false, error: `could not prepare background check: ${e instanceof Error ? e.message : String(e)}` });
        return;
      }
    }

    const bootCapMs = opts.bootCapMs ?? 7000;
    const idleMs = opts.idleMs ?? 3500;
    const timeoutMs = opts.timeoutMs ?? 180_000;
    const promptTakenMs = opts.promptTakenMs ?? 20_000;

    // Windows: node-pty's CreateProcess can't exec the npm `.cmd`/extensionless
    // `claude` shim directly (ERROR_BAD_EXE_FORMAT, error 193) — route non-.exe
    // targets through cmd.exe. A real claude.exe (WinGet) launches directly (#22).
    // Routing through cmd.exe uses buildCmdCommandLine so an executable path
    // containing spaces (C:\Users\<First Last>\AppData\Roaming\npm\claude.cmd)
    // does not split on spaces under cmd.exe (#426).
    const { file: spawnFile, args: spawnArgs } = hiddenClaudeLaunch(process.platform, exe, args);
    const auth = hiddenClaudeAuthEnv();
    let isolated: { dir: string; env: Record<string, string> } | null = null;
    if (opts.isolateConfig) {
      // The key approved is the one the session gets, opts.env included.
      try { isolated = isolatedConfigDir(opts.cwd, { ...auth, ...(opts.env ?? {}) }); } catch (e) {
        removeAsk();
        resolve({ ok: false, error: `no settings folder for the check: ${e instanceof Error ? e.message : String(e)}` });
        return;
      }
    }
    const removeIsolated = () => { if (isolated) { try { rmSync(isolated.dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* next time */ } } };
    // Where this session's transcript lands: the throwaway folder when isolated.
    const sessionDir = (): string => (isolated ? join(isolated.dir, 'projects', projectKey(opts.cwd)) : projectDir(opts.cwd));
    let ptyProc: pty.IPty;
    try {
      ptyProc = pty.spawn(spawnFile, spawnArgs, {
        name: 'xterm-color',
        cols: COLS,
        rows: ROWS,
        cwd: opts.cwd,
        env: {
          ...process.env,
          PATH: userShellPath(),
          ...auth,
          ...(opts.env ?? {}),
          ...(opts.thinking === false ? { MAX_THINKING_TOKENS: '0' } : {}),
          // Last, so nothing passed in can point the check back at ~/.claude.
          ...(isolated?.env ?? {}),
          ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
          // Claude in Chrome off: these checks never use a browser. Without it a
          // settings folder that never said "off" (the isolated one, or an
          // owner's that never set it) makes Claude Code look for its extension
          // in Chrome's own folder, and macOS shows "Data Access Blocked" for
          // the app (case study, 2026-11-04). An env var, not --no-chrome, so an
          // older Claude Code that lacks the flag still starts.
          CLAUDE_CODE_ENABLE_CFC: '0',
        } as Record<string, string>,
      });
    } catch (e) {
      removeIsolated();
      removeAsk();
      resolve({ ok: false, error: e instanceof Error ? e.message : String(e) });
      return;
    }

    let settled = false;
    let promptSent = false;
    let bootTimer: NodeJS.Timeout | null = null;
    let idleTimer: NodeJS.Timeout | null = null;
    let bootMaxTimer: NodeJS.Timeout;
    let globalTimer: NodeJS.Timeout;
    let answerPoll: NodeJS.Timeout | null = null;
    let promptTimer: NodeJS.Timeout | null = null;
    // The live preview: the PTY output rendered by a headless terminal, read
    // a few times a second once the prompt is in.
    const screen = opts.onScreenText ? new Terminal({ cols: COLS, rows: ROWS, scrollback: 2000, allowProposedApi: true }) : null;
    let screenTimer: NodeJS.Timeout | null = null;
    let lastScreenText = '';
    const readScreen = () => {
      if (!screen || !promptSent) return;
      const buf = screen.buffer.active;
      // Only the answer being written counts, and it sits at the bottom: walk
      // back to its marker instead of translating the whole scrollback.
      let from = buf.length - 1;
      while (from >= 0 && !(buf.getLine(from)?.translateToString(true) ?? '').includes(ANSWER_MARK)) from--;
      if (from < 0) return; // still thinking: no answer on screen yet
      const lines: string[] = [];
      for (let i = from; i < buf.length; i++) lines.push(buf.getLine(i)?.translateToString(true) ?? '');
      const text = screenAnswer(lines);
      if (text && text !== lastScreenText) { lastScreenText = text; try { opts.onScreenText?.(text); } catch { /* a preview never breaks the call */ } }
    };

    // Hidden sessions are ephemeral CHECKS — nothing they spawn (MCP servers,
    // helpers) may outlive them. Kill politely, then sweep the process group so
    // every check releases its PIDs even if `claude` shrugs off the SIGHUP.
    const kill = () => {
      const pid = ptyProc.pid;
      try { ptyProc.kill(); } catch { /* noop */ }
      ensureKilled(pid);
    };

    // The session's last output, for hiddenExitCause only; dropped when it ends
    // (it can hold the pasted prompt and the answer).
    let tail = '';
    const finish = (r: HiddenClaudeResult) => {
      if (settled) return;
      settled = true;
      tail = '';
      if (bootTimer) { clearTimeout(bootTimer); bootTimer = null; }
      if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
      if (answerPoll) { clearInterval(answerPoll); answerPoll = null; }
      if (promptTimer) { clearInterval(promptTimer); promptTimer = null; }
      if (screenTimer) { clearInterval(screenTimer); screenTimer = null; }
      opts.signal?.removeEventListener('abort', onAbort);
      screen?.dispose();
      clearTimeout(bootMaxTimer);
      clearTimeout(globalTimer);
      kill();
      removeAsk();
      if (isolated) {
        // The whole folder goes, history and paste cache with it; again once
        // the process has exited, as Claude writes its history on the way out.
        removeIsolated();
        setTimeout(removeIsolated, DROP_AGAIN_MS).unref?.();
      } else if (opts.dropTranscript) {
        const drop = () => {
          const dir = projectDir(opts.cwd);
          for (const p of [transcriptFile(dir, sessionId), join(dir, sessionId)]) {
            try { rmSync(p, { recursive: true, force: true }); } catch { /* next time */ }
          }
        };
        drop();
        setTimeout(drop, DROP_AGAIN_MS).unref?.();
      }
      resolve(r);
    };

    const ownAnswer = (): string | null => lastAssistantText(transcriptFile(sessionDir(), sessionId));
    // The screen going quiet is not the answer arriving: a model can think for
    // a while with nothing on screen. Until this session's own transcript has
    // an answer, keep waiting (the global timeout still bounds it).
    const captureAndFinish = () => {
      if (settled) return;
      const text = ownAnswer();
      if (text) { finish({ ok: true, text }); return; }
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(captureAndFinish, idleMs);
    };

    const sendPrompt = () => {
      if (settled || promptSent) return;
      // A sign in screen is given up on before anything is typed into it: an
      // Enter there picks a way to sign in.
      const bootScreen = tail;
      const atBoot = promptWait({ taken: false, bootScreen, waitedMs: 0, promptTakenMs });
      if (atBoot.exitCause) { finish({ ok: false, error: 'hidden session never took the prompt (signed out, or a screen is waiting)', exitCause: atBoot.exitCause }); return; }
      promptSent = true;
      if (bootTimer) { clearTimeout(bootTimer); bootTimer = null; }
      // Pictures first, one paste each, so each attaches before the prompt.
      const images = opts.images ?? [];
      images.forEach((path, i) => setTimeout(() => { if (!settled) ptyProc.write(`\x1b[200~${path}\x1b[201~`); }, i * IMAGE_PASTE_MS));
      const afterImages = images.length * IMAGE_PASTE_MS;
      // Bracketed paste + enter, as submitToPty in useHive.ts; on Windows the
      // question as one JSON string, with no line break to act as Enter (#772).
      setTimeout(() => { if (!settled) ptyProc.write(input.typed); }, afterImages);
      setTimeout(() => { if (!settled) ptyProc.write('\r'); }, afterImages + 140);
      // Claude writes the prompt to the session's transcript as soon as it
      // takes it. An Enter that lands while Claude is still starting is
      // swallowed and the prompt waits unsent in its input box: at app launch,
      // with every agent starting at once, that denied the trust layer's checks
      // after 23 s (seen live, 2026-10-15). So Enter is pressed again until the
      // transcript shows the prompt was taken; on an empty input it does
      // nothing. None at all by promptTakenMs means a sign-in or trust screen
      // is waiting, so the caller's fallback answers now, not at the timeout.
      // All of it starts once the prompt is pasted, after any pictures: an
      // Enter between two picture pastes would send them with no question.
      setTimeout(() => {
        if (settled) return;
        try { opts.onPromptSent?.(); } catch { /* a step never breaks the call */ }
        const sentAt = Date.now();
        promptTimer = setInterval(() => {
          if (settled) return;
          const wait = promptWait({ taken: existsSync(transcriptFile(sessionDir(), sessionId)), bootScreen, waitedMs: Date.now() - sentAt, promptTakenMs });
          if (wait.verdict === 'taken') {
            if (promptTimer) { clearInterval(promptTimer); promptTimer = null; }
            return;
          }
          if (wait.verdict === 'give-up') { finish({ ok: false, error: 'hidden session never took the prompt (signed out, or a screen is waiting)' }); return; }
          ptyProc.write('\r');
        }, ENTER_AGAIN_MS);
      }, afterImages + 140);
      // With no tools the first answer is the last one, so it is taken the
      // moment it lands in this session's transcript instead of after the
      // screen has been quiet for idleMs (which added 3.5s to every call).
      if (screen) screenTimer = setInterval(readScreen, SCREEN_READ_MS);
      if (opts.noTools) {
        answerPoll = setInterval(() => {
          const text = ownAnswer();
          if (text) finish({ ok: true, text });
        }, ANSWER_POLL_MS);
      }
    };

    bootMaxTimer = setTimeout(sendPrompt, bootCapMs);
    globalTimer = setTimeout(
      () => finish({ ok: false, error: 'hidden session timed out' }),
      timeoutMs,
    );

    const onAbort = () => finish({ ok: false, error: 'cancelled' });
    if (opts.signal?.aborted) { finish({ ok: false, error: 'cancelled' }); return; }
    opts.signal?.addEventListener('abort', onAbort);

    ptyProc.onData((data) => {
      if (!settled) tail = (tail + data).slice(-EXIT_TAIL_CHARS);
      screen?.write(data);
      if (!promptSent) {
        // Boot phase: reset quiet timer; send prompt once output goes quiet.
        if (bootTimer) clearTimeout(bootTimer);
        bootTimer = setTimeout(sendPrompt, BOOT_QUIET_MS);
      } else {
        // Response phase: reset idle timer; capture when output settles.
        if (idleTimer) clearTimeout(idleTimer);
        idleTimer = setTimeout(captureAndFinish, idleMs);
      }
    });

    // Session exited cleanly before idle — try to capture the transcript anyway.
    ptyProc.onExit(() => {
      if (settled) { removeIsolated(); return; }
      const text = ownAnswer();
      finish(text ? { ok: true, text } : { ok: false, error: 'no assistant response found in transcript', exitCause: hiddenExitCause(tail) });
    });
  });
}
