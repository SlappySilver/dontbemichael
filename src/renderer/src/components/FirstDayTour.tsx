import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { isComposingKey } from '@shared/imeGuard';
import { useStore } from '@/store/store';
import { useNeedsYou } from '@/shell/useNeedsYou';
import { openQuestions } from '@/components/hiveTasks';
import { useResolvedGodName } from '@/hooks/useResolvedGodName';
import { NEEDS_YOU_PILL_ID } from '@/shell/rightColumn';
import { isEditable, needsLine, placeBubble, tourSteps, type Box, type Side, type TourStep } from '@/shell/firstDay';
import { reportFirstDayStep } from './FirstDayCard';

/** The bubble's width (design review, Pass 5). */
const BUBBLE_W = 260;
/** An anchor that never shows (a member who never reached the floor) is
 *  skipped after this long, so the tour never waits on nothing. */
const MISSING_SKIP_MS = 8_000;

const visible = (el: Element | null): el is HTMLElement => {
  if (!(el instanceof HTMLElement) || !el.isConnected) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && !el.closest('[data-hidden], [aria-hidden="true"]');
};

/** Where each step points (R9): the first person's chip or card on the
 *  floor, the message box, then Needs you (the column when it is open, else
 *  its pill or the minimized strip). */
function anchorFor(step: TourStep, firstMember: string | undefined): { el: HTMLElement; side: Side } | null {
  if (step === 'team') {
    if (!firstMember) return null;
    const el = document.querySelector(`[data-pod~="${CSS.escape(firstMember)}"]`);
    return visible(el) ? { el, side: 'below' } : null;
  }
  if (step === 'talk') {
    const el = [...document.querySelectorAll('.cth-composer')].find((e) => visible(e) && e.getBoundingClientRect().width >= 200) ?? null;
    return el instanceof HTMLElement ? { el, side: 'above' } : null;
  }
  const column = document.querySelector('[data-right-column]');
  if (visible(column)) return { el: column, side: 'left' };
  const pill = document.getElementById(NEEDS_YOU_PILL_ID);
  if (visible(pill)) return { el: pill, side: 'below' };
  const rail = document.querySelector('[data-needs-you-rail]');
  return visible(rail) ? { el: rail, side: 'left' } : null;
}

const boxOf = (el: HTMLElement): Box => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};

/**
 * The first day tour (docs/designs/first-launch-setup.md, R4, R9, R10): three
 * dark bubbles, one at a time, pointing at your team, the message box and
 * Needs you. The office stays usable under it: a click elsewhere never ends
 * it, a click on the place it points at counts as Next. It pauses off the
 * office view or behind a dialog, and once Done or Skip it never shows again.
 */
