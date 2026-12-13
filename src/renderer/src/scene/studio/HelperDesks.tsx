import { useTranslation } from 'react-i18next';
import type { Helper } from '@/store/helpers';
import type { Pt } from './iso';
import { G, P, pts } from './iso';
import { Station } from './StudioArt';
import type { Family, SceneTokens } from './theme';

/** A manager's running helpers: small employees at their own desks beside the
 *  pod (two thirds of a member's desk). A scout holds a magnifier; a
 *  builder wears a hard hat and an orange vest. Where
 *  they sit is helperSpots (never under a card or another pod); past the cap
 *  the label's count says how many more there are. Hovering a desk names its
 *  kind, model and task. Motion is the desk's own, which the stylesheet stills
 *  under reduced motion. */
export function HelperDesk({ at, h, c, T, dark, famKey }: { at: Pt; h: Helper; c: Family; T: SceneTokens; dark: boolean; famKey: string }) {
  const { t } = useTranslation();
  const skin = dark ? '#E8D2BC' : '#F0C9A4';
  const ink = dark ? '#ECEAF4' : '#1E1B2E';
  const [gx, gy] = G(at[0], at[1]);
  const [hx, hy] = P(gx, gy + 0.3, 24); // over the chair
  const builder = h.kind === 'builder';
  return (
    <g>
      <title>{[t(`studio.helperKind.${h.kind}`), h.model, h.label].filter(Boolean).join(' · ')}</title>
      <polygon points={pts([P(gx - 0.5, gy - 0.5), P(gx + 0.5, gy - 0.5), P(gx + 0.5, gy + 0.55), P(gx - 0.5, gy + 0.55)])} fill={c.l} stroke={c.acc} strokeOpacity={0.5} strokeWidth={1} />
      <Station gx={gx} gy={gy} st="working" sc={0.66} c={c} famKey={famKey} T={T} dark={dark} />
      <rect x={hx - 7.5} y={hy + 6} width={15} height={13} rx={4} fill={builder ? '#E8A33D' : c.acc} stroke={ink} strokeOpacity={0.3} strokeWidth={1} />
      <circle cx={hx} cy={hy} r={8} fill={skin} stroke={ink} strokeOpacity={0.35} strokeWidth={1} />
      {builder
        ? <path d={`M${hx - 9.4},${hy - 0.8} a9.4,8.6 0 0 1 18.8,0 z`} fill="#F2C53D" stroke={ink} strokeOpacity={0.4} strokeWidth={1} />
        : (
          <g stroke={ink} strokeWidth={1.8} strokeLinecap="round">
            <circle cx={hx + 13} cy={hy + 8} r={5.2} fill="rgba(255,255,255,0.7)" />
            <path d={`M${hx + 16.7},${hy + 11.8} l4.4,4.6`} strokeWidth={2.6} />
          </g>
        )}
    </g>
  );
}

/** The "N helpers" line, drawn over everything so no desk or pod hides it. */
export function HelperLabel({ at, count }: { at: Pt; count: number }) {
  const { t } = useTranslation();
  return <text x={at[0]} y={at[1] + 4} textAnchor="middle" fontSize={13} fontWeight={700} fontFamily="Sora, sans-serif" strokeWidth={4} paintOrder="stroke" style={{ fill: 'var(--cth-ink-2)', stroke: 'var(--cth-bg)' }}>{t('studio.helpers', { count })}</text>;
}
