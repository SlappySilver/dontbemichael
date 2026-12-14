/** The phone's link to the desktop app: pairing, live state through a fetch stream, and sending. Plain TypeScript, no React. */
import { PHONE_API, type PhoneAnswerRequest, type PhoneAnswerResponse, type PhoneFloorResponse, type PhonePairResponse, type PhoneSayResponse, type PhoneSnapshot } from '@shared/phoneApi';

const TOKEN_KEY = 'dbm.phone.token';
const SILENT_MS = 45_000;

export type Link =
  | { kind: 'unpaired' }
  | { kind: 'pairing' }
  | { kind: 'pairFailed' }
  | { kind: 'gone' }
  | { kind: 'on'; reachable: boolean; lastSeen: number | null; snap: PhoneSnapshot | null };

type Listener = (l: Link) => void;

const readToken = (): string | null => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } };
const handOver = (t: string | null) => { try { bridge()?.token(t ?? ''); } catch { /* the app is not there */ } };
const writeToken = (t: string | null) => { handOver(t); try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch { /* private window: the pairing lasts until the page closes */ } };

/** The code after # (`#CODE`, `#pair=CODE` or `#code=CODE`); the address is cleaned at once. */
export function takeCode(): string | null {
  const raw = location.hash.replace(/^#/, '').trim();
  if (!raw) return null;
  const p = new URLSearchParams(raw);
  const code = (raw.includes('=') ? p.get('pair') ?? p.get('code') ?? p.get('p') : raw) ?? '';
  history.replaceState(null, '', location.pathname + location.search);
  return code.trim() || null;
}

const deviceName = () => (/iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android phone' : 'Phone');

class Auth extends Error {}

/** The Android app's bridge (the app answers only this page). Its calls go home or through the relay; without it everything is as before. */
interface NativeBridge { relay?(): boolean; token(t: string): void; call(id: string, method: string, path: string, body: string | null): void; stop(id: string): void }
const bridge = (): NativeBridge | null => { const b = (window as unknown as { DbmApp?: Partial<NativeBridge> }).DbmApp; return b && typeof b.call === 'function' && typeof b.token === 'function' ? (b as NativeBridge) : null; };

/** True when the app took the relay's host, key and ticket from the scanned code (the PC then keeps the pairing for away too). */
export const hasRelayKey = (): boolean => { try { return bridge()?.relay?.() === true; } catch { return false; } };

const open = new Map<number, { head: (status: number) => void; data: (b: Uint8Array) => void; end: (err: boolean) => void }>();
let nextCall = 1 + Math.floor(Math.random() * 9e8); // after a reload, a late answer to the page before finds nobody here
(window as unknown as { __dbmNative: (id: number, kind: string, val: string) => void }).__dbmNative = (id, kind, val) => {
  const c = open.get(id);
  if (!c) return;
  if (kind === 'h') c.head(Number(val));
  else if (kind === 'd') { const s = atob(val); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); c.data(u); }
  else c.end(kind === 'e');
};

/** fetch for the PC's own paths: the app's bridge when there is one, else the browser's fetch. */
function pcFetch(path: string, init: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal; cache?: RequestCache } = {}): Promise<Response> {
  const b = bridge();
  if (!b) return fetch(path, init);
  const id = nextCall++;
  const sig = init.signal;
  return new Promise<Response>((resolve, reject) => {
    let ctl!: ReadableStreamDefaultController<Uint8Array>;
    let done = false;
    const finish = () => { done = true; open.delete(id); };
    const stream = new ReadableStream<Uint8Array>({ start: (c) => { ctl = c; }, cancel: () => { if (!done) { finish(); b.stop(String(id)); } } });
    const abort = () => { if (done) return; finish(); b.stop(String(id)); const e = new DOMException('aborted', 'AbortError'); try { ctl.error(e); } catch { /* closed */ } reject(e); };
    if (sig) { if (sig.aborted) { abort(); return; } sig.addEventListener('abort', abort, { once: true }); }
    open.set(id, {
      head: (status) => resolve(new Response(stream, { status: status >= 200 && status <= 599 ? status : 502 })),
      data: (u) => { try { ctl.enqueue(u); } catch { /* cancelled */ } },
      end: (err) => { finish(); if (err) { const e = new TypeError('network'); try { ctl.error(e); } catch { /* closed */ } reject(e); } else { try { ctl.close(); } catch { /* closed */ } } }
    });
    b.call(String(id), init.method ?? 'GET', path, init.body ?? null);
  });
}

