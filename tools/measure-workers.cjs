'use strict';
// Measures what one worker costs: a hook run and a status-line run, alone and 8 at once,
// exactly as the worker's settings call them (HiveManager.hookSettings), plus the length of
// the instruction text. Never opens a window: the app exe is only ever run with
// ELECTRON_RUN_AS_NODE=1 (the launcher sets it; this script refuses to run it otherwise).
// Usage: node tools/measure-workers.cjs [--app <exe>] [--label <text>]
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const loadTs = require('../test/load-ts.cjs');
const { HiveManager } = loadTs('src/main/hive.ts');
const { hookShell } = loadTs('src/main/hookShell.ts');

const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const appExe = arg('--app');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'md-measure-'));
const hive = new HiveManager(() => base);
hive.ensureHive();
// The launcher bakes process.execPath (here: plain node). To time the installed app as Node,
// rewrite the launcher the way the app writes it, with the variable set.
if (appExe) {
  const cmd = path.join(base, 'hive', 'bin', 'hive-node.cmd');
  fs.writeFileSync(cmd, `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${appExe}" %*\r\n`);
  if (!fs.readFileSync(cmd, 'utf8').includes('ELECTRON_RUN_AS_NODE=1')) throw new Error('refusing: variable not set');
}
const shim = path.join(base, 'hive', 'bin', 'cth-hook.cjs');
const sock = process.platform === 'win32' ? `\\\\.\\pipe\\md-measure-${process.pid}` : path.join(base, 'm.sock');
const server = net.createServer((c) => { let b = ''; c.on('data', (d) => { b += d; if (b.includes('\n')) c.end('{}'); }); });

const sh = hookShell().shell;
const settings = hive.hookSettings(shim, undefined, [], undefined, [], sh);
const first = settings.hooks.PreToolUse[0].hooks[0];
const statusCmd = settings.statusLine.command;
const bash = process.env.CLAUDE_CODE_GIT_BASH_PATH || 'C:/Program Files/Git/bin/bash.exe';
const payload = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: 'x.txt' }, cwd: base, session_id: 's' });
const statusPayload = JSON.stringify({ context_window: { total_input_tokens: 5000, context_window_size: 200000 } });

function once(cmd, input) {
  return new Promise((resolve) => {
    const t0 = process.hrtime.bigint();
    const env = { ...process.env, AGENT_ID: 'm', HIVE_SOCK: sock, HIVE_HOOK_SEAL: 'x' };
    delete env.ELECTRON_RUN_AS_NODE; // the command itself must set it, as in a real worker
    const ch = process.platform === 'win32' && sh === 'powershell'
      ? spawn('powershell.exe', ['-NoProfile', '-Command', cmd], { env })
      : spawn(process.platform === 'win32' ? bash : '/bin/sh', ['-c', cmd], { env });
    let out = '';
    ch.stdout.on('data', (d) => { out += d; });
    ch.stdin.on('error', () => {});
    ch.stdin.end(input);
    ch.on('close', (code) => resolve({ ms: Number(process.hrtime.bigint() - t0) / 1e6, code, out }));
  });
}
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
async function series(name, cmd, input) {
  const warm = await once(cmd, input);
  const alone = []; for (let i = 0; i < 7; i++) alone.push((await once(cmd, input)).ms);
  const par = []; const codes = [];
  for (let r = 0; r < 3; r++) {
    const rs = await Promise.all(Array.from({ length: 8 }, () => once(cmd, input)));
    par.push(...rs.map((x) => x.ms)); codes.push(...rs.map((x) => x.code));
  }
  console.log(`${arg('--label') || ''} ${name}: alone median ${med(alone).toFixed(0)} ms (min ${Math.min(...alone).toFixed(0)}); 8 at once median ${med(par).toFixed(0)} ms, max ${Math.max(...par).toFixed(0)} ms; exit codes ${[...new Set([warm.code, ...codes])]}; answer ${JSON.stringify(warm.out.slice(0, 40))}`);
}
(async () => {
  await new Promise((r) => server.listen(sock, r));
  console.log('hook command:', first.command);
  console.log('status command:', statusCmd);
  await series('hook (PreToolUse)', first.command, payload);
  await series('status line', statusCmd, statusPayload);
  // Standing instruction text (the part that does not depend on the business; the house rules,
  // memory and knowledge lines are appended per spawn by injectedPrompt on top of this).
  const { michaelInstructions, teamMemberInstructions } = loadTs('src/main/hive.ts');
  const paths = { inbox: '/i', inboxDone: '/d', outbox: '/o', protocol: '/p', hiveRoot: '/h' };
  const biz = { name: 'Acme', city: 'Town' };
  const m = michaelInstructions('Michael', biz, paths), w = teamMemberInstructions('Pat', 'Bookkeeper', 'Michael', biz, paths);
  console.log('instruction text: Michael ' + m.length + ' chars (~' + Math.round(m.length / 4) + ' tokens), a worker ' + w.length + ' chars (~' + Math.round(w.length / 4) + ' tokens) [tokens = chars/4, a guess]');
  server.close();
  fs.rmSync(base, { recursive: true, force: true });
  process.exit(0);
})();
