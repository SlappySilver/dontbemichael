import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, createReadStream, statSync } from 'node:fs';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { networkInterfaces } from 'node:os';
import { homeProof, pairedKey, roomOf, ticketOf } from '../../shared/relayCrypto';
import { spawnSync } from 'node:child_process';
import { cleanFloorSpot } from '../../shared/floorSpots';
import { PHONE_API, type PairedPhone, type PhoneAnswerRequest, type PhoneAlert, type PhoneAnswerResponse, type PhoneFloorRequest, type PhoneFloorResponse, type PhoneSayRequest, type PhoneSayResponse, type PhoneSnapshot } from '../../shared/phoneApi';

/**
 * The Phone view server: the office on the owner's phone, over the home network
 * only. Off until turned on; every call needs a paired phone's token (checked
 * before any body is read); the Host must be one of this PC's own addresses;
 * bodies and request rates are capped; wrong pairing codes lock pairing.
 * No electron imports, so tests run it for real.
 */

export const CODE_TTL_MS = 5 * 60_000;
export const MAX_BODY = 16 * 1024;
export const RATE_MAX = 240;
export const RATE_WINDOW_MS = 60_000;
export const WRONG_CODES_MAX = 5;
export const LOCKOUT_MS = 10 * 60_000;
const SEEN_MAX = 300;
const LAST_SEEN_SAVE_MS = 30_000;
/** The page reconnects after 45 s without a byte, so a quiet office still says it is there. */
export const BEAT_MS = 15_000;
/** A quiet alert stream still says it is there; the relay counts messages, so not oftener. */
export const ALERT_BEAT_MS = 45_000;
/** Open connections one address may hold, and all of them together. */
export const CONNS_PER_IP = 24;
const CONNS_MAX = 200;
const SAY_MAX = 4000;

/** phone-relay.json beside the pairing file: where the away relay is and the secret it checks tickets with. */
export interface RelayConfig { url: string; secret: string }
export const MIN_SECRET = 22;
/** Null (home network only) unless the file holds a wss host and a long enough secret. */
export function readRelayConfig(path: string): RelayConfig | null {
  try {
    const j = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')) as { url?: unknown; secret?: unknown };
    if (typeof j.url !== 'string' || typeof j.secret !== 'string' || j.secret.length < MIN_SECRET) return null;
    const u = new URL(j.url);
    if (u.protocol !== 'wss:' || !u.hostname || u.username || u.password || u.pathname !== '/' || u.search || u.hash) return null;
    return { url: `wss://${u.host}`, secret: j.secret };
  } catch { return null; }
}

export interface PhoneServerDeps {
  /** Pairing file (hashed tokens, seen message ids). */
  storePath: string;
  /** Built page folder (out/main/phone). */
  pageDir: string;
  /** Addresses of this PC that may be bound and named in Host. */
  addresses: () => string[];
  snapshot: () => PhoneSnapshot;
  say: (req: PhoneSayRequest) => Promise<PhoneSayResponse>;
  answer: (req: PhoneAnswerRequest) => Promise<PhoneAnswerResponse>;
  /** Save one cubicle move (shape already checked here; the PC checks the rest). */
  moveCubicle?: (req: PhoneFloorRequest) => Promise<PhoneFloorResponse>;
  /** Told when the first phone connects or the last leaves, so the app only watches while one is there. */
  watching?: (on: boolean) => void;
  /** The alerts (phoneAlerts.ts): what a phone missed, and each new one as it is made. */
  alerts?: { since: (after: string | undefined) => PhoneAlert[]; last: () => string; subscribe: (fn: (a: PhoneAlert) => void) => () => void };
  alertBeatMs?: number;
  now?: () => number;
  pollMs?: number;
  /** The away relay, when phone-relay.json is there and valid. */
  relay?: () => RelayConfig | null;
  /** A phone was paired or removed (the relay connections follow). */
  onPhones?: () => void;
}

