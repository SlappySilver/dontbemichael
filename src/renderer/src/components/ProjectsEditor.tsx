import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { missingProjectFields, newProjectId, removeProject, type Project, type ProjectField } from '@shared/projects';
import { PixelButton } from './PixelButton';
import { fieldLabel, groupName, hint } from './fieldText';

export interface ProjectDraft { name: string; folder: string; goal: string }
export const EMPTY_PROJECT: ProjectDraft = { name: '', folder: '', goal: '' };

const input = { flex: 1, padding: '7px 10px', background: 'var(--cth-card)', border: 'none', fontFamily: 'var(--cth-font-ui)', fontSize: 14, color: 'var(--cth-ink)' } as const;

/** Name, folder (pick one, or make a new one in the picker) and a one line goal. Used by setup and Settings. */
export function ProjectFields({ value, onChange, missing = [] }: { value: ProjectDraft; onChange: (v: ProjectDraft) => void; missing?: ProjectField[] }) {
  const { t } = useTranslation();
  const pick = async () => {
    const r = await window.cth.chooseFolder();
    if (r.ok) onChange({ ...value, folder: r.path });
  };
  const err = (f: ProjectField) => missing.includes(f) && <div role="alert" style={{ ...hint, color: 'var(--cth-coral)' }}>{t(`projects.err.${f}`)}</div>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={fieldLabel}>{t('projects.name')}</span>
        <input className="cth-input" style={input} value={value.name} placeholder={t('projects.namePlaceholder')} onChange={(e) => onChange({ ...value, name: e.target.value })} />
        {err('name')}
      </label>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={fieldLabel}>{t('projects.folder')}</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <input className="cth-input" style={input} value={value.folder} aria-label={t('projects.folder')} onChange={(e) => onChange({ ...value, folder: e.target.value })} />
          <PixelButton variant="secondary" size="sm" onClick={() => { void pick(); }}>{t('projects.pick')}</PixelButton>
        </div>
        <span style={hint}>{t('projects.folderHint')}</span>
        {err('folder')}
      </div>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={fieldLabel}>{t('projects.goal')}</span>
        <input className="cth-input" style={input} value={value.goal} placeholder={t('projects.goalPlaceholder')} onChange={(e) => onChange({ ...value, goal: e.target.value })} />
        {err('goal')}
      </label>
    </div>
  );
}

/** Settings, Projects: add, edit and remove. Removing only drops it from the list; the folder is never deleted. */
export function ProjectsSettings({ initial }: { initial: Project[] | undefined }) {
  const { t } = useTranslation();
  const [list, setList] = useState<Project[]>(initial ?? []);
  const [draft, setDraft] = useState<ProjectDraft | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [note, setNote] = useState('');
  const save = async (next: Project[]) => {
    try { const c = await window.cth.updateConfig({ projects: next }); setList(c.projects ?? next); setNote(''); }
    catch (e) { setNote(e instanceof Error ? e.message : String(e)); }
  };
  const missing = draft ? missingProjectFields(draft) : [];
  const commit = async () => {
    if (!draft) return;
    if (missing.length) { setTried(true); return; }
    const p: Project = { ...list.find((x) => x.id === editing), id: editing ?? newProjectId(draft.name, list), name: draft.name.trim(), folder: draft.folder.trim(), goal: draft.goal.trim() };
    await save(editing ? list.map((x) => (x.id === editing ? p : x)) : [...list, p]);
    setDraft(null); setEditing(null); setTried(false);
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={hint}>{t('projects.intro')}</div>
      {list.length === 0 && !draft && <div style={hint}>{t('projects.none')}</div>}
      {list.map((p) => (
        <div key={p.id} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: 10, background: 'var(--cth-card)', borderRadius: 'var(--cth-r-md)' }}>
          <h3 style={groupName}>{p.name}</h3>
          <span style={hint}>{p.folder}</span>
          <span style={{ fontSize: 13, color: 'var(--cth-ink-2)' }}>{p.goal}</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <PixelButton variant="secondary" size="sm" onClick={() => { setDraft({ name: p.name, folder: p.folder, goal: p.goal }); setEditing(p.id); setTried(false); }}>{t('projects.edit')}</PixelButton>
            <PixelButton variant="ghost" size="sm" onClick={() => { void save(removeProject(list, p.id)); }}>{t('projects.remove')}</PixelButton>
          </div>
          <span style={hint}>{t('projects.removeNote')}</span>
        </div>
      ))}
      {draft ? (
        <>
          <ProjectFields value={draft} onChange={setDraft} missing={tried ? missing : []} />
          <div style={{ display: 'flex', gap: 8 }}>
            <PixelButton variant="primary" size="sm" onClick={() => { void commit(); }}>{t('projects.save')}</PixelButton>
            <PixelButton variant="ghost" size="sm" onClick={() => { setDraft(null); setEditing(null); }}>{t('common.cancel')}</PixelButton>
          </div>
        </>
      ) : (
        <div><PixelButton variant="secondary" size="sm" onClick={() => { setDraft(EMPTY_PROJECT); setEditing(null); setTried(false); }}>{t('projects.add')}</PixelButton></div>
      )}
      {note && <div role="alert" style={hint}>{note}</div>}
    </div>
  );
}
