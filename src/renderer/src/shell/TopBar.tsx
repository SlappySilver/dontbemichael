import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore, type FloorView, ACTION_CLOCKING_IN } from '@/store/store';
import { stillOut } from './clockingIn';
import { setupCardOn } from '@shared/firstDay';
import { Icon } from '@/components/Icon';
import { useAppTheme, toggleAppTheme } from '@/design/theme';
import { notifyThemeChangeAll } from '@/components/terminalPool';
import { UpdateBadge } from '@/components/UpdateBadge';
import { OfficeBreakChip } from '@/components/OfficeBreakNotice';
import { pillState, useNeedsYou, useNeedsYouCount } from './useNeedsYou';
import { NEEDS_YOU_PILL_ID, pillHidden } from './rightColumn';
import { useResolvedGodName } from '@/hooks/useResolvedGodName';
import lockupLight from '@brandkit/logo/lockup/dbm-lockup-horizontal-light.svg?url';
import lockupDark from '@brandkit/logo/lockup/dbm-lockup-horizontal-dark.svg?url';
import { BusinessMenu } from './BusinessMenu';

/**
 * The v2 top bar (branding/DESIGN.md 7.1): lockup, view tabs, then the clock,
 * version, Report a problem, theme, Settings and the Needs you
 * button. It is also the window's drag region; every control opts out with
 * cth-titlebar-nodrag.
 */
