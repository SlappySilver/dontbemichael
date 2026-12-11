import { useTranslation } from 'react-i18next';
import { stepState } from '@shared/planAudit';
import type { HiveTask } from './hiveTasks';

/** The owner's view of a plan: its goal, then each step with who has it and where it stands. */
export function PlansPanel({ tasks, nameFor }: { tasks: HiveTask[]; nameFor: (id?: string) => string | undefined }) {
  const { t } = useTranslation();
  const plans = new Map<string, HiveTask[]>();
  for (const c of tasks) if (c.plan) plans.set(c.plan, [...(plans.get(c.plan) ?? []), c]);
  const open = [...plans.values()].filter((steps) => steps.some((s) => s.status !== 'done'));
  if (!open.length) return null;
  return (
    <div data-plans style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12, flexShrink: 0 }}>
      {open.map((steps) => (
        <div key={steps[0].plan} data-plan={steps[0].plan} style={{ padding: '10px 12px', borderRadius: 'var(--cth-r-lg)', background: 'var(--cth-card)', boxShadow: 'inset 0 0 0 1px var(--cth-line)' }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--cth-ink)', marginBottom: 6 }}>
            {t('kanban.plan.goal', { goal: steps.find((s) => s.planGoal)?.planGoal ?? steps[0].plan })}
          </div>
          {steps.map((s, i) => (
            <div key={s.id} data-step={s.id} style={{ display: 'flex', gap: 8, fontSize: 12, lineHeight: '18px', color: 'var(--cth-ink-2)' }}>
              <span style={{ color: 'var(--cth-ink-3)' }}>{i + 1}.</span>
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.title}</span>
              <span style={{ color: 'var(--cth-ink-3)' }}>{nameFor(s.assignee) ?? t('kanban.plan.nobody')}</span>
              <span data-step-state={stepState(s as never, tasks as never)} style={{ fontWeight: 600 }}>{t(`kanban.plan.state.${stepState(s as never, tasks as never)}`)}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
