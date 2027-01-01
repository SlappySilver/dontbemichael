/**
 * The About card at the top of Settings → General: what this install is and
 * whether it is current, in one v2 card (docs/designs/about-updates-card.md,
 * owner 2026-10-01). It merged the old hero card and the Updates block, which
 * said the version twice and offered release notes three ways.
 *
 * The name, the version once, and where the team runs (behind an info icon).
 * A quiet footer carries the app level links.
 */
import { useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { InfoTip } from './InfoTip';
import { WhatsNewPopover } from './WhatsNewPopover';
import { REPO_URL } from '@shared/version';
import { groupName, panelStyle } from './fieldText';

declare const __APP_VERSION__: string;

export function SettingsHeroCard() {
  const { t } = useTranslation();
  // What's new opens a popover right under its link (owner, 2026-10-02).
  const [notesOpen, setNotesOpen] = useState(false);
  const whatsNewRef = useRef<HTMLButtonElement | null>(null);
  const toggleNotes = () => setNotesOpen((v) => !v);
  const open = (url: string) => () => { void window.cth.openExternal(url); };

  return (
    // It sits in Settings' scrolling flex column: never shrink. With overflow
    // hidden a flex item may shrink below its content, and the column crushed
    // the whole card to 1px (owner, 2026-10-01). Nothing here needs clipping.
    // On the shared soft panel like every Settings group (app-style-rollout.md AS2).
    <div style={{ flexShrink: 0, background: panelStyle.background, borderRadius: panelStyle.borderRadius }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '14px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 220 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h3 style={groupName}>
                Virtual Office
              </h3>
              <span style={{ fontFamily: 'var(--cth-font-mono)', fontSize: 13, fontWeight: 600, color: 'var(--cth-ink-2)' }}>v{__APP_VERSION__}</span>
              <span style={{
                display: 'inline-flex', alignItems: 'center', gap: 4, borderRadius: 'var(--cth-r-pill)', padding: '1px 8px',
                fontSize: 12, lineHeight: '14px', fontWeight: 600, letterSpacing: '.06em', textTransform: 'uppercase',
                background: 'var(--cth-mint-light)', color: 'var(--cth-ink)'
              }}>{t('settingsHero.local')}</span>
              <InfoTip label={t('settingsHero.local')} text={t('settingsHero.localTip')} />
            </div>
          </div>
        </div>
      </div>

      {/* App level links, quiet (DESIGN.md 7.7). What's new opens the notes in
          the app, with the full changelog one link inside (owner, 2026-10-02). */}
      <div style={{ position: 'relative', display: 'flex', flexWrap: 'wrap', gap: 18, padding: '9px 16px', borderTop: '1px solid var(--cth-line)' }}>
        <button type="button" ref={whatsNewRef} style={footLink} onClick={toggleNotes} aria-expanded={notesOpen} aria-haspopup="dialog">{t('settingsHero.whatsNew')}</button>
        <button type="button" style={footLink} onClick={open(REPO_URL)}>{t('settingsHero.onGitHub')}</button>
        {notesOpen && <WhatsNewPopover anchor={whatsNewRef} onClose={() => setNotesOpen(false)} />}
      </div>
    </div>
  );
}

const footLink: CSSProperties = {
  padding: 0, border: 'none', background: 'transparent', cursor: 'pointer',
  fontFamily: 'var(--cth-font-ui)', fontSize: 12, lineHeight: '18px', fontWeight: 600, color: 'var(--cth-ink-2)'
};
