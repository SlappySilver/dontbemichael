'use strict';
/**
 * readAgentUsage incremental-cache tests. Self-contained, no framework — run
 * with `node test/transcript-usage.test.cjs` (mirrors test/breaker.test.cjs).
 * transcript.ts + its dependency pricing.ts are transpiled with the bundled
 * `typescript` compiler.
 *
 * The breaker/cost beat calls readAgentUsage every ~30s per agent (transcript
 * fallback); it used to re-read and re-JSON.parse EVERY transcript in the
 * project dir each call. These tests pin the cached implementation to the same
 * observable results across appends, partial writes, rewrites, and session
 * filters — correctness of the incremental path, not just speed.
 */

require('./scratch.cjs');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ts = require('typescript');

// Sandbox HOME so projectDir() maps into a throwaway dir, never the user's
// real ~/.claude/projects. os.homedir() reads $HOME/$USERPROFILE per call.
const FAKE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'home-'));
process.env.HOME = FAKE_HOME;
process.env.USERPROFILE = FAKE_HOME;

const SRC = path.join(__dirname, '..', 'src', 'main');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'transcript-'));
for (const name of ['pricing', 'transcript']) {
  const js = ts.transpileModule(fs.readFileSync(path.join(SRC, `${name}.ts`), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true }
  }).outputText;
  fs.writeFileSync(path.join(out, `${name}.js`), js, 'utf8');
}
const { readAgentUsage, projectDir, __setUsageReadChunkForTest } = require(path.join(out, 'transcript.js'));

/** A fake cwd whose projectDir we can write transcripts into. */
function makeProject() {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-'));
  const dir = projectDir(cwd);
  fs.mkdirSync(dir, { recursive: true });
  return { cwd, dir };
}

function rec(output, opts = {}) {
  // sessionId: null omits the field entirely (a record no filtered query owns).
  const r = {
    type: 'assistant',
    message: {
      model: opts.model ?? 'claude-haiku-4-5',
      usage: {
        input_tokens: opts.input ?? 10,
        output_tokens: output,
        cache_read_input_tokens: opts.cacheRead ?? 0,
        cache_creation_input_tokens: opts.cacheWrite ?? 0
      }
    }
  };
  if (opts.sessionId !== null) r.sessionId = opts.sessionId ?? 's1';
  if (opts.id) { r.message.id = opts.id; r.requestId = opts.requestId ?? `req_${opts.id}`; }
  return JSON.stringify(r);
}

/** One API response as Claude Code writes it: a line per content block, each
 *  repeating the response's id, requestId and full usage. */
function response(id, output, blocks = 3, opts = {}) {
  return Array.from({ length: blocks }, () => rec(output, { ...opts, id }) + '\n').join('');
}

let failures = 0;
function test(name, fn) {
  try { fn(); console.log(`  ok  ${name}`); }
  catch (e) { failures++; console.error(`FAIL  ${name}\n      ${e.message}`); }
}

test('sums usage across records and files', () => {
  const { cwd, dir } = makeProject();
  fs.writeFileSync(path.join(dir, 'a.jsonl'), rec(100) + '\n' + rec(200) + '\n');
  fs.writeFileSync(path.join(dir, 'b.jsonl'), rec(50) + '\n');
  const u = readAgentUsage(cwd);
  assert.equal(u.outputTokens, 350);
  assert.equal(u.inputTokens, 30);
  assert.ok(u.estimatedCostUsd > 0);
});

test('appended records are picked up (incremental tail parse)', () => {
  const { cwd, dir } = makeProject();
  const f = path.join(dir, 'a.jsonl');
  fs.writeFileSync(f, rec(100) + '\n');
  assert.equal(readAgentUsage(cwd).outputTokens, 100); // primes the cache
  fs.appendFileSync(f, rec(25) + '\n' + rec(75) + '\n');
  assert.equal(readAgentUsage(cwd).outputTokens, 200);
});

