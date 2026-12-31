import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore, type FloorView, ACTION_CLOCKING_IN } from '@/store/store';
import { stillOut } from './clockingIn';
import { setupCardOn } from '@shared/firstDay';
import { Icon } from '@/components/Icon';
import { AppMenu, iconButton } from './AppMenu';
import { isMac, keyText, viewsOpen } from './shortcuts';
import { useAppTheme, toggleAppTheme } from '@/design/theme';
import { notifyThemeChangeAll } from '@/components/terminalPool';
import { UpdateBadge } from '@/components/UpdateBadge';
import { OfficeBreakChip } from '@/components/OfficeBreakNotice';
import { pillState, useNeedsYou, useNeedsYouCount } from './useNeedsYou';
import { NEEDS_YOU_PILL_ID, pillHidden } from './rightColumn';
import { useResolvedGodName } from '@/hooks/useResolvedGodName';
import { AppLockup } from '@/components/AppLockup';
import { BusinessMenu } from './BusinessMenu';

/**
 * The v2 top bar (branding/DESIGN.md 7.1): lockup, the views open so far, then
 * find, the menu and Needs you while something waits. Simple first (owner,
 * 2026-12-31): everything else is in the menu. It is also the window's drag
 * region; every control opts out with cth-titlebar-nodrag.
 */
