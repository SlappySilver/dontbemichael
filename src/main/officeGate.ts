/**
 * The office gates (round dbm4, ported from the office-boss skill's office_gate.py).
 *
 * Trigger: a member (never Michael) starts a helper with the Agent/Task tool. From then on, until his turn ends
 * (Stop hook), his job is ordered: scouts (haiku) first, builders (sonnet) once a scout reported and none runs,
 * his own delivery once a builder reported and none runs. A member who started no helper is never refused.
 * Helpers (calls carrying subagent_id) write only on the board and files named in their brief, and never
 * send, pay or delete. Pure logic: hooks.ts feeds it events and applies the answer.
 *
 * A job ends at the manager's Stop, not when he reports to Michael: Stop is one certain event, while "reports
 * to Michael" is an ordinary message he may send mid-job and again after fixes.
 * A helper runs from its Agent PreToolUse until its own end. Claude Code may launch it in the background (the
 * launch's PostToolUse then says background): it ends at HelperEnd (its SubagentStop, mapped by hooks.ts), and the
 * job outlives the manager's Stop while it runs and his next turn after it ended (that turn is its notification).
 * HelperResume (SendMessage to a finished helper) runs it again.
 * A helper that failed (PostToolUseFailure) is finished but not done: it never unlocks the next step.
 * The app's hook shim strips tool_response, so PostToolUse itself means "completed".
 * A manager's shell command that writes (redirect, copy, move, Set-Content...) counts as delivery unless it names
 * his board or memory folder. shortcut: a helper's shell writes are not checked (builds write files); add shell
 * parsing if helpers start writing outside their brief that way.
 */
import { isAbsolute, relative, resolve } from 'node:path';

export interface GateEvent {
  agentId: string;
  isGod: boolean;
  /** The call came from a helper (the payload carries subagent_id). */
  subagent: boolean;
  event: string;
  toolName: string;
  toolInput?: unknown;
  toolUseId?: string;
  /** The manager's own folder (relative paths in a call resolve against it). */
  cwd: string;
  /** The job boards (`<cwd>/boards` and `<his own agent folder>/boards`). */
  boardsRoots: string[];
  /** SessionStart only: "compact" keeps the job (same session, same turn). */
  source?: string;
  /** PostToolUse of an Agent/Task call: Claude Code launched it in the background, so it is still running. */
  background?: boolean;
  /** The manager's memory folder(s): always allowed to write. */
  memoryRoots: string[];
}
export interface GateAnswer { deny: boolean; reason?: string }

interface Run { kind: 'scout' | 'builder'; prompt: string; background?: boolean }
interface Job {
  started: boolean;
  running: Map<string, Run>;
  /** Helpers that reported, by launch id (SendMessage can resume one). */
  ended: Map<string, Run>;
  /** A helper ended in the background: the manager's next turn is its notification and keeps the job. */
  endedInBackground: boolean;
  scoutsDone: number;
  buildersDone: number;
}

const AGENT_TOOLS = new Set(['Agent', 'Task']);
const FILE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
const DELIVERY_TOOLS = new Set([
  'mcp__md-mail__draft', 'mcp__md-mail__propose', 'mcp__md-mail__send', 'mcp__md-whatsapp__suggest_reply',
  'mcp__md-git__git_push', 'mcp__md-google__calendar_create_event', 'mcp__md-google__calendar_update_event',
  'mcp__md-google__gmail_save_draft', 'mcp__md-google__drive_create_file', 'mcp__md-google__drive_update_file',
  'mcp__md-google__sheets_write', 'mcp__md-google__sheets_append', 'mcp__md-integrations__call_integration'
]);
const HELPER_ACTION = /^(send|pay|delete|trash|forward|push|reply|upload|remove|git_push|call_integration|suggest_reply|draft|propose)/;
const SHELL_PUSH = /\bgit\s+(?:-\S+\s+)*push\b/i;
const SHELL_DELETE = /(?:^|[\s;&|])(?:rm|del|rmdir|rd|erase|remove-item)\s/i;
const SHELL_WRITE = /(?:^|[^2&>])>>?\s*(?!\s*(?:\/dev\/null|\$null|nul)\b)\S|(?:^|[\s;&|(])(?:cp|mv|copy|move|xcopy|robocopy|tee|copy-item|move-item|set-content|add-content|out-file|new-item|rename-item)\s/i;

const norm = (p: string): string => p.replace(/\\/g, '/').toLowerCase();
const under = (file: string, dir: string): boolean => { const d = norm(dir).replace(/\/+$/, ''); return d !== '' && (norm(file) === d || norm(file).startsWith(d + '/')); };
const asObj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {});

