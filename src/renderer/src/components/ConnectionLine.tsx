import type { CSSProperties, ReactNode } from 'react';

/**
 * One line in Settings > Connections > Virtual Office connections
 * (docs/designs/connections-grouped-mockup.html): a connection's name, state,
 * a short summary and its main button, with its own screen folded below.
 * The group (AppConnections) draws the white list and the lines between.
 */
export const connectionLine: CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0, padding: '12px 14px'
};

/** The header row of a line. */
export const lineHead: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 };

/** The connection's name on its line. */
export const lineName: CSSProperties = {
  margin: 0, fontFamily: 'var(--cth-font-ui)', fontSize: 14, lineHeight: '20px', fontWeight: 600,
  letterSpacing: '-0.01em', color: 'var(--cth-ink)'
};

const GLYPHS: Record<ConnectionKind, { mono: string; bg: string }> = {
  mailboxes: { mono: '✉', bg: '#6B5878' },
  google: { mono: 'G', bg: '#4285F4' },
  github: { mono: 'GH', bg: '#24292F' },
  whatsapp: { mono: 'W', bg: '#25D366' },
  other: { mono: '+', bg: '#8B5CF6' }
};
export type ConnectionKind = 'mailboxes' | 'google' | 'github' | 'whatsapp' | 'other';

/** The small square mark at the start of a line. */
export function LineGlyph({ kind }: { kind: ConnectionKind }) {
  const g = GLYPHS[kind];
  return (
    <span aria-hidden="true" style={{
      width: 24, height: 24, borderRadius: 'var(--cth-r-sm, 6px)', flexShrink: 0, display: 'inline-grid', placeItems: 'center',
      background: g.bg, color: '#fff', fontSize: g.mono.length > 1 ? 10 : 12, fontWeight: 700, fontFamily: 'var(--cth-font-ui)'
    }}>{g.mono}</span>
  );
}

/** A state as a word as well as a colour (DESIGN.md 3.4). */
export function StatePill({ state, children }: { state: 'ok' | 'needs' | 'off'; children: ReactNode }) {
  const tone = state === 'ok'
    ? { background: 'var(--cth-mint-light)', dot: 'var(--cth-mint)' }
    : state === 'needs'
      ? { background: 'var(--cth-coral-light)', dot: 'var(--cth-coral)' }
      : { background: 'var(--cth-ink-100)', dot: 'var(--cth-ink-300)' };
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13, lineHeight: '20px', padding: '0 6px', flexShrink: 0, background: tone.background, color: 'var(--cth-ink-900)' }}>
      <span aria-hidden="true" style={{ width: 8, height: 8, background: tone.dot, display: 'inline-block' }} />
      {children}
    </span>
  );
}
