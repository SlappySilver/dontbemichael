// Starts the relay on this PC only, for tests. Usage: node relay/local.mjs <port> <secret>
// Needs wrangler: set RELAY_TOOLS to a folder that has node_modules/wrangler (default: this project, after `npm i -D wrangler`).
// Prints "READY ws://127.0.0.1:<port>" when it answers. Stops when this process stops. Also importable: startRelay(port, secret).
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tools = process.env.RELAY_TOOLS || path.resolve(here, '..');

export function startRelay(port, secret) {
  const wrangler = path.join(tools, 'node_modules/wrangler/bin/wrangler.js');
  const state = mkdtempSync(path.join(tmpdir(), 'dbm-relay-'));
  const child = spawn(process.execPath, [wrangler, 'dev', '--config', path.join(here, 'wrangler.jsonc'), '--local',
    '--ip', '127.0.0.1', '--port', String(port), '--persist-to', state, '--var', `RELAY_SECRET:${secret}`],
  { cwd: tools, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  child.on('exit', () => { try { rmSync(state, { recursive: true, force: true }); } catch { /* still held: the system clears it */ } });
  let log = '';
  const ready = new Promise((resolve, reject) => {
    const on = (d) => { log += d; if (/Ready on/.test(log)) resolve(`ws://127.0.0.1:${port}`); };
    child.stdout.on('data', on); child.stderr.on('data', on);
    child.on('exit', (c) => reject(new Error(`relay exited ${c}: ${log.slice(-800)}`)));
    setTimeout(() => reject(new Error('relay start timeout: ' + log.slice(-800))), 50000);
  });
  const stop = () => new Promise((r) => {
    if (child.exitCode !== null) return r();
    child.once('exit', r);
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true });
    else child.kill();
  });
  return { ready, stop, child };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [port, secret] = process.argv.slice(2);
  if (!port || !secret) { console.error('usage: node relay/local.mjs <port> <secret>'); process.exit(2); }
  const r = startRelay(Number(port), secret);
  r.ready.then((u) => console.log('READY', u), (e) => { console.error(String(e)); process.exit(1); });
  process.on('SIGINT', () => r.stop().then(() => process.exit(0)));
}
