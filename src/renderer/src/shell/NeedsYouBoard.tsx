import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore, type Agent } from '@/store/store';
import type { HarnessConfig } from '@/store/config';
import { AskMeTab } from '@/components/AskMeTab';
import { InfoTip } from '@/components/InfoTip';
import { PixelButton } from '@/components/PixelButton';
import { useRestoreTeam } from '@/hooks/useRestoreTeam';
import { useResolvedGodName } from '@/hooks/useResolvedGodName';
import { officeBlockers, useNeedsYou, useNeedsYouCount } from './useNeedsYou';
import { focusNeedsYouPill } from './rightColumn';
import { MinimizeColumnButton } from './NeedsYouRail';

/**
 * The Needs you board (branding/DESIGN.md 7.6 and 7.8): the questions Michael
 * could not settle, and the schedule requests he passed on. It opens whenever
 * something waits
 * (docs/designs/needs-you-empty-state.md). While anything waits it stays open
 * and has no close; the x appears only when nothing waits (owner, 2026-10-02).
 */
export function NeedsYouBoard() {
  const { t } = useTranslation();
  const godName = useResolvedGodName();
  const count = useNeedsYouCount();
  const [closeHover, setCloseHover] = useState(false);
  // Michael's paper plane lands top right; with the pill hidden while the
  // column shows, this count catches it (needs-you-pill-hides.md, E3).
  const [bump, setBump] = useState(0);
  useEffect(() => {
    const on = () => setBump((n) => n + 1);
    window.addEventListener('cth:needs-you-ping', on);
    return () => window.removeEventListener('cth:needs-you-ping', on);
  }, []);
  const close = () => { useStore.getState().setRightColumn('closed'); focusNeedsYouPill(); };
  // With Michael stopped nothing here is routed (owner, 2026-10-30): say so,
  // so an answer is not given into a silence.
  const michaelStopped = useStore((s) => (Object.values(s.stopped).some((m) => m.isMichael) || s.godStatus === 'failed') && s.godStatus !== 'booting');
  // The board waits while the office opens at launch (App.tsx): say why.
  const opening = useStore((s) => s.launchLock);
  // A stop only the owner can fix keeps the team out until it is fixed: its
  // card says what to do, so no line here says answers wait for the team.
  const { engineSetup, stop } = useNeedsYou();
  const blocked = officeBlockers({ engineSetup, stop }) > 0;
  return (
    <div style={{
      height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', gap: 12,
      padding: '14px 16px 12px'
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        <h2 tabIndex={-1} data-needs-you-heading className="cth-needs-heading" style={{ margin: 0, fontSize: 15, fontWeight: 600, letterSpacing: '-0.02em', color: 'var(--cth-ink)' }}>
          {t('shell.needsYou')}
        </h2>
        {count > 0 && (
          <span key={bump} className={bump ? 'cth-needs-bump' : undefined} style={{
            minWidth: 20, height: 20, padding: '0 6px', borderRadius: 'var(--cth-r-pill)', display: 'inline-grid', placeItems: 'center',
            background: 'var(--cth-coral-strong)', color: 'var(--cth-on-coral)',
            fontFamily: 'var(--cth-font-mono)', fontSize: 12, fontWeight: 600
          }}>{count}</span>
        )}
        <InfoTip text={t('shell.needsYouInfo', { godName })} />
        {/* Minimize to a slim strip with the count (needs-you-minimize.md, D2). */}
        <span style={{ marginInlineStart: 'auto', display: 'inline-flex' }}><MinimizeColumnButton size={26} /></span>
        {count === 0 && <button
          onClick={close}
          onMouseEnter={() => setCloseHover(true)}
          onMouseLeave={() => setCloseHover(false)}
          aria-label={t('panel.close')}
          title={t('panel.close')}
          style={{
            width: 24, height: 24, padding: 0, border: 'none', borderRadius: 'var(--cth-r-sm)',
            cursor: 'pointer',
            background: closeHover ? 'var(--cth-neutral-soft)' : 'transparent',
            color: closeHover ? 'var(--cth-ink-2)' : 'var(--cth-ink-3)',
            fontSize: 13, lineHeight: 1,
            transition: 'background var(--cth-dur-fast) var(--cth-ease), color var(--cth-dur-fast) var(--cth-ease)'
          }}
        >✕</button>}
      </div>
      {michaelStopped && !blocked && (
        <div role="note" style={{
          flexShrink: 0, display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 'var(--cth-r-md)',
          background: 'var(--cth-amber-soft)', boxShadow: 'inset 0 0 0 1px var(--cth-amber)'
        }}>
          <span style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: '18px', color: 'var(--cth-ink)' }}>{t('shell.michaelStopped', { godName })}</span>
          <PixelButton variant="secondary" size="sm" onClick={() => useStore.getState().requestMichaelStart()}>{t('office.stopped.startAgain')}</PixelButton>
        </div>
      )}
      {opening && !michaelStopped && !blocked && (
        <div role="note" style={{
          flexShrink: 0, padding: '8px 10px', borderRadius: 'var(--cth-r-md)', fontSize: 13, lineHeight: '18px',
          color: 'var(--cth-ink)', background: 'var(--cth-indigo-soft)', boxShadow: 'inset 0 0 0 1px var(--cth-indigo)'
        }}>{t('shell.answersWait')}</div>
      )}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <AskMeTab />
      </div>
    </div>
  );
}

