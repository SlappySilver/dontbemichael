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

test('connecting gives both to everyone but Research, takes every other one away, and settles', () => {
  // Value: protects=one button covers the team and no other service stays reachable; fails_when=an old grant survives, Research gets one, a write skips approval, or saving never settles; why_new=owner 2027-01-01; seam=none
  const old = { connectors: ['HubSpot'], quickbooks: { enabled: true, changes: true }, integrations: { stripe: 'change' }, email: { enabled: false, mailboxes: [], send: false } };
  const cfg = { claudeConnectors, teamGoogle: true, teamGithub, quickbooksClaude: true, connectorsOn: { HubSpot: true }, agentCapabilities: { pam: old } };
  const got = T.teamGrants(cfg, ['god', RESEARCH_ID]);
  assert.deepEqual(got.connectorsOn, { Gmail: true, 'Google Drive': true });
  assert.equal(got.quickbooksClaude, false);
  const both = { connectors: ['Gmail', 'Google Drive'], integrations: { 'github-mcp': 'change' }, github: { repos: [{ repo: 'me/app', mode: 'approval', seen: 'private' }] } };
  assert.deepEqual(got.agentCapabilities, { pam: { email: old.email, ...both }, god: both, [RESEARCH_ID]: {} });
  const saved = { ...cfg, ...got };
  assert.equal(T.teamGrants(saved, ['god', 'pam', RESEARCH_ID]), null, 'nothing left to save');
  assert.deepEqual(C.usableConnectors(saved, 'pam', true).map((c) => c.key).sort(), ['Gmail', 'Google Drive']);
  const off = T.teamGrants({ ...saved, teamGoogle: false, teamGithub: undefined }, []);
  assert.deepEqual(off.agentCapabilities, { pam: { email: old.email }, god: {}, [RESEARCH_ID]: {} });
});

test('Google: the team reads, writes and drafts; what reaches someone or is lost stays with the owner', () => {
  // Value: protects=no email, invite, share or deletion leaves the office by itself; fails_when=a tool name or an argument that reaches people is let through, or an unknown new tool is; why_new=Gmail open to the team; seam=the hook, in email-calendar-switch.test.cjs; no_claim=tools Google renames
  for (const t of ['search_threads', 'get_message', 'create_draft', 'update_draft', 'label_thread', 'create_file', 'update_document', 'append_values', 'get_file_permissions', 'create_event', 'batch_update']) assert.equal(T.googleRefusal(t, {}), null, t);
  for (const t of ['send_message', 'reply', 'forward', 'send_draft', 'trash_thread', 'delete_event', 'share_file', 'request_access', 'respond_to_event', 'create_filter', 'create_permission', 'mark_thread_spam', 'some_future_tool']) assert.ok(T.googleRefusal(t, {}), t);
  for (const input of [{ attendees: [{ email: 'a@b.c' }] }, { attendeeEmails: ['a@b.c'] }, { removedAttendeeEmails: ['a@b.c'] }]) assert.match(T.googleRefusal('create_event', input), /invite/);
  assert.equal(T.googleRefusal('create_event', { attendees: [] }), null);
  assert.match(T.googleRefusal('update_event', { eventId: 'e' }), /notificationLevel/);
  assert.equal(T.googleRefusal('update_event', { eventId: 'e', notificationLevel: 'NONE' }), null);
  const cfg = { claudeConnectors, connectorsOn: { Gmail: true }, agentCapabilities: { pam: { connectors: ['Gmail'] } } };
  assert.equal(C.connectorAccess(cfg, 'pam', 'mcp__claude_ai_Gmail__create_draft', {}, false).ok, true);
  assert.equal(C.connectorAccess(cfg, 'pam', 'mcp__claude_ai_Gmail__send_message', {}, false).ok, false);
});
