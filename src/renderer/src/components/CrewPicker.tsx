import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PixelButton } from './PixelButton';
import { useStore, type Agent, ACTION_CLOCKING_IN } from '@/store/store';
import { CAST_GROUPS, DEFAULT_CHARACTER, HIREABLE_CAST, type OfficeCharacterName } from '@/scene/office/cast';
import { buildSpawnCommand, inferAgentProvider, isClaudeProvider, type HarnessConfig } from '@/store/config';
import { MAKERS_PACK, CREWS, crewPlan, makerRoleId, type Crew } from '@shared/makerCrews';
import { activeTeam, firstFreeCharacter, hireAgentId, hireRole, safeFolder, hireFolderName, teamJobs, cardJobs, type HireJob } from '@shared/hireTemplates';
import { roleForHiveSpawn, splitAgentRole } from '@shared/agentRole';
import { teamAccent } from '@shared/teamPlan';
import { Select } from './triggers/ui';

/**
 * Crews: pick a ready-made group ("Make a website"), see who is in it, and hire
 * them together. A role the office already fills is shown as covered and not
 * hired twice. Hired members are added to the office but NOT started: they
 * wait in the restore list until Michael or the owner starts them.
 *
 * With a project chosen, hired members work in its folder, and members already
 * on the team are put on it (their own folder stays theirs).
 */
