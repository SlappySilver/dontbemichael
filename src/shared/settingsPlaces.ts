/**
 * Places in the app an agent can send the owner to with one click
 * (docs/designs/settings-links-in-replies.md): a Settings section, a group in
 * it, the Add a mailbox form, a member's Access tab or one of its sections, a member's job in
 * Edit agent, or Add agent with a cast card picked (owner, CEO review D6).
 *
 * Agents write them as links, `[Settings, Connections, Google](dbm:settings/connections/google)`,
 * and the app also spots the plain words "Settings, Connections, Google".
 * One table serves the link parser, the word spotter, Settings and main, so a
 * place that is not here (or is hidden in this build) is never a button.
 */

/** Settings sections an agent may name. */
export const PLACE_SECTIONS = {
  'general': 'General',
  'company-profile': 'Company profile',
  'prerequisites': 'Prerequisites',
  'agents': 'Agents',
  'connections': 'Connections',
  'research-privacy': 'Research & privacy',
  'memory-knowledge': 'Memory & Knowledge'
} as const;

export type PlaceSectionKey = keyof typeof PLACE_SECTIONS;
export type PlaceSection = (typeof PLACE_SECTIONS)[PlaceSectionKey];

/** Groups with an anchor inside a section. */
export const PLACE_GROUPS = {
  connections: { 'google': 'Google', 'github': 'GitHub' }
} as const satisfies Partial<Record<PlaceSectionKey, Record<string, string>>>;

export type PlaceGroup = 'google' | 'github';

export type Place =
  | { kind: 'settings'; section: PlaceSection; group?: PlaceGroup }
  | { kind: 'member'; agentId: string; card: MemberCard };

/** The sections of a member's Access tab a link can open (CapabilitiesTab). */
export const ACCESS_SECTIONS = ['schedules'] as const;
export type AccessSection = (typeof ACCESS_SECTIONS)[number];
/** What a member link opens: its Access tab ('access'), one section of it, or
 *  its job in Edit agent. */
export type MemberCard = 'access' | AccessSection | 'job';

export const PLACE_SCHEME = 'dbm:';

const groupsOf = (key: PlaceSectionKey): Record<string, string> =>
  (PLACE_GROUPS as Record<string, Record<string, string>>)[key] ?? {};

const sectionKeyOf = (section: PlaceSection): PlaceSectionKey =>
  (Object.keys(PLACE_SECTIONS) as PlaceSectionKey[]).find((k) => PLACE_SECTIONS[k] === section) as PlaceSectionKey;

/** An agent id as the app makes them: letters, digits, dash, underscore. */
const AGENT_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** `dbm:settings/connections/google`,
 *  `dbm:member/<id>/access`, `dbm:member/<id>/access/schedules`. Null for
 *  anything else, so it shows as words. */
export function parsePlace(href: string | null | undefined): Place | null {
  if (!href || !href.toLowerCase().startsWith(PLACE_SCHEME)) return null;
  const parts = href.slice(PLACE_SCHEME.length).replace(/^\/+/, '').split('/');
  if (parts[0] === 'settings') {
    const key = parts[1] as PlaceSectionKey;
    if (!key || !Object.prototype.hasOwnProperty.call(PLACE_SECTIONS, key)) return null;
    const section = PLACE_SECTIONS[key];
    if (parts.length === 2) return { kind: 'settings', section };
    const group = parts[2];
    if (!Object.prototype.hasOwnProperty.call(groupsOf(key), group)) return null;
    if (parts.length === 3) return { kind: 'settings', section, group: group as PlaceGroup };
    return null;
  }
  // A member's Access tab, or one section of it (owner, 2026-12-01: "her
  // Access tab" for a connector had no link but Email's, and opened Settings).
  if (parts[0] === 'member' && parts.length === 3 && AGENT_ID.test(parts[1]) && parts[2] === 'access') {
    return { kind: 'member', agentId: parts[1], card: 'access' };
  }
  if (parts[0] === 'member' && parts.length === 4 && AGENT_ID.test(parts[1]) && parts[2] === 'access' && (ACCESS_SECTIONS as readonly string[]).includes(parts[3])) {
    return { kind: 'member', agentId: parts[1], card: parts[3] as AccessSection };
  }
  if (parts[0] === 'member' && parts.length === 3 && AGENT_ID.test(parts[1]) && parts[2] === 'job') {
    return { kind: 'member', agentId: parts[1], card: 'job' };
  }
  return null;
}

export function placeHref(place: Place): string {
  if (place.kind === 'member') {
    if (place.card === 'job') return `${PLACE_SCHEME}member/${place.agentId}/job`;
    return place.card === 'access' ? `${PLACE_SCHEME}member/${place.agentId}/access` : `${PLACE_SCHEME}member/${place.agentId}/access/${place.card}`;
  }
  const parts = ['settings', sectionKeyOf(place.section)];
  if (place.group) parts.push(place.group);
  return PLACE_SCHEME + parts.join('/');
}

/** The section and group names, longest first, for the word spotter. */
export function placeNames(): { section: PlaceSection; key: PlaceSectionKey; groups: [PlaceGroup, string][] }[] {
  return (Object.keys(PLACE_SECTIONS) as PlaceSectionKey[])
    .map((key) => ({ key, section: PLACE_SECTIONS[key], groups: Object.entries(groupsOf(key)) as [PlaceGroup, string][] }))
    .sort((a, b) => b.section.length - a.section.length);
}

/** The rule Michael follows when he sends the owner somewhere in the app: a
 *  link that opens it, never directions to remember. */
export function placeLinkRule(): string {
  const sections = (Object.keys(PLACE_SECTIONS) as PlaceSectionKey[]).map((k) => {
    const groups = Object.entries(groupsOf(k));
    return `${PLACE_SECTIONS[k]} (${k}${groups.length ? `; groups ${groups.map(([g, name]) => `${name} (${g})`).join(', ')}` : ''})`;
  });
  return 'When you tell the owner to change something in Settings, write the place as a link that opens it, never steps to remember: '
    + '[Settings, Connections, Google](dbm:settings/connections/google), or a section alone, [Settings, Agents](dbm:settings/agents). '
    + `The places: ${sections.join('; ')}. A member's Schedule tab is dbm:member/<their id>/access/schedules. A member's job in Edit agent is dbm:member/<their id>/job. The link's words may be in the owner's language.`;
}