const REASON = {
  helperOfHelper: 'Helpers cannot start helpers: do this step yourself and write what you found on your board file.',
  fork: 'No forks: launch a scout (model haiku) or a builder (model sonnet) with its own brief.',
  label: (kind: string) => `Start the description with "${kind}:" for a model ${kind === 'scout' ? 'haiku' : 'sonnet'} helper, then a few words.`,
  model: (m: string) => `Helpers run only on model haiku (scouts) or sonnet (builders), not ${m || 'a missing model'}: set model to haiku or sonnet.`,
  scoutsFirst: 'Launch at least one scout (model haiku, description "scout: ...") and wait for its report before any builder starts.',
  scoutRunning: 'A scout is still working: start builders once every scout has reported.',
  deliverEarly: 'Your helpers do the work first: run scouts, then builders, and deliver once a builder has reported (notes on your boards/ folder and your memory are always allowed).',
  builderRunning: 'A builder is still working: audit and deliver once every builder has reported.',
  helperWrite: 'Helpers write only to the job board (the manager\'s boards/ folder) and the files named in their brief: write your result to your board file instead.',
  helperAct: 'Helpers never send, pay or delete: put what should happen in your board file and the manager will do it.'
};

export class OfficeGate {
  private jobs = new Map<string, Job>();
  constructor(private log: (line: string) => void = () => {}) {}

  /** The manager's turn ended (or his session restarted): the job is over. */
  reset(agentId: string): void { this.jobs.delete(agentId); }

  /** Fails open on a broken gate (logged), never on a refused order. */
  decide(ev: GateEvent): GateAnswer {
    try { return this.judge(ev); } catch (e) {
      this.log(`[officeGate] broken, allowing: ${e instanceof Error ? e.message : String(e)}`);
      return { deny: false };
    }
  }