export function TopBar({ onOpenSettings, onFind }: { onOpenSettings: () => void; onFind: () => void }) {
  const { t } = useTranslation();
  const theme = useAppTheme();

  const toggleTheme = () => {
    const next = toggleAppTheme();
    // Running programs are told the theme flipped (DEC mode 2031), and agents
    // started from now on get the matching Claude theme. Scoped to this app's
    // agents; the owner's global Claude theme is never touched.
    notifyThemeChangeAll(next === 'dark' ? 'dark' : 'light');
    void window.cth.updateConfig({ terminalTheme: next });
  };

  return (
    <div
      className="cth-titlebar-drag"
      style={{
        height: 56, minHeight: 56,
        display: 'flex', alignItems: 'center', gap: 10,
        // The macOS traffic lights sit in the top left of a hiddenInset window.
        paddingInlineStart: isMac() ? 88 : 21, paddingInlineEnd: 21,
        background: 'color-mix(in srgb, var(--cth-card) 70%, var(--cth-chrome))',
        borderBottom: '1px solid var(--cth-line)',
        userSelect: 'none'
      }}
    >
      <AppLockup height={22} />
      {/* The open business, and switching (separate-businesses.md, DT1). Shown
          only once each business keeps its own settings. */}
      <BusinessMenu />
      <ViewTabs />
      <div style={{ marginInlineStart: 'auto', display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        <OpeningStatus />
        <span className="cth-titlebar-nodrag" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <UpdateBadge />
          <OfficeBreakChip />
        </span>
        <button type="button" className="cth-titlebar-nodrag cth-settings-btn" onClick={onFind} aria-label={t('find.title')} title={`${t('find.title')} (${keyText('K')})`} style={iconButton}>
          <Icon name="search" size={18 / 16} />
        </button>
        <AppMenu dark={theme === 'dark'} onTheme={toggleTheme} onOpenSettings={onOpenSettings} />
        <NeedsYouButton />
      </div>
    </div>
  );
}

/* ── View tabs (DESIGN.md 7.2) ─────────────────────────────────────────────── */

export function ViewTabs() {
  const { t } = useTranslation();
  const view = useStore((s) => s.floorView);
  const setView = useStore((s) => s.setFloorView);
  const views = viewsOpen(useStore((s) => s.tools));
  const fileTabs = useStore((s) => s.fileTabs);
  const activeFileTab = useStore((s) => s.activeFileTab);
  const caseStudyOpen = useStore((s) => s.caseStudyOpen);
  const caseStudyBusy = useStore((s) => s.caseStudyBusy);

  // No count on Tasks (owner, 2026-10-01): a blocked count beside the Needs
  // you count read as the same thing with a different number. Coral numbers
  // mean "waiting on you", and only Needs you shows one; blocked work is the
  // board's Blocked column.
  const tab = (key: FloorView, label: string) => {
    const on = view === key;
    return (
      <button
        key={key}
        className="cth-titlebar-nodrag"
        onClick={() => setView(key)}
        aria-pressed={on}
        style={{
          // The tabs give way first when the bar is short of room (R11): at the
          // 1280 x 800 minimum the opening pill overlapped a tab. Only a long
          // label shrinks; shrinking every tab cut Office down to "O...".
          display: 'inline-flex', alignItems: 'center', gap: 7, flex: `0 ${label.length > 8 ? 1 : 0} auto`, minWidth: 0, overflow: 'hidden', whiteSpace: 'nowrap',
          height: 32, padding: '0 13px', border: 'none', borderRadius: 'var(--cth-r-md)',
          cursor: 'pointer', fontFamily: 'var(--cth-font-ui)', fontSize: 13, fontWeight: 500,
          background: on ? 'var(--cth-ink)' : 'transparent',
          color: on ? 'var(--cth-bg)' : 'var(--cth-ink-2)',
          transition: 'background var(--cth-dur-fast) var(--cth-ease)'
        }}
      >
        <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
      </button>
    );
  };

  return (
    <div role="group" aria-label={t('floorView.label')} style={{ display: 'flex', alignItems: 'center', gap: 4, marginInlineStart: 26, flex: '0 1 auto', minWidth: 0, overflow: 'clip', overflowClipMargin: 4 }}>
      {/* One view needs no tabs: they come with the second one (shared/tools.ts). */}
      {(views.length > 1 || fileTabs.length > 0 || caseStudyOpen) && views.map((v) => tab(v, t(`floorView.${v}`)))}
      {/* Files opened from a reply or a card (docs/designs/open-file-tab.md):
          after a hairline, each a select button and a close button side by
          side. They shrink to fit (DD2); the fixed tabs and Needs you never move. */}
      {(fileTabs.length > 0 || caseStudyOpen) && <span aria-hidden style={{ width: 1, height: 18, background: 'var(--cth-line-2)', margin: '0 4px', flexShrink: 0 }} />}
      {fileTabs.map((f) => {
        const on = view === 'file' && activeFileTab === f.id;
        const icon = f.kind === 'email' ? 'mail' : f.kind === 'excel' || f.kind === 'csv' ? 'sheet' : f.kind === 'image' ? 'image' : 'file';
        return (
          <span key={f.id} className="cth-titlebar-nodrag" title={`⁨${f.email ? f.title : f.id}⁩`} style={{
            display: 'inline-flex', alignItems: 'center', height: 32, flex: '0 1 auto', minWidth: 72,
            borderRadius: 'var(--cth-r-md)', background: on ? 'var(--cth-ink)' : 'transparent',
            transition: 'background var(--cth-dur-fast) var(--cth-ease)'
          }}>
            <button
              onClick={() => useStore.getState().selectFileTab(f.id)}
              aria-pressed={on}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, height: 32,
                padding: '0 4px', paddingInlineStart: 11, border: 'none', background: 'transparent', cursor: 'pointer',
                color: on ? 'var(--cth-bg)' : 'var(--cth-ink-2)', fontFamily: 'var(--cth-font-ui)', fontSize: 13, fontWeight: 500
              }}
            >
              <span aria-hidden style={{ display: 'grid', placeItems: 'center', flexShrink: 0 }}><Icon name={icon} size={0.875} /></span>
              <span dir="auto" style={{ minWidth: 0, maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', unicodeBidi: 'isolate' }}>{f.title}</span>
            </button>
            <button
              className="cth-file-tab-close"
              onClick={() => useStore.getState().closeFileTab(f.id)}
              aria-label={t('fileTab.close', { name: f.title })}
              style={{
                width: 22, height: 22, flexShrink: 0, marginInlineEnd: 5, display: 'grid', placeItems: 'center',
                border: 'none', borderRadius: 5, background: 'transparent', cursor: 'pointer',
                color: on ? 'var(--cth-bg)' : 'var(--cth-ink-3)', opacity: on ? 0.75 : 1
              }}
            >
              <Icon name="x" size={0.75} />
            </button>
          </span>
        );
      })}
      {/* The case study (docs/designs/case-study-tab.md, D1): one tab while it is
          open, after the files and not counted with them. Nothing on it can be
          changed (D2), so the X closes it at once. */}
      {caseStudyOpen && (() => {
        const on = view === 'case-study';
        return (
          <span className="cth-titlebar-nodrag" style={{
            display: 'inline-flex', alignItems: 'center', height: 32, flex: '0 1 auto', minWidth: 72,
            borderRadius: 'var(--cth-r-md)', background: on ? 'var(--cth-ink)' : 'transparent',
            transition: 'background var(--cth-dur-fast) var(--cth-ease)'
          }}>
            <button
              onClick={() => setView('case-study')}
              aria-pressed={on}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0, height: 32,
                padding: '0 4px', paddingInlineStart: 11, border: 'none', background: 'transparent', cursor: 'pointer',
                color: on ? 'var(--cth-bg)' : 'var(--cth-ink-2)', fontFamily: 'var(--cth-font-ui)', fontSize: 13, fontWeight: 500
              }}
            >
              <span aria-hidden style={{ display: 'grid', placeItems: 'center', flexShrink: 0 }}><Icon name="file" size={0.875} /></span>
              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t('caseStudy.tab')}</span>
            </button>
            <button
              className="cth-file-tab-close"
              onClick={closeCaseStudy}
              disabled={caseStudyBusy}
              aria-label={t('caseStudy.closeTab')}
              style={{
                width: 22, height: 22, flexShrink: 0, marginInlineEnd: 5, display: 'grid', placeItems: 'center',
                border: 'none', borderRadius: 5, background: 'transparent', cursor: caseStudyBusy ? 'default' : 'pointer',
                color: on ? 'var(--cth-bg)' : 'var(--cth-ink-3)', opacity: caseStudyBusy ? 0.35 : on ? 0.75 : 1
              }}
            >
              <Icon name="x" size={0.75} />
            </button>
          </span>
        );
      })()}
    </div>
  );
}

