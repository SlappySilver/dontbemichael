/**
 * Team members never message each other (owner, round dbm4: Michael hands a job
 * to a manager, the manager uses helpers; members do not talk sideways). The
 * router enforces it, so an agent that ignores its instructions still cannot
 * reach a teammate: any message from one team member to another (or to
 * everyone) is refused and the sender is told to ask Michael. Messages from or
 * to Michael, the owner, the scheduler or the app are untouched.
 *
 * No electron or node imports: hive.ts calls it, tests load it directly.
 */

interface RosterEntry { name?: string; isGod?: boolean; isAssistant?: boolean }

/** True when `from` is a team member writing to another team member or to everyone. */
export function isPeerMessage(
  msg: { from: string; to: string },
  agents: Record<string, RosterEntry | undefined>,
  godId: string,
  resolvedTo: string
): boolean {
  const sender = agents[msg.from];
  if (!sender || sender.isGod || msg.from === godId) return false;
  if (msg.to === 'broadcast') return true;
  if (resolvedTo === godId || resolvedTo === msg.from) return false;
  const target = agents[resolvedTo];
  return !!target && !target.isGod;
}

/** The one line the refused sender hears. */
export function peerRefusal(godName: string): string {
  return `Not sent: team members do not message each other. Ask ${godName} to pass it on or to hand the work to the right person.`;
}

/** The hop count the app gives a message an agent sent (HIVE.md section 4);
 *  a number the agent wrote is never used. A reply is one more than the
 *  message it answers, so a chain of replies between agents reaches the loop
 *  guard. A message that answers nothing starts a new chain at 0, and one
 *  answering a message the app no longer remembers (sent before this run)
 *  counts that message as 0. Michael's answers to the owner stay at 0: the
 *  owner is not an agent, so that chain cannot loop, and the guard must never
 *  drop an answer the owner is waiting for. */
export function replyHops(inReplyTo: unknown, parentHops: number | undefined, toOwner: boolean): number {
  if (toOwner || typeof inReplyTo !== 'string' || !inReplyTo) return 0;
  return (parentHops ?? 0) + 1;
}

/** The note Michael gets when the loop guard drops a runaway message, so a
 *  ping pong is never silent. */
export function hopDropNotice(
  msg: { from: string; to: string; subject: string; hops: number },
  agents: Record<string, RosterEntry | undefined>
): { subject: string; body: string } {
  const name = (id: string) => agents[id]?.name?.trim() || id;
  return {
    subject: `Dropped a message going in circles: ${msg.subject}`.slice(0, 200),
    body: `A message from ${name(msg.from)} to ${name(msg.to)} passed between agents ${msg.hops} times, so the app stopped it. Subject: "${msg.subject}". Decide who owns this and tell them once.`
  };
}
