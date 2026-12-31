import { useEffect, useRef, useState } from 'react';

/** Main opens the report and saves a picture of the window; `failed` shows for two seconds when the page did not open. */
export function useReportProblem(): { busy: boolean; failed: boolean; report: () => Promise<boolean> } {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; clearTimeout(timer.current); };
  }, []);
  const report = async (): Promise<boolean> => {
    setState('busy');
    let ok = false;
    try { ok = (await window.cth.reportProblem()).ok; } catch { ok = false; }
    if (!mounted.current) return ok;
    clearTimeout(timer.current);
    setState(ok ? 'idle' : 'failed');
    if (!ok) timer.current = setTimeout(() => setState('idle'), 2000);
    return ok;
  };
  return { busy: state === 'busy', failed: state === 'failed', report };
}
