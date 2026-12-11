import { useStore } from '@/store/store';
import { COMMAND_GROUPS } from '@shared/claudeCommands';
import { CODEX_COMMAND_GROUPS } from '@shared/codexCommands';
import { ownerComposeTarget, withAttachments } from '@shared/ownerRequests';
import { CONTEXT_COMMAND_VERBS } from '@shared/providerAutomation';

/** Slash commands of every engine Michael can run on (R7): only these go
 *  straight to his terminal; anything else is a question for the dock.
 *  The command references cover claude and codex; CONTEXT_COMMAND_VERBS
 *  adds the verbs the app itself types on the other engines, so a command the
 *  harness would send for the owner is never refused as a question. */
const COMMANDS: ReadonlySet<string> = new Set([
  ...[...COMMAND_GROUPS, ...CODEX_COMMAND_GROUPS]
    .flatMap((g) => g.items)
    .filter((c) => c.kind === 'slash')
    .map((c) => c.cmd.split(/\s+/)[0].toLowerCase()),
  ...CONTEXT_COMMAND_VERBS
]);

/**
 * What both composers do with a message to Michael (docs/designs/michael-replies.md,
 * R3, R6, R7): a known command is typed into his terminal as before; anything
 * else is filed as the owner's question and handed to him as its own work
 * order, and the dock opens on it. Resolves false when filing failed, so the
 * composer keeps the draft; `notCopied` hears which attached files could not
 * be copied, so the composer can name them instead of a bare "Not sent".
 */
export async function sendToMichael(godId: string, text: string, attachments: Array<{ path: string; name: string }>, reply?: { inReplyTo: string; conversation: string }, notCopied?: (names: string[]) => void): Promise<boolean> {
  // Attached files are copied into Michael's folder first and the message
  // names the copies (owner, 2026-12-07): he hands on only files from his own
  // folder, and a member can't open a Dropbox path. A file that can't be
  // copied keeps the draft; with no folder yet the owner's paths go as before.
  let given = attachments;
  if (attachments.length) {
    const copied = await window.cth.copyOwnerFiles(godId, attachments).catch(() => ({ ok: false as const }));
    if (copied.ok && copied.failed.length) { notCopied?.(copied.failed); return false; }
    if (copied.ok) given = copied.files;
  }
  const body = withAttachments(text, given);
  const { enqueueMessage, setDock } = useStore.getState();
  if (!reply && ownerComposeTarget(text, COMMANDS) === 'terminal' && !attachments.length) {
    enqueueMessage(godId, body);
    useStore.getState().wakeMichael(); // he starts when messaged; the queue delivers once he is up
    return true;
  }
  const res = await window.cth.ownerAsk({ text: body, ...(reply ?? {}) }).catch(() => null);
  if (!res?.ok || !res.id) return false;
  enqueueMessage(godId, body, { instruction: res.workOrder, ownerRequestId: res.id });
  setDock(true, res.id);
  useStore.getState().wakeMichael();
  return true;
}
