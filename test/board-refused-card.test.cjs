'use strict';

/**
 * A card the app could not put on the board, because tasks.json could not be
 * read at that moment, is not lost without a word. The First task handler and
 * the mailbox card live in the app's main file, which a test cannot load, so
 * these pin the source.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'index.ts'), 'utf8');

test('a First task that cannot go on the board is reported as not done, and the owner is told', () => {
  // Value: protects=the words the owner typed; fails_when=the handler answers ok, as it does when there is nothing to send, so the caller drops them; why_new=review of a strict board read; seam=source pin for the handler
  const handler = main.slice(main.indexOf("ipcMain.handle('hive:firstTask'"), main.indexOf('/** The digest an answer is recorded by'));
  const retry = handler.slice(handler.indexOf('first.card.id = `${first.card.id}-'));
  assert.match(retry, /if \(!hive\.addTask\(first\.card\)\) \{\n\s+ownerToast\(michaelName\(\), /);
  assert.match(retry, /return \{ ok: false, error: 'the board cannot be read' \};/);
  assert.doesNotMatch(retry.slice(0, retry.indexOf('hive.send(')), /sent: false/, 'not the answer for nothing to send');
});
