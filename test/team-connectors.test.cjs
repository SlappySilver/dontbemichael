'use strict';

/** Google and GitHub, for the whole team, and nothing else (owner, 2027-01-01). */

const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');

const T = loadTs('src/shared/teamConnectors.ts');
const C = loadTs('src/shared/claudeConnectors.ts');
const { RESEARCH_ID } = loadTs('src/shared/research.ts');

const claudeConnectors = { list: ['Gmail', 'Google Drive', 'HubSpot', 'Intuit QuickBooks'].map((key) => ({ key, status: 'connected' })), servers: [] };
const teamGithub = { login: 'me', repos: [{ repo: 'me/app', visibility: 'private' }] };

test('GitHub goes to everyone but Research, takes every other one away, and settles', () => {
  // Value: protects=one button covers the team and no other service stays reachable; fails_when=an old grant survives, Research gets one, a write skips approval, or saving never settles; why_new=owner 2027-01-01; seam=none
  const old = { connectors: ['HubSpot', 'Gmail'], google: { g1: { drive: 'read' } }, quickbooks: { enabled: true, changes: true }, integrations: { stripe: 'change' }, email: { enabled: false, mailboxes: [], send: false } };
  const cfg = { claudeConnectors, teamGithub, quickbooksClaude: true, connectorsOn: { HubSpot: true }, agentCapabilities: { pam: old } };
  const got = T.teamGrants(cfg, ['god', RESEARCH_ID]);
  assert.deepEqual(got.connectorsOn, {});
  assert.equal(got.quickbooksClaude, false);
  const both = { integrations: { 'github-mcp': 'change' }, github: { repos: [{ repo: 'me/app', mode: 'approval', seen: 'private' }] } };
  assert.deepEqual(got.agentCapabilities, { pam: { email: old.email, ...both }, god: both, [RESEARCH_ID]: {} });
  const saved = { ...cfg, ...got };
  assert.equal(T.teamGrants(saved, ['god', 'pam', RESEARCH_ID]), null, 'nothing left to save');
  assert.deepEqual(C.usableConnectors(saved, 'pam', true).map((c) => c.key).sort(), []);
  const off = T.teamGrants({ ...saved, teamGithub: undefined }, []);
  assert.deepEqual(off.agentCapabilities, { pam: { email: old.email }, god: {}, [RESEARCH_ID]: {} });
});

test('Gmail on the Claude account stays shut: mail is the app\'s own sign in', () => {
  const cfg = { claudeConnectors, connectorsOn: { Gmail: true }, agentCapabilities: { pam: { connectors: ['Gmail'] } } };
  assert.match(C.connectorAccess(cfg, 'pam', 'mcp__claude_ai_Gmail__create_draft', {}, false).reason, /gmail_search/);
});