export function FirstDayTour({ paused, hasTeam }: { paused: boolean; hasTeam: boolean }) {
  const { t } = useTranslation();
  const godName = useResolvedGodName();
  const agents = useStore((s) => s.agents);
  const feed = useNeedsYou();
  const [steps] = useState(() => tourSteps(hasTeam).filter((s) => s !== 'needs' || feed.count > 0));
  const [at, setAt] = useState(() => Math.min(useStore.getState().firstDay?.tourAt ?? 0, steps.length - 1));
  const step = steps[at];
  const firstMember = agents.find((a) => !a.isGod)?.id;
  const [anchor, setAnchor] = useState<{ el: HTMLElement; side: Side; box: Box } | null>(null);
  const missingSince = useRef<number | null>(null);
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const [size, setSize] = useState({ width: BUBBLE_W, height: 150 });
  const returnTo = useRef<Element | null>(document.activeElement);
  const finished = useRef(false);

  const finish = (how: 'tour-done' | 'tour-skipped'): void => {
    if (finished.current) return;
    finished.current = true;
    void reportFirstDayStep(how);
    // Focus goes back where it was, unless the owner has moved on to a field.
    const back = returnTo.current;
    if (back instanceof HTMLElement && back.isConnected && !isEditable(document.activeElement)) back.focus({ preventScroll: true });
  };
  const advance = (): void => {
    if (at >= steps.length - 1) { finish('tour-done'); return; }
    setAt(at + 1);
    void reportFirstDayStep('tour-at', { tourAt: at + 1 });
  };

  // Find and measure the anchor; it moves with the column, the dock and the
  // window, so it is read again every quarter second.
  useEffect(() => {
    if (paused) { setAnchor(null); return; }
    const read = (): void => {
      const a = anchorFor(step, firstMember);
      if (!a) {
        missingSince.current ??= Date.now();
        setAnchor(null);
        // A step with nothing to point at is skipped (no team, or a member
        // who never reached the floor).
        if (Date.now() - missingSince.current >= (step === 'team' && !firstMember ? 0 : MISSING_SKIP_MS)) { missingSince.current = null; advance(); }
        return;
      }
      missingSince.current = null;
      const box = boxOf(a.el);
      setAnchor((prev) => (prev && prev.el === a.el && prev.side === a.side && prev.box.left === box.left && prev.box.top === box.top && prev.box.width === box.width && prev.box.height === box.height ? prev : { ...a, box }));
    };
    read();
    const id = window.setInterval(read, 250);
    window.addEventListener('resize', read);
    return () => { window.clearInterval(id); window.removeEventListener('resize', read); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, step, firstMember, at]);

  useLayoutEffect(() => {
    const el = bubbleRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (Math.abs(r.height - size.height) > 1) setSize({ width: BUBBLE_W, height: r.height });
  });

  // Each step takes the focus to Next, unless the owner is typing somewhere:
  // the message box stays theirs (design review, Pass 6).
  useEffect(() => {
    if (!anchor || paused) return;
    if (!isEditable(document.activeElement)) nextRef.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, !!anchor, paused]);

  // A click on the place the step points at counts as Next; a click anywhere
  // else leaves the tour be. Esc is Skip only from the bubble or the page,
  // never inside a field or mid composition.
  useEffect(() => {
    if (!anchor || paused) return;
    const onDown = (e: PointerEvent): void => {
      const target = e.target as Node | null;
      if (target && anchor.el.contains(target) && !bubbleRef.current?.contains(target)) window.setTimeout(advance, 0);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || isComposingKey(e) || e.defaultPrevented) return;
      const active = document.activeElement;
      if (active && active !== document.body && !bubbleRef.current?.contains(active)) return;
      e.preventDefault();
      finish('tour-skipped');
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('keydown', onKey); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor, paused, at]);

  if (paused || !anchor || finished.current) return null;

  const title = step === 'team' ? t('office.tour.teamTitle') : step === 'talk' ? t('office.tour.talkTitle', { name: godName }) : t('office.tour.needsTitle');
  let body: string;
  if (step === 'team') body = t('office.tour.teamBody');
  else if (step === 'talk') body = t('office.tour.talkBody', { name: godName });
  else {
    const line = needsLine(feed.count, feed.reports);
    const asking = feed.tasks.find((c) => openQuestions(c).length > 0);
    const asker = agents.find((a) => a.id === asking?.assignee)?.name ?? godName;
    body = line === 'question' ? t('office.tour.needsQuestion', { name: asker })
      : line === 'questions' ? t('office.tour.needsQuestions', { count: feed.count })
        : line === 'note' ? t('office.tour.needsNote', { name: godName })
          : t('office.tour.needsEmpty');
  }
  const counter = t('office.tour.of', { n: at + 1, total: steps.length });
  const last = at === steps.length - 1;

  const view = { width: window.innerWidth, height: window.innerHeight };
  const ring = { left: anchor.box.left - 6, top: anchor.box.top - 6, width: anchor.box.width + 12, height: anchor.box.height + 12 };
  const place = placeBubble(ring, size, view, anchor.side);
  // The caret points at the anchor's middle, kept on the bubble's edge.
  const caretAlong = place.side === 'left'
    ? Math.max(14, Math.min(size.height - 26, anchor.box.top + Math.min(anchor.box.height / 2, 24) - place.top))
    : Math.max(14, Math.min(size.width - 26, anchor.box.left + anchor.box.width / 2 - place.left - 6));
  const caret: CSSProperties = place.side === 'left'
    ? { top: caretAlong, right: -6 }
    : place.side === 'above' ? { left: caretAlong, bottom: -6 } : { left: caretAlong, top: -6 };

  return createPortal(
    <>
      <div aria-hidden="true" className="cth-tour-ring" style={{
        position: 'fixed', zIndex: 400, pointerEvents: 'none', ...ring, boxSizing: 'border-box',
        borderRadius: 14, boxShadow: '0 0 0 2px var(--cth-indigo), 0 0 0 7px color-mix(in srgb, var(--cth-indigo) 22%, transparent)'
      }} />
      <div ref={bubbleRef} role="dialog" aria-modal="false" aria-labelledby="cth-tour-title" aria-describedby="cth-tour-body cth-tour-count"
        className="cth-tour-bubble" data-tour-step={step}
        style={{
          position: 'fixed', zIndex: 401, left: place.left, top: place.top, width: BUBBLE_W, boxSizing: 'border-box',
          padding: '12px 14px', borderRadius: 'var(--cth-r-lg)', boxShadow: 'var(--cth-shadow-lg)',
          background: 'var(--cth-ink)', color: 'var(--cth-bg)', fontFamily: 'var(--cth-font-ui)',
          display: 'flex', flexDirection: 'column', gap: 6
        }}>
        <span aria-hidden="true" style={{ position: 'absolute', width: 12, height: 12, background: 'var(--cth-ink)', transform: 'rotate(45deg)', ...caret }} />
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <span id="cth-tour-title" style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: '18px', fontWeight: 600 }}>{title}</span>
          <span id="cth-tour-count" style={{ flexShrink: 0, fontFamily: 'var(--cth-font-mono)', fontSize: 12, opacity: 0.7 }}>{counter}</span>
        </div>
        <p id="cth-tour-body" style={{ margin: 0, fontSize: 13, lineHeight: '19px' }}>{body}</p>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
          {!last && (
            <button type="button" className="cth-tour-btn" onClick={() => finish('tour-skipped')} style={{
              border: 'none', background: 'transparent', color: 'inherit', opacity: 0.75, cursor: 'pointer',
              fontFamily: 'inherit', fontSize: 12.5, padding: '0 4px', height: 28, borderRadius: 'var(--cth-r-sm)'
            }}>{t('office.tour.skip')}</button>
          )}
          <button ref={nextRef} type="button" className="cth-tour-btn" onClick={advance} style={{
            border: 'none', cursor: 'pointer', height: 28, padding: '0 12px', borderRadius: 'var(--cth-r-md)',
            background: 'var(--cth-bg)', color: 'var(--cth-ink)', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 600
          }}>{last ? t('office.tour.done') : t('office.tour.next')}</button>
        </div>
        <div role="status" aria-live="polite" className="cth-sr-only">{`${title}. ${body} ${counter}`}</div>
      </div>
    </>,
    document.body
  );
}
