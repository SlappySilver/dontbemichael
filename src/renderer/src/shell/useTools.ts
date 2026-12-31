import { useEffect, useRef, useState } from 'react';
import { TOOLS, cleanTools, isTool, toolsEarned, type Tool } from '@shared/tools';
import { useStore } from '@/store/store';
import type { HarnessConfig } from '@/store/config';
import { useNeedsYou } from './useNeedsYou';

/** Is this tool open yet (shared/tools.ts)? */
export const useTool = (tool: Tool): boolean => useStore((s) => s.tools.includes(tool));

/** Opens tools for good. The settings keep them, so they are there next time. */
export function openTools(...more: Tool[]): void {
  const have = useStore.getState().tools;
  const next = TOOLS.filter((t) => have.includes(t) || more.includes(t));
  if (next.length === have.length) return;
  setTools(next);
}
export function setTools(next: Tool[]): void {
  useStore.setState({ tools: next });
  void window.cth.updateConfig({ tools: next }).catch(() => { /* they open again with the next piece of work */ });
}

/** Runs once, in App: takes the saved tools, then opens each one as the office's work, or the owner, reaches it. */
export function useToolsOpening(config: HarnessConfig | null): void {
  const ready = !!config?.onboardingComplete;
  const loaded = useRef(false);
  if (ready && !loaded.current) {
    loaded.current = true;
    useStore.setState({ tools: cleanTools(config?.tools) });
  }
  const { tasks } = useNeedsYou();
  const view = useStore((s) => s.floorView);
  const tools = useStore((s) => s.tools);
  const boardsOpen = useTool('boards');
  const [boards, setBoards] = useState(0);
  useEffect(() => {
    if (!ready || boardsOpen) return;
    const look = (): void => { void window.cth.listBoards().then((b) => setBoards(b.length)).catch(() => { /* looked at again in a minute */ }); };
    look();
    const timer = setInterval(look, 60_000);
    return () => clearInterval(timer);
  }, [ready, boardsOpen]);
  const done = tasks.filter((t) => t.status === 'done').length;
  const projects = config?.projects?.length ?? 0;
  useEffect(() => {
    if (!ready) return;
    openTools(...toolsEarned({ tasks: tasks.length, done, boards, projects }), ...(isTool(view) ? [view] : []));
  }, [ready, tasks.length, done, boards, projects, view, tools]);
}
