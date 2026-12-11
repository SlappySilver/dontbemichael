import type { ReactNode } from 'react';

/**
 * The office opening's card (DESIGN.md 7.24, design review 2026-10-18): the one
 * colored card on the floor, so it is never read as another name chip. Indigo
 * while people clock in, green for "Everyone's in", amber when the cap ends it
 * with someone out. Michael's own start and the team's opening share it.
 * It takes no clicks itself; the floor under it waits at launch (App.tsx).
 */
export type OpeningTone = 'indigo' | 'green' | 'amber';

// The soft tint is laid over the card color, so the card is opaque in both
// themes: in dark the soft tokens are see through and the art showed behind
// the text (design review, Pass 5).
const over = (soft: string): string => `linear-gradient(${soft}, ${soft}), var(--cth-card)`;
const TONE: Record<OpeningTone, { ring: string; fill: string; soft: string }> = {
  indigo: { ring: 'var(--cth-indigo)', fill: over('var(--cth-indigo-soft)'), soft: 'color-mix(in srgb, var(--cth-indigo) 20%, transparent)' },
  green: { ring: 'var(--cth-green)', fill: over('var(--cth-green-soft)'), soft: 'color-mix(in srgb, var(--cth-green) 20%, transparent)' },
  amber: { ring: 'var(--cth-amber)', fill: over('var(--cth-amber-soft)'), soft: 'color-mix(in srgb, var(--cth-amber) 20%, transparent)' }
};

/** One row of the first launch setup card (first-launch-setup.md, D8): done,
 *  being worked on (the one that pulses), still to come, or needing a look. */
export interface OpeningRow {
  key: string;
  state: 'done' | 'active' | 'coming' | 'amber';
  text: string;
  /** Mono count at the end of the row ("1 of 2"). */
  count?: string;
  /** Under the active or amber row only, at most two lines. */
  sub?: ReactNode;
  /** A button under the row (Try again). */
  action?: ReactNode;
}

export interface OpeningCardProps {
  tone: OpeningTone;
  /** Indigo pulses while people are arriving; the end states hold still. */
  pulse?: boolean;
  /** A check in place of the dot ("Everyone's in"). */
  check?: boolean;
  title: string;
  /** Mono count at the end of the title row. */
  count?: string;
  /** The bar: how many are in out of everyone. */
  progress?: { value: number; max: number; label: string };
  line?: ReactNode;
  /** What a screen reader hears. Set once per state, never on each count
   *  change, so it does not talk over the opening (design review 7A). */
  say: string;
  /** End states fade out on their own after this long (CSS, so no timer). */
  fadeAfterMs?: number;
  /** Buttons under the line: the only part of the card that takes clicks. */
  actions?: ReactNode;
  /** The setup card's checklist (first launch only): no dot by the title and
   *  no bar, since the rows carry the progress. */
  rows?: OpeningRow[];
}

