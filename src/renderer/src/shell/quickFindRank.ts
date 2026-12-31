export interface Findable { key: string; label: string; more?: string; /** Lower comes first among equal matches. */ rank: number }

const words = (s: string): string => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

/** Every typed word must be in the name or its description. The start of a name beats the start of a word, which beats the rest. */
export function rankFound<T extends Findable>(all: readonly T[], query: string): T[] {
  const asked = words(query).split(/\s+/).filter(Boolean);
  if (!asked.length) return [...all].sort((a, b) => a.rank - b.rank);
  const scored: { hit: T; score: number }[] = [];
  for (const hit of all) {
    const label = words(hit.label);
    const text = `${label} ${words(hit.more ?? '')}`;
    if (!asked.every((w) => text.includes(w))) continue;
    const first = asked[0];
    const score = label.startsWith(first) ? 0 : ` ${label}`.includes(` ${first}`) ? 1 : label.includes(first) ? 2 : 3;
    scored.push({ hit, score });
  }
  return scored.sort((a, b) => a.score - b.score || a.hit.rank - b.hit.rank).map((s) => s.hit);
}
