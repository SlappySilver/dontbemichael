'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// The hive commits in the background, so a test's clean-up can meet a git that still has a file
// open; Windows then refuses the delete. Wait for it instead of failing a test that passed.
const rmSync = fs.rmSync;
fs.rmSync = (p, o) => rmSync(p, o?.recursive ? { maxRetries: 10, retryDelay: 50, ...o } : o);

// Whatever a test file leaves in the temporary folder goes when its process ends.
const scratch = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'md-t'));
for (const k of ['TEMP', 'TMP', 'TMPDIR']) process.env[k] = scratch;
process.on('exit', () => { try { rmSync(scratch, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }); } catch { /* a program it started still holds a file */ } });