/** k: the away key (base64url, changed at pairing: see pairedKey), only for a phone that took one from the QR code. Never leaves this file. */
interface Stored { id: string; name: string; hash: string; pairedAt: string; lastSeen: string | null; k?: string }
interface Store { phones: Stored[]; seen: string[]; port?: number }

const sha = (s: string): string => createHash('sha256').update(s).digest('hex');
const same = (a: string, b: string): boolean => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

/** 10.x, 172.16-31.x and 192.168.x. Not 100.64.0.0/10: a mobile carrier shares that range between its customers. */
export function isHomeAddress(ip: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** 100.64.0.0/10 is the carriers' shared range, and also the one Tailscale hands out: it counts only on Tailscale's own adapter (by its name). */
const TAILSCALE = /^tailscale/i;
export const isTailscaleAddress = (ip: string): boolean => { const m = /^100\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(ip); return !!m && Number(m[1]) >= 64 && Number(m[1]) <= 127; };

/** Adapters a phone on the Wi-Fi cannot reach (WSL, virtual machines, VPNs). */
const VIRTUAL = /vethernet|wsl|hyper-v|virtualbox|vmware|docker|vpn|tailscale|zerotier|wireguard|nordlynx|\btun|\btap/i;

/** This PC's home-network addresses, and a Tailscale one for a phone away from home (never public, never loopback), the real Wi-Fi or cable first: the QR code carries the first one. */
export function homeAddresses(all: ReturnType<typeof networkInterfaces> = networkInterfaces()): string[] {
  const names = Object.keys(all).sort((a, b) => Number(VIRTUAL.test(a)) - Number(VIRTUAL.test(b)));
  return names.flatMap((name) => (all[name] ?? []).filter((n) => n.family === 'IPv4' && !n.internal && (isHomeAddress(n.address) || (TAILSCALE.test(name) && isTailscaleAddress(n.address)))).map((n) => n.address));
}

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.apk': 'application/vnd.android.package-archive' };
const HEADERS = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'" };
/** The page is one file with its script inside it: only exactly that script may run. */
const pagePolicy = (html: string): string => {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => ` 'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`).join('');
  return `default-src 'self'; script-src 'self'${scripts}; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'`;
};

export class PhoneServer {
  private servers = new Map<string, Server>();
  private on = false;
  private binding: Promise<unknown> = Promise.resolve();
  private conns = new Map<string, number>();
  private store: Store;
  private code: { value: string; expires: number; k: string } | null = null;
  private relayServer: Server | null = null;
  private relayStarting: Promise<number> | null = null;
  relayPort = 0;
  private wrong = new Map<string, { n: number; until: number }>();
  private hits = new Map<string, { n: number; since: number }>();
  private clients = new Map<string, Set<ServerResponse>>();
  private timer: NodeJS.Timeout | null = null;
  /** Open alert streams by phone: each entry ends its stream and its timers. */
  private alertStreams = new Map<string, Set<() => void>>();
  private lastRev = '';
  private lastSaved = 0;
  private lastBeat = 0;
  port = 0;
  hosts: string[] = [];

  constructor(private deps: PhoneServerDeps) {
    this.store = this.load();
  }

  private now(): number { return (this.deps.now ?? Date.now)(); }