export class PhoneLink {
  private token = readToken();
  // With a token kept, the page starts in 'loading the office' (not 'unpaired') until the PC answers.
  private link: Link = this.token ? { kind: 'on', reachable: true, lastSeen: null, snap: null } : { kind: 'unpaired' };
  private subs = new Set<Listener>();
  private ctl: AbortController | null = null;
  private wait = 1000;
  private timer = 0;
  private started = false;

  get() { return this.link; }
  subscribe(l: Listener) { this.subs.add(l); return () => { this.subs.delete(l); }; }
  private set(l: Link) { this.link = l; this.subs.forEach((s) => s(l)); }
  private patch(f: (cur: Extract<Link, { kind: 'on' }>) => Extract<Link, { kind: 'on' }>) {
    if (this.link.kind === 'on') this.set(f(this.link));
  }

  async start() {
    if (this.started) return;
    this.started = true;
    const code = takeCode();
    if (!code) handOver(this.token);
    if (code) await this.pair(code);
    else if (this.token) this.go();
    const wake = () => { if (this.token && document.visibilityState !== 'hidden') { this.wait = 1000; this.go(); } };
    document.addEventListener('visibilitychange', wake);
    addEventListener('pageshow', wake);
    addEventListener('online', wake);
  }

  private async pair(code: string) {
    this.set({ kind: 'pairing' });
    try {
      const r = await pcFetch(PHONE_API.pair, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, name: deviceName(), ...(hasRelayKey() ? { relay: true } : {}) }) });
      const j = (await r.json().catch(() => ({}))) as PhonePairResponse;
      if (!r.ok || !j.ok || !j.token) { this.set({ kind: 'pairFailed' }); return; }
      this.token = j.token;
      writeToken(j.token);
      this.go();
    } catch { this.set({ kind: 'pairFailed' }); }
  }

  /** Forget the token: the PC said this phone is not paired (any more). */
  private forget(kind: 'gone' | 'unpaired') {
    this.ctl?.abort();
    window.clearTimeout(this.timer);
    this.token = null;
    writeToken(null);
    this.set({ kind });
  }

  /** (Re)start the live link now: fetch the state, then hold the stream open. */
  go() {
    if (!this.token) return;
    this.ctl?.abort();
    window.clearTimeout(this.timer);
    const ctl = (this.ctl = new AbortController());
    void this.run(ctl);
  }

  private headers(extra?: Record<string, string>) { return { authorization: `Bearer ${this.token}`, ...extra }; }

  private async run(ctl: AbortController) {
    try {
      const st = await pcFetch(PHONE_API.state, { headers: this.headers(), signal: ctl.signal, cache: 'no-store' });
      if (st.status === 401 || st.status === 403) throw new Auth();
      if (!st.ok) throw new Error(String(st.status));
      this.seen(await st.json());
      const ev = await pcFetch(PHONE_API.events, { headers: this.headers({ accept: 'text/event-stream' }), signal: ctl.signal, cache: 'no-store' });
      if (ev.status === 401 || ev.status === 403) throw new Auth();
      if (!ev.ok || !ev.body) throw new Error(String(ev.status));
      this.wait = 1000;
      await this.read(ev.body, ctl);
      throw new Error('stream ended');
    } catch (e) {
      if (ctl.signal.aborted && !(e instanceof SilentError)) return;
      if (e instanceof Auth) { this.forget('gone'); return; }
      if (document.visibilityState === 'hidden') return; // wake() starts it again
      this.patchOrOpen((cur) => ({ ...cur, reachable: false }));
      this.timer = window.setTimeout(() => { if (this.ctl === ctl) this.go(); }, this.wait);
      this.wait = Math.min(this.wait * 2, 15_000);
    }
  }

  private patchOrOpen(f: (cur: Extract<Link, { kind: 'on' }>) => Extract<Link, { kind: 'on' }>) {
    const cur = this.link.kind === 'on' ? this.link : { kind: 'on' as const, reachable: true, lastSeen: null, snap: null };
    this.set(f(cur));
  }

  private seen(snap: PhoneSnapshot) {
    this.patchOrOpen((cur) => ({ ...cur, reachable: true, lastSeen: Date.now(), snap }));
  }

  private async read(body: ReadableStream<Uint8Array>, ctl: AbortController) {
    const rd = body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    let silent = window.setTimeout(() => ctl.abort(new SilentError()), SILENT_MS);
    try {
      for (;;) {
        const { done, value } = await rd.read();
        if (done) return;
        window.clearTimeout(silent);
        silent = window.setTimeout(() => ctl.abort(new SilentError()), SILENT_MS);
        // Any bytes (even a comment line) mean the PC is there.
        this.patch((cur) => (cur.reachable ? { ...cur, lastSeen: Date.now() } : { ...cur, reachable: true, lastSeen: Date.now() }));
        buf += dec.decode(value, { stream: true });
        let at: number;
        while ((at = buf.search(/\r?\n\r?\n/)) >= 0) {
          const block = buf.slice(0, at);
          buf = buf.slice(at).replace(/^\r?\n\r?\n/, '');
          const data = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
          if (data) this.onData(data);
        }
      }
    } catch (e) {
      // aborted by the silence timer: reconnect
      if (ctl.signal.aborted) throw new SilentError();
      throw e;
    } finally { window.clearTimeout(silent); void rd.cancel().catch(() => {}); }
  }

  private onData(data: string) {
    try {
      const j = JSON.parse(data) as Partial<PhoneSnapshot>;
      if (j && Array.isArray(j.members) && Array.isArray(j.tasks)) { this.seen(j as PhoneSnapshot); return; }
    } catch { /* not a snapshot */ }
    void this.refresh();
  }

  async refresh() {
    try {
      const st = await pcFetch(PHONE_API.state, { headers: this.headers(), cache: 'no-store' });
      if (st.status === 401 || st.status === 403) { this.forget('gone'); return; }
      if (st.ok) this.seen(await st.json());
    } catch { /* the stream loop handles reachability */ }
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    let r: Response | undefined;
    // The line broke: nobody knows whether it arrived. The PC takes a message or an answer once, so it is sent again before the owner is told.
    for (const pause of [0, 1500, 4000]) {
      await new Promise((go) => setTimeout(go, pause));
      try { r = await pcFetch(path, { method: 'POST', headers: this.headers({ 'content-type': 'application/json' }), body: JSON.stringify(body) }); break; } catch { /* next try */ }
    }
    if (!r) throw new Error('network');
    if (r.status === 401 || r.status === 403) { this.forget('gone'); throw new Error('auth'); }
    const j = (await r.json().catch(() => ({}))) as T;
    // A refusal with the PC's reason goes to the page as it is (ok: false).
    if (!r.ok && (j as { ok?: unknown }).ok !== false) throw new Error('http');
    return j;
  }

  async say(id: string, text: string): Promise<PhoneSayResponse> {
    const r = await this.post<PhoneSayResponse>(PHONE_API.say, { id, text });
    if (r.ok) void this.refresh();
    return r;
  }

  async answer(req: PhoneAnswerRequest): Promise<PhoneAnswerResponse> {
    const r = await this.post<PhoneAnswerResponse>(PHONE_API.answer, req);
    void this.refresh();
    return r;
  }

  /** Ask the PC to move one cubicle (spot = its layout key, x/y = box top-left in grid units). ok:false = the PC refused; the floor then redraws from the snapshot. */
  async moveCubicle(spot: string, x: number, y: number): Promise<PhoneFloorResponse> {
    const r = await this.post<PhoneFloorResponse>(PHONE_API.floor, { spot, x, y });
    void this.refresh();
    return r;
  }

  /** Tell the PC this phone leaves, then forget the token here. */
  async leave() {
    try { await pcFetch(PHONE_API.leave, { method: 'POST', headers: this.headers() }); } catch { /* forget anyway */ }
    this.forget('unpaired');
  }
}

class SilentError extends Error {}
