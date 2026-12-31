import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/Icon';
import { nextIndex } from './businessMenuRows';
import { useReportProblem } from './useReportProblem';
import { keyText } from './shortcuts';

declare const __APP_VERSION__: string;

/** The one menu in the top bar: what is not needed every day, by name. */
export function AppMenu({ dark, onTheme, onOpenSettings }: { dark: boolean; onTheme: () => void; onOpenSettings: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const rows = useRef<Array<HTMLButtonElement | null>>([]);
  const problem = useReportProblem();

  const close = (refocus: boolean): void => { setOpen(false); if (refocus) button.current?.focus(); };
  useEffect(() => {
    if (!open) return;
    rows.current[0]?.focus();
    const onDown = (e: MouseEvent): void => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const items: { icon: IconName; label: string; keys?: string; tip?: string; stay?: boolean; disabled?: boolean; run: () => void }[] = [
    { icon: 'gear', label: t('shell.settings'), keys: keyText(','), run: onOpenSettings },
    { icon: 'sparkle', label: dark ? t('shell.themeLight') : t('shell.themeDark'), run: onTheme },
    // Stays open while it works, so a page that did not open is said on the row itself.
    { icon: 'flag', label: problem.failed ? t('shell.reportProblemFailed') : t('shell.reportProblem'), tip: t('shell.reportProblemTip'), stay: true, disabled: problem.busy, run: () => { void problem.report().then((ok) => { if (ok) close(true); }); } },
    { icon: 'x', label: t('shell.closeOffice'), run: () => { void window.cth.requestQuit(); } }
  ];
  const onKey = (e: ReactKeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); close(true); return; }
    if (e.key === 'Tab') { close(false); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      rows.current[nextIndex(rows.current.findIndex((r) => r === document.activeElement), items.length, e.key)]?.focus();
    }
  };

  return (
    <div ref={wrap} className="cth-titlebar-nodrag" style={{ position: 'relative' }}>
      <button ref={button} type="button" aria-haspopup="menu" aria-expanded={open} aria-label={t('shell.menu')} title={t('shell.menu')}
        onClick={() => setOpen(!open)} className="cth-settings-btn" style={iconButton}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
      </button>
      {open && (
        <div role="menu" aria-label={t('shell.menu')} onKeyDown={onKey} style={menu}>
          {items.map((it, i) => (
            <button key={it.label} ref={(el) => { rows.current[i] = el; }} type="button" role="menuitem" className="cth-business-row"
              title={it.tip} aria-description={it.tip} disabled={it.disabled}
              onClick={() => { if (!it.stay) close(false); it.run(); }} style={row}>
              <Icon name={it.icon} />
              <span style={{ flex: 1 }}>{it.label}</span>
              {it.keys && <span style={quiet}>{it.keys}</span>}
            </button>
          ))}
          <div style={{ ...quiet, padding: '8px 13px 5px' }}>{t('shell.version', { version: __APP_VERSION__ })}</div>
          <span className="cth-sr-only" aria-live="polite">{problem.failed ? t('shell.reportProblemFailed') : ''}</span>
        </div>
      )}
    </div>
  );
}

export const iconButton: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 34, height: 34, padding: 0,
  border: 'none', borderRadius: 'var(--cth-r-md)', background: 'transparent', color: 'var(--cth-ink-2)', cursor: 'pointer'
};
const menu: CSSProperties = {
  position: 'absolute', top: 'calc(100% + 5px)', insetInlineEnd: 0, zIndex: 200, width: 233, padding: 5,
  display: 'flex', flexDirection: 'column', background: 'var(--cth-card)', borderRadius: 'var(--cth-r-lg)',
  boxShadow: 'inset 0 0 0 1px var(--cth-line), var(--cth-shadow-lg)'
};
const row: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 13, minHeight: 38, padding: '5px 13px', width: '100%',
  border: 'none', borderRadius: 'var(--cth-r-sm)', cursor: 'pointer', textAlign: 'start', background: 'transparent',
  fontFamily: 'var(--cth-font-ui)', fontSize: 13, color: 'var(--cth-ink)'
};
const quiet: CSSProperties = { fontSize: 12, color: 'var(--cth-ink-3)' };
