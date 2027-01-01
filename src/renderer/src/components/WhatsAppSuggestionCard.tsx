import { useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { showsAddBalance, type MailProposal } from '@shared/mailProposals';
import { BIRD_BILLING_URL, maskPhone, windowOpen } from '@shared/whatsapp';
import { useStore } from '@/store/store';
import { AgentAvatar } from './AgentAvatar';
import type { MemberLook } from './askMeFilter';
import { FoldBody, FoldHeader, foldCardClass, foldCardStyle, type FoldControl } from './AskCardFold';
import { GrowingTextarea } from './GrowingTextarea';
import { PixelButton } from './PixelButton';
import { InfoTip } from './InfoTip';

const isolate = (s: string): string => `⁨${s}⁩`;

/** The store's short answers; anything else is already plain words for the owner. */
const CODES = new Set(['invalid', 'not found', 'already decided', 'text needed', 'note needed', 'not recorded', 'use send or copy']);

const field: CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '6px 8px', border: 'none', outline: 'none',
  background: 'var(--cth-card)', color: 'var(--cth-ink)',
  fontFamily: 'var(--cth-font-ui)', fontSize: 12.5, lineHeight: '18px'
};
const label: CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--cth-ink-3)' };
const meta: CSSProperties = { fontSize: 12, lineHeight: '16px', color: 'var(--cth-ink-2)', overflowWrap: 'anywhere' };

/**
 * A WhatsApp reply a member suggested (docs/designs/whatsapp-channel.md), on
 * Ask me. The owner can edit it, then Send it from the office (only within 24
 * hours of the customer's last message), Copy it to WhatsApp to send from the
 * phone, Ask for changes, or not send it.
 */
export function WhatsAppSuggestionCard({ p, refresh, look: lk, hide, fold: f }: { p: MailProposal; refresh: () => void; look?: MemberLook; hide: boolean; fold: FoldControl }) {
  const { t } = useTranslation();
  const agents = useStore((s) => s.agents);
  const name = agents.find((a) => a.id === p.agentId)?.name ?? p.agentId;
  const masked = maskPhone(p.contact?.key ?? p.to);
  const who = p.contact?.name ? `${p.contact.name} (${masked})` : masked;
  const [text, setText] = useState(p.approved?.body ?? p.body);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canSend = windowOpen(p.lastInboundAt, Date.now());
  const shown = error ?? p.sendError ?? null;
  // A Send refused for balance: Add funds in Bird leads and Send steps back
  // until the next Send or Copy (docs/designs/whatsapp-setup-review.md, E3, DR-9).
  const addBalance = showsAddBalance(p);
  const [openFailed, setOpenFailed] = useState(false);
  const openBilling = (): void => {
    setOpenFailed(false);
    const failed = (): void => { console.warn('[whatsapp] open page failed'); setOpenFailed(true); };
    window.cth.openExternal(BIRD_BILLING_URL).then((r) => { if (!r?.ok) failed(); }, failed);
  };

  const decide = async (how: 'send' | 'copy' | 'changes' | 'decline'): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const res = await window.cth.decideWhatsApp(p.id, how, how === 'decline' ? undefined : text, how === 'changes' ? note : undefined);
      if (!res.ok) setError(res.error && !CODES.has(res.error) ? res.error : t('askMe.mailFailed'));
    } catch {
      setError(t('askMe.mailFailed'));
    } finally {
      setBusy(false);
      refresh();
    }
  };

  return (
    <section
      aria-label={lk ? `${t('askMe.waTitle', { name })}, ${lk.dept}` : t('askMe.waTitle', { name })}
      data-askme-hidden={hide || undefined}
      data-whatsapp-card
      className={foldCardClass(f.open)}
      style={foldCardStyle(f.open, hide)}
    >
      <FoldHeader open={f.open} toggle={f.toggle} summary={<>{t('askMe.waTo', { to: isolate(who) })}<br />{text.split('\n')[0]}</>} title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, fontWeight: 600, lineHeight: '17px', color: 'var(--cth-ink)' }}>
          <AgentAvatar id={p.agentId} name={name} size={17} />
          {t('askMe.waTitle', { name })}
        </div>
      } />
      <FoldBody open={f.open} pin={f.pin}>
        <div style={meta}>
          <div>{t('askMe.waTo', { to: isolate(who) })}</div>
          {p.why && <div dir="auto">{p.why}</div>}
        </div>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span style={{ ...label, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            {t('askMe.waReply')}
            <InfoTip text={t('askMe.waTip')} />
          </span>
          <GrowingTextarea className="cth-input" value={text} onChange={(e) => setText(e.target.value)} disabled={busy} maxHeight={320} dir="auto" style={field} />
        </label>
        {!canSend && <div style={meta}>{t('askMe.waWindowClosed')}</div>}
        {asking && (
          <GrowingTextarea
            className="cth-input" autoFocus value={note} onChange={(e) => setNote(e.target.value)} disabled={busy} dir="auto"
            placeholder={t('askMe.mailNote')} aria-label={t('askMe.mailNote')} style={field}
          />
        )}
        {shown && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div role="alert" style={{ fontSize: 12, lineHeight: '15px', color: 'var(--cth-coral-text)' }}>{shown}</div>
            {addBalance && <PixelButton variant="primary" size="sm" onClick={openBilling}>{t('askMe.waAddBalance')}</PixelButton>}
          </div>
        )}
        {addBalance && openFailed && <OpenFailed url={BIRD_BILLING_URL} />}
        <div style={{ display: 'flex', gap: 7, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          {asking ? (
            <>
              <PixelButton variant="secondary" size="sm" disabled={busy} onClick={() => setAsking(false)}>{t('askMe.mailCancel')}</PixelButton>
              <PixelButton variant="primary" size="sm" disabled={busy || !note.trim()} onClick={() => void decide('changes')}>{t('askMe.mailSendNote')}</PixelButton>
            </>
          ) : (
            <>
              <PixelButton variant="secondary" size="sm" disabled={busy} onClick={() => void decide('decline')}>{t('askMe.mailDecline')}</PixelButton>
              <PixelButton variant="secondary" size="sm" disabled={busy} onClick={() => setAsking(true)}>{t('askMe.mailChanges')}</PixelButton>
              <PixelButton variant={canSend ? 'secondary' : 'primary'} size="sm" disabled={busy || !text.trim()} onClick={() => void decide('copy')}>{t('askMe.waCopy')}</PixelButton>
              {canSend && <PixelButton variant={addBalance ? 'secondary' : 'primary'} size="sm" disabled={busy || !text.trim()} onClick={() => void decide('send')}>{t('askMe.waSend')}</PixelButton>}
            </>
          )}
        </div>
      </FoldBody>
    </section>
  );
}

/** A Bird page the system would not open: the address, to copy into a browser
 *  (Settings and the WhatsApp card). */
function OpenFailed({ url }: { url: string }) {
  const { t } = useTranslation();
  return (
    <div role="alert" style={{ fontSize: 13, lineHeight: '18px', color: 'var(--cth-ink)' }}>
      {t('whatsapp.openFailed')} <span style={address}>{url}</span>
    </div>
  );
}

const address: CSSProperties = { fontFamily: 'var(--cth-font-mono, monospace)', fontSize: 12, background: 'var(--cth-card)', padding: '1px 4px', borderRadius: 4, userSelect: 'all', overflowWrap: 'anywhere' };
