/**
 * The door between team members and Google, GitHub and local git (main process).
 *
 * A 127.0.0.1-only HTTP server. Each running agent holds its own random token,
 * in memory only and revoked when its terminal ends:
 *   POST /git/<tool>      md-git's tools (localGit.ts)
 *   POST /google/<tool>   md-google's tools (google.ts)
 *   ANY  /github          GitHub's MCP server; the broker adds the GitHub token
 *
 * The caller never names an address, and never sees a credential: the GitHub
 * token is read only at forward time, never logged, returned or echoed.
 *
 * No electron: everything it needs is injected, so tests run it under plain node.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import { GITHUB_CONNECTOR_URL, GITHUB_MCP_TOOLSETS, withJobLogTail } from '../shared/github';

const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MB request-body cap
const UPSTREAM_TIMEOUT_MS = 30_000;
const TOOL_BODY_MAX = 1_000_000;

/** Response headers never forwarded back: hop-by-hop ones, and fetch already
 *  decodes the body, so the upstream content-encoding/length would be wrong. */
const STRIP_RESPONSE = new Set([
  'content-encoding', 'content-length', 'set-cookie', 'www-authenticate',
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade'
]);

/** A tool route's handler (injected: localGit.ts, google.ts). The broker has already
 *  authenticated the token, so `agentId` is trusted. */
export type ToolRouteHandler = (agentId: string, op: string, body: Record<string, unknown>) => Promise<{ status: number; body: Record<string, unknown> }>;

export interface IntegrationBrokerDeps {
  /** The GitHub token, when this member has GitHub. Read on every call, so a
   *  disconnect applies at once. */
  githubToken?: (agentId: string) => string | undefined;
  /** GitHub's repo rules for one tool call: why it is refused, or null. */
  githubGate?: (agentId: string, tool: string, args: unknown) => string | null;
  git?: ToolRouteHandler;
  google?: ToolRouteHandler;
  fetchImpl?: typeof fetch;
  upstreamTimeoutMs?: number;
}

/** True for IPv4 loopback (127.0.0.0/8) and IPv6 ::1 (incl. v4-mapped).  */
function isLoopback(addr: string): boolean {
  const a = addr.replace(/^::ffff:/, '');
  return a === '::1' || a.startsWith('127.');
}

export class IntegrationBroker {
  private server: Server | null = null;
  private port = 0;
  /** token -> agent id. In-memory only; NEVER persisted. */
  private readonly byToken = new Map<string, string>();
  /** terminal id -> token, for revoke. */
  private readonly byWorker = new Map<string, string>();
  private readonly fetchImpl: typeof fetch;
  private readonly upstreamTimeoutMs: number;

  constructor(private readonly deps: IntegrationBrokerDeps) {
    this.fetchImpl = deps.fetchImpl ?? fetch;
    this.upstreamTimeoutMs = deps.upstreamTimeoutMs ?? UPSTREAM_TIMEOUT_MS;
  }

  /** Bind a loopback port (0 ⇒ OS-assigned). Resolves the bound port. */
  start(preferredPort = 0): Promise<{ ok: boolean; port?: number; error?: string }> {
    return new Promise((resolve) => {
      if (this.server) { resolve({ ok: true, port: this.port }); return; }
      const server = createServer((req, res) => this.handle(req, res));
      const onError = (e: Error): void => { server.off('listening', onListening); resolve({ ok: false, error: e.message }); };
      const onListening = (): void => {
        server.off('error', onError);
        this.server = server;
        const addr = server.address();
        this.port = addr && typeof addr === 'object' ? addr.port : preferredPort;
        resolve({ ok: true, port: this.port });
      };
      server.once('error', onError);
      server.once('listening', onListening);
      // 127.0.0.1 ONLY — never bound to a routable interface, never tunneled.
      server.listen(preferredPort, '127.0.0.1');
    });
  }

  /** Close the broker. Idempotent and best-effort. Clears all capabilities. */
  stop(): void {
    try { this.server?.close(); } catch { /* noop */ }
    this.server = null;
    this.port = 0;
    this.byToken.clear();
    this.byWorker.clear();
  }

  /** Whether the broker is bound and serving. */
  running(): boolean {
    return !!this.server && this.port > 0;
  }