/** Last session's team, not started yet: bring them all back, or leave one out.
 *  Floats over the office's top left corner (D5): it is about the floor, so it
 *  never opens the column or counts toward Needs you. */
export function RestoreTeamBanner({ config }: { config: HarnessConfig }) {
  const { t } = useTranslation();
  const restorable = useStore((s) => s.restorableAgents);
  const { restoring, restoreTeam } = useRestoreTeam(config);
  const busy = restoring;
  // Simple first: everyone at once; the names, to leave someone out, are one click away.
  const [choose, setChoose] = useState(false);
  if (!restorable.length && !busy) return null;
  return (
    <div style={{
      position: 'absolute', top: 12, insetInlineStart: 16, zIndex: 55, maxWidth: 'min(377px, 100% - 32px)', 
      padding: '10px 12px', borderRadius: 'var(--cth-r-xl)',
      background: 'var(--cth-card)', boxShadow: 'inset 0 0 0 1px var(--cth-line), var(--cth-shadow-lg)',
      display: 'flex', flexDirection: 'column', gap: 8
    }}>
      <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--cth-ink)' }}>
        {busy ? t('shell.restoring') : t('shell.restoreTitle', { count: restorable.length })}
      </div>
      {!busy && (
        <>
          {choose && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {restorable.map((a: Agent) => (
              <span key={a.id} style={{
                display: 'inline-flex', alignItems: 'center', gap: 4, height: 24, padding: '0 4px 0 10px',
                borderRadius: 'var(--cth-r-pill)', background: 'var(--cth-neutral-soft)',
                fontSize: 12, fontWeight: 600, color: 'var(--cth-ink-2)'
              }}>
                {a.name}
                <button
                  onClick={() => useStore.getState().removeRestorableAgent(a.id)}
                  aria-label={t('shell.dismiss', { name: a.name })}
                  title={t('shell.dismiss', { name: a.name })}
                  style={{
                    width: 18, height: 18, padding: 0, border: 'none', borderRadius: '50%', cursor: 'pointer',
                    background: 'transparent', color: 'var(--cth-ink-3)', fontSize: 12, lineHeight: 1
                  }}
                >✕</button>
              </span>
            ))}
          </div>}
          <div style={{ display: 'flex', gap: 8 }}>
            <PixelButton variant="primary" size="sm" onClick={() => void restoreTeam()}>
              {t('shell.restoreAll', { count: restorable.length })}
            </PixelButton>
            {!choose && <PixelButton variant="secondary" size="sm" onClick={() => setChoose(true)}>{t('shell.restoreChoose')}</PixelButton>}
          </div>
        </>
      )}
    </div>
  );
}
