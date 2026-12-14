import { useEffect } from 'react';
import type { PhoneSnapshot } from '@shared/phoneApi';
import { StudioStage } from '@/scene/studio/StudioStage';
import { feedOffice, useOfficeConfig } from './officeFeed';
import { W } from './words';

/** The office as the desktop draws it: pinch to zoom, drag the floor to pan, drag a cubicle to move it (the PC saves it). Below it, a plain list of who is doing what. */
export function Office({ snap, leave, goMichael, moveCubicle }: { snap: PhoneSnapshot; leave: () => void; goMichael: () => void; moveCubicle: (spot: string, x: number, y: number) => Promise<{ ok?: boolean }> }) {
  const cfg = useOfficeConfig();
  useEffect(() => { feedOffice(snap); }, [snap]);
  return (
    <>
      {snap.members.every((m) => m.live === 'offline') && (
        <div className="pv-asleep" role="status"><p><b>{W.allAway}</b> {snap.windowOpen ? W.michaelAway : W.windowClosed}</p>{snap.windowOpen && <button className="pv-btn pv-btn-sm" onClick={goMichael}>{W.wake}</button>}</div>
      )}
      <div className="pv-pic" role="img" aria-label={`${snap.officeName}: ${snap.members.length} people`} tabIndex={0}>
        <StudioStage config={cfg} quietCards moveCubicle={moveCubicle} />
      </div>
      <ul className="pv-list" aria-label={W.who}>
        {snap.members.length === 0 && <li className="pv-empty">{W.empty.members}</li>}
        {snap.members.map((m) => (
          <li key={m.id} className="pv-card">
            <div className="pv-row">
              <span className={`pv-dot pv-dot-${m.live}`} aria-hidden="true" />
              <b className="pv-name">{m.name}</b>
              {m.boss && <span className="pv-tag">{W.boss}</span>}
              <span className={`pv-chip pv-chip-${m.live}`}>{W.live[m.live]}</span>
            </div>
            <div className="pv-sub">{m.role}</div>
            {m.doing && <div className="pv-doing">{m.doing}</div>}
            {m.taskTitle && <div className="pv-mono">{m.taskId ? `${m.taskId} · ` : ''}{m.taskTitle}</div>}
          </li>
        ))}
      </ul>
      <button className="pv-link" onClick={leave}>{W.disconnect}</button>
    </>
  );
}
