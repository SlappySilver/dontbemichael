'use strict';

/** What the README promises: this copy's own downloads, and only what the app does. */

const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const readme = read('README.md');

test('the README offers this copy, never the original project\'s installer, and credits it', () => {
  // Value: protects=people get this app, and its first author keeps the credit; fails_when=a download or clone link names another repo, or the credit goes
  const { REPO_URL } = loadTs('src/shared/version.ts');
  assert.ok(readme.includes(`[Download for Windows](${REPO_URL}/releases/latest)`));
  assert.ok(readme.includes(`git clone ${REPO_URL}.git`));
  assert.doesNotMatch(readme, /agentvivekkumar\/dontbemichael\/releases/);
  assert.match(readme, /changed version of\s+\[Don't Be Michael\]/);
  assert.match(readme, /Run anyway/, 'the installer is unsigned');
});

test('the README and the privacy page name only what the app still does', () => {
  // Value: protects=nobody is promised a removed feature or told the app reports on them; fails_when=one comes back into the two pages
  for (const file of ['README.md', 'TELEMETRY.md']) {
    assert.doesNotMatch(read(file), /whatsapp|mailbox|webhook|slack|quickbooks|get featured|case stud|auto.?update|DO_NOT_TRACK/i, file);
    assert.match(read(file), /sends no usage data and no failure reports/, file);
  }
});

test('what holds only on a Mac says so, and Windows states its limit', () => {
  const claims = readme.split(/\n\s*\n/).filter((p) => /\bsandbox\b/i.test(p));
  assert.ok(claims.length);
  for (const p of claims) assert.match(p, /on a Mac/i, p);
  assert.match(readme.replace(/\s+/g, ' '), /On Windows, the app checks Claude's file tools, but shell commands are not limited yet\./);
  assert.doesNotMatch(readme, /\b(Mac|macOS)(['’]s)?\s+keychain/i);
});

test('the privacy page says the phone is not encrypted at home', () => {
  // Value: protects=an owner on a shared Wi-Fi knows it can be read; fails_when=the page claims encryption everywhere again
  assert.match(read('TELEMETRY.md'), /on your home Wi-Fi they go straight across it without encryption/);
});
