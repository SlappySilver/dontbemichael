// dbm-relay: passes locked binary messages between one PC and one phone. It cannot read them.
// Stores nothing, logs nothing, sets no alarms. The secret (RELAY_SECRET) is a Worker secret.
import { DurableObject } from 'cloudflare:workers';

const MAX_FRAME = 128 * 1024;
const PER_MINUTE = 1500; // messages from one socket; a busy office sends far fewer
const PATH = /^\/v1\/([0-9a-f]{32})$/;
const BEARER = /^Bearer ([A-Za-z0-9_-]{43})$/;
const enc = new TextEncoder();
const no = (status) => new Response(null, { status });

async function hmacB64url(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
  return btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const m = PATH.exec(url.pathname);
    if (request.method !== 'GET' || !m) return no(404);
    const role = url.searchParams.get('role');
    if ([...url.searchParams.keys()].length !== 1 || (role !== 'pc' && role !== 'phone')) return no(400);
    if (request.headers.get('Upgrade') !== 'websocket') return no(426);
    if (!env.RELAY_SECRET) return no(503);
    const t = BEARER.exec(request.headers.get('Authorization') || '');
    if (!t) return no(401);
    // Both are 43 bytes; compared in constant time before any room is touched.
    const want = enc.encode(await hmacB64url(env.RELAY_SECRET, 'ticket|' + m[1]));
    if (!crypto.subtle.timingSafeEqual(want, enc.encode(t[1]))) return no(401);
    return env.ROOM.get(env.ROOM.idFromName(m[1])).fetch(request);
  }
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.counts = new WeakMap();
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  open(role) {
    return this.ctx.getWebSockets(role).filter((w) => w.readyState === 1);
  }

  async fetch(request) {
    const role = new URL(request.url).searchParams.get('role');
    const other = role === 'pc' ? 'phone' : 'pc';
    for (const old of this.open(role)) {
      try { old.close(4000, 'replaced'); } catch { /* already gone */ }
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, [role]);
    const others = this.open(other);
    if (others.length) {
      server.send('{"peer":"up"}');
      for (const w of others) w.send('{"peer":"up"}');
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    if (ws.readyState !== 1) return; // a replaced socket may still deliver for a moment
    if (typeof message === 'string') return ws.close(1003, 'text');
    if (message.byteLength > MAX_FRAME) return ws.close(1009, 'too big');
    // Memory only: an object that sleeps in between was not being flooded.
    const now = Date.now(), c = this.counts.get(ws);
    if (!c || now - c.since > 60_000) this.counts.set(ws, { n: 1, since: now });
    else if (++c.n > PER_MINUTE) return ws.close(1008, 'too many');
    const [role] = this.ctx.getTags(ws);
    for (const w of this.open(role === 'pc' ? 'phone' : 'pc')) w.send(message);
  }

  gone(ws) {
    const [role] = this.ctx.getTags(ws);
    if (this.open(role).some((w) => w !== ws)) return; // a newer one took its place
    for (const w of this.open(role === 'pc' ? 'phone' : 'pc')) w.send('{"peer":"down"}');
  }

  async webSocketClose(ws) {
    try { ws.close(); } catch { /* already closed */ }
    this.gone(ws);
  }

  async webSocketError(ws) {
    this.gone(ws);
  }
}
