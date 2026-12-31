import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { isComposingKey } from '@shared/imeGuard';
import { Icon, type IconName } from '@/components/Icon';
import { useBackdropClose } from '@/hooks/useBackdropClose';
import { useResolvedGodName } from '@/hooks/useResolvedGodName';
import { roleOf } from '@/scene/studio/layout';
import { useStore } from '@/store/store';
import { rankFound, type Findable } from './quickFindRank';
import { VIEWS, keyText, viewsOpen } from './shortcuts';
import { useDialog } from './useDialog';
import { useNeedsYou } from './useNeedsYou';

interface Hit extends Findable { icon: IconName; keys?: string; run: () => void }

const setting = (section: string) => () => { window.dispatchEvent(new CustomEvent('cth:open-settings', { detail: { section } })); };

/**
 * One box that finds people, jobs, screens and settings, and hands anything
 * else to Michael. Every tool is here from the first day, also the ones whose
 * tab has not opened yet (shared/tools.ts).
 */
export function QuickFind({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const godName = useResolvedGodName();
  const agents = useStore((s) => s.agents);
  const tools = useStore((s) => s.tools);
  const { tasks } = useNeedsYou();
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useDialog(box, onClose);
  const backdrop = useBackdropClose(onClose);

  const all = useMemo<Hit[]>(() => {
    const st = useStore.getState();
    const open = viewsOpen(tools);
    const godId = agents.find((a) => a.isGod)?.id ?? 'god';
    return [
      ...agents.map((a): Hit => ({ key: `p:${a.id}`, label: a.name, more: a.isGod ? t('studio.officeManager') : roleOf(a), icon: 'info', rank: 0, run: () => st.select(a.id) })),
      ...VIEWS.map((v): Hit => ({ key: `v:${v}`, label: t(`floorView.${v}`), more: t(`find.view.${v}`), icon: 'sidebar', rank: 1, keys: open.includes(v) ? keyText(String(open.indexOf(v) + 1)) : undefined, run: () => st.setFloorView(v) })),
      { key: 'a:talk', label: t('shell.brief', { godName }), icon: 'sparkle', rank: 1, keys: keyText('J'), run: focusTalk },
      { key: 'a:schedule', label: t('commandCenter.tabs.officeSchedule'), icon: 'clock', rank: 2, run: () => { st.select(godId); st.requestCommandCenterTab('triggers'); } },
      ...([['General', 'general'], ['Projects', 'projects'], ['Agents', 'agents'], ['Connections', 'connections'], ['Research & privacy', 'research'], ['Memory & Knowledge', 'memoryKnowledge'], ['Phone view', 'phone'], ['Prerequisites', 'prerequisites']] as const)
        .map(([section, key]): Hit => ({ key: `s:${key}`, label: t(`settings.nav.${key}`), more: t('shell.settings'), icon: 'gear', rank: 2, run: setting(section) })),
      ...tasks.map((x): Hit => ({ key: `t:${x.id}`, label: x.title, more: t('find.job'), icon: 'check', rank: x.status === 'done' ? 4 : 3, run: () => st.openTaskDetail(x.id) }))
    ];
  }, [agents, tasks, tools, t, godName]);

  const asked = q.trim();
  const found = rankFound(all, q);
  const hits: Hit[] = asked
    ? [...found.slice(0, 12), { key: 'ask', label: t('find.ask', { godName, text: asked }), icon: 'sparkle', rank: 9, run: () => { const st = useStore.getState(); st.setDraft(st.agents.find((a) => a.isGod)?.id ?? 'god', asked); focusTalk(); } }]
    : found.slice(0, 8);
  const now = Math.min(at, hits.length - 1);
  useEffect(() => { setAt(0); }, [q]);
  useEffect(() => { list.current?.children[now]?.scrollIntoView({ block: 'nearest' }); }, [now]);

  const go = (h: Hit | undefined): void => { if (!h) return; onClose(); h.run(); };
  const onKey = (e: KeyboardEvent): void => {
    if (isComposingKey(e)) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((now + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length); }
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    if (e.key === 'Enter') { e.preventDefault(); go(hits[now]); }
  };

  return (
    // A golden rectangle (610 by 377), its top edge 38% of the free height down.
    <div {...backdrop} style={{ position: 'fixed', inset: 0, zIndex: 520, background: 'var(--cth-backdrop)', display: 'flex', justifyContent: 'center', alignItems: 'flex-start', paddingTop: 'max(34px, calc((100vh - 377px) * 0.382))' }}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={t('find.title')} style={{
        width: 'min(610px, calc(100vw - 42px))', maxHeight: 377, display: 'flex', flexDirection: 'column', overflow: 'hidden',
        background: 'var(--cth-card)', borderRadius: 'var(--cth-r-2xl)', boxShadow: 'inset 0 0 0 1px var(--cth-line), var(--cth-shadow-lg)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 13, padding: '0 21px', height: 55, flexShrink: 0, borderBottom: '1px solid var(--cth-line)', color: 'var(--cth-ink-3)' }}>
          <Icon name="search" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder={t('find.placeholder')}
            role="combobox" aria-expanded="true" aria-controls="cth-find-list" aria-activedescendant={hits[now] ? `cth-find-${now}` : undefined} aria-label={t('find.title')}
            style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', fontFamily: 'var(--cth-font-ui)', fontSize: 16, color: 'var(--cth-ink)' }} />
        </div>
        <div ref={list} id="cth-find-list" role="listbox" aria-label={t('find.title')} style={{ overflowY: 'auto', padding: 8 }}>
          {hits.map((h, i) => (
            <div key={h.key} id={`cth-find-${i}`} role="option" aria-selected={i === now} onMouseMove={() => { if (i !== now) setAt(i); }} onClick={() => go(h)} style={{
              display: 'flex', alignItems: 'center', gap: 13, minHeight: 34, padding: '0 13px', borderRadius: 'var(--cth-r-md)', cursor: 'pointer',
              background: i === now ? 'var(--cth-neutral-soft)' : 'transparent', fontSize: 13, color: 'var(--cth-ink)'
            }}>
              <span style={{ color: 'var(--cth-ink-3)', display: 'flex' }}><Icon name={h.icon} /></span>
              <span dir="auto" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 500 }}>{h.label}</span>
              {h.more && <span style={{ flex: '1 1 0', minWidth: 55, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12, color: 'var(--cth-ink-3)' }}>{h.more}</span>}
              {h.keys && <span style={{ marginInlineStart: 'auto', flexShrink: 0, fontSize: 12, color: 'var(--cth-ink-3)' }}>{h.keys}</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Puts the keyboard in the message box, going back to the office when this view has none. */
export function focusTalk(): void {
  const st = useStore.getState();
  if (st.floorView !== 'office' && st.floorView !== 'tasks' && st.floorView !== 'boards') st.setFloorView('office');
  // After the view has drawn, and after a closing dialog has handed the focus back.
  setTimeout(() => {
    const field = document.querySelector<HTMLTextAreaElement>('.cth-composer textarea');
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  }, 60);
}
