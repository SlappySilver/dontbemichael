'use strict';

/**
 * Gmail and Google Workspace connect the same way, so Add a mailbox shows one
 * tile, "Gmail or GSuite" (owner, 2026-10-26; GSuite is the owner's word for
 * Google Workspace). Mailboxes saved as Google Workspace keep working with no
 * data change: the value stays valid, and Fix opens them on the Google tile.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const { PROVIDER_ORDER, PROVIDER_PRESETS, googleLabel, isGoogleProvider } = loadTs('src/shared/mailboxes.ts');
const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');

test('one Google tile; a mailbox saved as Google Workspace still has its servers', () => {
  // Value: protects=one tile for both Google products, and saved Workspace mailboxes still save, read and send; fails_when=the second tile returns or the stored value loses its preset (mail.ts saves look up presets[provider]); why_new=list change; seam=none; no_claim=a live Gmail login (hand check)
  assert.deepEqual(PROVIDER_ORDER, ['gmail', 'icloud', 'yahoo', 'zoho', 'other']);
  assert.deepEqual(PROVIDER_PRESETS['google-workspace'].imap, PROVIDER_PRESETS.gmail.imap, 'same servers');
  assert.deepEqual(PROVIDER_PRESETS['google-workspace'].smtp, PROVIDER_PRESETS.gmail.smtp);
  assert.ok(isGoogleProvider('gmail') && isGoogleProvider('google-workspace') && !isGoogleProvider('zoho'));
  assert.match(read('src/main/mail.ts'), /if \(rec\.provider !== 'gmail' && rec\.provider !== 'google-workspace'\) \{/, 'Gmail files Sent itself, for both');
});