  private load(): Store {
    try {
      const j = JSON.parse(readFileSync(this.deps.storePath, 'utf8')) as Partial<Store>;
      return { phones: Array.isArray(j.phones) ? j.phones.filter((p) => p && typeof p.hash === 'string' && typeof p.id === 'string').map((p) => (typeof p.k === 'string' && Buffer.from(p.k, 'base64url').length === 32 ? p : { ...p, k: undefined })) : [], seen: Array.isArray(j.seen) ? j.seen.filter((s) => typeof s === 'string') : [], ...(Number.isInteger(j.port) && j.port! > 1023 && j.port! < 65536 ? { port: j.port } : {}) };
    } catch { return { phones: [], seen: [] }; }
  }
  private save(): void {
    try {
      mkdirSync(dirname(this.deps.storePath), { recursive: true });
      const tmp = `${this.deps.storePath}.tmp`;
      writeFileSync(tmp, JSON.stringify(this.store), { mode: 0o600 });
      // Keys inside: on Windows the mode does nothing, so cut the inherited rights down to this user.
      if (process.platform === 'win32' && this.store.phones.some((p) => p.k)) {
        const r = spawnSync('icacls', [tmp, '/inheritance:r', '/grant:r', `${process.env.USERNAME ?? ''}:F`], { windowsHide: true, timeout: 5000 });
        if (r.status !== 0) console.error('[phone] could not restrict the pairing file to this user');
      }
      renameSync(tmp, this.deps.storePath);
    } catch (e) { console.error('[phone] could not save pairing file:', e); }
  }