test('repeat reads with no change are stable', () => {
  const { cwd, dir } = makeProject();
  fs.writeFileSync(path.join(dir, 'a.jsonl'), rec(100) + '\n');
  const a = readAgentUsage(cwd);
  const b = readAgentUsage(cwd);
  assert.deepEqual(b, a);
});

test('a partial trailing line is not counted until completed', () => {
  const { cwd, dir } = makeProject();
  const f = path.join(dir, 'a.jsonl');
  const full = rec(500);
  fs.writeFileSync(f, rec(100) + '\n' + full.slice(0, 40)); // torn mid-write
  assert.equal(readAgentUsage(cwd).outputTokens, 100);
  fs.appendFileSync(f, full.slice(40) + '\n'); // writer finishes the line
  assert.equal(readAgentUsage(cwd).outputTokens, 600, 'completed line counts exactly once');
});

test('a byte that is not UTF-8 does not push the next read into a line', () => {
  const { cwd, dir } = makeProject();
  const f = path.join(dir, 'a.jsonl');
  // A tool result with a raw 0xFF byte decodes to U+FFFD, which is 3 bytes.
  const odd = Buffer.concat([Buffer.from('{"type":"user","text":"'), Buffer.from([0xff]), Buffer.from('"}\n')]);
  fs.writeFileSync(f, Buffer.concat([odd, Buffer.from(rec(100) + '\n')]));
  assert.equal(readAgentUsage(cwd).outputTokens, 100);
  fs.appendFileSync(f, rec(200) + '\n');
  assert.equal(readAgentUsage(cwd).outputTokens, 300, 'the appended record is read whole');
});

test('a rewritten (shrunk) file is re-parsed from scratch', () => {
  const { cwd, dir } = makeProject();
  const f = path.join(dir, 'a.jsonl');
  fs.writeFileSync(f, rec(100) + '\n' + rec(200) + '\n');
  assert.equal(readAgentUsage(cwd).outputTokens, 300);
  fs.writeFileSync(f, rec(40) + '\n'); // smaller rewrite
  assert.equal(readAgentUsage(cwd).outputTokens, 40);
});

test('a deleted file drops out of the totals', () => {
  const { cwd, dir } = makeProject();
  fs.writeFileSync(path.join(dir, 'a.jsonl'), rec(100) + '\n');
  fs.writeFileSync(path.join(dir, 'b.jsonl'), rec(50) + '\n');
  assert.equal(readAgentUsage(cwd).outputTokens, 150);
  fs.rmSync(path.join(dir, 'b.jsonl'));
  assert.equal(readAgentUsage(cwd).outputTokens, 100);
});

test('sessionId filter sums only that session, incrementally too', () => {
  const { cwd, dir } = makeProject();
  const f = path.join(dir, 'a.jsonl');
  fs.writeFileSync(f, rec(100, { sessionId: 's1' }) + '\n' + rec(999, { sessionId: 's2' }) + '\n');
  assert.equal(readAgentUsage(cwd, { sessionId: 's1' }).outputTokens, 100);
  fs.appendFileSync(f, rec(11, { sessionId: 's1' }) + '\n' + rec(888, { sessionId: 's2' }) + '\n');
  assert.equal(readAgentUsage(cwd, { sessionId: 's1' }).outputTokens, 111);
  assert.equal(readAgentUsage(cwd, { sessionId: 's2' }).outputTokens, 1887);
  assert.equal(readAgentUsage(cwd).outputTokens, 1998, 'unfiltered still sums everything');
});

/* The test above asserts the filtered path on outputTokens alone. Every OTHER
 * field is what the cost ledger and the per-agent token cap actually read, and
 * a field that lands in the unfiltered total but not in the session bucket is
 * invisible to an outputTokens assertion — the totals still look right, only
 * the per-agent numbers are silently short, and nothing else contradicts them.
 * One file, two sessions, distinct models and distinct cache read/write counts
 * so a swap between them cannot cancel out. */