  /** The base URL workers use (only valid while running). */
  url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  /** Mint one terminal's token for this agent. Any earlier token for the
   *  terminal is revoked first. */
  grant(workerId: string, agentId: string): string {
    this.revoke(workerId);
    const token = randomBytes(32).toString('base64url');
    this.byToken.set(token, agentId);
    this.byWorker.set(workerId, token);
    return token;
  }

  /** Revoke a worker's capability (called on teardown). Idempotent. */
  revoke(workerId: string): void {
    const token = this.byWorker.get(workerId);
    if (token) { this.byToken.delete(token); this.byWorker.delete(workerId); }
  }

  /** Constant-time-ish lookup of a presented token: whose it is. */
  private agentFor(provided: string | undefined): string | undefined {
    if (!provided) return undefined;
    const a = Buffer.from(provided);
    for (const [token, agentId] of this.byToken) {
      const b = Buffer.from(token);
      if (a.length === b.length && timingSafeEqual(a, b)) return agentId;
    }
    return undefined;
  }

  private static sendError(res: ServerResponse, status: number, code: string, message: string): void {
    if (res.headersSent) { try { res.end(); } catch { /* noop */ } return; }
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: message, code }));
  }

  /** Extract the bearer/x-md-broker-token from the request. */
  private static tokenFrom(req: IncomingMessage): string | undefined {
    const x = req.headers['x-md-broker-token'];
    if (typeof x === 'string' && x) return x;
    const auth = req.headers['authorization'];
    if (typeof auth === 'string') {
      const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
      if (m) return m[1].trim();
    }
    return undefined;
  }

  private handle(req: IncomingMessage, res: ServerResponse): void {
    // Loopback: defense in depth even though the bind already excludes others.
    if (!isLoopback(req.socket.remoteAddress ?? '')) return IntegrationBroker.sendError(res, 403, 'forbidden', 'loopback callers only');
    const agentId = this.agentFor(IntegrationBroker.tokenFrom(req));
    if (!agentId) return IntegrationBroker.sendError(res, 401, 'unauthorized', 'missing or invalid capability token');

    const url = req.url ?? '';
    if (url === '/github') { void this.github(req, res, agentId); return; }
    const m = /^\/(git|google)\/([a-z_]{1,32})$/.exec(url);
    const handler = m ? this.deps[m[1] as 'git' | 'google'] : undefined;
    if (!m || !handler) return IntegrationBroker.sendError(res, 404, 'not_found', 'no such tool');
    if (req.method !== 'POST') return IntegrationBroker.sendError(res, 405, 'method', 'use POST');
    void this.toolCall(req, res, agentId, m[2], handler);
  }

  /**
   * One MCP request to GitHub. The token is added here and never sent back. The
   * response streams back (MCP answers as JSON or server-sent events), so only
   * the wait for its headers is timed; a closed caller aborts it.
   */
  private async github(req: IncomingMessage, res: ServerResponse, agentId: string): Promise<void> {
    const method = (req.method ?? 'GET').toUpperCase();
    if (method !== 'POST' && method !== 'GET' && method !== 'DELETE') return IntegrationBroker.sendError(res, 405, 'method', 'use POST, GET or DELETE');
    const token = this.deps.githubToken?.(agentId);
    if (!token) return IntegrationBroker.sendError(res, 403, 'forbidden', 'GitHub is not connected for you. Tell Michael what you need.');
    let body: Buffer | undefined;
    if (method === 'POST') {
      try { body = await readBodyCapped(req); } catch { return IntegrationBroker.sendError(res, 413, 'too_large', 'request too large'); }
    }
    // Each tool call in the body passes the same rules as the hook.
    if (body && this.deps.githubGate) {
      let msg: unknown = null;
      try { msg = JSON.parse(body.toString('utf8')); } catch { /* not JSON: the server answers */ }
      type Rpc = { method?: unknown; id?: unknown; params?: { name?: unknown; arguments?: unknown } } | null;
      const list: Rpc[] = Array.isArray(msg) ? msg as Rpc[] : [msg as Rpc];
      const refused = new Map<Rpc, string>();
      for (const call of list) {
        if (!call || typeof call !== 'object' || call.method !== 'tools/call') continue;
        const why = typeof call.params?.name === 'string' ? this.deps.githubGate(agentId, call.params.name, call.params.arguments) : 'Name the tool.';
        if (why) refused.set(call, why);
      }
      if (refused.size) {
        const err = (call: Rpc, message: string) => ({ jsonrpc: '2.0', id: call && typeof call === 'object' ? call.id ?? null : null, error: { code: -32001, message } });
        if (!Array.isArray(msg)) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify(err(list[0], refused.get(list[0])!)));
          return;
        }
        // A batch: nothing in it is sent, and every request in it is answered
        // (refused ones with why, the rest asked to come again on their own),
        // so no call waits for a reply that never comes. Notifications get none,
        // and a batch of only notifications gets no body at all (JSON-RPC).
        const answers = list
          .filter((c) => c && typeof c === 'object' && c.id !== undefined)
          .map((c) => err(c, refused.get(c) ?? 'Not sent: another call in the same batch was refused. Send this one again on its own.'));
        if (!answers.length) { res.writeHead(202); res.end(); return; }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(answers));
        return;
      }
    }
    // GitHub job logs: a short tail unless the member asks for more.
    if (body) {
      const tailed = withJobLogTail(body.toString('utf8'));
      if (tailed !== null) body = Buffer.from(tailed, 'utf8');
    }
    // Only MCP's own headers go up; the caller's broker token never does.
    const headers: Record<string, string> = { 'user-agent': 'virtual-office/1' };
    for (const k of ['accept', 'content-type', 'mcp-session-id', 'mcp-protocol-version', 'last-event-id']) {
      const v = req.headers[k];
      if (typeof v === 'string' && v) headers[k] = v;
    }
    headers.authorization = `Bearer ${token}`;
    headers['x-mcp-toolsets'] = GITHUB_MCP_TOOLSETS;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), this.upstreamTimeoutMs);
    res.on('close', () => { if (!res.writableEnded) ac.abort(); });
    let upstreamRes: Response;
    try {
      upstreamRes = await this.fetchImpl(`${GITHUB_CONNECTOR_URL}/`, { method, headers, body: body as BodyInit | undefined, redirect: 'manual', signal: ac.signal });
    } catch (e) {
      clearTimeout(timer);
      return IntegrationBroker.sendError(res, 502, 'bad_gateway', `the connection did not answer: ${(e as Error).name === 'AbortError' ? 'timed out' : 'network error'}`);
    }
    clearTimeout(timer);
    const respHeaders: Record<string, string> = {};
    upstreamRes.headers.forEach((value, key) => {
      const k = key.toLowerCase();
      if (!STRIP_RESPONSE.has(k)) respHeaders[key] = value;
    });
    res.writeHead(upstreamRes.status, respHeaders);
    try {
      if (upstreamRes.body) await pipeWebStream(upstreamRes.body, res); else res.end();
    } catch {
      res.destroy();
    }
  }

  private async toolCall(req: IncomingMessage, res: ServerResponse, agentId: string, op: string, handler: ToolRouteHandler): Promise<void> {
    let raw = '';
    let tooBig = false;
    req.setEncoding('utf8');
    req.on('data', (d: string) => { raw += d; if (raw.length > TOOL_BODY_MAX) { tooBig = true; req.destroy(); } });
    await new Promise<void>((resolve) => { req.on('end', resolve); req.on('close', resolve); req.on('error', resolve); });
    if (tooBig) return IntegrationBroker.sendError(res, 413, 'too_large', 'request too large');
    let body: Record<string, unknown> = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { return IntegrationBroker.sendError(res, 400, 'bad_request', 'body must be JSON'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return IntegrationBroker.sendError(res, 400, 'bad_request', 'body must be a JSON object');
    try {
      const out = await handler(agentId, op, body);
      if (res.headersSent) return;
      res.writeHead(out.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out.body));
    } catch (e) {
      IntegrationBroker.sendError(res, 500, 'tool_error', e instanceof Error ? e.message : String(e));
    }
  }
}

/** Read a request body into a Buffer, aborting past MAX_BODY_BYTES (throws 'too_large'). */
function readBodyCapped(req: IncomingMessage, max = MAX_BODY_BYTES): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > max) { reject(new Error('too_large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', (e) => reject(e));
  });
}

/** Pipe a web ReadableStream (fetch response body) to a node ServerResponse. */
function pipeWebStream(web: ReadableStream<Uint8Array>, res: ServerResponse): Promise<void> {
  return new Promise((resolve, reject) => {
    const node = Readable.fromWeb(web as Parameters<typeof Readable.fromWeb>[0]);
    node.on('error', reject);
    res.on('error', reject);
    res.on('finish', resolve);
    node.pipe(res);
  });
}