export function TopBar({ onOpenSettings }: { onOpenSettings: () => void }) {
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
        paddingInlineStart: 88, paddingInlineEnd: 16,
        background: 'color-mix(in srgb, var(--cth-card) 70%, var(--cth-chrome))',
        borderBottom: '1px solid var(--cth-line)',
        userSelect: 'none'
      }}
    >
      <img className="cth-lockup-light" src={lockupLight} alt="Don't Be Michael" style={{ height: 22, width: 'auto', flexShrink: 0 }} />
      <img className="cth-lockup-dark" src={lockupDark} alt="Don't Be Michael" style={{ height: 22, width: 'auto', flexShrink: 0 }} />
      {/* The open business, and switching (separate-businesses.md, DT1). Shown
          only once each business keeps its own settings. */}
      <BusinessMenu />
      <ViewTabs />
      <div style={{ marginInlineStart: 'auto', display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        <OpeningStatus />
        <CloseOfficeButton />
        <span className="cth-titlebar-nodrag" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <UpdateBadge />
          <ReportProblemButton />
          <OfficeBreakChip />
        </span>
        <IconButton label={theme === 'dark' ? t('shell.themeLight') : t('shell.themeDark')} onClick={toggleTheme}>
          {theme === 'dark' ? <SunGlyph /> : <MoonGlyph />}
        </IconButton>
        <IconButton label={t('shell.settings')} onClick={onOpenSettings}>
          <GearGlyph />
        </IconButton>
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
      {tab('office', t('floorView.office'))}
      {tab('tasks', t('floorView.tasks'))}
      {tab('pulse', t('floorView.pulse'))}
      {tab('boards', t('floorView.boards'))}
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
  fontFamily: 'var(--cth-font-mono)', fontSize: 10.5, fontWeight: 600, lineHeight: 1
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

/** Close office, in plain sight in the top bar: the same path as Cmd-Q and
 *  the app menu's Close Office (closing time while terminals run, a plain quit
 *  when none do; window.close() left the app windowless in the Dock). */
export function CloseOfficeButton() {
  const { t } = useTranslation();
  return (
    <button
      className="cth-titlebar-nodrag"
      onClick={() => { void window.cth.requestQuit(); }}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 6, height: 32, padding: '0 12px 0 10px',
        border: 'none', borderRadius: 'var(--cth-r-pill)', cursor: 'pointer',
        background: 'transparent', boxShadow: 'inset 0 0 0 1px var(--cth-line)',
        fontFamily: 'var(--cth-font-ui)', fontSize: 12.5, color: 'var(--cth-ink-2)'
      }}
    >
      <PowerGlyph />
      <span>{t('shell.closeOffice')}</span>
    </button>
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

  // Unknown (launch, before the first read): an empty quiet pill, never a
  // false "Nothing needs you" (D3).
  if (state === 'blank') {
    return slot(<span aria-hidden="true" className="cth-titlebar-nodrag" style={{ ...quietPill, width: 132 }} />);
  }
  // Nothing waits: a plain label, not a button (D2).
  if (state === 'quiet') {
    // Only reports waiting: a quiet pill that opens the board, never coral (14A).
    if (reports > 0) {
      return slot(<button onClick={openBoard} className="cth-titlebar-nodrag" style={{ ...quietPill, border: 'none', fontFamily: 'var(--cth-font-ui)', cursor: 'pointer', color: 'var(--cth-ink-2)' }}>{t('shell.reports', { count: reports })}</button>);
    }
    return slot(<span className="cth-titlebar-nodrag" style={quietPill}>{t('shell.nothingNeedsYou')}</span>);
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


/* ── Icon buttons and glyphs (DESIGN.md 10: outline, 1.75 stroke) ──────────── */

/** The visible tip doubles as the accessible name, so both read in the app's language. */
/**
 * Report a problem, hard to miss on every view (owner, 2026-10-26: out of
 * Settings, no Beta; docs/designs/report-problem-top-bar.md). Solid amber:
 * coral means "waiting on you" and stays Needs you's. The hover text is a
 * native title (drawn above every layer) and the same words in
 * aria-description, so the public warning reaches keyboard and screen reader
 * users too. Main opens the report and saves a picture of the window.
 */
function ReportProblemButton() {
  const { t } = useTranslation();
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; clearTimeout(timer.current); };
  }, []);
  const tip = t('shell.reportProblemTip');
  const report = async () => {
    setState('busy');
    let ok = false;
    try { ok = (await window.cth.reportProblem()).ok; } catch { ok = false; }
    if (!mounted.current) return;
    clearTimeout(timer.current);
    if (ok) { setState('idle'); return; }
    // The report page didn't open: say so on the button, briefly (F1).
    setState('failed');
    timer.current = setTimeout(() => setState('idle'), 2000);
  };
  return (
    <>
      <button
        type="button"
        className="cth-titlebar-nodrag"
        onClick={() => void report()}
        disabled={state === 'busy'}
        title={tip}
        aria-description={tip}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 6, height: 28, padding: '0 12px',
          border: 'none', borderRadius: 'var(--cth-r-pill)', cursor: state === 'busy' ? 'default' : 'pointer',
          fontFamily: 'var(--cth-font-ui)', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap',
          background: 'var(--cth-lemon)', color: 'var(--cth-on-accent)'
        }}
      >
        <Icon name="flag" size={13 / 16} />
        {/* Both words share one cell, so the button keeps the wider one's width. */}
        <span style={{ display: 'inline-grid' }}>
          {[t('shell.reportProblem'), t('shell.reportProblemFailed')].map((w, i) => (
            <span key={i} style={{ gridArea: '1 / 1', visibility: i === (state === 'failed' ? 1 : 0) ? 'visible' : 'hidden' }}>{w}</span>
          ))}
        </span>
      </button>
      <span className="cth-sr-only" aria-live="polite">{state === 'failed' ? t('shell.reportProblemFailed') : ''}</span>
    </>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      className="cth-titlebar-nodrag cth-settings-btn cth-tip"
      onClick={onClick}
      data-tip={label}
      aria-label={label}
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        width: 32, height: 32, padding: 0, border: 'none', borderRadius: 'var(--cth-r-md)',
        background: 'transparent', color: 'var(--cth-ink-2)', cursor: 'pointer'
      }}
    >{children}</button>
  );
}

function Glyph({ children, size = 18 }: { children: ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>
  );
}
function MoonGlyph() { return <Glyph><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" /></Glyph>; }
function SunGlyph() {
  return <Glyph><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></Glyph>;
}
function GearGlyph() {
  return (
    <Glyph>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </Glyph>
  );
}
function PowerGlyph() { return <Glyph size={15}><path d="M12 3v8" /><path d="M6.3 6.6a8 8 0 1 0 11.4 0" /></Glyph>; }
export function ChevronGlyph({ rotate = 0 }: { rotate?: number }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: `rotate(${rotate}deg)` }}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}
