'use strict';

/**
 * See the original a document was made from (docs/designs/source-attachments.md,
 * owner 2026-11-05): team members' documents link their source, a file tab
 * makes those links open, and the owner opens an email's attachments from its
 * tab, held to save_attachment's checks, in the app's own folder.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('a document in a file tab shows full paths as chips, and relative links stay inert', () => {
  // Value: protects=D1 A (the Source line's original opens from the document) and the 2026-10-10 answer that links between documents stay inert; fails_when=the file tab drops the chips or starts opening relative links; why_new=owner 2026-11-05; seam=source pin
  const view = read('src/renderer/src/components/FileTabView.tsx');
  assert.match(view, /<FileText source=\{read\.text \?\? ''\} who=\{tab\.who\} variant="document" root=\{tab\.id\.slice\(0, slash\)\} baseRel=\{tab\.id\.slice\(slash \+ 1\)\} \/>/);
  assert.doesNotMatch(view, /onOpenMarkdownLink/);
  // The file tab asks for the display read, so a Word file's own brackets can't form links there.
  const main = read('src/main/index.ts');
  assert.match(main, /readAskFile\(p, askFileRoots\(who\), \(path\) => documentText\(path, undefined, true\)\)/);
  assert.match(read('src/main/docTextProcess.ts'), /\[\.\.\.launch\.args, '--json', \.\.\.\(display \? \['--display'\] : \[\]\), srcPath\]/);
});

test('team members link a document\'s source: the original by full path, the email by its link', () => {
  // Value: protects=the one agent behavior change (E1); fails_when=the rule is dropped from members' instructions or picks up a dash; why_new=owner 2026-11-05; seam=source pin of the prompt text
  const hive = read('src/main/hive.ts');
  const rule = 'When you write a document from an email or a file, give it a Source line that names the file by its full path in backticks, or the email by the link gmail_read_thread gave';
  assert.ok(hive.includes(rule));
  assert.doesNotMatch(rule, /[–—]| - /);
});