/** Close the Case study tab, then read where main's preparation stands, so
 *  Pulse's button says it right (sent: the next Get featured prepares anew). */
function closeCaseStudy(): void {
  const st = useStore.getState();
  st.setCaseStudyOpen(false);
  void window.cth.caseStudyStatus().then((p) => useStore.getState().setCaseStudyPrep(p.state)).catch(() => undefined);
}

const countBubble: CSSProperties = {
  minWidth: 18, height: 18, padding: '0 5px', borderRadius: 'var(--cth-r-pill)',
  display: 'inline-grid', placeItems: 'center',
  background: 'var(--cth-coral-strong)', color: 'var(--cth-on-coral)',
  fontFamily: 'var(--cth-font-mono)', fontSize: 12, fontWeight: 600, lineHeight: 1
};

/* ── Opening status (DESIGN.md 7.3) ───────────────────────────────────────── */

/**
 * While the office opens, the top bar says so and counts who is in, on every
 * view (design review 1A). Once everyone is in it is gone: a clock saying
 * "Office open" told the owner nothing, and its Office schedule was hard to
 * find there (owner, 2026-12-01); the bottom bar's Next chip opens it.
 */
export function OpeningStatus() {
  const { t } = useTranslation();
  const opening = useStore((s) => s.opening.kind === 'opening');
  const total = useStore((s) => s.agents.length);
  const out = useStore((s) => stillOut(s.agents, ACTION_CLOCKING_IN).length);
  // A first launch says "Setting up", with no count, until the setup card
  // ends (R7): a count of who is in disagreed with the card's own rows.
  // A Michael who never started stops the setup, so the pill stops saying it.
  const setup = useStore((s) => setupCardOn(s.firstDay) && s.godStatus !== 'failed');
  // Nobody is clocking in while the app looks whether Michael runs, or he is asleep.
  const quiet = useStore((s) => s.godStatus === 'asleep' || s.godStatus === 'checking');
  if (quiet || (!opening && !setup)) return null;
  return (
    <span
      role="status"
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 8, height: 32, padding: '0 12px',
        borderRadius: 'var(--cth-r-pill)', background: 'var(--cth-card)', boxShadow: 'inset 0 0 0 1px var(--cth-line)',
        fontFamily: 'var(--cth-font-ui)', fontSize: 12.5, color: 'var(--cth-ink-2)'
      }}
    >
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--cth-indigo)', boxShadow: '0 0 0 3px var(--cth-indigo-soft)', animation: 'cth-pulse 1.6s steps(3) infinite' }} />
      <span>{t(setup ? 'shell.settingUp' : 'shell.opening')}</span>
      {!setup && total > 0 && <span style={{ fontFamily: 'var(--cth-font-mono)' }}>{t('shell.openingCount', { count: total - out, total })}</span>}
    </span>
  );
}

