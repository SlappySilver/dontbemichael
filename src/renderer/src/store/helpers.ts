import { create } from 'zustand';
import type { HookEvent } from '../../../shared/hookEvents';

/** A manager's helper: one running Agent/Task call (subagent), shown on the
 *  floor as a lower-level employee until it ends: at its call's end, or, when
 *  Claude Code launched it in the background, at its own HelperEnd event
 *  (hooks.ts helperLife). Round dbm4. */
export interface Helper {
  managerId: string;
  toolUseId: string;
  kind: 'scout' | 'builder' | 'helper';
  model?: string;
  label: string;
  /** Launched in the background: only its HelperEnd (or its manager leaving) ends it. */
  background?: boolean;
}

/** A started helper from a hook event, or null when the event starts none. */
export function helperFromEvent(e: HookEvent): Helper | null {
  if ((e.event !== 'PreToolUse' && e.event !== 'HelperResume') || e.blocked || !e.agentId || !e.toolUseId) return null;
  if (e.tool !== 'Agent' && e.tool !== 'Task') return null;
  const m = /^\s*(scout|builder)\s*:\s*(.*)$/i.exec(e.detail ?? '');
  const kind = m ? (m[1].toLowerCase() as 'scout' | 'builder') : 'helper';
  const h: Helper = { managerId: e.agentId, toolUseId: e.toolUseId, kind, model: e.model, label: (m ? m[2] : e.detail ?? '').trim() };
  return e.event === 'HelperResume' ? { ...h, background: true } : h;
}

export const addHelper = (list: Helper[], h: Helper): Helper[] =>
  list.some((x) => x.toolUseId === h.toolUseId) ? list : [...list, h];
/** A call's end removes its helper, unless that helper runs in the background (`all`: its own end). */
export const removeHelper = (list: Helper[], toolUseId: string, all = false): Helper[] =>
  list.some((x) => x.toolUseId === toolUseId && (all || !x.background)) ? list.filter((x) => x.toolUseId !== toolUseId || (!all && x.background)) : list;
/** The helpers of a manager whose turn ended (`all` false: background ones still work) or who was closed. */
export const clearManager = (list: Helper[], managerId: string, all = true): Helper[] =>
  list.some((x) => x.managerId === managerId && (all || !x.background)) ? list.filter((x) => x.managerId !== managerId || (!all && x.background)) : list;
export const toBackground = (list: Helper[], toolUseId: string): Helper[] =>
  list.map((x) => (x.toolUseId === toolUseId && !x.background ? { ...x, background: true } : x));

export const useHelpers = create<{
  helpers: Helper[];
  start: (h: Helper) => void;
  finish: (toolUseIds: string | string[] | undefined) => void;
  background: (toolUseId: string) => void;
  end: (toolUseId: string) => void;
  clear: (managerId: string, all?: boolean) => void;
}>((set) => ({
  helpers: [],
  start: (h) => set((s) => ({ helpers: addHelper(s.helpers, h) })),
  finish: (ids) => set((s) => ({ helpers: [ids ?? []].flat().reduce((l, id) => removeHelper(l, id), s.helpers) })),
  background: (id) => set((s) => ({ helpers: toBackground(s.helpers, id) })),
  end: (id) => set((s) => ({ helpers: removeHelper(s.helpers, id, true) })),
  clear: (managerId, all = true) => set((s) => ({ helpers: clearManager(s.helpers, managerId, all) }))
}));

/** Managers whose process ended by itself (agentExit's stopped list) or was stopped: no Stop event comes for them, so their helpers leave here. */
export function clearStoppedManagers(list: ReadonlyArray<{ agentId: string }>): void {
  for (const m of list) useHelpers.getState().clear(m.agentId);
}