  // ── pairing ──
  /** A fresh one-time code, valid 5 minutes; a new one replaces the old. */
  newCode(): { code: string; expiresAt: number } {
    const code = randomBytes(9).toString('base64url');
    this.code = { value: code, expires: this.now() + CODE_TTL_MS, k: randomBytes(32).toString('base64url') };
    this.wrong.clear(); // the owner is at the PC: nobody on the Wi-Fi can keep him locked out
    return { code, expiresAt: this.code.expires };
  }
  /** Where the phone goes. The code sits after the # so it is never sent to the server and the page strips it. */
  pairUrl(code: string): string | null {
    if (!this.hosts[0] || !this.port) return null;
    const base = `http://${this.hosts[0]}:${this.port}/#code=${code}`;
    const r = this.deps.relay?.();
    if (!r || !this.code || this.code.value !== code) return base;
    // The relay's address, this code's key and the room's ticket: a phone that scans this can also come in from away.
    return `${base}&h=${new URL(r.url).host}&k=${this.code.k}&t=${ticketOf(r.secret, roomOf(Buffer.from(this.code.k, 'base64url')))}`;
  }
  /** Phones that can be reached through the relay: the key stays in this process. */
  relayKeys(): Array<{ id: string; k: Buffer }> { return this.store.phones.flatMap((p) => (p.k ? [{ id: p.id, k: Buffer.from(p.k, 'base64url') }] : [])); }
  /** Where the Android app can be downloaded (a public file: the app has no pairing yet). */
  appUrl(): string | null { return this.hosts[0] && this.port ? `http://${this.hosts[0]}:${this.port}/app.apk` : null; }
  phones(): PairedPhone[] { return this.store.phones.map((p) => ({ id: p.id, name: p.name, pairedAt: p.pairedAt, lastSeen: p.lastSeen, away: !!p.k })); }
  /** Disconnect one phone: its token stops working and its live connection is cut at once. */
  disconnect(id: string): boolean {
    const had = this.store.phones.length;
    this.store.phones = this.store.phones.filter((p) => p.id !== id);
    this.dropClients(id);
    this.save();
    this.deps.onPhones?.();
    return this.store.phones.length < had;
  }
  private dropClients(id: string): void {
    for (const end of [...(this.alertStreams.get(id) ?? [])]) end();
    for (const res of this.clients.get(id) ?? []) { try { res.end(); res.socket?.destroy(); } catch { /* gone */ } }
    this.clients.delete(id);
    this.sync();
  }
  private trade(code: unknown, name: unknown, ip: string, away: boolean): { ok: true; token: string; t?: string } | { ok: false; status: number; error: string } {
    const t = this.now();
    const w = this.wrong.get(ip) ?? { n: 0, until: 0 };
    if (t < w.until) return { ok: false, status: 429, error: 'Too many wrong codes. Pairing is locked for a while.' };
    const c = this.code;
    // A wrong guess locks out only the address it came from and leaves the code alone (72 random bits,
    // not guessable): otherwise anyone on the Wi-Fi could keep the owner's own phone from pairing.
    if (typeof code !== 'string' || !c || t > c.expires || !same(code, c.value)) {
      const n = w.n + 1;
      if (this.wrong.size > 500) this.wrong.clear();
      this.wrong.set(ip, n >= WRONG_CODES_MAX ? { n: 0, until: t + LOCKOUT_MS } : { n, until: 0 });
      return { ok: false, status: 403, error: 'That code did not work. Make a new one on the PC.' };
    }
    this.code = null; // a code works once
    this.wrong.delete(ip);
    const token = randomBytes(32).toString('base64url');
    const nm = typeof name === 'string' ? name.replace(/[^\p{L}\p{N} ._'-]/gu, '').trim().slice(0, 40) : '';
    const relay = away ? this.deps.relay?.() : null;
    const k = relay ? pairedKey(Buffer.from(c.k, 'base64url'), token) : null;
    this.store.phones.push({ id: randomUUID(), name: nm || 'Phone', hash: sha(token), pairedAt: new Date(t).toISOString(), lastSeen: null, ...(k ? { k: k.toString('base64url') } : {}) });
    this.save();
    this.deps.onPhones?.();
    return { ok: true, token, ...(k ? { t: ticketOf(relay!.secret, roomOf(k)) } : {}) };
  }

  // ── lifecycle ──
  /** Opens on every home address. Also the re-check after a network change: addresses that went are closed, new ones opened, the rest left alone. */
  start(port = 0): Promise<{ ok: boolean; port?: number; hosts?: string[]; error?: string }> {
    this.on = true;
    const p = this.binding.then(() => this.bind(port));
    this.binding = p.catch(() => undefined);
    return p;
  }
  private async bind(port: number): Promise<{ ok: boolean; port?: number; hosts?: string[]; error?: string }> {
    const want = this.on ? this.deps.addresses() : [];
    for (const [h, s] of [...this.servers]) if (!want.includes(h)) { this.servers.delete(h); s.close(); s.closeAllConnections(); }
    for (const h of want) {
      if (this.servers.has(h)) continue;
      // The same port as last time: a paired phone keeps its address (and its token, which the browser keeps per address) over a restart.
      let s = await this.listen(h, this.port || port || this.store.port || 0);
      if (!s && !this.servers.size) s = await this.listen(h, 0);
      if (!s) continue;
      if (!this.on) { s.close(); break; }
      this.port = (s.address() as { port: number }).port;
      this.servers.set(h, s);
    }
    this.hosts = want.filter((h) => this.servers.has(h));
    if (!want.length) return { ok: false, error: 'No home network address found. Connect this PC to your Wi-Fi.' };
    if (!this.hosts.length) return { ok: false, error: 'Could not open the phone port.' };
    if (this.store.port !== this.port) { this.store.port = this.port; this.save(); }
    return { ok: true, port: this.port, hosts: this.hosts };
  }
  private listen(host: string, port: number): Promise<Server | null> {
    const s = createServer({ requestTimeout: 15_000, headersTimeout: 10_000, connectionsCheckingInterval: 5_000 }, (req, res) => this.handle(req, res));
    s.maxConnections = CONNS_MAX;
    s.on('connection', (c) => {
      const ip = c.remoteAddress ?? '?', n = (this.conns.get(ip) ?? 0) + 1;
      this.conns.set(ip, n);
      c.once('close', () => { const k = (this.conns.get(ip) ?? 1) - 1; if (k > 0) this.conns.set(ip, k); else this.conns.delete(ip); });
      if (n > CONNS_PER_IP) c.destroy();
    });
    return new Promise((resolve) => {
      s.on('error', () => resolve(null));
      s.listen(port, host, () => resolve(s));
    });
  }
  stop(): void {
    this.on = false;
    for (const set of this.clients.values()) for (const r of set) { try { r.end(); r.socket?.destroy(); } catch { /* gone */ } }
    this.clients.clear();
    for (const set of [...this.alertStreams.values()]) for (const end of [...set]) end();
    this.sync();
    for (const s of this.servers.values()) { s.close(); s.closeAllConnections(); }
    this.servers.clear(); this.hosts = []; this.port = 0; this.code = null;
    this.stopRelay();
  }
  running(): boolean { return this.servers.size > 0; }

  /**
   * The door for phones that come in through the relay: loopback only, so nobody on the Wi-Fi or the internet can reach it
   * (and so nobody can pass as "relayed"). It works with no home address too. Each relayed phone has its own rate bucket.
   */
  listenRelay(): Promise<number> {
    if (this.relayServer) return Promise.resolve(this.relayPort);
    this.relayStarting ??= new Promise<number>((resolve) => {
      const s = createServer({ requestTimeout: 15_000, headersTimeout: 10_000, connectionsCheckingInterval: 5_000 }, (req, res) => this.handle(req, res, true));
      s.maxConnections = CONNS_MAX;
      s.on('error', () => resolve(0));
      s.listen(0, '127.0.0.1', () => { this.relayServer = s; this.relayPort = (s.address() as { port: number }).port; resolve(this.relayPort); });
    }).finally(() => { this.relayStarting = null; });
    return this.relayStarting;
  }
  stopRelay(): void {
    this.relayServer?.close(); this.relayServer?.closeAllConnections();
    this.relayServer = null; this.relayPort = 0;
  }

  // ── requests ──
  private send(res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}): void {
    if (res.headersSent) { try { res.end(); } catch { /* gone */ } return; }
    res.writeHead(status, { ...HEADERS, 'content-type': 'application/json', ...extra });
    res.end(JSON.stringify(body));
  }
  private hostOk(req: IncomingMessage, relay: boolean): boolean {
    const raw = req.headers.host;
    if (typeof raw !== 'string') return false;
    if (relay) return raw === `127.0.0.1:${this.relayPort}`;
    const m = /^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d+))?$/.exec(raw);
    return !!m && this.hosts.includes(m[1]) && (!m[2] || Number(m[2]) === this.port);
  }
  private rate(ip: string): boolean {
    const t = this.now();
    const h = this.hits.get(ip);
    if (!h || t - h.since > RATE_WINDOW_MS) { this.hits.set(ip, { n: 1, since: t }); if (this.hits.size > 500) this.hits.clear(); return true; }
    h.n += 1;
    return h.n <= RATE_MAX;
  }
  private who(req: IncomingMessage): Stored | null {
    const auth = req.headers.authorization;
    const m = typeof auth === 'string' ? /^Bearer\s+(\S{20,200})$/.exec(auth) : null;
    if (!m) return null;
    const h = sha(m[1]);
    return this.store.phones.find((p) => same(p.hash, h)) ?? null;
  }
  private touch(p: Stored): void {
    const t = this.now();
    p.lastSeen = new Date(t).toISOString();
    if (t - this.lastSaved > LAST_SEEN_SAVE_MS) { this.lastSaved = t; this.save(); }
  }
  private body(req: IncomingMessage, res: ServerResponse, done: (j: unknown) => void): void {
    const chunks: Buffer[] = [];
    let size = 0, over = false;
    req.on('data', (c: Buffer) => {
      if (over) return;
      size += c.length;
      if (size > MAX_BODY) { over = true; this.send(res, 413, { error: 'too big' }, { connection: 'close' }); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (over) return;
      let j: unknown;
      try { j = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return this.send(res, 400, { error: 'not json' }); }
      done(j);
    });
  }

  private handle(req: IncomingMessage, res: ServerResponse, relay = false): void {
    try { this.route(req, res, relay); } catch (e) {
      console.error('[phone] request failed:', e);
      this.send(res, 500, { ok: false, error: 'The PC could not do that.' });
    }
  }
  private route(req: IncomingMessage, res: ServerResponse, relay: boolean): void {
    // Before anything else: the Host must be one of this PC's own addresses (guards against rebinding).
    if (!this.hostOk(req, relay)) { res.writeHead(421, HEADERS); res.end(); return; }
    // Relayed phones all come from this PC itself: each one gets its own bucket, named by the relay code here (only reachable from this PC), never by a header from the network.
    const peer = typeof req.headers['x-dbm-peer'] === 'string' && /^[\w-]{1,64}$/.test(req.headers['x-dbm-peer']) ? req.headers['x-dbm-peer'] : '?';
    if (!this.rate(relay ? `relay:${peer}` : (req.socket.remoteAddress ?? '?'))) return this.send(res, 429, { error: 'slow down' }, { 'retry-after': '30' });
    // Another web page open on the phone or PC may not call in.
    if (req.headers.origin !== undefined && req.headers.origin !== `http://${req.headers.host}`) return this.send(res, 403, { error: 'not from here' });
    const url = (req.url ?? '').split('?')[0];
    if (!url.startsWith('/api/')) return this.page(req, res, url);
    const m = req.method;
    if (url === PHONE_API.pair) {
      if (relay) return this.send(res, 403, { error: 'pair at home' });
      if (m !== 'POST') return this.send(res, 405, { error: 'use POST' });
      return this.body(req, res, (j) => {
        const o = (j ?? {}) as { code?: unknown; name?: unknown; relay?: unknown };
        const r = this.trade(o.code, o.name, req.socket.remoteAddress ?? '?', o.relay === true);
        this.send(res, r.ok ? 200 : r.status, r.ok ? { ok: true, token: r.token, ...(r.t ? { t: r.t } : {}) } : { ok: false, error: r.error });
      });
    }
    // Open on purpose: a phone asks this before it trusts whatever sits at the home address with its token.
    if (url === '/api/home') {
      if (relay) return this.send(res, 403, { error: 'home only' });
      if (m !== 'GET') return this.send(res, 405, { error: 'use GET' });
      const n = /^\/api\/home\?n=([A-Za-z0-9_-]{22})$/.exec(req.url ?? '')?.[1];
      if (!n) return this.send(res, 400, { error: 'a number is needed' });
      const open = this.code && this.now() <= this.code.expires ? [Buffer.from(this.code.k, 'base64url')] : [];
      return this.send(res, 200, { p: [...open, ...this.relayKeys().map((x) => x.k)].map((k) => homeProof(k, n)) });
    }
    // Every other call needs a paired phone, checked before any body is read.
    const phone = this.who(req);
    if (!phone) return this.send(res, 401, { error: 'not paired' });
    this.touch(phone);
    if (url === PHONE_API.state && m === 'GET') return this.send(res, 200, this.deps.snapshot());
    if (url === PHONE_API.events && m === 'GET') return this.events(phone, res, req);
    if (url === PHONE_API.alerts && m === 'GET') return this.alertStream(phone, res, req);
    if (url === PHONE_API.leave && m === 'POST') { this.send(res, 200, { ok: true }); this.disconnect(phone.id); return; }
    if (url === PHONE_API.say && m === 'POST') {
      return this.body(req, res, (j) => {
        const o = (j ?? {}) as Partial<PhoneSayRequest>;
        const text = typeof o.text === 'string' ? o.text.trim() : '';
        if (text.length > SAY_MAX) return this.send(res, 400, { ok: false, error: 'That message is too long.' });
        if (typeof o.id !== 'string' || !/^[\w-]{8,64}$/.test(o.id) || !text) return this.send(res, 400, { ok: false, error: 'a message needs an id and words' });
        void this.sayOnce({ id: o.id, text }).then((r) => this.send(res, r.ok ? 200 : 503, r));
      });
    }
    if (url === PHONE_API.answer && m === 'POST') {
      return this.body(req, res, (j) => {
        const o = (j ?? {}) as Partial<PhoneAnswerRequest>;
        if (typeof o.questionId !== 'string' || !/^[^#]{1,80}#\d{1,4}#[0-9a-f]{8}$/.test(o.questionId)) return this.send(res, 400, { ok: false, error: 'which question?' });
        void this.deps.answer({ questionId: o.questionId, ...(typeof o.pick === 'number' ? { pick: o.pick } : {}), ...(Array.isArray(o.parts) ? { parts: o.parts.slice(0, 40) } : {}), ...(typeof o.note === 'string' ? { note: o.note.slice(0, 4000) } : {}) })
          .then((r) => this.send(res, 200, r), () => this.send(res, 500, { ok: false, error: 'could not save the answer' }));
      });
    }
    if (url === PHONE_API.floor && m === 'POST') {
      return this.body(req, res, (j) => {
        const o = (j ?? {}) as Partial<PhoneFloorRequest>;
        const c = cleanFloorSpot(o.spot, o.x, o.y);
        if (!c || !this.deps.moveCubicle) return this.send(res, 400, { ok: false, error: 'that is not a place on the floor' });
        void this.deps.moveCubicle({ spot: c.spot, x: c.x, y: c.y }).then((r) => this.send(res, r.ok ? 200 : 400, r), () => this.send(res, 500, { ok: false, error: 'could not move the cubicle' }));
      });
    }
    this.send(res, 404, { error: 'no such call' });
  }

  private inflight = new Map<string, Promise<PhoneSayResponse>>();
  /** A message goes once: a resend with the same id answers "duplicate", never a second message. */
  private sayOnce(r: PhoneSayRequest): Promise<PhoneSayResponse> {
    if (this.store.seen.includes(r.id)) return Promise.resolve({ ok: true, duplicate: true });
    const pending = this.inflight.get(r.id);
    if (pending) return pending.then((x) => (x.ok ? { ok: true, duplicate: true } : x));
    const p = this.deps.say(r).then((x) => {
      if (x.ok) { this.store.seen = [...this.store.seen, r.id].slice(-SEEN_MAX); this.save(); }
      return x;
    }, () => ({ ok: false, error: 'could not reach Michael' })).finally(() => this.inflight.delete(r.id));
    this.inflight.set(r.id, p);
    return p;
  }

  private page(req: IncomingMessage, res: ServerResponse, url: string): void {
    if (req.method !== 'GET') { res.writeHead(405, HEADERS); res.end(); return; }
    let rel: string;
    try { rel = decodeURIComponent(url); } catch { res.writeHead(400, HEADERS); res.end(); return; }
    if (rel === '/' || rel === '') rel = '/index.html';
    const file = normalize(join(this.deps.pageDir, rel));
    const root = normalize(this.deps.pageDir) + sep;
    if (!file.startsWith(root) || rel.includes('\0') || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404, HEADERS); res.end(); return; }
    const type = TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
    if (type === TYPES['.html']) {
      const html = readFileSync(file, 'utf8');
      res.writeHead(200, { ...HEADERS, 'content-security-policy': pagePolicy(html), 'content-type': type });
      res.end(html);
      return;
    }
    res.writeHead(200, { ...HEADERS, 'content-type': type, ...(rel === '/app.apk' ? { 'content-disposition': 'attachment; filename="VirtualOffice.apk"' } : {}) });
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }

  // ── alerts ──
  private alertStream(phone: Stored, res: ServerResponse, req: IncomingMessage): void {
    const alerts = this.deps.alerts;
    if (!alerts) return this.send(res, 404, { error: 'no such call' });
    const after = new URL(req.url ?? '', 'http://x').searchParams.get('after') ?? undefined;
    res.writeHead(200, { ...HEADERS, 'content-type': 'text/event-stream', connection: 'keep-alive' });
    const write = (a: PhoneAlert): void => { try { res.write(`id: ${a.id}\nevent: alert\ndata: ${JSON.stringify(a)}\n\n`); } catch { /* gone */ } };
    // Replay and subscribe in one go, so nothing falls between them.
    for (const a of alerts.since(after && after.length <= 40 ? after : undefined)) write(a);
    const unsub = alerts.subscribe(write);
    const beat = setInterval(() => { try { res.write(': beat\n\n'); } catch { /* gone */ } }, this.deps.alertBeatMs ?? ALERT_BEAT_MS);
    beat.unref();
    // One stream per phone: an older one is a dead connection nobody closed.
    for (const old of [...(this.alertStreams.get(phone.id) ?? [])]) old();
    const set = this.alertStreams.get(phone.id) ?? new Set<() => void>();
    this.alertStreams.set(phone.id, set);
    const end = (): void => {
      clearInterval(beat); unsub(); set.delete(end);
      if (!set.size && this.alertStreams.get(phone.id) === set) this.alertStreams.delete(phone.id);
      try { res.end(); res.socket?.destroy(); } catch { /* gone */ }
    };
    set.add(end);
    req.on('close', end);
    // The id a first-time phone counts from, so an alert made while it reconnects is not lost.
    res.write(`: hello\nid: ${alerts.last()}\n\n`);
  }

  // ── live updates ──
  private events(phone: Stored, res: ServerResponse, req: IncomingMessage): void {
    const snap = this.deps.snapshot();
    res.writeHead(200, { ...HEADERS, 'content-type': 'text/event-stream', connection: 'keep-alive' });
    // One per phone, as for the alerts: a stream left behind by a lost Wi-Fi looks open here for minutes.
    for (const old of [...(this.clients.get(phone.id) ?? [])]) { old.end(); old.socket?.destroy(); }
    const set = this.clients.get(phone.id) ?? new Set();
    set.add(res); this.clients.set(phone.id, set);
    req.on('close', () => { set.delete(res); if (!set.size) this.clients.delete(phone.id); this.sync(); });
    if (this.clients.size === 1 && set.size === 1) this.lastRev = snap.rev; // with others connected, they still need the change
    res.write(`event: snapshot\ndata: ${JSON.stringify(snap)}\n\n`);
    this.sync();
  }
  /** Poll for changes only while at least one phone is connected. */
  private sync(): void {
    const any = this.clients.size > 0;
    if (any && !this.timer) {
      this.lastBeat = this.now();
      this.timer = setInterval(() => this.tick(), this.deps.pollMs ?? 2000);
      this.deps.watching?.(true);
    } else if (!any && this.timer) {
      clearInterval(this.timer); this.timer = null;
      this.deps.watching?.(false);
    }
  }
  tick(): void {
    // A phone removed meanwhile is cut here too (belt and braces; disconnect() already does it).
    for (const id of [...this.clients.keys()]) if (!this.store.phones.some((p) => p.id === id)) this.dropClients(id);
    if (!this.clients.size) return;
    const beat = this.now() - this.lastBeat >= BEAT_MS;
    // Asked again with every beat: a window opened or reloaded since then starts reporting too.
    if (beat) { this.lastBeat = this.now(); this.deps.watching?.(true); }
    let snap: PhoneSnapshot | null = null;
    try { snap = this.deps.snapshot(); } catch (e) { console.error('[phone] could not read the office:', e); }
    const changed = !!snap && snap.rev !== this.lastRev;
    if (!changed && !beat) return;
    if (changed) this.lastRev = snap!.rev;
    const line = changed ? `event: snapshot\ndata: ${JSON.stringify(snap)}\n\n` : ': beat\n\n';
    for (const set of this.clients.values()) for (const r of set) { try { r.write(line); } catch { /* gone */ } }
  }
}