export function OpeningCard({ tone, pulse, check, title, count, progress, line, say, fadeAfterMs, actions, rows }: OpeningCardProps) {
  const c = TONE[tone];
  return (
    <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
      <div className="cth-opening-card" data-tone={tone} style={{
        width: 'min(300px, calc(100% - 32px))', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 10,
        padding: '14px 16px', borderRadius: 'var(--cth-r-xl)', background: c.fill,
        boxShadow: `inset 0 0 0 1.5px ${c.ring}, var(--cth-shadow-lg)`, fontFamily: 'var(--cth-font-ui)',
        transition: 'background-color 300ms var(--cth-ease), box-shadow 300ms var(--cth-ease)',
        animation: fadeAfterMs !== undefined ? `cth-opening-out 300ms var(--cth-ease) ${fadeAfterMs}ms forwards` : undefined
      }}>
        <div role="status" aria-live="polite" className="cth-sr-only">{say}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {rows ? null : check ? (
            <span aria-hidden="true" style={{ width: 18, height: 18, borderRadius: '50%', flexShrink: 0, background: c.ring, color: 'var(--cth-on-green)', display: 'grid', placeItems: 'center' }}>
              <svg width="11" height="11" viewBox="0 0 12 12" fill="none"><path d="M2.5 6.2l2.3 2.3 4.7-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </span>
          ) : (
            <span aria-hidden="true" style={{
              width: 12, height: 12, borderRadius: '50%', flexShrink: 0, background: c.ring,
              boxShadow: `0 0 0 5px ${c.soft}`, animation: pulse ? 'cth-pulse 1.6s steps(3) infinite' : undefined
            }} />
          )}
          <div style={{ fontSize: 20, lineHeight: '26px', fontWeight: 600, letterSpacing: '-0.03em', color: 'var(--cth-ink)', minWidth: 0 }}>{title}</div>
          {count && <div style={{ marginInlineStart: 'auto', flexShrink: 0, fontSize: 13, lineHeight: '18px', color: 'var(--cth-ink-2)', fontFamily: 'var(--cth-font-mono)' }}>{count}</div>}
        </div>
        {progress && (
          <div role="progressbar" aria-label={progress.label} aria-valuemin={0} aria-valuemax={progress.max} aria-valuenow={progress.value}
            style={{ height: 4, borderRadius: 2, background: c.soft, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${progress.max ? (100 * progress.value) / progress.max : 0}%`, background: c.ring, borderRadius: 2, transition: 'width 400ms var(--cth-ease)' }} />
          </div>
        )}
        {rows && (
          <ul data-setup-rows="" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {rows.map((r) => <SetupRowItem key={r.key} row={r} />)}
          </ul>
        )}
        {line && <div style={{ fontSize: 12, lineHeight: '16.5px', color: 'var(--cth-ink-2)', overflowWrap: 'anywhere' }}>{line}</div>}
        {actions && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', pointerEvents: 'auto' }}>{actions}</div>}
      </div>
    </div>
  );
}

const ROW_TEXT: Record<OpeningRow['state'], { color: string; weight: number }> = {
  done: { color: 'var(--cth-ink-2)', weight: 400 },
  active: { color: 'var(--cth-ink)', weight: 600 },
  amber: { color: 'var(--cth-ink)', weight: 600 },
  coming: { color: 'var(--cth-ink-3)', weight: 400 }
};

/** A row's mark, 16 px (design review, Pass 5): a green disc with a check
 *  when done, the indigo dot with its ring while worked on (it pulses; still
 *  with reduced motion), an ink-4 ring still to come, an amber dot to look at. */
function RowMark({ state }: { state: OpeningRow['state'] }) {
  const box = { width: 16, height: 16, flexShrink: 0, display: 'grid', placeItems: 'center', marginTop: 1 } as const;
  if (state === 'done') {
    return (
      <span aria-hidden="true" style={{ ...box, borderRadius: '50%', background: 'var(--cth-green)', color: 'var(--cth-on-green)' }}>
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none"><path d="M2.5 6.2l2.3 2.3 4.7-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </span>
    );
  }
  if (state === 'coming') {
    return <span aria-hidden="true" style={box}><span style={{ width: 12, height: 12, borderRadius: '50%', boxShadow: 'inset 0 0 0 1.5px var(--cth-ink-4)' }} /></span>;
  }
  const c = state === 'amber' ? 'var(--cth-amber)' : 'var(--cth-indigo)';
  return (
    <span aria-hidden="true" style={box}>
      <span style={{
        width: 10, height: 10, borderRadius: '50%', background: c, boxShadow: `0 0 0 4px color-mix(in srgb, ${c} 20%, transparent)`,
        animation: state === 'active' ? 'cth-pulse 1.6s steps(3) infinite' : undefined
      }} />
    </span>
  );
}

function SetupRowItem({ row }: { row: OpeningRow }) {
  const t = ROW_TEXT[row.state];
  const showSub = row.sub && (row.state === 'active' || row.state === 'amber');
  return (
    <li data-row={row.key} data-state={row.state} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
      <RowMark state={row.state} />
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <span style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: '18px', color: t.color, fontWeight: t.weight }}>{row.text}</span>
          {row.count && <span style={{ flexShrink: 0, fontSize: 13, lineHeight: '18px', color: 'var(--cth-ink-2)', fontFamily: 'var(--cth-font-mono)' }}>{row.count}</span>}
        </div>
        {showSub && (
          <div style={{
            fontSize: 12, lineHeight: '16.5px', color: 'var(--cth-ink-2)', overflowWrap: 'anywhere',
            display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden'
          }}>{row.sub}</div>
        )}
        {row.action && <div style={{ display: 'flex', gap: 8, pointerEvents: 'auto' }}>{row.action}</div>}
      </div>
    </li>
  );
}
