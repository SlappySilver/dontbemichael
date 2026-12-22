/**
 * What the owner told Michael when he set the office up (MichaelSetup.tsx):
 * kept in the settings in the owner's own words, and read by every agent, so
 * the team knows who it works for from its first message.
 */
export interface OwnerAnswers {
  name?: string;
  /** What kind of user they are. */
  kind?: string;
  /** What they want to use the app for. */
  uses?: string[];
}

/** One line, trimmed and capped: these go into every agent's instructions. */
const line = (v: unknown): string | undefined =>
  (typeof v === 'string' && v.replace(/\s+/g, ' ').trim().slice(0, 300)) || undefined;

export function cleanOwnerAnswers(raw: unknown): OwnerAnswers {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = line(o.name);
  const kind = line(o.kind);
  const uses = (Array.isArray(o.uses) ? o.uses : []).map(line).filter((u): u is string => !!u).slice(0, 12);
  return { ...(name ? { name } : {}), ...(kind ? { kind } : {}), ...(uses.length ? { uses } : {}) };
}

/** The answers as agents read them, or null when there are none. */
export function ownerAnswersContext(raw: unknown): string | null {
  const a = cleanOwnerAnswers(raw);
  const lines = [
    a.name && `Name: ${a.name}`,
    a.kind && `Describes themself as: ${a.kind}`,
    a.uses && `Wants to use the office for: ${a.uses.join('; ')}`
  ].filter((l): l is string => !!l);
  return lines.length
    ? ['THE OWNER. What the owner said when setting up the office. Anything the owner has told you since comes first.', ...lines].join('\n')
    : null;
}
