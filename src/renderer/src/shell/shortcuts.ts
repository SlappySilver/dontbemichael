/** Keyboard shortcuts for the whole app. Ctrl on Windows and Linux, Cmd on a Mac. */
import type { Tool } from '@shared/tools';

export type View = 'office' | Extract<Tool, 'tasks' | 'changes' | 'pulse' | 'boards'>;
export const VIEWS: View[] = ['office', 'tasks', 'changes', 'pulse', 'boards'];
/** The tabs on show, in order: Ctrl+1 is the first one. */
export const viewsOpen = (tools: readonly Tool[]): View[] => VIEWS.filter((v) => v === 'office' || tools.includes(v));

export type Shortcut = { do: 'find' } | { do: 'settings' } | { do: 'talk' } | { do: 'view'; view: View } | null;

export interface KeyPress { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }

/** What a key press asks for. Nothing while a terminal has the keyboard: its keys belong to the program in it. */
export function shortcutFor(e: KeyPress, o: { mac: boolean; inTerminal: boolean; tools: readonly Tool[] }): Shortcut {
  const mod = o.mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (!mod || e.altKey || e.shiftKey || o.inTerminal) return null;
  const k = e.key.toLowerCase();
  if (k === 'k') return { do: 'find' };
  if (k === ',') return { do: 'settings' };
  if (k === 'j') return { do: 'talk' };
  const view = /^[1-9]$/.test(k) ? viewsOpen(o.tools)[Number(k) - 1] : undefined;
  return view ? { do: 'view', view } : null;
}

export const isMac = (): boolean => window.cth?.platform === 'darwin';
export const keyText = (key: string): string => (isMac() ? `⌘${key}` : `Ctrl ${key}`);
