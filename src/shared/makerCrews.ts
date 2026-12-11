/**
 * The makers pack's crews and skills (resources/packs/makers.json). A crew is
 * just a named list of role ids from that pack; a skill is installed only for
 * members whose job is one of the roles that need it. A member carries its
 * pack card as `roleKey` ("makers/webbuilder"), so renaming it keeps its skills;
 * members hired before have only a job title, which is matched as a fallback.
 */

export const MAKERS_PACK = 'makers';

export interface Crew { id: string; name: string; roles: string[] }

export const CREWS: readonly Crew[] = [
  { id: 'app', name: 'Build an app', roles: ['engineer', 'designer', 'tester'] },
  { id: 'website', name: 'Make a website', roles: ['webbuilder', 'designer', 'tester'] },
  { id: 'design', name: 'Design something', roles: ['designer', 'webbuilder'] },
  { id: 'automate', name: 'Automate something', roles: ['automator', 'tester'] },
  { id: 'game', name: 'Make a game or mod', roles: ['gamebuilder', 'designer', 'tester'] }
];

/** Skill folder -> the role ids that get it. */
export const MAKER_SKILLS: Readonly<Record<string, readonly string[]>> = {
  'build-and-test': ['engineer', 'webbuilder', 'gamebuilder', 'tester'],
  'check-a-website': ['webbuilder', 'tester'],
  'design-handoff': ['designer', 'webbuilder'],
  'safe-scripts': ['automator', 'engineer']
};

const TITLES: Readonly<Record<string, string>> = {
  'software engineer': 'engineer', 'web builder': 'webbuilder', designer: 'designer',
  automator: 'automator', 'game & mod builder': 'gamebuilder', tester: 'tester', 'quality control': 'tester'
};

/** The role id of a member: its pack card when it has one, else its job title. */
export function makerRoleId(roleKey: string | undefined, title: string | undefined): string | undefined {
  if (roleKey?.startsWith(`${MAKERS_PACK}/`)) return roleKey.slice(MAKERS_PACK.length + 1);
  if (roleKey) return undefined; // hired from another pack: not a maker
  // A hand-made title may say more ("Software Engineer and build team lead").
  const t = (title ?? '').trim().toLowerCase();
  return Object.entries(TITLES).find(([k]) => t === k || t.startsWith(`${k} `))?.[1];
}

/** Whether a member gets this bundled skill. Skills not listed go to everyone. */
export function skillAllowed(skill: string, roleKey: string | undefined, title: string | undefined): boolean {
  const roles = MAKER_SKILLS[skill];
  if (!roles) return true;
  const id = makerRoleId(roleKey, title);
  return !!id && roles.includes(id);
}

export interface CrewMember { role: string; covered: boolean }

/** Who a crew needs. A role the office already fills (a member with that
 *  role's card, or its job title) is covered and is not hired twice. */
export function crewPlan(crew: Crew, team: ReadonlyArray<{ sourceCard?: string; title?: string }>): CrewMember[] {
  const have = new Set(team.map((t) => makerRoleId(t.sourceCard, t.title)).filter(Boolean));
  return crew.roles.map((role) => ({ role, covered: have.has(role) }));
}
