'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');
const { fitWithin } = loadTs('src/main/windowFit.ts');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('the smallest window still fits a small laptop screen', () => {
  // Value: protects=the message box at the bottom on a 150% laptop; fails_when=the minimum is taller than the screen's free area
  assert.deepEqual(fitWithin({ width: 1280, height: 800 }, [{ width: 2560, height: 1392 }]), { width: 1280, height: 800 });
  assert.deepEqual(fitWithin({ width: 1280, height: 800 }, [{ width: 2560, height: 1392 }, { width: 1280, height: 672 }]), { width: 1280, height: 672 });
  assert.match(read('src/main/index.ts'), /minWidth: min\.width,\s+minHeight: min\.height/);
});

test('hint text takes the quiet text colour, and the page may contact nobody', () => {
  // Value: protects=readable hints in dark mode and a closed page; fails_when=the browser's own grey or an outside address returns
  assert.match(read('src/renderer/src/design/global.css'), /::placeholder \{ color: var\(--cth-ink-3\); opacity: 1; \}/);
  const csp = /Content-Security-Policy" content="([^"]+)"/.exec(read('src/renderer/index.html'))[1];
  assert.match(csp, /connect-src 'self';/);
  assert.doesNotMatch(csp, /https?:|wss?:|mediastream/);
});
