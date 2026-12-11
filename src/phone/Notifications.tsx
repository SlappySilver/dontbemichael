import { useCallback, useEffect, useState } from 'react';
import { ALERT_KINDS, type PhoneAlertKind } from '@shared/phoneApi';
import { W } from './words';

/** The Android app's bridge for the notification choices. Absent in a plain browser. */
export interface AlertsBridge {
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

type Choice = Record<PhoneAlertKind | 'on' | 'allowed' | 'sleepOk', boolean>;
const read = (): Choice | null => {
  try { const j = JSON.parse(alertsBridge()?.get() ?? ''); return j && typeof j === 'object' ? { on: j.on !== false, question: j.question !== false, done: j.done !== false, stuck: j.stuck !== false, reply: j.reply !== false, allowed: j.allowed !== false, sleepOk: j.sleepOk !== false } : null; } catch { return null; }
};

function Switch({ label, on, off, flip }: { label: string; on: boolean; off?: boolean; flip: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={off} className="pv-sw" onClick={flip}>
      <span className="pv-sw-l">{label}</span>
      <span className="pv-sw-t" aria-hidden="true"><span className="pv-sw-k" /></span>
    </button>
  );
}

/** Which notifications the app may send: one main switch and one per kind. The app keeps the choice; the page only shows it. */
export function Notifications({ back }: { back: () => void }) {
  const [c, setC] = useState<Choice | null>(read);
  const load = useCallback(() => setC(read()), []);
  useEffect(() => {
    const look = () => { if (document.visibilityState !== 'hidden') load(); };
    load();
    document.addEventListener('visibilitychange', look);
    addEventListener('pageshow', look);
    addEventListener('focus', look); // back from a question Android asked over this page
    return () => { document.removeEventListener('visibilitychange', look); removeEventListener('pageshow', look); removeEventListener('focus', look); };
  }, [load]);
  const flip = (name: PhoneAlertKind | 'on') => {
    if (!c) return;
    try { alertsBridge()?.set(name, !c[name]); } catch { /* the read below shows what stayed */ }
    load();
  };
  return (
    <section aria-labelledby="pv-nt">
      <div className="pv-nbar"><button className="pv-link" onClick={back}>{W.back}</button><h2 id="pv-nt" className="pv-nh">{W.notif.title}</h2></div>
      {!c ? <p className="pv-empty">{W.notif.none}</p> : (
        <>
          {!c.allowed && (
            <div className="pv-warn" role="status">{W.notif.blocked}<button className="pv-link" onClick={() => { try { alertsBridge()?.openSettings?.(); } catch { /* nothing to open */ } }}>{W.notif.open}</button></div>
          )}
          <div className="pv-card pv-sws"><Switch label={W.notif.main} on={c.on} flip={() => flip('on')} /></div>
          <div className={`pv-card pv-sws${c.on ? '' : ' pv-sws-off'}`}>
            {ALERT_KINDS.map((k) => <Switch key={k} label={W.notif[k]} on={c[k]} off={!c.on} flip={() => flip(k)} />)}
          </div>
          {/* Below the switches: it comes and goes with the main switch and must not move it under the thumb. */}
          {c.on && c.allowed && !c.sleepOk && (
            <div className="pv-warn" role="status">{W.notif.sleep}<button className="pv-link" onClick={() => { try { alertsBridge()?.allowSleep?.(); } catch { /* nothing to open */ } }}>{W.notif.allow}</button></div>
          )}
        </>
      )}
    </section>
  );
}
