'use strict';

/**
 * Mailboxes and WhatsApp are gone (owner, 2027-01-01: only Google and GitHub).
 * What they saved, passwords included, must leave the computer too: no screen
 * is left to remove it from.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

/** Runs `fn` with the app's data folder in a temp folder. */
function withUserData(fn) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'vo-leftovers-'));
  const electron = require.resolve('electron');
  const before = require.cache[electron];
  require.cache[electron] = { id: electron, filename: electron, loaded: true, exports: { app: { getPath: () => userData }, safeStorage: { isEncryptionAvailable: () => true } } };
  try { fn(userData); } finally {
    if (before) require.cache[electron] = before; else delete require.cache[electron];
    fs.rmSync(userData, { recursive: true, force: true });
  }
}

test('saved mailboxes and WhatsApp leave config.json, in every office, and nothing else does', () => {
  // Value: protects=no address, server or phone number of a removed feature stays; fails_when=only the open part is cleaned, or a neighbour setting goes too
  withUserData((dir) => {
    const office = (name) => ({ home: `/o/${name}`, settings: { businessName: name, mailboxes: [{ address: `${name}@old.test` }], whatsapp: { businessNumber: '+15550100142' } } });
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ officesMigrated: true, notifications: false, mailboxes: [{ address: 'top@old.test' }], offices: { a1: office('one'), b2: office('two') } }));
    fs.mkdirSync(path.join(dir, 'offices', 'b2'), { recursive: true });
    for (const f of ['mail-proposals.json', path.join('offices', 'b2', 'mail-send-journal.json')]) fs.writeFileSync(path.join(dir, f), '[]');
    fs.writeFileSync(path.join(dir, 'offices', 'b2', 'broker-write-journal.json'), '[]');
    loadTs('src/main/config.ts').readConfig();
    const text = fs.readFileSync(path.join(dir, 'config.json'), 'utf8');
    assert.doesNotMatch(text, /old\.test|mailboxes|whatsapp|5550100142/);
    const saved = JSON.parse(text);
    assert.equal(saved.notifications, false);
    assert.equal(saved.offices.b2.settings.businessName, 'two');
    assert.equal(fs.existsSync(path.join(dir, 'mail-proposals.json')), false);
    assert.equal(fs.existsSync(path.join(dir, 'offices', 'b2', 'mail-send-journal.json')), false);
    assert.equal(fs.existsSync(path.join(dir, 'offices', 'b2', 'broker-write-journal.json')), false, 'the other services went too (2027-01-01)');
  });
});

test('their passwords leave the secret store, in every office, and every other secret stays', () => {
  // Value: protects=a live mailbox password nobody can remove; fails_when=an office's own copy is missed, or the Google key goes with it
  withUserData((dir) => {
    const file = path.join(dir, 'integration-secrets.json');
    fs.writeFileSync(file, JSON.stringify({ 'mail:m1': 'x', '@b2/mail:m1': 'x', '@b2/whatsapp:wa': 'x', '@b2/google:1': 'keep', 'int:github-mcp': 'keep', '@b2/int:github-mcp': 'keep', 'int:crm': 'x', '@b2/int:stripe': 'x' }));
    const { dropRemovedSecrets } = loadTs('src/main/secrets.ts');
    dropRemovedSecrets();
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8'))).sort(), ['@b2/google:1', '@b2/int:github-mcp', 'int:github-mcp']);
    // A store that can't be read is left alone, never replaced.
    fs.writeFileSync(file, 'not json');
    dropRemovedSecrets();
    assert.equal(fs.readFileSync(file, 'utf8'), 'not json');
  });
});

test('no rule, tool or screen names a mail tool the app no longer has', () => {
  // Value: protects=the team is never told to call a tool that does not exist; fails_when=a rule brings back save_attachment, attach_files, list_mailboxes or an email: link
  const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  for (const f of ['src/main/hive.ts', 'src/main/hooks.ts', 'src/shared/ownerRequests.ts', 'src/main/index.ts', 'src/main/google.ts']) {
    assert.deepEqual(src(f).match(/save_attachment|attach_files|list_mailboxes|read_by|\]\(email:|`email:|Send on approval/g), null, f);
  }
  const tools = src('resources/md-google-mcp.cjs');
  for (const t of src('src/main/hive.ts').match(/gmail_[a-z_]+/g)) assert.ok(tools.includes(`'${t}'`), `${t} is a real tool`);
});
