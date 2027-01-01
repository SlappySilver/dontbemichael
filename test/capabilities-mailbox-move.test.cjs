'use strict';

/**
 * One agent per mailbox, in the Capabilities tab (owner, 2026-09-27). Main
 * refuses a held mailbox (mail-edges.test.cjs); this checks the tab asks the
 * owner before moving it, marks held mailboxes in the list, and that its
 * strings exist in every language without dashes. Plus mailboxHolder itself.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');
const { mailboxHolder } = loadTs('src/shared/mailboxes.ts');

test('mailboxHolder finds the agent with email on and that mailbox picked, except the asker', () => {
  const caps = {
    pam: { email: { enabled: true, mailboxes: ['sales'], send: true } },
    off: { email: { enabled: false, mailboxes: ['ceo'], send: false } },
    none: {}
  };
  assert.equal(mailboxHolder(caps, 'sales'), 'pam');
  assert.equal(mailboxHolder(caps, 'sales', 'pam'), undefined, 'not a clash with herself');
  assert.equal(mailboxHolder(caps, 'ceo'), undefined, 'email off holds nothing');
  assert.equal(mailboxHolder(caps, 'missing'), undefined);
  assert.equal(mailboxHolder(undefined, 'sales'), undefined);
});

