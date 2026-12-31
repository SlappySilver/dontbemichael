/**
 * Projects: what an office works on when it has no business, or besides one
 * (owner, 2026-12: coding, websites and the like, not just office work).
 * A project is a name, a folder and a one line goal. Pure helpers only, so the
 * setup screen, the settings screen, the config and Michael's instructions all
 * agree. Removing a project only drops it from this list: its folder is never
 * touched here.
 */

/** `members`: ids of members put on the project whose own folder is elsewhere.
 *  A member whose folder is in the project's folder is on it anyway. */
export interface Project { id: string; name: string; folder: string; goal: string; members?: string[] }

/** What the office is for. Unset (an office from before this) means a business. */
export type OfficePurpose = 'projects' | 'business' | 'both';

export type ProjectField = 'name' | 'folder' | 'goal';

const oneLine = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Keeps only whole projects, trimmed, with unique ids. Never throws on junk. */
export function cleanProjects(raw: unknown): Project[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Project[] = [];
  for (const r of raw) {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    const p: Project = { id: oneLine(o.id, 60), name: oneLine(o.name, 80), folder: typeof o.folder === 'string' ? o.folder.trim() : '', goal: oneLine(o.goal, 300) };
    if (!p.id || !p.name || !p.folder || !p.goal || seen.has(p.id)) continue;
    seen.add(p.id);
    const members = Array.isArray(o.members) ? [...new Set(o.members.filter((m): m is string => typeof m === 'string' && !!m))] : [];
    if (members.length) p.members = members;
    out.push(p);
  }
  return out;
}

export function missingProjectFields(d: { name?: string; folder?: string; goal?: string }): ProjectField[] {
  return (['name', 'folder', 'goal'] as const).filter((k) => !d[k]?.trim());
}

/** A short id from the name, unique among `existing`. */
export function newProjectId(name: string, existing: readonly Project[]): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'project';
  const ids = new Set(existing.map((p) => p.id));
  let id = base;
  for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
  return id;
}

export const removeProject = (projects: readonly Project[], id: string): Project[] => projects.filter((p) => p.id !== id);

/** The project a new maker works on: the one the job names, else the only one. Everyone else keeps a folder of their own. */
export function projectForHire(projects: readonly Project[] | undefined, sourceCard: string | undefined, job = ''): Project | undefined {
  if (!sourceCard?.startsWith('makers/') || !projects?.length) return undefined;
  const said = job.toLowerCase();
  return projects.find((p) => said.includes(p.name.toLowerCase())) ?? (projects.length === 1 ? projects[0] : undefined);
}

/** True unless the owner chose "projects only" in setup. */
export const officeHasBusiness = (c: { officePurpose?: OfficePurpose }): boolean => c.officePurpose !== 'projects';

/**
 * One separate block for Michael's and the members' instructions. Empty when
 * there are no projects, so an office without any reads exactly as before.
 */
export function projectsBlock(projects: readonly Project[] | undefined, godName = 'Michael'): string {
  const list = cleanProjects(projects);
  if (!list.length) return '';
  return [
    '## Projects',
    'The owner has these projects. A project is a folder of work with one goal. Work on a project happens in its folder, and anything you make for it is saved there.',
    ...list.map((p) => `- ${p.name} (folder ${p.folder}). Goal: ${p.goal}`),
    godName + ': when the owner gives a job for a project, name the project in the hand-off, give it to members who work in its folder (only they can save there; someone hired to build things for the project gets its folder; the owner can change where a member works in Edit agent), and put "project": "<project name>" on its card. Members: when a job names a project, work in that project\'s folder and keep to its goal. Never delete a project folder or anything in it unless the owner asks.'
  ].join('\n');
}

/** Instructions written for a business, reworded for an office that has none.
 *  `keep`: names, folders and the owner's own words, left exactly as they are. */
export function noBusinessWording(text: string, keep: ReadonlyArray<string | undefined> = []): string {
  const kept = keep.filter((k): k is string => !!k && /th(e|is) business/i.test(k)).sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return text.replace(new RegExp([...kept, '\\b([Tt]he|[Tt]his) business\\b'].join('|'), 'g'),
    (m, word?: string) => (word ? `${word} office` : m));
}
