'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');

const O = loadTs('src/main/officeInstructions.ts');

test('officeInstructions exports the four office texts, none empty', () => {
  for (const k of ['MICHAEL_WORKDAY', 'MANAGER_WAY', 'NO_TEAMMATE_MESSAGES', 'PROTOCOL_ROUTING']) {
    assert.equal(typeof O[k], 'string', k);
    assert.ok(O[k].trim().length > 40, k);
  }
});

test('the manager way names the helpers, the board and the report', () => {
  const t = O.MANAGER_WAY;
  for (const w of ['haiku', 'sonnet', 'boards/', 'report.md', 'plan.md', 'scout-<n>.md', 'builder-<n>.md', 'scout: ', 'builder: ']) assert.ok(t.includes(w), w);
  assert.match(t, /Use helpers by default[\s\S]*two or more separate parts, or needs facts gathered first/, 'helpers are the default for a multi-part job');
  assert.match(t, /alone only when it is one short step \(one reply, one small edit\)/);
  assert.match(t, /run in the background[\s\S]*wait for that/);
});

test('helpers are the manager call: Michael adds no "big boss" label', () => {
  assert.match(O.MICHAEL_WORKDAY, /Helpers are the manager's call, so a job never needs the words "big boss"/);
});

test('members go through Michael, and the boss name is filled in', () => {
  assert.match(O.forBoss(O.NO_TEAMMATE_MESSAGES, 'Michael'), /never message other team members[\s\S]*goes to Michael/);
  assert.doesNotMatch(O.forBoss(O.MANAGER_WAY, 'Mo'), /\{michael\}/);
  assert.match(O.PROTOCOL_ROUTING, /never message each other/);
  assert.match(O.MICHAEL_WORKDAY, /clock in[\s\S]*day's work/);
  assert.match(O.MICHAEL_WORKDAY, /^Opening the app starts nobody, you included/, 'Michael never starts himself');
  assert.match(O.MICHAEL_WORKDAY, /If that message already gives work, take it; otherwise ask the owner for the day's work/);
  assert.match(O.RESEARCH_STAYS_OPEN, /Research[\s\S]*internet service, not a teammate/);
  assert.match(O.PROTOCOL_ROUTING, /Research, the app's internet service, is not a teammate/);
  assert.doesNotMatch(Object.values(O).filter((v) => typeof v === 'string').join('\n'), /[–—]/, 'no dashes in the app texts');
});
