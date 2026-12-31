/**
 * Simple first (owner, 2026-12-31): a new office shows the floor, Michael and
 * what needs the owner. Every other tool opens once there is something in it,
 * or once the owner reaches for it, and then stays open. Quick find reaches all
 * of them from the first day.
 */
export const TOOLS = ['tasks', 'changes', 'pulse', 'boards', 'panel', 'settings'] as const;
export type Tool = (typeof TOOLS)[number];

/** Finished jobs before Pulse has something to say. */
export const PULSE_AFTER = 5;

export interface Work { tasks: number; done: number; boards: number; projects: number }

/** What the office's work opens by itself. `panel` and `settings` open only when asked for. */
export const toolsEarned = (w: Work): Tool[] => [
  ...(w.tasks > 0 ? ['tasks' as const] : []),
  ...(w.projects > 0 ? ['changes' as const] : []),
  ...(w.done >= PULSE_AFTER ? ['pulse' as const] : []),
  ...(w.boards > 0 ? ['boards' as const] : [])
];

export const isTool = (v: unknown): v is Tool => (TOOLS as readonly unknown[]).includes(v);

/** Known tools once each, in the order they show. */
export const cleanTools = (raw: unknown): Tool[] => TOOLS.filter((t) => Array.isArray(raw) && raw.includes(t));