/* ── Needs you button (DESIGN.md 7.5) ──────────────────────────────────────── */

export function NeedsYouButton() {
  const { t } = useTranslation();
  const godName = useResolvedGodName();
  const { status, count, reports } = useNeedsYou();
  const state = pillState(status, count);
  // The coral pill shows the board and puts focus in the first reply field
  // (D10). While anything waits the board cannot be closed, so it never
  // closes it (owner, 2026-10-02).
  const openBoard = () => useStore.getState().openNeedsYou();
  // Michael's paper plane lands here (scene/studio/life.tsx): the button bumps.
  const [bump, setBump] = useState(0);
  useEffect(() => {
    const on = () => setBump((n) => n + 1);
    window.addEventListener('cth:needs-you-ping', on);
    return () => window.removeEventListener('cth:needs-you-ping', on);
  }, []);
  // A screen reader hears it once each time the count rises (D10): with the
  // column closed, the pill's color is the only other sign.
  const [announce, setAnnounce] = useState('');
  const lastCount = useRef(0);
  useEffect(() => {
    if (status !== 'ready') return;
    if (count > lastCount.current) setAnnounce(t('shell.needsYouAnnounce', { godName, count }));
    lastCount.current = count;
  }, [status, count, godName, t]);
  const live = <span aria-live="polite" style={visuallyHidden}>{announce}</span>;
  // The column shows the count already: the pill steps out of the top bar and
  // the buttons beside it close the gap (needs-you-pill-hides.md, D1 and D2).
  // The screen reader line stays (E1).
  const nothingWaits = state === 'quiet' && reports === 0;
  const hidden = useStore((s) => pillHidden(s.rightColumn, s.floorView, nothingWaits));
  // Hiding and coming back ease (global.css, .cth-pill-slot): the pill's width
  // (a grid column from 0fr to 1fr, so its real width, whatever its text) and
  // the row's 8 px gap move together, so the buttons beside it glide. Going
  // away, the pill first fades and slides on the compositor, which keeps
  // running while switching to the office keeps the page busy, and the gap
  // closes only once the column has slid in (owner, 2026-11-05: still abrupt
  // going away, and slower). Kept mounted and inert while hidden.
  const slot = (body: ReactNode) => (<>{live}
    <span
      className="cth-pill-slot"
      data-hidden={hidden || undefined}
      aria-hidden={hidden || undefined}
      {...({ inert: hidden ? '' : undefined } as Record<string, unknown>)}
    >
      <span style={{ minWidth: 0, overflow: 'clip', overflowClipMargin: 14, display: 'inline-flex', whiteSpace: 'nowrap' }}>
        <span className="cth-pill-face" style={{ display: 'inline-flex' }}>{body}</span>
      </span>
    </span>
  </>);

  // Not known yet, or nothing waits: nothing to show (owner, 2026-12-31: simple first).
  if (state === 'blank' || nothingWaits) return slot(null);
  // Only reports waiting: a quiet pill that opens the board, never coral (14A).
  if (state === 'quiet') {
      return slot(<button onClick={openBoard} className="cth-titlebar-nodrag" style={{ ...quietPill, border: 'none', fontFamily: 'var(--cth-font-ui)', cursor: 'pointer', color: 'var(--cth-ink-2)' }}>{t('shell.reports', { count: reports })}</button>);
  }
  return slot(
    <button
      key={bump}
      id={NEEDS_YOU_PILL_ID}
      className={bump ? 'cth-titlebar-nodrag cth-needs-bump' : 'cth-titlebar-nodrag'}
      onClick={openBoard}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 8, height: 32, padding: '0 6px 0 14px',
        border: 'none', borderRadius: 'var(--cth-r-pill)', cursor: 'pointer',
        background: 'var(--cth-coral-strong)', color: 'var(--cth-on-coral)', boxShadow: 'var(--cth-shadow-coral)',
        fontFamily: 'var(--cth-font-ui)', fontSize: 13, fontWeight: 600
      }}
    >
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'currentColor', animation: 'cth-pulse 1.6s steps(3) infinite' }} />
      {t('shell.needsYou')}
      <span style={{
        minWidth: 21, height: 21, padding: '0 6px', borderRadius: 'var(--cth-r-pill)', display: 'inline-grid', placeItems: 'center',
        background: 'var(--cth-on-coral)', color: 'var(--cth-coral-strong)',
        fontFamily: 'var(--cth-font-mono)', fontSize: 12, fontWeight: 600
      }}>{count}</span>
    </button>
  );
}

