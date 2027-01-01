'use strict';

/**
 * Email reaches the team only through the mailboxes connected in the app (owner,
 * 2026-10-30). A mailbox on the Claude account is never offered, never on and
 * always denied, whatever an older install saved for it.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const C = loadTs('src/shared/claudeConnectors.ts');

const list = [
  { key: 'Gmail', url: 'u1', status: 'connected' },
  { key: 'Microsoft Outlook', url: 'u2', status: 'connected' },
  { key: 'HubSpot', url: 'u3', status: 'connected' },
  { key: 'Google Calendar', url: 'u4', status: 'connected' }
];
const saved = {
  claudeConnectors: { list },
  connectorsOn: { Gmail: true, 'Microsoft Outlook': true, HubSpot: true },
  agentCapabilities: { pam: { connectors: ['Gmail', 'Microsoft Outlook', 'HubSpot'] }, kelly: { connectors: ['Gmail'] } }
};

test('a mailbox connector is told from one that only sounds like it', () => {
  // Value: protects=every mailbox a Claude account can hold is caught and nothing else is; fails_when=a provider's name slips through, or a marketing or calendar connector is hidden from the owner; why_new=owner 2026-10-30; seam=none; no_claim=connector names Anthropic adds later that do not read as mail
  for (const k of ['Gmail', ' gmail ', 'Outlook', 'Microsoft Outlook', 'Outlook Mail', 'Yahoo Mail', 'Proton Mail', 'iCloud Mail', 'Fastmail']) assert.ok(C.isMailConnectorKey(k), k);
  for (const k of ['Mailchimp', 'Google Calendar', 'Google Drive', 'HubSpot', 'Intuit QuickBooks', 'Claude Docs', 'Outlook Calendar']) assert.ok(!C.isMailConnectorKey(k), k);
});