test('filtered totals carry every field, not just output tokens', () => {
  const { cwd, dir } = makeProject();
  fs.writeFileSync(path.join(dir, 'a.jsonl'),
    rec(100, { sessionId: 's1', model: 'claude-haiku-4-5', input: 7, cacheRead: 3, cacheWrite: 5 }) + '\n' +
    rec(200, { sessionId: 's2', model: 'claude-opus-4-8', input: 9, cacheRead: 11, cacheWrite: 13 }) + '\n');

  const s1 = readAgentUsage(cwd, { sessionId: 's1' });
  const s2 = readAgentUsage(cwd, { sessionId: 's2' });
  const all = readAgentUsage(cwd);
  const fields = (u) => [u.inputTokens, u.outputTokens, u.cacheReadTokens, u.cacheWriteTokens];

  assert.deepEqual(fields(s1), [7, 100, 3, 5], 's1 bucket');
  assert.deepEqual(fields(s2), [9, 200, 11, 13], 's2 bucket');
  assert.deepEqual(fields(all), [16, 300, 14, 18], 'unfiltered sums both');

  // Each session is priced by its OWN model, and the split is exhaustive.
  assert.equal(s1.model, 'claude-haiku-4-5');
  assert.equal(s2.model, 'claude-opus-4-8');
  assert.ok(s1.estimatedCostUsd > 0 && s2.estimatedCostUsd > 0, 'each session is priced');
  assert.ok(Math.abs(s1.estimatedCostUsd + s2.estimatedCostUsd - all.estimatedCostUsd) < 1e-12,
    'filtered costs sum to the unfiltered cost');
});

/* A record with no sessionId belongs to no session bucket: it counts toward the
 * unfiltered total and toward no filtered one. Same answer as the pre-cache
 * code, which skipped it on a filtered query — pinned so the equivalence
 * survives someone bucketing it under '' or under the last id seen. */
test('a record with no sessionId lands only in the unfiltered total', () => {
  const { cwd, dir } = makeProject();
  fs.writeFileSync(path.join(dir, 'a.jsonl'),
    rec(100, { sessionId: 's1' }) + '\n' + rec(400, { sessionId: null }) + '\n');
  assert.equal(readAgentUsage(cwd, { sessionId: 's1' }).outputTokens, 100);
  assert.equal(readAgentUsage(cwd).outputTokens, 500);
});

test('malformed lines and non-assistant records are skipped', () => {
  const { cwd, dir } = makeProject();
  fs.writeFileSync(path.join(dir, 'a.jsonl'),
    'not json\n' + JSON.stringify({ type: 'user' }) + '\n' + rec(70) + '\n\n');
  assert.equal(readAgentUsage(cwd).outputTokens, 70);
});

test('model is the last one seen (per current semantics)', () => {
  const { cwd, dir } = makeProject();
  fs.writeFileSync(path.join(dir, 'a.jsonl'),
    rec(1, { model: 'claude-haiku-4-5' }) + '\n' + rec(2, { model: 'claude-opus-4-8' }) + '\n');
  assert.equal(readAgentUsage(cwd).model, 'claude-opus-4-8');
});

test('a response written as one line per content block counts once', () => {
  const { cwd, dir } = makeProject();
  fs.writeFileSync(path.join(dir, 'a.jsonl'), response('msg_1', 500, 3, { cacheRead: 20000 }));
  const u = readAgentUsage(cwd);
  assert.equal(u.outputTokens, 500, 'not 1500');
  assert.equal(u.cacheReadTokens, 20000, 'not 60000');
  assert.equal(u.inputTokens, 10);
  const single = makeProject();
  fs.writeFileSync(path.join(single.dir, 'a.jsonl'), rec(500, { id: 'msg_1', cacheRead: 20000 }) + '\n');
  assert.equal(u.estimatedCostUsd, readAgentUsage(single.cwd).estimatedCostUsd, 'priced once too');
});

