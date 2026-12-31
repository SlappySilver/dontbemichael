import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useStore, selectedAgent, ROSTER_BOOT_HOME, ACTION_CLOCKING_IN } from '@/store/store';
import { rosterNeedsReload } from '@/store/rosterSource';
import type { HarnessConfig } from '@/store/config';
import { StudioStage } from '@/scene/studio/StudioStage';
import { TasksKanban } from '@/components/TasksKanban';
import { PulseView } from '@/components/pulse/PulseView';
import { FileTabView } from '@/components/FileTabView';
import { CaseStudyScreen } from '@/components/pulse/CaseStudyScreen';
import { NeedsYouRail, RAIL_W } from '@/shell/NeedsYouRail';
import { BoardsView } from '@/components/BoardsView';
import { useHive } from '@/hooks/useHive';
import { usePhoneBridge } from '@/hooks/usePhoneBridge';
import { useGodNameSync } from '@/i18n/useGodNameSync';
import { useCopyLinkLabelSync } from '@/i18n/useCopyLinkLabelSync';
import { AgentDetailPanel } from '@/components/AgentDetailPanel';
import { AddAgentModal } from '@/components/AddAgentModal';
import { ChangesView } from '@/components/ChangesView';
import { QuickFind, focusTalk } from '@/shell/QuickFind';
import { isMac, shortcutFor } from '@/shell/shortcuts';
import { useToolsOpening } from '@/shell/useTools';
import { MichaelBooting } from '@/components/MichaelBooting';
import { TeamClockingIn } from '@/components/TeamClockingIn';
import { FirstDayCard } from '@/components/FirstDayCard';
import { FirstDayTour } from '@/components/FirstDayTour';
import { setupCardOn, tourOn } from '@shared/firstDay';
import { OnboardingWizard, type AddBusinessMode } from '@/components/OnboardingWizard';
import { MichaelSetup } from '@/components/MichaelSetup';
import { OfficeFolderMissing } from '@/components/OfficeFolderMissing';
import { ClosingTimeBar, type ClosingTimeState } from '@/components/ClosingTimeBar';
import { setCloseAndReopen } from '@/components/CliUpdateNotice';
import { CaseStudyEvents } from '@/components/pulse/CaseStudyEvents';
import { SettingsModal, type Section as SettingsSection, type SettingsPlace } from '@/components/SettingsModal';
import type { PlaceGroup } from '@shared/settingsPlaces';
import { MichaelStopped } from '@/components/MichaelStopped';
import { PixelButton } from '@/components/PixelButton';
import { SidebarSplitter } from '@/components/SidebarSplitter';
import { acquireTerminal } from '@/components/terminalPool';
import { TaskDetailOverlay } from '@/components/TaskDetailOverlay';
import { useTranslation } from 'react-i18next';
import { TopBar, NeedsYouStrip } from '@/shell/TopBar';
import { setDialogsSuspended } from '@/shell/useDialog';
import { useRestoreTeam } from '@/hooks/useRestoreTeam';
import { NeedsYouBoard, RestoreTeamBanner } from '@/shell/NeedsYouBoard';
import { setCaseStudyScreenOpen, setWorkStyleOffersSource, useNeedsYou } from '@/shell/useNeedsYou';
import { readWorkStyleOffers } from '@/shell/workStyleOffers';
import { columnAfterGoneHome } from '@/shell/closingFloor';
import { watchReturningBindings } from '@/shell/releaseBindings';
import { NEEDS_YOU_PILL_ID, columnEscAction, columnLocked, focusNeedsYouPill } from '@/shell/rightColumn';
import { BottomBar } from '@/shell/BottomBar';
import { DOCK_CENTER_ID, panelCentered } from '@/shell/wideCenter';
import { useDockCentered } from '@/hooks/useCenter';
import { PANEL_MOVE_EVENT, PANEL_MOVE_MS } from '@/shell/Dialog';
import { afterLeave } from '@/store/leaveGuard';

// Injected at build time from package.json (see electron.vite.config.ts).
declare const __APP_VERSION__: string;

/** Set by a finished setup across its one reload (this window only). */
const START_MICHAEL = 'cth.startMichael';

