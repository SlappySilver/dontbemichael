'use strict';
/**
 * Close office is a button of its own in the top bar (owner, 2026-12-01: a
 * business owner could not find how to quit; it hid in the clock pill's menu,
 * and the pill itself went: Office open told the owner nothing).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

test('Close office is in the menu by name, and quits like Cmd-Q', () => {
  // Value: protects=an owner can find how to close the office (owner, 2026-12-31: one menu, simple first); fails_when=it leaves the menu, loses its words or stops taking the quit path; why_new=simple first; seam=none
  const menu = read('src/renderer/src/shell/AppMenu.tsx');
  assert.match(menu, /label: t\('shell\.closeOffice'\), run: \(\) => \{ void window\.cth\.requestQuit\(\); \}/);
  assert.match(read('src/renderer/src/shell/TopBar.tsx'), /<AppMenu /);
  assert.equal(JSON.parse(read('src/renderer/src/i18n/locales/en.json')).shell.closeOffice, 'Close office');
});

test('the Office schedule stays one click away, from the bottom bar Next chip', () => {
  assert.match(read('src/renderer/src/shell/BottomBar.tsx'), /const open = \(\) => \{[^}]*requestCommandCenterTab\('triggers'\);/);
});
