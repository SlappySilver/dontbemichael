'use strict';

/**
 * Giving a member a mailbox (owner, 2026-10-30, docs/designs/mailbox-choice.md):
 * new owners could not tell "Watch the inbox" from "Send only". The choice now
 * says what the member will do, on the screen, and Only send is greyed until
 * someone reads the inbox.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const tab = read('src/renderer/src/components/CapabilitiesTab.tsx');
const panel = tab.slice(tab.indexOf(') : adding ? ('), tab.indexOf('Nothing left to add'));

test('a greyed row dims its name, never the reason the owner has to read', () => {
  // Value: protects=the reason stays readable; fails_when=the whole row dims again and the reason falls below 4.5:1; why_new=design review pass 5; seam=source pin; no_claim=colours in every theme
  const rows = tab.slice(tab.indexOf('if (o.disabled) {'), tab.indexOf('return (\n          <button'));
  assert.match(rows, /fontWeight: 500, opacity: 0\.55 \}\}>\{o\.label\}/);
  assert.match(rows, /\{o\.desc && <span style=\{\{ display: 'block', \.\.\.hint \}\}>\{o\.desc\}<\/span>\}/);
  assert.doesNotMatch(rows, /row\.borderTop, opacity/);
});