const quietPill: CSSProperties = {
  height: 32, padding: '0 14px', borderRadius: 'var(--cth-r-pill)', display: 'inline-flex', alignItems: 'center',
  background: 'var(--cth-card)', boxShadow: 'inset 0 0 0 1px var(--cth-line)',
  fontFamily: 'var(--cth-font-ui)', fontSize: 12.5, fontWeight: 500, color: 'var(--cth-ink-3)', cursor: 'default'
};
const visuallyHidden: CSSProperties = {
  position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0
};

/** The coral strip at the top of a person's panel (DESIGN.md 7.6). */
export function NeedsYouStrip() {
  const { t } = useTranslation();
  const count = useNeedsYouCount();
  if (count === 0) return null;
  return (
    <button
      onClick={() => useStore.getState().openNeedsYou()}
      aria-label={t('shell.backToBoard')}
      style={{
        display: 'flex', alignItems: 'center', gap: 8, width: '100%', height: 36, padding: '0 12px',
        border: 'none', borderRadius: 'var(--cth-r-lg)', cursor: 'pointer', flexShrink: 0,
        background: 'var(--cth-coral-soft)', boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--cth-coral-base) 30%, transparent)',
        color: 'var(--cth-coral-text)', fontFamily: 'var(--cth-font-ui)', fontSize: 13, fontWeight: 600
      }}
    >
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--cth-coral-base)' }} />
      {t('shell.needsYou')}
      <span style={{ ...countBubble, marginInlineStart: 2 }}>{count}</span>
      <span style={{ marginInlineStart: 'auto', display: 'inline-flex' }}><ChevronGlyph rotate={-90} /></span>
    </button>
  );
}


export function ChevronGlyph({ rotate = 0 }: { rotate?: number }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: `rotate(${rotate}deg)` }}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}
