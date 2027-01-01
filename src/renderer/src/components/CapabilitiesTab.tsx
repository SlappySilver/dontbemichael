import { RESEARCH_ID } from '../../../shared/research';
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { TriggerCard, MiniButton } from './triggers/ui';
import { AgentSchedules, useGodId, useMissions } from './triggers/ScheduleList';
import { useHarnessConfig } from '@/hooks/useHarnessConfig';
import { useStore, type Agent } from '@/store/store';
import { missionsFor } from '@shared/missions';
import { useResolvedGodName } from '@/hooks/useResolvedGodName';
import { useResearchName } from '@/shell/research';

/**
 * The jobs a team member runs on a clock (docs/designs/per-agent-schedules.md),
 * the same list and editor the Schedules tab had. Google and GitHub are the
 * whole team's, in Settings, Connections (shared/teamConnectors.ts); main asks
 * for the restart that loads one, shown here while it waits.
 */
export function CapabilitiesTab({ agent }: { agent: Agent }) {
  const { t } = useTranslation();
  const researchName = useResearchName();
  const config = useHarnessConfig();
  const godName = useResolvedGodName();
  const pending = useStore((s) => s.pendingRestart[agent.id]);
  const name = agent.isGod ? godName : agent.name;
  const { missions } = useMissions();
  const schedulesOn = missionsFor(missions, agent.id, useGodId()).filter((m) => m.enabled).length;
  const [open, setOpen] = useState(false);
  // "Change on Access" from Edit agent or Profile, or a member link in agent
  // text, opens the schedules in view, once (edit-agent-scheduled-jobs.md, SJ3).
  const schedulesRequest = useStore((s) => s.schedulesRequest);
  const clearSchedulesRequest = useStore((s) => s.clearSchedulesRequest);
  const accessRequest = useStore((s) => s.accessRequest);
  const clearAccessRequest = useStore((s) => s.clearAccessRequest);
  const schedulesRef = useRef<HTMLDivElement>(null);
  const [scrollToSchedules, setScrollToSchedules] = useState(false);
  useEffect(() => {
    if (accessRequest?.agentId !== agent.id) return;
    clearAccessRequest();
    if (accessRequest.section) { setOpen(true); setScrollToSchedules(true); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessRequest?.seq, agent.id]);
  useEffect(() => {
    if (!schedulesRequest || schedulesRequest.agentId !== agent.id) return;
    clearSchedulesRequest();
    setOpen(true);
    setScrollToSchedules(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schedulesRequest?.seq, agent.id]);
  useEffect(() => {
    if (!scrollToSchedules || !schedulesRef.current) return;
    setScrollToSchedules(false);
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    schedulesRef.current.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' });
    schedulesRef.current.querySelector<HTMLElement>('button[aria-expanded]')?.focus({ preventScroll: true });
  });

  if (!config) return null;
  // Research holds no office data (issue #230): no connector or schedule.
  if (agent.id === RESEARCH_ID) {
    return (
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 14 }}>
        <div style={{ maxWidth: '72ch', ...hint }}>
          {t('capabilities.research', { name: researchName })}{' '}
          <button type="button" style={link} onClick={() => window.dispatchEvent(new CustomEvent('cth:open-settings', { detail: { section: 'Research & privacy' } }))}>
            {t('capabilities.researchSettings')}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 14 }}>
      <div style={{ maxWidth: '72ch' }}>
        <div style={{ ...hint, marginBottom: 8 }}>{t('capabilities.intro', { name })}</div>
        <div ref={schedulesRef} data-schedules-group style={{ scrollMarginTop: 8 }}>
        <TriggerCard
          title={t('capabilities.schedules')}
          blurb={t('capabilities.schedulesBlurb', { name })}
          summary={schedulesOn ? t('capabilities.schedulesOn', { count: schedulesOn }) : t('capabilities.schedulesNone')}
          open={open}
          onToggle={setOpen}
        >
          <AgentSchedules key={agent.id} agentId={agent.id} agentName={name} businessType={config.businessType} sourceCard={agent.sourceCard} />
        </TriggerCard>
        </div>
        <div aria-live="polite">
          {pending && (
            <div style={{ ...notice, background: 'var(--cth-amber-soft)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ flex: 1 }}>{t(pending.failed ? 'capabilities.restartFailed' : pending.now ? 'capabilities.restarting' : 'capabilities.connectorsPending', { name })}</span>
              {!pending.now && <MiniButton onClick={() => useStore.getState().setPendingRestart(agent.id, { ...pending, now: true, failed: false })}>{t('capabilities.restartNow')}</MiniButton>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** A one-choice list (DESIGN.md 7.10a Radio row): arrow keys move and choose,
 *  only the chosen row is in the tab order (the first when none is chosen). */
export function RadioRows({ label, value, options, onChange, inline = false }: {
  label: string; value: string | undefined; options: Array<{ value: string; label: string; desc?: string; disabled?: boolean }>;
  onChange: (value: string) => void;
  /** Short choices side by side, as pills (the Sending choice on a mailbox). */
  inline?: boolean;
}) {
  const at = options.findIndex((o) => o.value === value);
  const usable = options.filter((o) => !o.disabled);
  const forward = 'ArrowRight';
  const back = 'ArrowLeft';
  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const step = e.key === 'ArrowDown' || e.key === forward ? 1 : e.key === 'ArrowUp' || e.key === back ? -1 : 0;
    if (!step || usable.length === 0) return;
    e.preventDefault();
    const from = Math.max(usable.findIndex((o) => o.value === value), 0);
    const next = usable[(from + step + usable.length) % usable.length];
    onChange(next.value);
    e.currentTarget.querySelector<HTMLElement>(`[data-value="${CSS.escape(next.value)}"]`)?.focus();
  };
  if (inline) {
    return (
      // No overflow clipping, so a keyboard focus ring shows in full; the ends round themselves.
      <div role="radiogroup" aria-label={label} onKeyDown={onKey} style={{ display: 'inline-flex', boxShadow: 'inset 0 0 0 1px var(--cth-line-input)', borderRadius: 'var(--cth-r-sm)' }}>
        {options.map((o, i) => {
          const checked = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              data-value={o.value}
              aria-checked={checked}
              tabIndex={checked || (at < 0 && i === 0) ? 0 : -1}
              onClick={() => onChange(o.value)}
              style={{ border: 'none', borderInlineStart: i === 0 ? 'none' : '1px solid var(--cth-line)', padding: '0 10px', minHeight: 28,
                borderStartStartRadius: i === 0 ? 'var(--cth-r-sm)' : 0, borderEndStartRadius: i === 0 ? 'var(--cth-r-sm)' : 0,
                borderStartEndRadius: i === options.length - 1 ? 'var(--cth-r-sm)' : 0, borderEndEndRadius: i === options.length - 1 ? 'var(--cth-r-sm)' : 0, fontSize: 12, fontFamily: 'var(--cth-font-ui)', cursor: 'pointer', background: checked ? 'var(--cth-ink)' : 'transparent', color: checked ? 'var(--cth-card)' : 'var(--cth-ink)', fontWeight: checked ? 600 : 500 }}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onKey}>
      {options.map((o, i) => {
        const checked = o.value === value;
        if (o.disabled) {
          // Greyed with its reason, never hidden (owner, 2026-10-03). Only the
          // radio and name dim: the reason is what the owner has to read.
          return (
            <div key={o.value} role="radio" aria-checked={false} aria-disabled="true" style={{ ...row, borderTop: i === 0 ? 'none' : row.borderTop }}>
              <span aria-hidden="true" style={{ width: 16, height: 16, borderRadius: '50%', flexShrink: 0, opacity: 0.55, boxShadow: 'inset 0 0 0 1px var(--cth-line-input)' }} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 13, fontWeight: 500, opacity: 0.55 }}>{o.label}</span>
                {o.desc && <span style={{ display: 'block', ...hint }}>{o.desc}</span>}
              </span>
            </div>
          );
        }
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            data-value={o.value}
            aria-checked={checked}
            tabIndex={checked || (at < 0 && i === 0) ? 0 : -1}
            onClick={() => onChange(o.value)}
            style={{ ...row, width: '100%', border: 'none', borderTop: i === 0 ? 'none' : row.borderTop, background: 'transparent', cursor: 'pointer', textAlign: 'start', fontFamily: 'var(--cth-font-ui)', color: 'var(--cth-ink)' }}
          >
            <span aria-hidden="true" style={{ width: 16, height: 16, borderRadius: '50%', flexShrink: 0, boxShadow: checked ? 'none' : 'inset 0 0 0 1px var(--cth-line-input)', background: checked ? 'var(--cth-ink)' : 'var(--cth-card)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              {checked && <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--cth-bg)' }} />}
            </span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 13, fontWeight: checked ? 600 : 500 }}>{o.label}</span>
              {o.desc && <span style={{ display: 'block', ...hint }}>{o.desc}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

const hint: CSSProperties = { fontSize: 12, lineHeight: '17px', color: 'var(--cth-ink-3)' };
const row: CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: '1px solid var(--cth-line)' };
const notice: CSSProperties = { padding: '8px 10px', borderRadius: 'var(--cth-r-md)', fontSize: 12.5, lineHeight: '18px', color: 'var(--cth-ink)', marginTop: 8 };
const link: CSSProperties = { border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', textDecoration: 'underline', fontFamily: 'var(--cth-font-ui)', fontSize: 12.5, color: 'var(--cth-indigo-text)' };
