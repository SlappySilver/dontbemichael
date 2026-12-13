/**
 * Boards: the jobs a manager's helpers posted (main/boards.ts lists them, read
 * only). Each job shows its manager, its files and whether the report is
 * written; a file opens as a file tab, so it reads as Markdown and refreshes
 * with the same check and watcher as any file tab. The list re-reads every 3 s
 * while shown, like the other views that follow files on disk.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore } from '@/store/store';

type Jobs = Awaited<ReturnType<typeof window.cth.listBoards>>;

export function BoardsView() {
  const { t } = useTranslation();
  const [jobs, setJobs] = useState<Jobs | null>(null);
  const agents = useStore((s) => s.agents);
  useEffect(() => {
    let alive = true;
    const load = () => { void window.cth.listBoards().then((j) => { if (alive) setJobs(j); }).catch(() => { if (alive) setJobs((p) => p ?? []); }); };
    load();
    const timer = setInterval(load, 3000);
    return () => { alive = false; clearInterval(timer); };
  }, []);
  const nameOf = (id: string) => agents.find((a) => a.id === id)?.name ?? id;
  const open = (manager: string, slug: string, f: Jobs[number]['files'][number]) =>
    useStore.getState().openFileTab({ id: f.path, title: `${slug} / ${f.name.replace(/\.md$/, '')}`, kind: 'markdown', who: { raisedBy: manager } });

  return (
    <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '24px 32px', color: 'var(--cth-ink)' }}>
      {jobs === null ? <p style={{ color: 'var(--cth-ink-3)' }}>{t('boards.loading')}</p>
        : jobs.length === 0 ? <p style={{ color: 'var(--cth-ink-3)' }}>{t('boards.empty')}</p>
        : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 820 }}>
            {jobs.map((j) => (
              <li key={`${j.manager}/${j.slug}`} style={{ background: 'var(--cth-card-2)', borderRadius: 'var(--cth-r-lg)', padding: '12px 14px', boxShadow: 'inset 0 0 0 1px var(--cth-line)' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
                  <b style={{ fontSize: 14 }}>{j.slug}</b>
                  <span style={{ fontSize: 12, color: 'var(--cth-ink-3)' }}>{t('boards.manager')}: {nameOf(j.manager)}</span>
                  <span style={{ fontSize: 12, marginInlineStart: 'auto', color: j.hasReport ? 'var(--cth-green)' : 'var(--cth-ink-3)' }}>{t(j.hasReport ? 'boards.report' : 'boards.noReport')}</span>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                  {j.files.map((f) => (
                    <button key={f.name} type="button" onClick={() => open(j.manager, j.slug, f)} aria-label={t('boards.open', { name: `${j.slug} ${f.name}` })}
                      style={{ height: 26, padding: '0 10px', borderRadius: 'var(--cth-r-pill)', border: 'none', cursor: 'pointer', background: 'var(--cth-neutral-soft)', color: 'var(--cth-ink-2)', fontFamily: 'var(--cth-font-ui)', fontSize: 12 }}>
                      {f.name}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}