  private judge(ev: GateEvent): GateAnswer {
    if (ev.isGod || !ev.agentId) return { deny: false };
    const prior = this.jobs.get(ev.agentId);
    const busy = !!prior && prior.running.size > 0;
    if (!ev.subagent && ((ev.event === 'Stop' && !busy) || (ev.event === 'UserPromptSubmit' && !busy && !prior?.endedInBackground)
      || (ev.event === 'SessionStart' && ev.source !== 'compact'))) { this.reset(ev.agentId); return { deny: false }; }
    if (!ev.subagent && (ev.event === 'Stop' || ev.event === 'UserPromptSubmit')) return { deny: false };
    let job = prior;
    if (!job) { job = { started: false, running: new Map(), ended: new Map(), endedInBackground: false, scoutsDone: 0, buildersDone: 0 }; this.jobs.set(ev.agentId, job); }
    const input = asObj(ev.toolInput);
    const id = ev.toolUseId ?? '';
    // A finished batch: a launch it names that never ended (refused by a later gate, declined) is not running.
    // One launched in the background is, until its HelperEnd.
    if (ev.event === 'PostToolBatch' && !ev.subagent) {
      for (const c of Array.isArray(ev.toolInput) ? ev.toolInput : []) { const k = String(asObj(c).tool_use_id ?? ''); if (!job.running.get(k)?.background) job.running.delete(k); }
      return { deny: false };
    }
    if (ev.event === 'HelperEnd') {
      const r = job.running.get(id);
      if (r) { job.running.delete(id); job.ended.set(id, r); job.endedInBackground = true; if (r.kind === 'scout') job.scoutsDone++; else job.buildersDone++; }
      return { deny: false };
    }
    if (ev.event === 'HelperResume') {
      const r = job.ended.get(id);
      if (r) { job.ended.delete(id); job.running.set(id, { ...r, background: true }); }
      return { deny: false };
    }

    if (AGENT_TOOLS.has(ev.toolName)) {
      if (ev.event === 'PostToolUse' || ev.event === 'PostToolUseFailure') {
        const r = job.running.get(id);
        if (r && ev.event === 'PostToolUse' && ev.background) r.background = true;
        else if (r) {
          job.running.delete(id);
          if (ev.event === 'PostToolUse') { job.ended.set(id, r); if (r.kind === 'scout') job.scoutsDone++; else job.buildersDone++; }
        }
        return { deny: false };
      }
      if (ev.event !== 'PreToolUse') return { deny: false };
      if (ev.subagent) return { deny: true, reason: REASON.helperOfHelper };
      const model = String(input.model ?? '').toLowerCase();
      const kind = model.includes('haiku') ? 'scout' : model.includes('sonnet') ? 'builder' : undefined;
      if (String(input.subagent_type ?? '').toLowerCase() === 'fork') return { deny: true, reason: REASON.fork };
      if (!kind) return { deny: true, reason: REASON.model(model) };
      if (!String(input.description ?? '').trim().toLowerCase().startsWith(`${kind}:`)) return { deny: true, reason: REASON.label(kind) };
      if (kind === 'builder') {
        if (job.scoutsDone < 1) return { deny: true, reason: REASON.scoutsFirst };
        if ([...job.running.values()].some((r) => r.kind === 'scout')) return { deny: true, reason: REASON.scoutRunning };
      }
      job.started = true;
      job.running.set(ev.toolUseId ?? `anon${job.running.size}`, { kind, prompt: norm(String(input.prompt ?? '')) });
      return { deny: false };
    }
    if (ev.event !== 'PreToolUse') return { deny: false };

    const file = FILE_TOOLS.has(ev.toolName) ? String(input.file_path ?? input.notebook_path ?? '') : '';
    const abs = file ? (isAbsolute(file) ? file : resolve(ev.cwd, file)) : '';
    const command = SHELL_TOOLS.has(ev.toolName) ? String(input.command ?? '') : '';

    if (ev.subagent) {
      const rel = abs ? norm(relative(ev.cwd, abs)) : '';
      if (abs && !ev.boardsRoots.some((b) => under(abs, b)) && !([...job.running.values()].some((r) => r.prompt.includes(norm(abs)) || (!rel.startsWith('..') && r.prompt.includes(rel)))))
        return { deny: true, reason: REASON.helperWrite };
      const act = ev.toolName.startsWith('mcp__') && HELPER_ACTION.test(ev.toolName.split('__').pop() ?? '');
      if (act || DELIVERY_TOOLS.has(ev.toolName) || SHELL_PUSH.test(command) || SHELL_DELETE.test(command))
        return { deny: true, reason: REASON.helperAct };
      return { deny: false };
    }

    if (!job.started) return { deny: false };
    const mine = [...ev.boardsRoots, ...ev.memoryRoots];
    const shellWrite = SHELL_WRITE.test(command) && !mine.some((d) => norm(command).includes(norm(d)) || norm(command).includes(norm(relative(ev.cwd, d))));
    const delivery = DELIVERY_TOOLS.has(ev.toolName) || SHELL_PUSH.test(command) || shellWrite
      || (!!abs && !mine.some((d) => under(abs, d)));
    if (!delivery) return { deny: false };
    if (job.buildersDone < 1) return { deny: true, reason: REASON.deliverEarly };
    if ([...job.running.values()].some((r) => r.kind === 'builder')) return { deny: true, reason: REASON.builderRunning };
    return { deny: false };
  }
}