export function App() {
  // Point every {{godName}} string at the orchestrator's real, renameable name.
  useGodNameSync();
  // Give main the right-click "Copy link address" label in the app language.
  useCopyLinkLabelSync();
  const agent = useStore(selectedAgent);
  const agents = useStore(s => s.agents);
  const agentCount = agents.length;
  const addAgentOpen = useStore(s => s.addAgentOpen);
  const setAddAgentOpen = useStore(s => s.setAddAgentOpen);
  const clearPendingHires = useStore(s => s.clearPendingHires);
  const godStatus = useStore(s => s.godStatus);
  const { t } = useTranslation();
  const rightColumn = useStore(s => s.rightColumn);
  const sidebarWidth = useStore(s => s.sidebarWidth);
  const columnMinimized = useStore(s => s.columnMinimized);
  const panelWide = useStore(s => s.panelWide);
  const setSidebarWidth = useStore(s => s.setSidebarWidth);
  const floorView = useStore(s => s.floorView);
  const caseStudyOpen = useStore(s => s.caseStudyOpen);
  // The Ask me count leaves out the case study card while its screen is open.
  useEffect(() => { setCaseStudyScreenOpen(caseStudyOpen); }, [caseStudyOpen]);

  const [config, setConfig] = useState<HarnessConfig | null>(null);
  // Is the office folder there? Checked once per launch. 'ok' goes straight to
  // the floor; 'missing' (moved, renamed or deleted) shows OfficeFolderMissing.
  // There is no picker on a normal launch any more: switching folders on
  // purpose lives in Settings → General (owner, 2026-09-24).
  const [homeState, setHomeState] = useState<'checking' | 'ok' | 'missing'>('checking');
  const hiveOpened = homeState === 'ok';
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  /** Which tab Settings opens on. Set by a `cth:open-settings` deep link, reset
   *  to undefined (→ General) whenever the modal is opened the normal way. */
  // A deep link can also name a group in the section and ask for its Add form
  // (docs/designs/settings-links-in-replies.md); seq lets the same place be
  // asked for twice.
  const [settingsPlace, setSettingsPlace] = useState<SettingsPlace | undefined>(undefined);
  // Closing time on the floor (ClosingTimeBar): shown from the quit request
  // until the office closes or the owner goes back to work.
  const [closingOpen, setClosingOpen] = useState(false);
  const [closing, setClosing] = useState<ClosingTimeState | null>(null);
  // Add a business (separate-businesses.md, DT3): the setup wizard over the
  // floor while the open business keeps working; a draft goes on where it
  // stopped. Asked for from the business menu and Settings (cth:add-business).
  const [addBusiness, setAddBusiness] = useState<{ draft: AddBusinessMode['draft'] } | null>(null);
  // A new office's first day (docs/designs/first-launch-setup.md): main's
  // record, read once the office is set up; the card and the tour move it on.
  const firstDayStored = useStore((s) => s.firstDay);
  useEffect(() => {
    if (config?.onboardingComplete && useStore.getState().firstDay === undefined) useStore.getState().setFirstDay(config.firstDay ?? null);
  }, [config?.onboardingComplete, config?.firstDay]);
  const firstDay = firstDayStored === undefined ? config?.firstDay : firstDayStored;
  // While Michael is asleep nothing is being set up: his own card says so.
  const setupOn = !!config?.onboardingComplete && setupCardOn(firstDay) && godStatus !== 'asleep' && godStatus !== 'checking';
  const tourIsOn = !!config?.onboardingComplete && tourOn(firstDay);
  useEffect(() => {
    const onAdd = (e: Event): void => {
      const id = (e as CustomEvent<{ id?: string }>).detail?.id;
      setSettingsOpen(false);
      if (!id) { setAddBusiness({ draft: null }); return; }
      void window.cth.businessDraft(id).then((draft) => setAddBusiness({ draft })).catch(() => setAddBusiness({ draft: null }));
    };
    window.addEventListener('cth:add-business', onAdd);
    return () => window.removeEventListener('cth:add-business', onAdd);
  }, []);
  const [vpWidth, setVpWidth] = useState<number>(window.innerWidth);

  // A closed bound hire who comes back gets their bindings back (SR3).
  useEffect(() => watchReturningBindings(), []);
  // Deep link into Settings from anywhere in the tree. Settings' open state is
  // local to App, so a nested control (e.g. "set it now" beside a disabled Talk
  // button) has no path to it without threading a prop through every layer
  // between; a window event keeps that plumbing out of the components in
  // between, matching the existing `cth:` CustomEvent convention.
  useEffect(() => {
    const onOpenSettings = (e: Event): void => {
      const d = (e as CustomEvent<{ section?: SettingsSection; group?: PlaceGroup; add?: boolean }>).detail;
      setSettingsPlace((p) => ({ section: d?.section, group: d?.group, add: d?.add, seq: (p?.seq ?? 0) + 1 }));
      setSettingsOpen(true);
    };
    window.addEventListener('cth:open-settings', onOpenSettings);
    return () => window.removeEventListener('cth:open-settings', onOpenSettings);
  }, []);

  // Initial config load
  useEffect(() => {
    let cancelled = false;
    window.cth.getConfig().then(c => {
      if (cancelled) return;
      setConfig(c);
    });
    return () => { cancelled = true; };
  }, []);

  // Config subscription — the copy loaded above would otherwise go stale the
  // moment anything saves a setting.
  useEffect(() => window.cth.onConfigChanged(setConfig), []);

  useToolsOpening(config);

  // The app's keyboard shortcuts (shell/shortcuts.ts). A dialog on screen keeps the keyboard.
  const keysOn = !!config?.onboardingComplete && !closingOpen;
  useEffect(() => {
    if (!keysOn) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented) return;
      const at = e.target instanceof Element ? e.target : null;
      const st = useStore.getState();
      const hit = shortcutFor(e, { mac: isMac(), inTerminal: !!at?.closest('.xterm'), tools: st.tools });
      if (!hit || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      e.preventDefault();
      if (hit.do === 'find') setFindOpen(true);
      else if (hit.do === 'settings') { setSettingsPlace(undefined); setSettingsOpen(true); }
      else if (hit.do === 'talk') focusTalk();
      else st.setFloorView(hit.view);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [keysOn]);

  // Last session's team comes back on launch from here, where it is always
  // mounted: the Needs you board also shows its banner, but it unmounts when a
  // person is picked, which used to cancel the pending restore (review,
  // 2026-10-01). The hook's state is shared, so the two never double restore.
  useRestoreTeam(config);

  // Quitting with people at work starts closing time straight away (owner,
  // 2026-09-30: no dialog; the floor shows the lights going out). The bar
  // offers Cancel and Force quit. A second quit request while closing is a no-op.
  const closingOpenRef = useRef(false);
  closingOpenRef.current = closingOpen;
  // However closing time starts (quit, the update toast, main), open dialogs
  // stay as they are but let go of the keyboard while the bar is up.
  useEffect(() => { setDialogsSuspended(closingOpen); }, [closingOpen]);
  useEffect(() => window.cth.onCloseRequested(() => {
    if (closingOpenRef.current) return;
    closingOpenRef.current = true; // a second request in the same tick sees it before the render
    setClosingOpen(true);
    void startClosingTimeRef.current(reopenAsked.current ? { relaunch: true } : undefined);
  }), []);

  // Shareable hires: a validated manifest arriving via the dontbemichael://
  // deep link (or file import) pre-fills the Add-Agent modal. Never spawns by itself.
  const enqueuePendingHires = useStore(s => s.enqueuePendingHires);
  const closeAddAgentReview = () => {
    clearPendingHires();
    setAddAgentOpen(false);
  };
  useEffect(() => {
    const unsub = window.cth.onHireImport?.((m) => {
      enqueuePendingHires([m]);
      setAddAgentOpen(true);
    });
    // Pull anything that arrived before this subscription existed (cold-start
    // deep links; packaged renderers load too fast for push-on-load).
    void window.cth.drainPendingHires?.().then((queued) => {
      if (queued && queued.length > 0) {
        enqueuePendingHires(queued);
        setAddAgentOpen(true);
      }
    });
    return unsub;
  }, [enqueuePendingHires, setAddAgentOpen]);
  useEffect(() => window.cth.onHireError?.((info) => {
    console.error('[hire] import failed:', info.error);
  }), []);

  // Closing-time progress: drives the closing bar. It stays up through the
  // whole protocol; on 'complete' the main process tears down and quits by
  // itself moments later.
  useEffect(() => window.cth.onClosingTime?.((ev) => {
    const { phase, ...rows } = ev;
    if (phase === 'cancelled') { setClosing(null); setClosingOpen(false); return; }
    // Every field main sends reaches the bar; none is copied by hand.
    setClosing({ phase, ...rows });
    if (phase === 'started' || phase === 'progress') setClosingOpen(true);
    // The lights going out play on the office floor, so closing time shows it,
    // whatever tab was open (owner, 2026-10-11). Only at the start: a tab the
    // owner picks while closing stays picked. Not saved as the remembered view,
    // so the next launch still opens where the owner left off.
    if (phase === 'started') useStore.setState({ floorView: 'office' });
  }), []);

  // Who has gone home: they leave the floor and open from nowhere until
  // closing is cancelled (docs/designs/closing-floor.md).
  useEffect(() => window.cth.onClosingTime?.((ev) => {
    const r = ev as { phase: string; confirmed?: string[]; excused?: string[] };
    useStore.getState().setGoneHome(r.phase === 'cancelled' ? [] : [...(r.confirmed ?? []), ...(r.excused ?? [])]);
  }), []);

  const startClosingTime = async (opts?: { relaunch?: boolean }): Promise<boolean> => {
    const res = await window.cth.startClosingTime(opts);
    if (!res.ok) setClosing({ phase: 'error', acked: 0, total: 0, error: res.error });
    return res.ok;
  };
  const startClosingTimeRef = useRef(startClosingTime);
  startClosingTimeRef.current = startClosingTime;
  // The owner asked to reopen (CliUpdateNotice). Kept until they cancel, so a
  // retry from the closing bar (after a refused start) still reopens.
  const reopenAsked = useRef(false);
  // A Claude Code update is waiting (CliUpdateNotice): the owner's click closes
  // the office the safe way, then the app reopens on the new version.
  const closeOfficeAndReopen = (): Promise<boolean> => {
    reopenAsked.current = true;
    setClosingOpen(true);
    return startClosingTime({ relaunch: true });
  };
  // Michael's team upgrade card on Ask me reaches it here, registered once
  // (docs/designs/team-upgrade-card.md); the ref keeps the latest closure.
  const closeOfficeAndReopenRef = useRef(closeOfficeAndReopen);
  closeOfficeAndReopenRef.current = closeOfficeAndReopen;
  useEffect(() => { setCloseAndReopen(() => closeOfficeAndReopenRef.current()); }, []);
  // The card steps aside while the closing bar is up, and is back after a cancel.
  useEffect(() => { useStore.setState({ officeClosing: closingOpen }); }, [closingOpen]);
  const cancelClosingTime = () => {
    void window.cth.cancelClosingTime();
    setClosing(null);
  };

  // The hive: god-agent bootstrap, hook-driven avatars, idle-agent waking. Held
  // off (passing null no-ops the hook) until the office folder check passes
  // (homeState 'ok'), so Michael never boots against a missing office.
  useEffect(() => {
    if (!config?.onboardingComplete || homeState !== 'checking') return;
    let alive = true;
    window.cth.homeStatus()
      .then((st) => { if (alive) setHomeState(st.hasOffice ? 'ok' : 'missing'); })
      // A failed check must not lock the owner out of a healthy office.
      .catch(() => { if (alive) setHomeState('ok'); });
    return () => { alive = false; };
  }, [config?.onboardingComplete, homeState]);
  useHive(hiveOpened ? config : null);
  usePhoneBridge(); // Phone view

  // Pre-warm a persistent terminal for every live agent so its output is
  // buffered from spawn. Switching agents then re-attaches an already-rendered
  // terminal instantly (with full history) instead of building a blank one.
  useEffect(() => {
    for (const a of agents) if (a.ptyId) acquireTerminal(a.ptyId);
  }, [agents]);

  // Reconcile restored agents against the PTYs still alive in the main process.
  // After a renderer reload (e.g. the laptop slept and Vite reloaded the page),
  // this keeps agents whose process survived and drops any that truly died.
  useEffect(() => {
    if (!config?.onboardingComplete) return;
    let cancelled = false;
    window.cth.listPtys().then((list) => {
      if (cancelled) return;
      useStore.getState().reconcileWithLivePtys(list.map((p) => p.id));
      // A terminal that survived the reload and has already printed was never
      // away: it is not clocking in, so its desk light and caption must not
      // say so (the saved roster loads everyone as clocking in).
      const running = new Set(list.filter((p) => p.hasOutput).map((p) => p.id));
      for (const a of useStore.getState().agents) {
        if (a.ptyId && running.has(a.ptyId) && a.action === ACTION_CLOCKING_IN) useStore.getState().updateAgent(a.id, { action: '' });
      }
    }).catch(() => { /* ignore — keep restored agents as-is */ });
    return () => { cancelled = true; };
  }, [config?.onboardingComplete]);

  // The right column (docs/designs/needs-you-empty-state.md): while anything
  // waits on the owner it is open and cannot be closed; only when nothing at
  // all waits may the office take the window (owner, 2026-10-02).
  const feed = useNeedsYou();
  // New default job descriptions are offered on Needs you (workStyleUpdates.ts).
  useEffect(() => { setWorkStyleOffersSource(readWorkStyleOffers); }, []);
  // A click on the not reporting desktop notice shows Needs you (issue #326, SD10).
  useEffect(() => window.cth.onSilentOpen?.(() => useStore.getState().openNeedsYou()), []);
  const locked = columnLocked(feed.status, feed.count);
  // The open person goes home: their panel closes and the closing bar takes
  // the focus (4A).
  const goneHome = useStore((s) => s.goneHome);
  useEffect(() => {
    const st = useStore.getState();
    const next = columnAfterGoneHome(st.rightColumn, st.selectedId, goneHome, locked);
    if (!next) return;
    st.setRightColumn(next, { claim: false });
    afterLeave(() => document.querySelector<HTMLElement>('[data-closing-bar]')?.focus({ preventScroll: true }));
  }, [goneHome, locked]);
  const columnOpen = rightColumn !== 'closed';
  // Tasks and Boards take the whole window (owner, 2026-10-03). The
  // column stays mounted there, only hidden, so a person's terminal and a half
  // written reply survive the switch; opening it goes back to the office.
  // A file tab keeps it beside the file, so an Ask me card stays answerable
  // while its file is read (docs/designs/open-file-tab.md, F1). Pulse takes the
  // whole window like Tasks, without the bottom bar either (owner, 2026-10-15).
  // A file tab has no bottom bar either, so the file reads to the bottom edge
  // (owner, 2026-10-16).
  const columnView = floorView === 'office' || floorView === 'file';
  const columnShown = columnOpen && columnView;
  // The Case study tab fills the window like Pulse (case-study-tab.md, D1).
  const barHidden = floorView === 'pulse' || floorView === 'changes' || floorView === 'file' || floorView === 'case-study';
  const columnRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const lastColumnMode = useRef<'board' | 'person'>('board');
  // The wide panel (wide panel WD1, WD6): a person's or Michael's panel, when
  // the owner chose wide, moves to the center of the window, 10% in from each
  // side. Same element restyled, so a terminal or a half written reply
  // survives; its slot in the row stays, so the office never reflows (eng 2).
  // The wide 1:1 takes the center from it when the owner opened it last (8A).
  const dockWide = useDockCentered();
  const wide = panelCentered({ panelWide, panelOpen: columnShown && rightColumn === 'person' && !!agent, dockCentered: dockWide });
  // Minimized (docs/designs/needs-you-minimize.md): the column stays mounted but
  // hidden, and a slim rail with the count takes its place, so the office or
  // the tab gets nearly the whole width. Never while a panel is wide (E4).
  const minimized = columnMinimized && !wide;
  const columnFull = columnShown && !minimized;
  const columnW = minimized ? RAIL_W : sidebarWidth;
  // While wide the office and the bottom bar are out of reach (WD13). The
  // wide 1:1 leaves the right column live beside it (owner, 2026-10-17).
  useEffect(() => { stageRef.current?.toggleAttribute('inert', wide || dockWide); }, [wide, dockWide]);
  // The floor and the right column wait while the office opens at launch
  // (owner, 2026-10-30). The floor alone, not stageRef: the Clocking in card
  // lives beside it there, and inert would hide it from a screen reader. Top
  // bar, Settings and the message box stay usable, so a stuck launch is fixable.
  const launchLock = useStore((s) => s.launchLock);
  const floorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { floorRef.current?.toggleAttribute('inert', launchLock); }, [launchLock]);
  useEffect(() => { columnRef.current?.toggleAttribute('inert', launchLock); }, [launchLock, columnOpen]);
  // The move (WD9): the column takes its new place at once and a transform
  // carries it there from the old one over 320 ms. Boxes are read without
  // transforms (offset*), kept current as the column is dragged or the window
  // resizes, so a resize never animates. Reduced motion switches at once.
  const columnBox = useRef<{ l: number; t: number; w: number; h: number } | null>(null);
  useEffect(() => {
    const el = columnRef.current;
    if (!el) return;
    const keep = (): void => { columnBox.current = { l: el.offsetLeft, t: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }; };
    keep();
    const ro = new ResizeObserver(keep);
    ro.observe(el);
    window.addEventListener('resize', keep);
    return () => { ro.disconnect(); window.removeEventListener('resize', keep); columnBox.current = null; };
  }, [columnOpen]);
  useLayoutEffect(() => {
    const el = columnRef.current;
    const from = columnBox.current;
    // Closing slides the column out instead (D9).
    if (!el || !columnOpen) return;
    const to = { l: el.offsetLeft, t: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
    columnBox.current = to;
    if (!from || !from.w || !to.w || !to.h || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    if (from.l === to.l && from.t === to.t && from.w === to.w && from.h === to.h) return;
    el.style.transition = 'none';
    el.style.transformOrigin = '0 0';
    el.style.transform = `translate(${from.l - to.l}px, ${from.t - to.t}px) scale(${from.w / to.w}, ${from.h / to.h})`;
    void el.offsetWidth;
    el.style.transition = `transform ${PANEL_MOVE_MS}ms var(--cth-ease)`;
    el.style.transform = '';
    window.dispatchEvent(new CustomEvent(PANEL_MOVE_EVENT, { detail: { ms: PANEL_MOVE_MS } }));
    const done = (): void => { el.style.transition = ''; el.style.transformOrigin = ''; };
    // A little past the move, so the cleanup never cuts its last frame.
    const timer = setTimeout(done, PANEL_MOVE_MS + 40);
    return () => { clearTimeout(timer); done(); };
  }, [wide]);
  // An ask arriving, or waiting at launch, opens the board. Focus stays put.
  useEffect(() => {
    if (locked && useStore.getState().rightColumn === 'closed') useStore.getState().setRightColumn('board', { claim: false });
  }, [locked, rightColumn]);
  // D4: after the last answer the board shows All clear and closes on the next
  // click outside it (not the pill, which toggles it, nor the splitter).
  // Off the office the column is hidden, so a click on Tasks or Boards is
  // not "outside" it (ship review 2026-10-03).
  const allClear = rightColumn === 'board' && floorView === 'office' && feed.status === 'ready' && feed.count === 0 && !feed.updateRestarting;
  useEffect(() => {
    if (!allClear) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (!target || columnRef.current?.contains(target)) return;
      // The minimized rail opens the column again (needs-you-minimize.md).
      if (target.closest(`#${NEEDS_YOU_PILL_ID}, .cth-splitter, [data-needs-you-rail]`)) return;
      useStore.getState().setRightColumn('closed');
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [allClear]);
  // D9: the column slides out over the office for 240 ms after it closes; it
  // has already left the layout, so the office takes its new size at once.
  // Decided during render, so the column is never unmounted for a frame
  // between closing and sliding out (a person's terminal would remount).
  const [prevColumnOpen, setPrevColumnOpen] = useState(columnOpen);
  const [exiting, setExiting] = useState(false);
  if (prevColumnOpen !== columnOpen) {
    setPrevColumnOpen(columnOpen);
    setExiting(!columnOpen && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  }
  useEffect(() => {
    if (!exiting) return;
    const timer = setTimeout(() => setExiting(false), 240);
    return () => clearTimeout(timer);
  }, [exiting]);

  // Setup just finished and the page reloaded onto its office: start Michael.
  useEffect(() => {
    if (!window.sessionStorage.getItem(START_MICHAEL)) return;
    window.sessionStorage.removeItem(START_MICHAEL);
    useStore.getState().requestMichaelStart();
  }, []);

  // Track viewport width for splitter clamping
  useEffect(() => {
    const onResize = () => setVpWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  if (!config) {
    return <div style={{ width: '100vw', height: '100vh', background: 'var(--cth-cream-100)' }} />;
  }

  if (!config.onboardingComplete) {
    // Just-onboarded users go straight into the office they set up (homeState 'ok').
    // If setup chose an office the store was not built for, reload first so the
    // floor reads that office's roster instead of saving an empty one over it
    // (rosterSource.ts, rosterNeedsReload).
    // The owner's own click starts Michael: nothing else does at open. Asked for
    // once, by the window that stays: asked in both, a slow reload starts him twice.
    return <MichaelSetup onComplete={(next) => {
      if (rosterNeedsReload(ROSTER_BOOT_HOME, next.harnessHome)) { window.sessionStorage.setItem(START_MICHAEL, '1'); window.location.reload(); return; }
      setConfig(next); setHomeState('ok');
      useStore.getState().requestMichaelStart();
    }} />;
  }

  if (homeState === 'checking') {
    return <div style={{ width: '100vw', height: '100vh', background: 'var(--cth-cream-100)' }} />;
  }
  if (homeState === 'missing') {
    return <OfficeFolderMissing config={config} />;
  }

  // Esc closes the column only when focus is inside it and nothing else took
  // the key; a reply with text in it is left first (eng R2). The terminal
  // keeps its Esc.
  const onColumnKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const field = target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement ? target : null;
    const action = columnEscAction({
      key: e.key,
      defaultPrevented: e.defaultPrevented || !!target.closest('.xterm'),
      inColumn: e.currentTarget.contains(target),
      fieldHasText: !!field?.value.trim(),
      locked,
      wide
    });
    if (action === 'none') return;
    e.preventDefault();
    if (action === 'blur') {
      field?.blur();
      e.currentTarget.querySelector<HTMLElement>('[data-needs-you-heading]')?.focus();
      return;
    }
    // Back to the side first; focus stays where it is (WD13).
    if (action === 'collapse') { useStore.getState().setPanelWide(false); return; }
    useStore.getState().setRightColumn('closed');
    focusNeedsYouPill();
  };
  // While it slides out, the column keeps showing what it showed.
  const columnMode: 'board' | 'person' = !columnOpen ? lastColumnMode.current
    : rightColumn === 'board' || !agent ? 'board' : 'person';
  lastColumnMode.current = columnMode;

  return (
    <div style={{
      display: 'flex', flexDirection: 'column',
      width: '100vw', height: '100vh',
      overflow: 'hidden', background: 'var(--cth-bg)'
    }}>
      <CaseStudyEvents />

      {/* Design v2 shell (branding/DESIGN.md 5.2): top bar, the stage with the
          bottom bar floating over it, and the right column. No agent strip and
          no permanent Command Center: people live on the stage. */}
      <TopBar onOpenSettings={() => { setSettingsPlace(undefined); setSettingsOpen(true); }} onFind={() => setFindOpen(true)} />

      <div style={{ flex: 1, minHeight: 0, display: 'flex', position: 'relative' }}>
        <div ref={stageRef} style={{ flex: 1, minHeight: 0, minWidth: 0, position: 'relative', background: 'var(--cth-bg)' }}>
          <div ref={floorRef} style={{ display: 'contents' }}>
            <StudioStage config={config} bleed={columnShown ? columnW + 10 : 0} />
          </div>
          {/* Over the office only, never over Tasks or Boards (DESIGN.md 7.6). */}
          {floorView === 'office' && <RestoreTeamBanner config={config} />}
          {/* On a first launch the setup card is the one card (eng X6). */}
          {agentCount === 0 && godStatus === 'booting' && !setupOn && <MichaelBooting />}
          {/* The office opening runs on every view; its card shows on the floor (7.24). */}
          <TeamClockingIn show={floorView === 'office' && !setupOn} />
          {setupOn && <FirstDayCard show={floorView === 'office'} config={config} />}
          <MichaelStopped show={floorView === 'office'} />
          {/* Michael's engine that never started has his own card, with Start
              again, not "Your office is empty" (design review, DT5). */}
          {/* The case study stays mounted while its tab is open, so a send in
              flight, the draft and the page survive a switch to another tab
              (case-study-tab.md, E1); it shows only on its own tab. */}
          {caseStudyOpen && (
            <div style={{
              position: 'absolute', inset: 0, zIndex: 50, background: 'var(--cth-bg)',
              display: floorView === 'case-study' ? 'flex' : 'none', flexDirection: 'column'
            }}>
              <CaseStudyScreen />
            </div>
          )}
          {floorView !== 'office' && floorView !== 'case-study' && (
            <div style={{
              position: 'absolute', inset: 0, zIndex: 50,
              display: 'flex', flexDirection: 'column',
              // Room for the floating bottom bar, so it never covers the last cards.
              paddingBottom: barHidden ? 0 : 96,
              background: 'var(--cth-bg)'
            }}>
              {floorView === 'tasks' && <TasksKanban />}
              {floorView === 'changes' && <ChangesView />}
              {floorView === 'pulse' && <PulseView />}
              {floorView === 'file' && <FileTabView />}
              {floorView === 'boards' && <BoardsView />}
            </div>
          )}
          {/* The bottom bar stays mounted behind the closing bar, on Pulse and
              on a file tab, so a Cancel or a tab switch finds Talk to Michael
              with its attached files still there. */}
          <div style={{ display: closingOpen || barHidden ? 'none' : 'contents' }}>
            <BottomBar />
          </div>
          {closingOpen && (
            <ClosingTimeBar
              closing={closing}
              onCancel={() => {
                reopenAsked.current = false;
                // Closing time starts the moment the quit is asked, so Cancel
                // always stops it, even before its first progress event; main
                // ignores a cancel when nothing is running.
                if (closing?.phase !== 'error') cancelClosingTime();
                window.cth.cancelClose();
                setClosing(null);
                setClosingOpen(false);
              }}
              // During a switch of business, the same button switches now (D20).
              onForceQuit={() => { void (closing?.switching ? window.cth.switchNow() : window.cth.confirmClose()); }}
              onRetry={() => { void startClosingTime(reopenAsked.current ? { relaunch: true } : undefined); }}
            />
          )}
          {addBusiness && (
            <OnboardingWizard
              add={{ draft: addBusiness.draft, openBusinessName: config.businessName ?? '', onClose: () => setAddBusiness(null) }}
            />
          )}
        </div>

        {columnFull && (
          <SidebarSplitter
            width={sidebarWidth}
            onChange={setSidebarWidth}
            viewportWidth={vpWidth}
          />
        )}

        {/* The right column has no ground of its own (owner, 2026-09-30): its
            cards, and the person and Michael panels (cards themselves), sit
            straight on the office, which runs on underneath. It is not there
            at all while nothing waits and nobody is open (D1). */}
        {(columnOpen || exiting) && (
          <div
            ref={columnRef}
            data-right-column
            data-wide-panel={wide || undefined}
            onKeyDown={onColumnKey}
            aria-hidden={columnOpen ? undefined : true}
            className={columnOpen ? 'cth-col-in' : 'cth-col-out'}
            style={{
              width: wide ? 'auto' : sidebarWidth, flexShrink: 0, minHeight: 0, zIndex: wide ? 200 : 60,
              display: columnView && !minimized ? 'flex' : 'none', flexDirection: 'column', overflow: 'hidden',
              ...(wide
                // 10% of the window in from each side, under the top bar (WD2).
                ? { position: 'absolute', top: 12, bottom: 12, left: '10%', right: '10%', margin: 0 }
                : columnOpen
                  ? { position: 'relative', margin: '4px 6px 0 0' }
                  : { position: 'absolute', top: 4, bottom: 0, insetInlineEnd: 6 })
            }}
          >
            {columnMode === 'board' || !agent ? (
              <NeedsYouBoard />
            ) : (
              <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 12px 0' }}>
                <NeedsYouStrip />
                <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                  <AgentDetailPanel agent={agent} />
                </div>
              </div>
            )}
          </div>
        )}
        {columnShown && minimized && <NeedsYouRail />}
        {/* While wide: the office dims under the top bar, so the coral pill
            stays bright, and a click on it does nothing (WD4, WD8); the
            column's slot stays, so the office keeps its size (eng 2). */}
        {(wide || dockWide) && <div aria-hidden className="cth-wide-scrim" style={{ position: 'absolute', inset: 0, zIndex: 190, background: 'var(--cth-backdrop)',
          // The wide 1:1 dims the office only; the column (and its splitter) stay bright.
          ...(dockWide && columnShown ? { insetInlineEnd: columnW + 16 } : {}) }} />}
        {/* The wide 1:1 is drawn here, outside the stage that goes inert
            (eng review R1, D14): the wide panel's frame, or with the right
            column open the office's width beside it, never over Needs you
            (owner, 2026-10-17). Empty and hidden otherwise; BottomBar portals
            into it. */}
        <div id={DOCK_CENTER_ID} style={{
          position: 'absolute', top: 12, bottom: 12, zIndex: 200,
          ...(columnShown ? { insetInlineStart: 24, insetInlineEnd: columnW + 28 } : { insetInlineStart: '10%', insetInlineEnd: '10%' }),
          display: dockWide ? 'flex' : 'none', flexDirection: 'column', pointerEvents: 'none'
        }} />
        {wide && <div aria-hidden style={{ width: sidebarWidth + 6, flexShrink: 0 }} />}
      </div>

      {/* The first day tour: after the setup card, once per office. It waits
          off the office view and behind a dialog or a wide panel (Pass 6). */}
      {tourIsOn && (
        <FirstDayTour
          hasTeam={(config.businessTeam?.length ?? 0) > 0 || !!config.research?.on}
          paused={floorView !== 'office' || wide || dockWide || settingsOpen || findOpen || addAgentOpen || !!addBusiness || closingOpen || launchLock}
        />
      )}
      {findOpen && <QuickFind onClose={() => setFindOpen(false)} />}
      {addAgentOpen && (
        <AddAgentModal
          onClose={closeAddAgentReview}
          config={config}
          onConfigChange={setConfig}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          config={config}
          initialSection={settingsPlace?.section}
          place={settingsPlace}
          onClose={() => { setSettingsOpen(false); setSettingsPlace(undefined); }}
        />
      )}


      <TaskDetailOverlay />
    </div>
  );
}