test('blocks of one response split across two reads still count once', () => {
  const { cwd, dir } = makeProject();
  const f = path.join(dir, 'a.jsonl');
  fs.writeFileSync(f, response('msg_1', 500, 1));
  assert.equal(readAgentUsage(cwd).outputTokens, 500); // primes the cache mid-response
  fs.appendFileSync(f, response('msg_1', 500, 2) + response('msg_2', 40, 2));
  assert.equal(readAgentUsage(cwd).outputTokens, 540);
  fs.writeFileSync(f, response('msg_1', 500, 2)); // a rewrite re-parses from scratch
  assert.equal(readAgentUsage(cwd).outputTokens, 500, 'a from-scratch parse forgets the old responses');
});

test('distinct responses each count, and the session buckets match', () => {
  const { cwd, dir } = makeProject();
  fs.writeFileSync(path.join(dir, 'a.jsonl'),
    response('msg_1', 100, 2, { sessionId: 's1' }) +
    response('msg_2', 200, 3, { sessionId: 's1' }) +
    response('msg_3', 7, 2, { sessionId: 's2' }) +
    rec(1000, { id: 'msg_1', requestId: 'req_other', sessionId: 's1' }) + '\n');
  assert.equal(readAgentUsage(cwd, { sessionId: 's1' }).outputTokens, 1300, 'same message id under another request is another response');
  assert.equal(readAgentUsage(cwd, { sessionId: 's2' }).outputTokens, 7);
  assert.equal(readAgentUsage(cwd).outputTokens, 1307);
});

test('missing project dir yields zeros', () => {
  const u = readAgentUsage('/nonexistent/cwd/for/testing');
  assert.equal(u.outputTokens, 0);
  assert.equal(u.estimatedCostUsd, 0);
});

/** Run `fn` with new bytes read `bytes` at a time, then put the default back. */
function withChunk(bytes, fn, lineMax) {
  __setUsageReadChunkForTest(bytes, lineMax);
  try { fn(); } finally { __setUsageReadChunkForTest(8 * 1024 * 1024); }
}

test('new bytes are read in chunks, and lines across a chunk edge count once', () => {
  withChunk(300, () => {
    const { cwd, dir } = makeProject();
    const f = path.join(dir, 'a.jsonl');
    let text = '';
    for (let i = 1; i <= 40; i++) text += rec(i, { id: `msg_${i}` }) + '\n';
    fs.writeFileSync(f, text);
    assert.equal(readAgentUsage(cwd).outputTokens, 820, 'all 40 records, none twice');
    fs.appendFileSync(f, rec(1000, { id: 'msg_41' }) + '\n' + rec(5).slice(0, 30));
    assert.equal(readAgentUsage(cwd).outputTokens, 1820, 'the torn tail waits');
  });
});

test('a line longer than a chunk is still read whole', () => {
  withChunk(64, () => {
    const { cwd, dir } = makeProject();
    const f = path.join(dir, 'a.jsonl');
    const long = JSON.stringify({ type: 'user', text: 'x'.repeat(5000) });
    fs.writeFileSync(f, rec(100) + '\n' + long + '\n' + rec(200) + '\n');
    assert.equal(readAgentUsage(cwd).outputTokens, 300);
    fs.appendFileSync(f, long + '\n' + rec(400) + '\n');
    assert.equal(readAgentUsage(cwd).outputTokens, 700);
  });
});

test('a line too long to parse is stepped over, and the records after it count', () => {
  withChunk(64, () => {
    const { cwd, dir } = makeProject();
    const f = path.join(dir, 'a.jsonl');
    const huge = JSON.stringify({ type: 'user', text: 'x'.repeat(20000) });
    fs.writeFileSync(f, rec(100) + '\n' + huge.slice(0, 9000));
    assert.equal(readAgentUsage(cwd).outputTokens, 100, 'its end is not written yet: wait');
    fs.appendFileSync(f, huge.slice(9000) + '\n' + rec(200) + '\n');
    assert.equal(readAgentUsage(cwd).outputTokens, 300);
    fs.appendFileSync(f, rec(400) + '\n');
    assert.equal(readAgentUsage(cwd).outputTokens, 700, 'and the offset keeps moving after it');
  }, 1024);
});

process.exit(failures ? 1 : 0);
