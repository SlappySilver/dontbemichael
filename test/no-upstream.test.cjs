'use strict';

/**
 * Nothing in the app, its build, or this repo's GitHub setup points at the
 * upstream munder-difflin project (owner, 2026-09-24) or at Don't Be Michael's own copy: not updates, not
 * fetched content, not links, not the URL scheme its website uses, not its
 * funding page. Credit for the fork stays in README.md, which is not scanned.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const UPSTREAM = /chaitanyagiri|munderdiffl\.in|girichaitanya|agentvivekkumar\/|munderdifflinfund|discord\.gg\/SEDzP5ZPk5/i;

function files(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) return files(rel);
    return /\.(ts|tsx|cjs|mjs|js|json|yml|yaml|md|html|txt)$/.test(e.name) ? [rel] : [];
  });
}

test('no file the app ships or builds from points upstream', () => {
  const scanned = [
    ...files('src'), ...files('resources'), ...files('scripts'), ...files('tools'), ...files('.github'),
    'electron-builder.yml', 'electron.vite.config.ts', 'package.json', 'SECURITY.md', 'TELEMETRY.md'
  ];
  assert.ok(scanned.length > 300, `sanity: ${scanned.length} files`);
  for (const f of scanned) {
    const hit = read(f).split('\n').findIndex((l) => UPSTREAM.test(l));
    assert.equal(hit, -1, `${f}:${hit + 1} points at the upstream project`);
  }
});

test('nothing the app fetches, opens or is built from leads to the original makers\' copy', () => {
  // Value: protects=the model list, What's new and Report a problem are this copy's own; fails_when=an address of the original project comes back anywhere in the app
  const files = ['src', 'resources'].flatMap((d) => fs.readdirSync(path.join(root, d), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(tsx?|cjs|json|md|html)$/.test(e.name)).map((e) => path.join(e.parentPath ?? e.path, e.name)));
  assert.ok(files.length > 300, 'the whole app was read');
  const hits = [...files, path.join(root, 'electron-builder.yml')].filter((f) => /github(usercontent)?\.com\/(agentvivekkumar|munderdifflin)|vivekkumar\.ai|austinasianchamber/i.test(fs.readFileSync(f, 'utf8')));
  assert.deepEqual(hits.map((f) => path.relative(root, f)), []);
  const { REPO_URL, REPO_BRANCH } = loadTs('src/shared/version.ts');
  assert.equal(REPO_URL, 'https://github.com/SlappySilver/dontbemichael');
  assert.ok(loadTs('src/main/modelCatalog.ts').CATALOG_URL.endsWith(`/${REPO_BRANCH}/docs/model-catalog.json`));
  assert.ok(fs.existsSync(path.join(root, 'docs/model-catalog.json')), 'the file it fetches is in the repo');
  assert.match(read('electron-builder.yml'), /^publish: null\r?$/m, 'the package carries no update address');
});

test('the phone app and the page it shows call the program by its own name', () => {
  // Value: protects=an owner whose PC is out of reach is told to open a program that exists; fails_when=an old name comes back on a phone screen
  for (const f of [...files('android/app/src/main'), ...files('src/phone')].concat('android/app/src/main/java/com/dontbemichael/phone/MainActivity.java')) {
    assert.doesNotMatch(read(f), /Don('|’|\\u2019)t Be Michael/, f);
  }
  assert.match(read('android/app/src/main/java/com/dontbemichael/phone/MainActivity.java'), /on with Virtual Office open/);
});
