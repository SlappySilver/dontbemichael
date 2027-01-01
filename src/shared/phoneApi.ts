/**
 * What the phone page receives from the desktop app and what it may send back
 * (Phone view). The phone does one thing: answer what the team asks (owner,
 * 2026-12-31). So only the open questions ever leave the PC: no keys, tokens,
 * mail contents, private folders, full file paths, raw logs or terminal output.
 * Plain data, so the page and the server share it.
 */

/** Where the phone page and its API live, on the desktop app's phone server. */
export const PHONE_API = {
  pair: '/api/pair',
  state: '/api/state',
  events: '/api/events',
  /** Alerts only (no snapshots): what the Android app listens to while it is closed. `?after=<id>` replays what was missed. */
  alerts: '/api/alerts',
  answer: '/api/answer',
  leave: '/api/leave'
} as const;

/** One answer the owner can tap. */
export interface PhoneOption { label: string; note?: string; recommended?: boolean }

/** One question inside a question that has several. */
export interface PhonePart { q: string; options?: PhoneOption[] }

/** Something waiting for the owner. */
export interface PhoneQuestion {
  /** A card's question is `${taskId}#${index}#${digest}`, a yes or no is `ask:${id}`. Send it back as is. */
  id: string;
  q: string;
  /** Who asks (member name). */
  from?: string;
  /** Michael asks. */
  boss?: true;
  /** What it is about (the card's title), or why they ask. */
  about?: string;
  /** Approve or Decline, nothing else (a hire, a schedule): answered with `yes`. */
  yesNo?: true;
  options?: PhoneOption[];
  parts?: PhonePart[];
}

export interface PhoneSnapshot {
  /** Changes whenever anything below changes. */
  rev: string;
  officeName: string;
  questions: PhoneQuestion[];
}

/** Answer a waiting question. `pick` is an option number; `parts` one entry per part; `yes` for a yes or no. */
export interface PhoneAnswerRequest {
  questionId: string;
  pick?: number;
  parts?: Array<{ chip?: number; text?: string }>;
  note?: string;
  yes?: boolean;
}
export interface PhoneAnswerResponse {
  ok: boolean;
  /** The question was already answered or withdrawn (or changed): nothing was sent. */
  already?: boolean;
  error?: string;
}

/** Trading the one-time code for a phone's own token. */
export interface PhonePairRequest { code: string; name: string }
export interface PhonePairResponse { ok: boolean; token?: string; error?: string }

/** A paired phone as the desktop settings list it. */
export interface PairedPhone {
  id: string; name: string; pairedAt: string; lastSeen: string | null;
  /** Paired with the away key, so it also works away from home. Never the key itself. */
  away?: boolean;
}

/** One alert: someone asks. Same privacy rules as the snapshot. Sent as `event: alert`, one JSON object per event. */
export interface PhoneAlert {
  /** Grows with time, as text: a later alert has a greater number. */
  id: string;
  /** The Android app shows only the kinds and places it knows. */
  kind: 'question';
  title: string;
  body: string;
  at: string;
  place: 'questions';
}
