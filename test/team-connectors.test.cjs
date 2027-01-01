'use strict';

/**
 * The two connectors (owner, 2027-01-01: "have only simple connectors for
 * google and github"): who has them, what every other MCP call meets, and the
 * broker that adds the GitHub token without ever showing it.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const electron = require.resolve('electron');
require.cache[electron] = require.cache[electron] || { id: electron, filename: electron, loaded: true, exports: { Notification: class { show() {} static isSupported() { return false; } } } };

const T = loadTs('src/shared/teamConnectors.ts');
const { IntegrationBroker } = loadTs('src/main/broker.ts');
const main = fs.readFileSync(path.join(__dirname, '..', 'src/main/index.ts'), 'utf8');

const cfg = {
  google: [{ id: 'g1', email: 'office@example.com', services: ['gmail'], status: 'connected' }],
  teamGithub: { login: 'acme', repos: [{ repo: 'acme/site', visibility: 'private' }, { repo: 'acme/open', visibility: 'public' }] }
};

test('the whole team has Google and GitHub, every GitHub write waits for a card, and Research has neither', () => {
  // Value: protects=who reaches what; fails_when=a member is left out, a repo opens without the card, or Research gets in
  assert.deepEqual(T.githubFor(cfg, 'ana').repos.map((r) => [r.repo, r.seen]), [['acme/site', 'private'], ['acme/open', 'public']]);
  assert.deepEqual(T.connectedServices(cfg, 'ana'), ['Google office@example.com', 'GitHub']);
  assert.equal(T.githubFor(cfg, 'research'), null);
  assert.deepEqual(T.connectedServices(cfg, 'research'), []);
  assert.equal(T.githubFor({}, 'ana'), null);
});

test('every MCP call but the app\'s own three servers is refused, whatever it is named like', () => {
  // Value: protects=no connector of the owner's Claude account or computer is reachable; fails_when=a look-alike name passes or resources can be read
  for (const ok of ['mcp__md-google__gmail_search', 'mcp__md-github__get_me', 'mcp__md-git__git_push']) assert.equal(T.mcpRefusal('ana', ok), null, ok);
  for (const no of ['mcp__claude_ai_Gmail__send', 'mcp__md-googlex__a', 'mcp__md-google', 'mcp__serena__run', 'mcp____x', 'ListMcpResourcesTool', 'ReadMcpResourceTool']) {
    assert.ok(T.isMcpCall(no), no);
    assert.match(T.mcpRefusal('ana', no), /Tell Michael/, no);
  }
  assert.match(T.mcpRefusal(undefined, 'mcp__md-google__gmail_search'), /only for the team/);
});

test('the running hook holds the same rule, and a GitHub call meets the repo rules', async (t) => {
  // Value: protects=the gate on every real call; fails_when=the hook stops asking, or GitHub without the connection passes
  const { HookServer } = loadTs('src/main/hooks.ts');
  const { HiveManager } = loadTs('src/main/hive.ts');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'md-connectors-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const hive = new HiveManager(() => home);
  const inj = await hive.ensureAgent({ id: 'ana', name: 'Ana', provider: 'claude', cwd: home });
  assert.equal(inj.env.ENABLE_CLAUDEAI_MCP_SERVERS, 'false', 'starts without the Claude account\'s connectors');
  assert.ok(inj.args.includes('--strict-mcp-config'), 'and without the owner\'s own servers');
  let now = cfg;
  const hook = new HookServer(hive, () => null, () => ({ harnessHome: home, ...now }));
  hook.github = { visibility: (repo) => (repo === 'acme/open' ? 'public' : 'private'), held: { onHold: () => ({ run: false, reason: 'Waits for the owner.' }), onEnd() {} } };
  const denied = async (tool, input = {}) => (await hook.handle({ agent_id: 'ana', session_id: 's1', hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input, cwd: home }))?.hookSpecificOutput?.permissionDecision === 'deny';
  assert.equal(await denied('mcp__claude_ai_HubSpot__search', {}), true);
  assert.equal(await denied('ListMcpResourcesTool', { server: 'md-git' }), true);
  const read = { owner: 'acme', repo: 'site', path: 'README.md' };
  assert.equal(await denied('mcp__md-github__get_file_contents', read), false);
  assert.equal(await denied('mcp__md-github__get_file_contents', { ...read, owner: 'someone' }), true, 'a repo the account did not list');
  assert.equal(await denied('mcp__md-github__merge_pull_request', { owner: 'acme', repo: 'site', pullNumber: 1 }), true, 'never a merge');
  assert.equal(await denied('mcp__md-github__create_branch', { owner: 'acme', repo: 'site', branch: 'agent/x' }), true, 'a change waits for the owner\'s card');
  now = {};
  assert.equal(await denied('mcp__md-github__get_file_contents', read), true, 'disconnected: refused on the next call');
});

test('the broker adds the GitHub token, never shows it or passes the member\'s own up, and asks the rules first', { timeout: 10_000 }, async (t) => {
  // Value: protects=the owner's GitHub token; fails_when=it comes back in a reply, the member's token goes to GitHub, a refused call is sent, or a member without GitHub gets through
  const sent = [];
  const broker = new IntegrationBroker({
    githubToken: (id) => (id === 'ana' ? 'SECRET-TOKEN' : undefined),
    githubGate: (_id, tool) => (tool === 'merge_pull_request' ? 'Never a merge.' : null),
    fetchImpl: async (url, init) => { sent.push({ url: String(url), headers: init.headers, body: String(init.body ?? '') }); return new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json', 'mcp-session-id': 's' } }); }
  });
  await broker.start();
  t.after(() => broker.stop());
  const ana = broker.grant('pty-a', 'ana'); const bo = broker.grant('pty-b', 'bo');
  const call = (token, body, route = '/github') => new Promise((resolve, reject) => {
    const req = http.request(new URL(route, broker.url()), { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` } }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, text: b + JSON.stringify(res.headers) })); });
    req.on('error', reject); req.end(JSON.stringify(body));
  });
  const tool = (name, id = 1) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: {} } });
  const ok = await call(ana, tool('get_me'));
  assert.equal(ok.status, 200);
  assert.doesNotMatch(ok.text, /SECRET-TOKEN/);
  assert.equal(sent.length, 1);
  assert.equal(new URL(sent[0].url).hostname, 'api.githubcopilot.com');
  assert.equal(sent[0].headers.authorization, 'Bearer SECRET-TOKEN');
  assert.ok(!JSON.stringify(sent).includes(ana), 'the member\'s token stays here');
  assert.match((await call(ana, tool('merge_pull_request'))).text, /Never a merge/);
  assert.match((await call(ana, [tool('get_me', 1), tool('merge_pull_request', 2)])).text, /Never a merge/);
  assert.equal((await call(bo, tool('get_me'))).status, 403);
  assert.equal((await call('made-up', tool('get_me'))).status, 401);
  assert.equal((await call(ana, {}, '/stripe/charges')).status, 404, 'no other service has a route');
  broker.revoke('pty-a');
  assert.equal((await call(ana, tool('get_me'))).status, 401, 'a closed member\'s token is dead');
  assert.equal(sent.length, 1, 'nothing refused was sent');
});

test('connecting or removing either one asks running members to restart', () => {
  // Value: protects=a member started before the connection gets it after one restart, and is asked; fails_when=Google is left out of the comparison again (2027-01-01)
  const sig = main.slice(main.indexOf('const connectorSig = '), main.indexOf('const connectorSig = ') + 500);
  for (const part of [/hasGoogleTools\(cfg, agentId\)/, /githubFor\(cfg, agentId\)/]) assert.match(sig, part);
});
