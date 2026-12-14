/// <reference path="./ws.d.ts" />
import { request as httpRequest, type ClientRequest, type IncomingMessage } from 'node:http';
import { WebSocket } from 'ws';
import { HELLO_BYTES, MAX_FRAME, channelFor, deriveKeys, newHello, roomOf, ticketOf, type RelayChannel } from '../../shared/relayCrypto';
import { MAX_BODY, type PhoneServer, type RelayConfig } from './phoneServer';

/**
 * The away connection, PC side: one outgoing socket per phone that took the away key at pairing,
 * only while Phone view is on. Nothing listens for the internet; the relay only passes locked
 * messages. Each request is turned into a plain HTTP request to the phone server's own
 * loopback door, so every check there (token, size, rate) still applies, one rate bucket per phone.
 */

/** What may come through: pairing and the app download never do. */
const ALLOWED: Array<[method: string, path: RegExp]> = [
  ['GET', /^\/$/], ['GET', /^\/api\/state$/], ['GET', /^\/api\/events$/], ['GET', /^\/api\/alerts(\?after=[\w-]{1,64})?$/],
  ['POST', /^\/api\/say$/], ['POST', /^\/api\/answer$/], ['POST', /^\/api\/leave$/], ['POST', /^\/api\/floor$/]
];
const PIECE = 48 * 1024;
/** Stop reading a local stream while this much waits to go out to the phone. */
export const SLOW_BYTES = 1024 * 1024;
const MAX_STREAMS = 8;
const PING_MS = 60_000;
const PONG_WAIT_MS = 20_000;
const STABLE_MS = 20_000;
const REQUEST_MS = 30_000;
const ID = /^[\w-]{1,64}$/;

export const retryDelay = (attempt: number, random = Math.random): number => Math.round(Math.min(300_000, 1000 * 2 ** Math.min(attempt, 9)) * (0.5 + random() * 0.5));

interface Stream { req: ClientRequest; res?: IncomingMessage; timer?: NodeJS.Timeout }

class Link {
  private ws: WebSocket | null = null;
  private ch: RelayChannel | null = null;
  private pcHello: Buffer | null = null;
  private streams = new Map<string, Stream>();
  private timer: NodeJS.Timeout | null = null;
  private ping: NodeJS.Timeout | null = null;
  private pong: NodeJS.Timeout | null = null;
  private stable: NodeJS.Timeout | null = null;
  private attempt = 0;
  private closed = false;
  fails = 0;
  constructor(readonly id: string, readonly k: Buffer, private owner: PhoneRelay) { this.connect(); }

  get open(): boolean { return this.ws?.readyState === WebSocket.OPEN; }

  private connect(): void {
    this.timer = null;
    const cfg = this.owner.config();
    if (this.closed || !cfg) return;
    const room = roomOf(this.k);
    const ws = new WebSocket(`${cfg.url}/v1/${room}?role=pc`, { headers: { Authorization: `Bearer ${ticketOf(cfg.secret, room)}` }, maxPayload: MAX_FRAME, handshakeTimeout: 15_000 });
    this.ws = ws;
    ws.on('open', () => {
      this.fails = 0;
      this.stable = setTimeout(() => { this.attempt = 0; }, STABLE_MS);
      this.ping = setInterval(() => this.heartbeat(), PING_MS);
    });
    ws.on('message', (data: Buffer, isBinary: boolean) => {
      try { isBinary ? this.binary(Buffer.from(data as Buffer)) : this.text(data.toString()); } catch { ws.terminate(); }
    });
    ws.on('error', () => { /* 'close' follows */ });
    ws.on('close', () => { if (this.ws === ws) this.lost(); });
  }

