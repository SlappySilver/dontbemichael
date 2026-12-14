/**
 * What the phone page receives from the desktop app and what it may send back
 * (Phone view). The desktop app builds every snapshot from this shape only: no
 * keys, tokens, mail contents, private folders, full file paths, raw logs or
 * terminal output ever go in it. Plain data, so the page and the server share it.
 */

import type { FloorSpots } from './floorSpots';

/** Where the phone page and its API live, on the desktop app's phone server. */
export const PHONE_API = {
  pair: '/api/pair',
  state: '/api/state',
  events: '/api/events',
  /** Alerts only (no snapshots): what the Android app listens to while it is closed. `?after=<id>` replays what was missed. */
  alerts: '/api/alerts',
  say: '/api/say',
  answer: '/api/answer',
  leave: '/api/leave',
  /** Move one cubicle on the office floor (POST {spot,x,y}). */
  floor: '/api/floor'
} as const;

/** What a member is doing right now, in the app's own words for it. */
export type PhoneLive = 'working' | 'idle' | 'waiting' | 'blocked' | 'paused' | 'offline';

export interface PhoneMember {
  id: string;
  name: string;
  /** The job in a few words. */
  role: string;
  /** The office character that draws this member (how they look). */
  look: string;
  live: PhoneLive;
  /** One safe line about what they are doing now; may be empty. */
  doing: string;
  /** The title of the card they are on now, if any. */
  taskTitle?: string;
  taskId?: string;
  /** Michael, the boss. */
  boss?: boolean;
}

/** 'checking': finished work that a second member is still checking (kept as Doing on the desktop). */
export type PhoneTaskStatus = 'todo' | 'doing' | 'checking' | 'waiting' | 'blocked' | 'done';

export interface PhoneTask {
  id: string;
  title: string;
  status: PhoneTaskStatus;
  /** Member id. */
  assignee?: string;
  waitingOn?: string;
  /** How the card ended, in Michael's words, once done. */
  result?: string;
}

export interface PhoneOption { label: string; note?: string; recommended?: boolean }

/** One question inside a question that has several. */
export interface PhonePart { q: string; options?: PhoneOption[] }

/** A question waiting for the owner. */
export interface PhoneQuestion {
  /** `${taskId}#${index}#${digest}`: the card, the place of the question on it, and a digest of its words. Send it back as is. */
  id: string;
  taskId: string;
  taskTitle: string;
  /** Where the question sits in the card's list (the same check the desktop uses). */
  index: number;
  q: string;
  askedAt?: string;
  /** Who raised it (member name). */
  from?: string;
  options?: PhoneOption[];
  parts?: PhonePart[];
}

/** A line of the owner's talk with Michael. */
export interface PhoneMessage {
  id: string;
  /** 'you' wrote it, 'michael' answered. */
  from: 'you' | 'michael';
  text: string;
  at: string;
}

export interface PhoneSnapshot {
  /** Changes whenever anything below changes. */
  rev: string;
  officeName: string;
  /** False while Michael is asleep: a message wakes him. */
  michaelRunning: boolean;
  /** False while the office window is not open on the PC: it cannot take a message then. */
  windowOpen: boolean;
  members: PhoneMember[];
  tasks: PhoneTask[];
  questions: PhoneQuestion[];
  messages: PhoneMessage[];
  /** Where the owner put the cubicles (the same arrangement the PC draws). */
  floorSpots: FloorSpots;
}

/** Move one cubicle. The PC refuses a spot that is not on the floor or lands on another cubicle. */
export interface PhoneFloorRequest { spot: string; x: number; y: number }
export interface PhoneFloorResponse { ok: boolean; error?: string }

/** Say something to Michael. `id` is made by the phone: a resend with the same id is not a second message. */
export interface PhoneSayRequest { id: string; text: string }
export interface PhoneSayResponse { ok: boolean; duplicate?: boolean; error?: string }

/** Answer a waiting question. `pick` is an option number; `parts` one entry per part. */
export interface PhoneAnswerRequest {
  questionId: string;
  pick?: number;
  parts?: Array<{ chip?: number; text?: string }>;
  note?: string;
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

/** What an alert is about. The owner switches each kind on or off on the phone. */
export const ALERT_KINDS = ['question', 'done', 'stuck', 'reply'] as const;
export type PhoneAlertKind = (typeof ALERT_KINDS)[number];

/** One alert. Same privacy rules as the snapshot. Sent as `event: alert`, one JSON object per event. */
export interface PhoneAlert {
  /** Grows with time, as text: a later alert has a greater number. */
  id: string;
  kind: PhoneAlertKind;
  title: string;
  body: string;
  at: string;
  /** Where a tap goes on the phone. */
  place: 'questions' | 'tasks' | 'office' | 'michael';
}
