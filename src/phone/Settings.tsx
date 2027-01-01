import { useEffect, useState } from 'react';
import { W } from './words';

/** The Android app's bridge for its notifications. Absent in a plain browser. */
interface AlertsBridge {
  get(): string;
  set(name: string, value: boolean): void;
  openSettings?(): void;
  allowSleep?(): void;
  seeing?(place: string): void;
}
export const alertsBridge = (): AlertsBridge | undefined => {
  const b = (window as unknown as { DbmAlerts?: AlertsBridge }).DbmAlerts;
  return b && typeof b.get === 'function' && typeof b.set === 'function' ? b : undefined;
};

type Choice = { on: boolean; allowed: boolean; sleepOk: boolean };
const read = (): Choice | null => {
  try {
    const j = JSON.parse(alertsBridge()?.get() ?? '');
    // `question` is the older app's own switch for this one kind: both must be on.
    return j && typeof j === 'object' ? { on: j.on !== false && j.question !== false, allowed: j.allowed !== false, sleepOk: j.sleepOk !== false } : null;
  } catch { return null; }
};

/** The only other screen: notifications on or off, and disconnect. */
export function Settings({ back, leave }: { back: () => void; leave: () => void }) {
  const [c, setC] = useState<Choice | null>(read);
  const [sure, setSure] = useState(false);
  useEffect(() => {
    const look = (): void => { if (document.visibilityState !== 'hidden') setC(read()); };
    document.addEventListener('visibilitychange', look);
    addEventListener('focus', look); // back from a question Android asked over this page
    return () => { document.removeEventListener('visibilitychange', look); removeEventListener('focus', look); };
  }, []);
  const flip = (): void => {
    if (!c) return;
    const b = alertsBridge();
    try { b?.set('question', !c.on); b?.set('on', !c.on); } catch { /* the read below shows what stayed */ }
    setC(read());
  };
  return (
    <div className="pv-scroll">
      <button className="pv-link" onClick={back}>{W.back}</button>
      {c && (
        <button type="button" role="switch" aria-checked={c.on} className="pv-sw" onClick={flip}>
          <span>{W.notify}</span>
          <span className="pv-sw-t" aria-hidden="true"><span className="pv-sw-k" /></span>
        </button>
      )}
      {c?.on && !c.allowed && <div className="pv-warn" role="status">{W.blocked}<button className="pv-link" onClick={() => { try { alertsBridge()?.openSettings?.(); } catch { /* nothing to open */ } }}>{W.openAndroid}</button></div>}
      {c?.on && c.allowed && !c.sleepOk && <div className="pv-warn" role="status">{W.sleep}<button className="pv-link" onClick={() => { try { alertsBridge()?.allowSleep?.(); } catch { /* nothing to open */ } }}>{W.allow}</button></div>}
      {sure
        ? <div className="pv-warn" role="alert">{W.disconnectSure}<button className="pv-link" onClick={leave}>{W.disconnectYes}</button></div>
        : <button className="pv-link" onClick={() => setSure(true)}>{W.disconnect}</button>}
    </div>
  );
}
