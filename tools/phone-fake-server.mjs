#!/usr/bin/env node
/**
 * A tiny stand-in for the desktop app's phone server, with a made-up office, to look at
 * and test the phone page without the app. Speaks src/shared/phoneApi.ts.
 *   node tools/phone-fake-server.mjs [port] [dir]     (dir: the built page, default out/main/phone)
 * Pair with code DEMO (the page: /#DEMO). Switches, for trying every state:
 *   POST /__ctl?revoke=1     the PC forgets the phone: the next call answers 401
 *   POST /__ctl?down=1|0     the PC stops / starts answering (connection reset)
 *   POST /__ctl?michael=0|1  Michael's window off / on
 *   POST /__ctl?reset=1      back to the first made-up office
 * Answers: a question on card T3 says "already answered"; the first answer to T4 fails; a message containing "fail" fails once.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function startFake({ port = 8787, dir = path.join(root, 'out/main/phone'), host = '127.0.0.1' } = {}) {
  const TOKEN = 'fake-token-for-testing';
  const ago = (m) => new Date(Date.now() - m * 60_000).toISOString();
  const st = { revoked: false, down: false, michael: true, failedOnce: new Set(), rev: 1, floorSpots: {}, floorPosts: 0 };
  const members = [
    { id: 'god', name: 'Michael', role: 'Runs the office', look: 'michael', live: 'working', doing: 'Reading the morning emails', boss: true },
    { id: 'pam', name: 'Pam', role: 'Front desk', look: 'pam', live: 'working', doing: 'Sorting 4 ceo@ emails', taskTitle: 'Sort the ceo@ inbox', taskId: 'T7' },
    { id: 'kelly', name: 'Kelly', role: 'Customer support', look: 'kelly', live: 'blocked', doing: 'Waiting for your answer on a refund', taskTitle: 'Refund for Northwind Cafe, Invoice #4471', taskId: 'T3' },
    { id: 'dwight', name: 'Dwight', role: 'Sales', look: 'dwight', live: 'working', doing: 'Lakeview Dental follow up', taskTitle: 'Lakeview follow up', taskId: 'T5' },
    { id: 'oscar', name: 'Oscar', role: 'Accounting', look: 'oscar', live: 'waiting', doing: 'Waiting on the bank statement', taskTitle: 'Match September payments', taskId: 'T4' },
    { id: 'ryan', name: 'Ryan', role: 'Marketing', look: 'ryan', live: 'idle', doing: '' },
    { id: 'toby', name: 'Toby', role: 'People', look: 'toby', live: 'paused', doing: '' }
  ];
  const tasks = [
    { id: 'T3', title: 'Refund for Northwind Cafe, Invoice #4471', status: 'blocked', assignee: 'kelly' },
    { id: 'T4', title: 'Match September payments with the bank', status: 'blocked', assignee: 'oscar' },
    { id: 'T5', title: 'Lakeview follow up', status: 'doing', assignee: 'dwight' },
    { id: 'T7', title: 'Sort the ceo@ inbox', status: 'doing', assignee: 'pam' },
    { id: 'T8', title: 'Returns for Maria', status: 'waiting', assignee: 'kelly', waitingOn: 'customer Maria' },
    { id: 'T9', title: 'Weekly LinkedIn post', status: 'todo', assignee: 'ryan' },
    { id: 'T10', title: 'Update the PTO policy draft', status: 'todo', assignee: 'toby' },
    { id: 'T1', title: 'August close', status: 'done', assignee: 'oscar', result: 'Books closed, 2 small differences explained.' },
    { id: 'T2', title: 'Reply to Bayside Books', status: 'done', assignee: 'kelly', result: 'Sent. They accepted the new date.' }
  ];
  let questions = [
    { id: 'T3#0', taskId: 'T3', taskTitle: tasks[0].title, index: 0, q: 'Maria at Northwind Cafe was charged twice for September. Refund $240 or explain it to her?', askedAt: ago(35), from: 'Kelly',
      options: [{ label: 'Refund $240', note: 'Kelly sends the refund today.', recommended: true }, { label: 'Explain, no refund', note: 'Kelly writes to Maria that it was one charge and one hold.' }] },
    { id: 'T4#0', taskId: 'T4', taskTitle: tasks[1].title, index: 0, q: 'Two questions about the bank.', askedAt: ago(120), from: 'Oscar',
      parts: [{ q: 'Which account do the payments land in?', options: [{ label: 'Business checking' }, { label: 'Savings' }] }, { q: 'How far back should I match?' }] }
  ];
  const messages = [
    { id: 'm1', from: 'you', text: 'Michael, how is the day looking?', at: ago(190) },
    { id: 'm2', from: 'michael', text: 'Good. Pam is on the inbox, Dwight is chasing Lakeview, and two questions are waiting for you (Kelly and Oscar).', at: ago(188) }
  ];
  const seenSay = new Set();
  const first = { q: structuredClone(questions), m: structuredClone(messages) };
  const snap = () => ({ rev: String(st.rev), officeName: 'Harbor & Pine', windowOpen: true, michaelRunning: st.michael, members, tasks, questions, messages, floorSpots: st.floorSpots });
  const streams = new Set();
  const push = () => { st.rev++; for (const r of streams) r.write(`data: ${JSON.stringify(snap())}\n\n`); };
  const beat = setInterval(() => { for (const r of streams) r.write(': beat\n\n'); }, 15_000);
  const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  const readBody = (req) => new Promise((ok) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch { ok({}); } }); });
  const MIME = { '.html': 'text/html; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (process.env.FAKE_LOG) console.log(req.method, u.pathname, req.headers.host, req.headers.origin ?? '');
    if (u.pathname === '/__ctl') {
      if (u.searchParams.has('reset')) { questions = structuredClone(first.q); messages.splice(0, messages.length, ...structuredClone(first.m)); st.failedOnce.clear(); seenSay.clear(); st.revoked = false; st.down = false; st.michael = true; st.floorSpots = {}; st.floorPosts = 0; }
      if (u.searchParams.has('revoke')) { st.revoked = true; for (const r of streams) r.destroy(); streams.clear(); }
      if (u.searchParams.has('down')) { st.down = u.searchParams.get('down') === '1'; if (st.down) { for (const r of streams) r.destroy(); streams.clear(); } }
      if (u.searchParams.has('michael')) { st.michael = u.searchParams.get('michael') === '1'; push(); }
      return json(res, 200, { ok: true });
    }
    if (u.pathname === '/__floor') return json(res, 200, { spots: st.floorSpots, posts: st.floorPosts });
    if (st.down) return req.socket.destroy();
    if (u.pathname.startsWith('/api/')) {
      if (u.pathname === '/api/pair') {
        const b = await readBody(req);
        if (b.code !== 'DEMO') return json(res, 400, { ok: false, error: 'bad code' });
        st.revoked = false;
        return json(res, 200, { ok: true, token: TOKEN });
      }
      if (st.revoked || req.headers.authorization !== `Bearer ${TOKEN}`) return json(res, 401, { ok: false });
      if (u.pathname === '/api/state') return json(res, 200, snap());
      if (u.pathname === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
        res.write(`data: ${JSON.stringify(snap())}\n\n`);
        streams.add(res); req.on('close', () => streams.delete(res));
        return;
      }
      if (u.pathname === '/api/floor') {
        const b = await readBody(req);
        st.floorPosts = (st.floorPosts ?? 0) + 1;
        if (typeof b.spot !== 'string' || !Number.isInteger(b.x) || !Number.isInteger(b.y)) return json(res, 400, { ok: false });
        st.floorSpots = { ...st.floorSpots, [b.spot]: { x: b.x, y: b.y } }; push();
        return json(res, 200, { ok: true });
      }
      if (u.pathname === '/api/leave') { st.revoked = true; return json(res, 200, { ok: true }); }
      if (u.pathname === '/api/say') {
        const b = await readBody(req);
        if (!b.id || !b.text) return json(res, 400, { ok: false });
        if (/fail/i.test(b.text) && !st.failedOnce.has(b.id)) { st.failedOnce.add(b.id); return json(res, 500, { ok: false, error: 'try again' }); }
        if (seenSay.has(b.id)) return json(res, 200, { ok: true, duplicate: true });
        seenSay.add(b.id);
        messages.push({ id: 'p' + b.id, from: 'you', text: b.text, at: new Date().toISOString() });
        push();
        setTimeout(() => { messages.push({ id: 'r' + b.id, from: 'michael', text: 'Got it. I will take care of that.', at: new Date().toISOString() }); push(); }, 1500);
        return json(res, 200, { ok: true });
      }
      if (u.pathname === '/api/answer') {
        const b = await readBody(req);
        const q = questions.find((x) => x.id === b.questionId);
        if (!q) return json(res, 200, { ok: false, already: true });
        if (q.taskId === 'T3' && b.note === 'stale') return json(res, 200, { ok: false, already: true });
        if (q.taskId === 'T4' && !st.failedOnce.has('ans')) { st.failedOnce.add('ans'); return json(res, 500, { ok: false }); }
        questions = questions.filter((x) => x !== q);
        push();
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { ok: false });
    }
    const file = path.join(dir, u.pathname === '/' ? 'index.html' : u.pathname);
    if (!file.startsWith(dir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(port, host, () => ok({ port: server.address().port, close: () => { clearInterval(beat); for (const r of streams) r.destroy(); server.close(); }, st })));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const s = await startFake({ port: Number(process.argv[2] ?? 8787), dir: process.argv[3] ? path.resolve(process.argv[3]) : undefined });
  console.log(`fake phone server on http://127.0.0.1:${s.port}/#DEMO`);
}