export function CrewPicker({ config, onConfigChange }: { config: HarnessConfig; onConfigChange?: (c: HarnessConfig) => void }) {
  const { t: tr } = useTranslation();
  const agents = useStore((s) => s.agents);
  const restorable = useStore((s) => s.restorableAgents);
  const addRestorableAgent = useStore((s) => s.addRestorableAgent);
  const team = useMemo(() => activeTeam([...agents, ...restorable]), [agents, restorable]);
  const [cards, setCards] = useState<HireJob[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const projects = config.projects ?? [];
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '');
  const project = projects.find((p) => p.id === projectId);

  useEffect(() => {
    let alive = true;
    window.cth.packsList()
      .then((res) => { if (alive) setCards(cardJobs(res.packs.map((p) => p.pack), res.core, MAKERS_PACK, {})); })
      .catch(() => { /* no crews without the pack */ });
    return () => { alive = false; };
  }, []);

  const card = (role: string): HireJob | undefined => cards.find((c) => c.sourceCard === `${MAKERS_PACK}/${role}`);
  const seat = (a: Agent) => ({ sourceCard: a.sourceCard, title: splitAgentRole(a.description).role });
  const plan = (c: Crew) => crewPlan(c, team.map(seat));
  const holder = (role: string) => team.find((a) => makerRoleId(seat(a).sourceCard, seat(a).title) === role);
  /** Members of this crew the team already has who are not on the chosen project yet. */
  const toJoin = (c: Crew) => (project ? plan(c).filter((r) => r.covered).map((r) => holder(r.role)).filter((a): a is Agent => !!a && a.cwd !== project.folder && !project.members?.includes(a.id)) : []);

  const hire = async (crew: Crew): Promise<void> => {
    setBusy(true); setNote('');
    const folder = project?.folder;
    const joining = toJoin(crew);
    const provider = inferAgentProvider(config.defaultCommand);
    const model = isClaudeProvider(provider) ? config.defaultModel : config.providerDefaultModels?.[provider];
    const command = buildSpawnCommand(config, model, provider);
    const taken = new Set(useStore.getState().agents.concat(useStore.getState().restorableAgents).filter((a) => !a.archived && a.character).map((a) => a.character as string));
    const groups = CAST_GROUPS.map((g) => g.members as string[]);
    const names = new Set(useStore.getState().agents.concat(useStore.getState().restorableAgents).map((a) => a.name.toLowerCase()));
    let hired = 0;
    for (const m of plan(crew).filter((p) => !p.covered)) {
      const job = card(m.role);
      if (!job) { setNote(tr('crews.noCard')); continue; }
      const cardChar = job.fromName?.toLowerCase();
      const pref = (HIREABLE_CAST.some((c) => c.name === cardChar) ? cardChar : DEFAULT_CHARACTER) as OfficeCharacterName;
      const character = firstFreeCharacter(pref, taken, groups) as OfficeCharacterName;
      taken.add(character);
      const base = HIREABLE_CAST.find((c) => c.name === character)?.displayName ?? job.title;
      let name = base;
      for (let n = 2; names.has(name.toLowerCase()); n++) name = `${base} ${n}`;
      names.add(name.toLowerCase());
      const root = folder || config.businessFolder;
      const sub = safeFolder(job.folder ?? job.title);
      const cwd = folder ? folder : root ? `${root.replace(/[\\/]+$/, '')}/${hireFolderName(sub, name, () => false)}` : (config.registeredRepos[0] ?? '');
      if (!cwd) { setNote(tr('crews.noFolder')); break; }
      if (!folder && root) await window.cth.foldersEnsure([cwd]).catch(() => undefined);
      const id = hireAgentId(name);
      const agent: Agent = {
        id, name, character,
        accent: teamAccent(team.length + hired),
        description: hireRole(job.title, job.routing),
        project: cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd,
        tmuxTarget: '', cwd,
        goal: job.workStyle,
        sourceCard: job.sourceCard,
        status: 'idle', action: ACTION_CLOCKING_IN, progress: 0, currentStation: 'desk',
        command, provider, model, recentTextTs: Date.now()
      };
      addRestorableAgent(agent);
      // The hive's team list too: without it Michael neither sees nor can start a member who never ran.
      const listed = await window.cth.hiveAddStopped({ id, name, cwd, provider, role: roleForHiveSpawn(agent), roleKey: job.sourceCard }).catch(() => ({ ok: false }));
      if (!listed.ok) console.warn('[crews] not on the hive team list yet:', name);
      hired++;
    }
    if (project && joining.length) {
      try {
        const now = (await window.cth.getConfig()).projects ?? [];
        onConfigChange?.(await window.cth.updateConfig({ projects: now.map((p) => (p.id === project.id ? { ...p, members: [...new Set([...(p.members ?? []), ...joining.map((a) => a.id)])] } : p)) }));
      } catch { setBusy(false); setNote(tr('crews.notSaved')); return; }
    }
    setBusy(false);
    const said = [hired ? tr('crews.hired', { count: hired }) : '', project && joining.length ? tr('crews.joined', { names: joining.map((a) => a.name).join(', '), project: project.name }) : ''].filter(Boolean);
    if (said.length) setNote(said.join(' '));
  };

  return (
    <div role="group" aria-label={tr('crews.title')} style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '8px 0' }}>
      <strong style={{ fontSize: 13 }}>{tr('crews.title')}</strong>
      <span style={{ fontSize: 12, color: 'var(--cth-ink-3)' }}>{tr('crews.hint')}</span>
      {projects.length > 0 && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
          {tr('crews.project')}
          <Select value={projectId} onChange={(v) => { setProjectId(v); setNote(''); }} label={tr('crews.project')} style={{ width: 'auto', maxWidth: 280 }}>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            <option value="">{tr('crews.noProject')}</option>
          </Select>
        </label>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {CREWS.map((c) => (
          <PixelButton key={c.id} variant={open === c.id ? 'primary' : 'secondary'} size="md" onClick={() => { setOpen(open === c.id ? null : c.id); setNote(''); }}>{tr(`crews.name.${c.id}`)}</PixelButton>
        ))}
      </div>
      {CREWS.filter((c) => c.id === open).map((c) => {
        const rows = plan(c);
        const joins = toJoin(c);
        const hires = rows.some((r) => !r.covered);
        return (
          <div key={c.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {rows.map((r) => (
              <span key={r.role} style={{ fontSize: 12.5 }}>
                {card(r.role)?.title ?? r.role}{r.covered ? ` · ${tr('crews.covered', { name: holder(r.role)?.name ?? '' })}` : ''}
              </span>
            ))}
            <PixelButton variant="primary" size="md" style={{ alignSelf: 'flex-start', marginTop: 4 }} disabled={busy || (!hires && !joins.length)} onClick={() => { void hire(c); }}>
              {!hires && joins.length && project ? tr('crews.join', { project: project.name }) : tr('crews.hire')}
            </PixelButton>
          </div>
        );
      })}
      {note && <span role="status" style={{ fontSize: 12 }}>{note}</span>}
    </div>
  );
}
