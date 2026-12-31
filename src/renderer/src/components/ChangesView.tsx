import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MAX_FILE_LINES, type DiffFile, type DiffLine, type ProjectChanges } from '@shared/diff';
import { useResolvedGodName } from '@/hooks/useResolvedGodName';
import { useHarnessConfig } from '@/hooks/useHarnessConfig';
import { PixelButton } from './PixelButton';

/**
 * What the team changed in a project's files: the work not committed yet, or
 * one of the latest commits. Read only. The list takes 38.2% of the width and
 * the file 61.8% (the golden ratio).
 */
export function ChangesView() {
  const { t, i18n } = useTranslation();
  const godName = useResolvedGodName();
  const projects = useHarnessConfig()?.projects ?? [];
  const [picked, setPicked] = useState('');
  const project = projects.find((p) => p.id === picked) ?? projects[0];
  const [commit, setCommit] = useState<string | undefined>();
  /** The work not committed yet, with the latest commits. */
  const [work, setWork] = useState<ProjectChanges | null>(null);
  const [past, setPast] = useState<ProjectChanges | null>(null);
  const [path, setPath] = useState<string | undefined>();

  const id = project?.id;
  useEffect(() => { setCommit(undefined); setWork(null); setPath(undefined); }, [id]);
  const load = useCallback(async (alive: () => boolean) => {
    if (!id) return;
    const r = await window.cth.readChanges(id).catch((e): ProjectChanges => ({ ok: false, why: 'failed', error: String(e) }));
    if (alive()) setWork(r);
  }, [id]);
  // Read again while it is on screen, one read at a time: people are working in these files.
  useEffect(() => {
    let on = true;
    let timer: ReturnType<typeof setTimeout>;
    const again = async (): Promise<void> => { if (!document.hidden) await load(() => on); if (on) timer = setTimeout(() => void again(), 5000); };
    void again();
    return () => { on = false; clearTimeout(timer); };
  }, [load]);
  useEffect(() => {
    setPast(null);
    if (!id || !commit) return;
    let on = true;
    void window.cth.readChanges(id, commit).catch((e): ProjectChanges => ({ ok: false, why: 'failed', error: String(e) })).then((r) => { if (on) setPast(r); });
    return () => { on = false; };
  }, [id, commit]);

  const openProjects = (): void => { window.dispatchEvent(new CustomEvent('cth:open-settings', { detail: { section: 'Projects' } })); };
  if (!project) return <Empty text={t('changes.noProject')}><PixelButton onClick={openProjects}>{t('changes.addProject')}</PixelButton></Empty>;

  const shown = commit ? past : work;
  const files = shown?.ok ? shown.files : [];
  const file = files.find((f) => f.path === path) ?? files[0];
  const when = new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 38.2fr) minmax(0, 61.8fr)', color: 'var(--cth-ink)' }}>
      <div style={{ minHeight: 0, overflowY: 'auto', padding: 21, display: 'flex', flexDirection: 'column', gap: 21, borderInlineEnd: '1px solid var(--cth-line)' }}>
        <div>
          {projects.length > 1 ? (
            <select className="cth-input" value={project.id} onChange={(e) => setPicked(e.target.value)} aria-label={t('changes.project')} style={pick}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          ) : <h2 style={{ margin: 0, fontSize: 21, lineHeight: '34px', fontWeight: 600, letterSpacing: '-0.02em' }}>{project.name}</h2>}
        </div>
        {work && !work.ok ? (
          <p style={{ margin: 0, fontSize: 13, lineHeight: '21px', color: 'var(--cth-ink-2)' }}>{t(`changes.why.${work.why}`, { godName })}</p>
        ) : (
          <>
            {work?.ok && work.commits.length > 0 && (
              <select className="cth-input" value={commit ?? ''} onChange={(e) => { setCommit(e.target.value || undefined); setPath(undefined); }} aria-label={t('changes.which')} style={pick}>
                <option value="">{t('changes.now')}</option>
                {work.commits.map((c) => <option key={c.hash} value={c.hash}>{`${when.format(c.at)}  ${c.subject}`}</option>)}
              </select>
            )}
            {shown === null ? <p style={quiet}>{t('changes.loading')}</p>
              : !shown.ok ? <p style={quiet}>{t(`changes.why.${shown.why}`, { godName })}</p>
                : files.length === 0 ? <p style={quiet}>{t('changes.none')}</p> : (
                  <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                    {files.map((f) => (
                      <li key={f.path}>
                        <button type="button" onClick={() => setPath(f.path)} aria-pressed={f === file} title={f.path} style={{
                          display: 'flex', alignItems: 'center', gap: 13, width: '100%', minHeight: 34, padding: '0 13px', border: 'none', borderRadius: 'var(--cth-r-md)', cursor: 'pointer', textAlign: 'start',
                          background: f === file ? 'var(--cth-neutral-soft)' : 'transparent', fontFamily: 'var(--cth-font-ui)', fontSize: 13, color: 'var(--cth-ink)'
                        }}>
                          {/* A long path keeps its end, where the file's name is. */}
                          <span dir="rtl" style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left' }}><bdi dir="ltr">{f.path}</bdi></span>
                          <Counts file={f} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
            {shown?.ok && shown.cut && <p style={quiet}>{t('changes.cut')}</p>}
          </>
        )}
      </div>
      <div style={{ minHeight: 0, overflow: 'auto', padding: '21px 0' }}>
        {file && <FileDiff file={file} />}
      </div>
    </div>
  );
}

const pick = { width: '100%', height: 34, padding: '0 8px', border: 'none', fontFamily: 'var(--cth-font-ui)', fontSize: 13, color: 'var(--cth-ink)', background: 'var(--cth-card)' } as const;
const quiet = { margin: 0, fontSize: 13, lineHeight: '21px', color: 'var(--cth-ink-3)' } as const;

function Counts({ file }: { file: DiffFile }) {
  const { t } = useTranslation();
  if (file.state !== 'changed') return <span style={{ fontSize: 12, color: file.state === 'new' ? 'var(--cth-green-text)' : 'var(--cth-coral-text)' }}>{t(`changes.${file.state}`)}</span>;
  return (
    <span style={{ fontFamily: 'var(--cth-font-mono)', fontSize: 12, whiteSpace: 'nowrap' }}>
      <span style={{ color: 'var(--cth-green-text)' }}>+{file.added}</span> <span style={{ color: 'var(--cth-coral-text)' }}>-{file.removed}</span>
    </span>
  );
}

const LOOK: Record<DiffLine['kind'], { mark: string; color: string; background: string }> = {
  add: { mark: '+', color: 'var(--cth-ink)', background: 'color-mix(in srgb, var(--cth-green) 16%, transparent)' },
  del: { mark: '-', color: 'var(--cth-ink)', background: 'var(--cth-coral-soft)' },
  same: { mark: ' ', color: 'var(--cth-ink-2)', background: 'transparent' },
  hunk: { mark: ' ', color: 'var(--cth-ink-3)', background: 'var(--cth-card-2)' }
};

function FileDiff({ file }: { file: DiffFile }) {
  const { t } = useTranslation();
  return (
    <>
      <h3 style={{ margin: '0 21px 13px', fontSize: 13, lineHeight: '21px', fontWeight: 600, overflowWrap: 'anywhere' }}>{file.path}</h3>
      {file.binary ? <p style={{ ...quiet, margin: '0 21px' }}>{t('changes.binary')}</p>
        : file.lines.length === 0 ? <p style={{ ...quiet, margin: '0 21px' }}>{t('changes.empty')}</p> : (
          <pre dir="ltr" style={{ margin: 0, width: 'max-content', minWidth: '100%', fontFamily: 'var(--cth-font-mono)', fontSize: 12.5, lineHeight: '20px' }}>
            {file.lines.map((l, i) => (
              <div key={i} style={{ padding: '0 21px', minHeight: 20, whiteSpace: 'pre', color: LOOK[l.kind].color, background: LOOK[l.kind].background }}>{`${LOOK[l.kind].mark} ${l.kind === 'hunk' ? `… ${l.text}` : l.text}`}</div>
            ))}
          </pre>
        )}
      {file.lines.length >= MAX_FILE_LINES && <p style={{ ...quiet, margin: '13px 21px 0' }}>{t('changes.long')}</p>}
    </>
  );
}

function Empty({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 21, paddingBottom: '8%' }}>
      <p style={{ margin: 0, maxWidth: 377, textAlign: 'center', fontSize: 16, lineHeight: '26px', color: 'var(--cth-ink-2)' }}>{text}</p>
      {children}
    </div>
  );
}
