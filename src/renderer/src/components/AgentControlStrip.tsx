import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelButton } from './PixelButton';
import { useStore } from '@/store/store';
import { isComposingKey } from '@shared/imeGuard';

/** The note the owner gives a member in 1:1 (docs/designs/owner-talks-via-michael.md);
 *  outside 1:1 there is nothing to show. */
export function AgentControlStrip({ agentId }: { agentId: string }) {
  const { t } = useTranslation();
  const [steer, setSteer] = useState('');
  const inOneOnOne = useStore((s) => !!s.agents.find((a) => a.id === agentId)?.onHold);
  const [note, setNote] = useState('');
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = (m: string) => {
    setNote(m);
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(''), 1800);
  };

  const sendSteer = async () => {
    const t_ = steer.trim();
    if (!t_) return;
    await window.cth.controlSteer(agentId, t_);
    setSteer('');
    flash(t('agentControl.flashSteer'));
  };

  if (!inOneOnOne) return null;

  return (
    <div style={{
      display: 'flex', flexDirection: 'column', gap: 6,
      padding: '6px 8px', background: 'var(--cth-paper-100)',
      borderBottom: '1px solid var(--cth-ink-300)', flexShrink: 0
    }}>
      <div style={{ display: 'flex', gap: 6 }}>
        <input
          className="cth-input"
          value={steer}
          onChange={(e) => setSteer(e.target.value)}
          onKeyDown={(e) => { if (isComposingKey(e)) return; if (e.key === 'Enter') sendSteer(); }}
          placeholder={t('agentControl.steerPlaceholder')}
          style={{
            flex: 1, padding: '4px 6px', background: 'var(--cth-paper-100)', border: 'none',
            fontFamily: 'var(--cth-font-ui)',
            fontSize: 12, color: 'var(--cth-ink-900)', outline: 'none'
          }}
        />
        <PixelButton variant="secondary" size="sm" onClick={sendSteer} disabled={!steer.trim()}>
          <span
            className="cth-tip cth-tip-wrap"
            data-tip={t('agentControl.steerTip')}
            aria-label={t('agentControl.steerAria')}
          >{t('agentControl.steer')}</span>
        </PixelButton>
      </div>
      {note && <span style={{ fontSize: 12, color: 'var(--cth-ink-500)' }}>{note}</span>}
    </div>
  );
}
