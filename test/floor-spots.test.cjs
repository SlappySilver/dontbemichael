'use strict';

/**
 * Cubicle spots (round dbm6): the validator used at every trust boundary, and the saved
 * arrangement per office (src/main/floorMove.ts -> offices[id].settings.floorSpots).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'floor-spots-'));
const electron = require.resolve('electron');
require.cache[electron] = { id: electron, filename: electron, loaded: true, exports: { app: { getPath: () => userData } } };
test.after(() => fs.rmSync(userData, { recursive: true, force: true }));

const fs2 = loadTs('src/shared/floorSpots.ts');
const config = loadTs('src/main/config.ts');
const file = loadTs('src/main/officeFile.ts');
const move = loadTs('src/main/floorMove.ts');
const keys = loadTs('src/main/officeKeys.ts');

function office(name) {
  const home = path.join(userData, name);
  fs.mkdirSync(path.join(home, 'hive'), { recursive: true });
  fs.writeFileSync(path.join(home, 'hive', 'registry.json'), JSON.stringify({ godId: 'god', agents: {} }));
  return home;
}

test('validator: whole numbers in range, short keys, at most 64, nothing half kept', () => {
  assert.deepEqual(fs2.cleanFloorSpots({ 'a-1': { x: 3, y: -2 } }), { 'a-1': { x: 3, y: -2 } });
  assert.deepEqual(fs2.cleanFloorSpots({}), {});
  for (const bad of [null, [], 'x', { a: null }, { a: { x: 1 } }, { a: { x: 1.5, y: 1 } }, { a: { x: NaN, y: 1 } }, { a: { x: Infinity, y: 1 } }, { a: { x: 1, y: 1e6 } }, { '': { x: 1, y: 1 } }, { ['k'.repeat(97)]: { x: 1, y: 1 } }, { 'a\nb': { x: 1, y: 1 } }, { ok: { x: 1, y: 1 }, bad: { x: '1', y: 1 } }]) {
    assert.equal(fs2.cleanFloorSpots(bad), null, JSON.stringify(bad));
  }
  const many = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => ['k' + i, { x: i, y: i }]));
  assert.ok(fs2.cleanFloorSpots(many(64)));
  assert.equal(fs2.cleanFloorSpots(many(65)), null);
});

test('floorSpots is a business setting, so each office keeps its own', () => {
  assert.ok(keys.BUSINESS_KEYS.includes('floorSpots'));
  const a = office('fs-a'), b = office('fs-b');
  const aId = file.ensureOfficeId(a), bId = file.ensureOfficeId(b);
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ harnessHome: a }));
  assert.deepEqual(move.readFloorSpots(), {});
  assert.deepEqual(move.setFloorSpot('sales-x', 4, 5), { ok: true });
  assert.deepEqual(move.setFloorSpot('it-y', -1, 0), { ok: true });
  assert.deepEqual(move.readFloorSpots(), { 'sales-x': { x: 4, y: 5 }, 'it-y': { x: -1, y: 0 } });
  assert.deepEqual(config.readStoredConfig().offices[aId].settings.floorSpots['sales-x'], { x: 4, y: 5 }, 'saved in the office entry');
  assert.equal(config.readStoredConfig().floorSpots, undefined, 'not at the top level');
  config.writeConfig({ harnessHome: b });
  assert.deepEqual(move.readFloorSpots(), {}, 'the other office has its default spots');
  move.setFloorSpot('sales-x', 9, 9);
  config.writeConfig({ harnessHome: a });
  assert.deepEqual(move.readFloorSpots()['sales-x'], { x: 4, y: 5 });
  assert.deepEqual(move.resetFloorSpot('sales-x'), { ok: true });
  assert.deepEqual(move.readFloorSpots(), { 'it-y': { x: -1, y: 0 } });
  assert.ok(bId);
});

test('bad moves are refused and change nothing; the 65th cubicle is refused', () => {
  const home = office('fs-c');
  file.ensureOfficeId(home);
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ harnessHome: home }));
  for (const [s, x, y] of [['', 1, 1], ['a', 1.5, 1], ['a', 1, 'x'], ['a', 1e9, 1], [5, 1, 1]]) assert.equal(move.setFloorSpot(s, x, y).ok, false);
  assert.equal(move.resetFloorSpot('').ok, false);
  assert.deepEqual(move.readFloorSpots(), {});
  for (let i = 0; i < 64; i++) assert.equal(move.setFloorSpot('k' + i, i, i).ok, true);
  assert.equal(move.setFloorSpot('k64', 0, 0).ok, false);
  assert.equal(move.setFloorSpot('k0', 7, 7).ok, true, 'an existing one can still move');
});

test('a damaged saved map reads as the default spots', () => {
  const home = office('fs-d');
  const id = file.ensureOfficeId(home);
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ harnessHome: home, officesMigrated: true, offices: { [id]: { home, settings: { floorSpots: { a: { x: 'no', y: 1 } } } } } }));
  assert.deepEqual(move.readFloorSpots(), {});
});

test('without an open office nothing is saved', () => {
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({}));
  assert.equal(move.setFloorSpot('a', 1, 1).ok, false);
});
