import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { HireRequest } from '@shared/officeControl';
import { useResolvedGodName } from '@/hooks/useResolvedGodName';
import { AgentAvatar } from './AgentAvatar';
import { ALWAYS_OPEN, FoldBody, FoldHeader, foldCardClass, foldCardStyle, type FoldControl } from './AskCardFold';
import { PixelButton } from './PixelButton';

/** Michael asks to hire someone: who, and why in a sentence or two (owner,
 *  2026-12-31). Nobody joins until Approve. The same frame as a schedule card. */
export function HireRequestCards({ requests, refresh, hiddenIds, fold }: {
  requests: HireRequest[];
  refresh: () => void;
  hiddenIds?: ReadonlySet<string>;
  fold?: (id: string) => FoldControl;
}) {
  const { t } = useTranslation();
  const godName = useResolvedGodName();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ id: string; reason: string } | null>(null);

  const decide = async (id: string, approve: boolean): Promise<void> => {
    setBusy(id);
    setFailed(null);
    const r = await window.cth.decideHireRequest(id, approve).catch((e) => ({ ok: false, error: String(e) }));
    if (!r.ok) setFailed({ id, reason: r.error ?? '' });
    setBusy(null);
    refresh();
  };

  return (
    <>
      {requests.map((r) => {
        const title = r.member ? t('hire.askNamed', { name: r.member, role: r.role }) : t('hire.ask', { role: r.role });
        const hide = !!hiddenIds?.has(r.id);
        const f = fold?.(r.id) ?? ALWAYS_OPEN;
        return (
          <section key={r.id} aria-label={title} data-askme-hidden={hide || undefined}
            className={foldCardClass(f.open)} style={foldCardStyle(f.open, hide)}>
            <FoldHeader open={f.open} toggle={f.toggle} summary={r.reason} title={
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, lineHeight: '18px', color: 'var(--cth-ink)' }}>
                <AgentAvatar id="god" name={godName} size={17} />
                {title}
              </div>
            } />
            <FoldBody open={f.open} pin={f.pin}>
              <div dir="auto" style={{ fontSize: 13, lineHeight: '19px', color: 'var(--cth-ink-2)', overflowWrap: 'anywhere' }}>{r.reason}</div>
              {failed?.id === r.id && (
                <div role="alert" style={{ fontSize: 12, lineHeight: '16px', color: 'var(--cth-coral-text)' }}>{t('hire.failed', { reason: failed.reason })}</div>
              )}
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <PixelButton variant="secondary" size="sm" disabled={busy === r.id} onClick={() => void decide(r.id, false)}>{t('askMe.decline')}</PixelButton>
                <PixelButton variant="primary" size="sm" disabled={busy === r.id} onClick={() => void decide(r.id, true)}>
                  {busy === r.id ? t('addAgent.spawning') : t('askMe.approve')}
                </PixelButton>
              </div>
            </FoldBody>
          </section>
        );
      })}
    </>
  );
}