  private heartbeat(): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try { ws.send('ping'); } catch { return; }
    this.pong ??= setTimeout(() => { this.pong = null; ws.terminate(); }, PONG_WAIT_MS);
  }

  private text(s: string): void {
    if (s === 'pong') { if (this.pong) clearTimeout(this.pong); this.pong = null; return; }
    const o = JSON.parse(s) as { peer?: unknown };
    this.endSession();
    // Fresh hello for every new phone connection: the locking keys are new each time.
    if (o.peer === 'up') { this.pcHello = newHello(); this.ws?.send(this.pcHello); }
  }

  private binary(b: Buffer): void {
    if (!this.ch) {
      if (b.length !== HELLO_BYTES) throw new Error('unexpected message before hello');
      if (!this.pcHello) { this.pcHello = newHello(); this.ws?.send(this.pcHello); }
      this.ch = channelFor('pc', deriveKeys(this.k, b, this.pcHello));
      return;
    }
    this.handle(JSON.parse(this.ch.unlock(b).toString('utf8')) as Record<string, unknown>);
  }

  private send(o: Record<string, unknown>): boolean {
    if (!this.ch || !this.open) return false;
    this.ws!.send(this.ch.lock(Buffer.from(JSON.stringify(o))));
    return true;
  }

  private handle(m: Record<string, unknown>): void {
    const id = m.id;
    if (typeof id !== 'string' || !ID.test(id)) throw new Error('bad id');
    if (m.t === 'stop') { this.cut(id); return; }
    if (m.t !== 'req') throw new Error('bad message');
    if (this.streams.has(id)) throw new Error('repeated id');
    const refuse = (status: number): void => { this.send({ t: 'head', id, status, type: 'text/plain' }); this.send({ t: 'end', id }); };
    const method = typeof m.method === 'string' ? m.method : '', path = typeof m.path === 'string' ? m.path : '';
    if (!ALLOWED.some(([mm, p]) => mm === method && p.test(path))) return refuse(403);
    if (this.streams.size >= MAX_STREAMS) return refuse(429);
    const body = typeof m.body === 'string' ? m.body : m.body == null ? '' : JSON.stringify(m.body);
    if (Buffer.byteLength(body) > MAX_BODY) return refuse(413);
    const port = this.owner.server.relayPort;
    if (!port) return refuse(503);
    const auth = typeof m.auth === 'string' && m.auth.length <= 300 ? m.auth : '';
    const req = httpRequest({
      host: '127.0.0.1', port, method, path, agent: false,
      headers: { host: `127.0.0.1:${port}`, 'x-dbm-peer': this.id, ...(auth ? { authorization: /^Bearer /i.test(auth) ? auth : `Bearer ${auth}` } : {}), ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}) }
    });
    const st: Stream = { req };
    this.streams.set(id, st);
    const finish = (): void => { if (this.streams.get(id) === st) { this.streams.delete(id); if (st.timer) clearTimeout(st.timer); this.send({ t: 'end', id }); } };
    if (path !== '/api/events') st.timer = setTimeout(() => { if (!st.res) { req.destroy(); } }, REQUEST_MS);
    req.on('response', (res) => {
      st.res = res;
      const type = String(res.headers['content-type'] ?? '');
      this.send({ t: 'head', id, status: res.statusCode ?? 502, type });
      res.on('data', (c: Buffer) => {
        for (let i = 0; i < c.length; i += PIECE) this.send({ t: 'data', id, b64: c.subarray(i, i + PIECE).toString('base64') });
        if (this.ws && this.ws.bufferedAmount > SLOW_BYTES) {
          res.pause();
          const poll = setInterval(() => {
            if (!this.streams.has(id) || !this.open) { clearInterval(poll); return; }
            if (this.ws!.bufferedAmount < SLOW_BYTES / 2) { clearInterval(poll); res.resume(); }
          }, 100);
        }
      });
      res.on('end', finish);
      res.on('close', finish);
      res.on('error', finish);
    });
    req.on('error', () => { if (!st.res && this.streams.get(id) === st) { this.send({ t: 'head', id, status: 502, type: 'text/plain' }); } finish(); });
    req.end(body || undefined);
  }

  private cut(id: string): void {
    const st = this.streams.get(id);
    if (!st) return;
    this.streams.delete(id);
    if (st.timer) clearTimeout(st.timer);
    st.res?.destroy(); st.req.destroy();
  }

  /** The phone is gone (or about to be new): every stream it had is cut and the locking keys are dropped. */
  private endSession(): void {
    for (const id of [...this.streams.keys()]) this.cut(id);
    this.ch = null; this.pcHello = null;
  }

  private lost(): void {
    this.endSession();
    for (const t of [this.ping, this.pong, this.stable]) if (t) clearTimeout(t);
    this.ping = this.pong = this.stable = null;
    this.ws = null;
    if (this.closed) return;
    this.fails++;
    this.timer = setTimeout(() => this.connect(), retryDelay(this.attempt++));
  }

  /** At once: after sleep or a network change the old socket may look open and be dead. */
  kick(): void {
    if (this.closed) return;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.attempt = 0;
    if (this.ws) { const ws = this.ws; this.ws = null; ws.terminate(); this.lost(); if (this.timer) clearTimeout(this.timer); this.timer = null; }
    this.connect();
  }

  /** No more reconnects; the socket closes after `later` ms (a last answer, such as the one to "leave", still gets out). */
  close(later = 0): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    const ws = this.ws;
    const done = (): void => { this.lost(); try { ws?.close(1000); setTimeout(() => ws?.terminate(), 1000).unref(); } catch { /* gone */ } };
    if (later) setTimeout(done, later).unref(); else done();
  }
}

export class PhoneRelay {
  private links = new Map<string, Link>();
  private on = false;
  constructor(readonly server: PhoneServer, readonly config: () => RelayConfig | null) {}

  /** Opens the loopback door and one socket per away phone. Safe to call again. */
  async start(): Promise<void> {
    this.on = true;
    if (this.config()) await this.server.listenRelay();
    if (!this.on) { this.server.stopRelay(); return; } // switched off meanwhile
    this.sync();
  }
  /** Follows pairing: new away phones connect, removed ones are closed. */
  sync(): void {
    const want = this.on && this.config() && this.server.relayPort ? this.server.relayKeys() : [];
    for (const [id, l] of [...this.links]) {
      const w = want.find((x) => x.id === id);
      if (!w || !w.k.equals(l.k)) { l.close(2500); this.links.delete(id); } // long enough for the phone's next try to be told it is out (401)
    }
    for (const w of want) if (!this.links.has(w.id)) this.links.set(w.id, new Link(w.id, w.k, this));
  }
  kick(): void { for (const l of this.links.values()) l.kick(); }
  stop(): void {
    this.on = false;
    for (const l of this.links.values()) l.close();
    this.links.clear();
  }
  /** For Settings: is there anyone to reach, and is the relay unreachable right now? */
  state(): { down: boolean } { return { down: [...this.links.values()].some((l) => !l.open && l.fails > 0) }; }
}
