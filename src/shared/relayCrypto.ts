// Locking for the away connection (phone <-> PC through the relay). node:crypto only.
// Used by the PC; the Android RelayCrypto.java does the same bytes (test/fixtures/relay-vectors.json).
//
// A locked message on the wire is  ciphertext || tag  (tag = 16 bytes), nothing else:
//   - cipher AES-256-GCM, no additional data;
//   - nonce (12 bytes, NOT sent) = 4 zero bytes || the message counter as 8 bytes big-endian, counter from 0;
//   - the receiver counts too, so a repeat, a gap or a reorder fails the check.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

export const HELLO_BYTES = 16;
export const TAG_BYTES = 16;
export const MAX_FRAME = 128 * 1024; // the relay closes a socket above this
export const MAX_PLAIN = MAX_FRAME - TAG_BYTES;

/** First 32 hex characters of HMAC-SHA256(k, "dbm-room"). */
export function roomOf(k: Buffer): string {
  return createHmac('sha256', k).update('dbm-room').digest('hex').slice(0, 32);
}

/** base64url HMAC-SHA256(secret, "ticket|" + room). The relay recomputes this to check a connection. */
export function ticketOf(secret: string | Buffer, room: string): string {
  return createHmac('sha256', secret).update('ticket|' + room).digest('base64url');
}

/** The PC's answer to "are you my PC?" on a home address: base64url HMAC-SHA256(k, "dbm-home|" + n). */
export function homeProof(k: Buffer, n: string): string {
  return createHmac('sha256', k).update('dbm-home|' + n).digest('base64url');
}

/** The key kept after pairing: HMAC-SHA256(k, "dbm-paired|" + token). Whoever photographed the code knows k, never the token. */
export function pairedKey(k: Buffer, token: string): Buffer {
  return createHmac('sha256', k).update('dbm-paired|' + token).digest();
}

export function newHello(): Buffer {
  return randomBytes(HELLO_BYTES);
}

export interface RelayKeys {
  /** phone -> PC */
  p2c: Buffer;
  /** PC -> phone */
  c2p: Buffer;
}

/** HKDF-SHA256(k, salt = phoneHello || pcHello, info "dbm p2c" / "dbm c2p"), 32 bytes each. */
export function deriveKeys(k: Buffer, phoneHello: Buffer, pcHello: Buffer): RelayKeys {
  if (phoneHello.length !== HELLO_BYTES || pcHello.length !== HELLO_BYTES) throw new Error('hello must be 16 bytes');
  const salt = Buffer.concat([phoneHello, pcHello]);
  const key = (info: string): Buffer => Buffer.from(hkdfSync('sha256', k, salt, info, 32));
  return { p2c: key('dbm p2c'), c2p: key('dbm c2p') };
}

function nonce(counter: number): Buffer {
  const n = Buffer.alloc(12);
  n.writeBigUInt64BE(BigInt(counter), 4);
  return n;
}

/** One side's view: its own sending key and the other side's key. Dead after the first failure. */
export class RelayChannel {
  private sent = 0;
  private seen = 0;
  private dead = false;
  constructor(private readonly sendKey: Buffer, private readonly recvKey: Buffer) {}

  get failed(): boolean { return this.dead; }

  lock(plain: Buffer): Buffer {
    if (this.dead) throw new Error('channel closed');
    if (plain.length > MAX_PLAIN) throw new Error('message too big');
    if (this.sent >= Number.MAX_SAFE_INTEGER) throw new Error('counter used up');
    const c = createCipheriv('aes-256-gcm', this.sendKey, nonce(this.sent++));
    const body = Buffer.concat([c.update(plain), c.final()]);
    return Buffer.concat([body, c.getAuthTag()]);
  }

  /** Throws on a wrong, repeated, skipped or reordered message; the caller then closes the socket. */
  unlock(frame: Buffer): Buffer {
    if (this.dead) throw new Error('channel closed');
    try {
      if (frame.length < TAG_BYTES || frame.length > MAX_FRAME) throw new Error('bad size');
      const d = createDecipheriv('aes-256-gcm', this.recvKey, nonce(this.seen));
      d.setAuthTag(frame.subarray(frame.length - TAG_BYTES));
      const plain = Buffer.concat([d.update(frame.subarray(0, frame.length - TAG_BYTES)), d.final()]);
      this.seen++;
      return plain;
    } catch {
      this.dead = true;
      throw new Error('locked message failed the check');
    }
  }
}

/** The PC's channel sends c2p and reads p2c; the phone's is the mirror. */
export function channelFor(role: 'pc' | 'phone', keys: RelayKeys): RelayChannel {
  return role === 'pc' ? new RelayChannel(keys.c2p, keys.p2c) : new RelayChannel(keys.p2c, keys.c2p);
}

/** Constant-time string compare (the relay uses its own copy of this idea). */
export function sameTicket(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
