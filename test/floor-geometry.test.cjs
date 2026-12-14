'use strict';
/** Round dbm6: cubicles the owner drags. Spot keys, saved spots, snapping, no overlap, the floor edge. */
const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');

const L = loadTs('src/renderer/src/scene/studio/layout.ts');
const iso = loadTs('src/renderer/src/scene/studio/iso.ts');

const DEPTS = ['Sales', 'Support', 'Finance', 'Marketing', 'HR', 'IT', 'Inventory', 'Admin', 'Tea'];
const office = (sizes, prefix = 'p') => L.planStudio(sizes.flatMap((n, d) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${d}x${i}`, character: 'x', description: DEPTS[d] }))));
const hullGap = (a, b) => {
  let best = -Infinity;
  for (const poly of [a, b]) for (let i = 0; i < poly.length; i++) {
    const p = poly[i]; const q = poly[(i + 1) % poly.length]; const nx = q[1] - p[1]; const ny = p[0] - q[0]; const n = Math.hypot(nx, ny) || 1;
    const pr = (X) => X.map((v) => (v[0] * nx + v[1] * ny) / n); const A = pr(a); const B = pr(b);
    best = Math.max(best, Math.min(...A) - Math.max(...B), Math.min(...B) - Math.max(...A));
  }
  return best;
};
const noOverlap = (cubs) => cubs.forEach((c, i) => cubs.slice(i + 1).forEach((d) => assert.ok(hullGap(L.cubicleHull(c), L.cubicleHull(d)) > 0, `${c.spot} overlaps ${d.spot}`)));
const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9;

test('spot keys: the department, then dept#2; they do not change when members change', () => {
  const a = L.cubicles(office([2, 6, 1]));
  assert.deepEqual(a.map((c) => c.spot).sort(), ['finance', 'sales', 'support', 'support#2']);
  const b = L.cubicles(office([3, 6, 1], 'q'));
  assert.deepEqual(b.map((c) => c.spot), a.map((c) => c.spot));
  assert.notEqual(a[0].key, b[0].key, 'key still changes with the first member (kept as is)');
});

test('no saved spots: the default layout is unchanged', () => {
  const plan = office([2, 1, 3, 1, 4, 2, 1, 2, 3]);
  L.cubicles(plan).forEach((c, i) => assert.deepEqual(c.manager, plan.pods[i].grid));
});

test('a saved spot puts the box top-left there; seats, plate and label move with it', () => {
  const plan = office([3, 2]);
  const base = L.cubicles(plan)[0];
  const cubs = L.cubicles(plan, { [base.spot]: { x: -12, y: 5 } }); const moved = cubs[0];
  assert.deepEqual([moved.box.x, moved.box.y], [-12, 5]);
  const dx = moved.box.x - base.box.x; const dy = moved.box.y - base.box.y;
  const sh = (p) => [p[0] + dx, p[1] + dy];
  assert.ok(near(moved.manager, sh(base.manager)) && near(moved.plate, sh(base.plate)) && near(moved.label, sh(base.label)));
  moved.seats.forEach((s, i) => assert.ok(near(s, sh(base.seats[i])), 'seat'));
  moved.helperSeats.forEach((s, i) => assert.ok(near(s, sh(base.helperSeats[i])), 'helper seat'));
  const o0 = L.cubicles(plan)[1].box;
  assert.ok(near([cubs[1].box.x, cubs[1].box.y], [o0.x, o0.y]), 'the other cubicle stays');
});

test('withSpots moves each pod slot and grid to where its cubicle stands', () => {
  const plan = office([3, 2]); const spot = L.cubicles(plan)[0].spot;
  const p2 = L.withSpots(plan, { [spot]: { x: -12, y: 5 } });
  assert.ok(near(p2.pods[0].grid, L.cubicles(plan, { [spot]: { x: -12, y: 5 } })[0].manager));
  assert.ok(near(iso.G(p2.pods[0].slot.x, p2.pods[0].slot.y), p2.pods[0].grid));
});

test('placeCubicle snaps to whole cells', () => {
  const cubs = L.cubicles(office([1]));
  assert.deepEqual(L.placeCubicle(cubs, cubs[0].spot, -11.4, -4.6), { x: -11, y: -5 });
});

test('placeCubicle refuses (null) a drop on another cubicle, and accepts it when that one is not there', () => {
  const [a, b] = L.cubicles(office([1, 1]));
  assert.equal(L.placeCubicle([a, b], a.spot, b.box.x, b.box.y), null);
  assert.equal(L.placeCubicle([a, b], a.spot, b.box.x + 1, b.box.y), null);
  assert.ok(L.placeCubicle([a], a.spot, b.box.x, b.box.y));
});

test("placeCubicle refuses a drop on Michael's office and on the channel row", () => {
  const cubs = L.cubicles(office([1]));
  assert.equal(L.placeCubicle(cubs, cubs[0].spot, -3, -2), null, "Michael's office");
  assert.equal(L.placeCubicle(cubs, cubs[0].spot, -10, 9), null, 'the channel row');
});

test('placeCubicle keeps the box on the floor plate (clamped)', () => {
  const [c] = L.cubicles(office([1]));
  const r = L.placeCubicle([], c.spot, 99, 99);
  assert.ok(r && r.x + L.CUB_W <= L.FLOOR_A && r.y + L.CUB_D <= L.FLOOR_A);
  assert.deepEqual(L.placeCubicle([], c.spot, -99, -99), { x: -13, y: -13 });
});

test('a new department takes a free spot: a saved cubicle on its default is avoided', () => {
  const plan = office([1, 1]);
  const [a, b] = L.cubicles(plan);
  const cubs = L.cubicles(plan, { [a.spot]: { x: b.box.x, y: b.box.y } });
  assert.ok(near([cubs[0].box.x, cubs[0].box.y], [b.box.x, b.box.y]));
  assert.ok(!near([cubs[1].box.x, cubs[1].box.y], [b.box.x, b.box.y]));
  noOverlap(cubs);
  const { x, y } = cubs[1].box;
  assert.ok(x >= -L.FLOOR_A && x + L.CUB_W <= L.FLOOR_A && y >= -L.FLOOR_A && y + L.CUB_D <= L.FLOOR_A, 'on the floor');
});

test('nine departments with one parked on another default: none overlap', () => {
  const base = L.cubicles(office(Array(9).fill(2)));
  const cubs = L.cubicles(office(Array(9).fill(2)), { [base[3].spot]: { x: base[7].box.x, y: base[7].box.y } });
  assert.equal(cubs.length, 9); noOverlap(cubs);
});

test('the floor extent covers the platform and Michael is inside it', () => {
  const E = L.FLOOR_EXTENT; const A = L.FLOOR_A;
  for (const [gx, gy] of [[-A, -A], [A, -A], [A, A], [-A, A]]) { const [x, y] = iso.P(gx, gy); assert.ok(x >= E.x && x <= E.x + E.w && y >= E.y && y <= E.y + E.h); }
  assert.ok(iso.CX > E.x && iso.CX < E.x + E.w && iso.CY > E.y && iso.CY < E.y + E.h);
});

test('a bad saved arrangement (two spots on one place, one on Michael\'s office, one off the floor) still never draws an overlap', () => {
  const base = L.cubicles(office(Array(9).fill(2)));
  const at = base[7].box;
  const spots = { [base[3].spot]: { x: at.x, y: at.y }, [base[7].spot]: { x: at.x, y: at.y }, [base[1].spot]: { x: -2, y: -2 }, [base[5].spot]: { x: 190, y: -190 } };
  const cubs = L.cubicles(office(Array(9).fill(2)), spots);
  assert.equal(cubs.length, 9); noOverlap(cubs);
  const plate = (c) => c.box.x >= -L.FLOOR_A && c.box.x + L.CUB_W <= L.FLOOR_A && c.box.y >= -L.FLOOR_A && c.box.y + L.CUB_D <= L.FLOOR_A;
  cubs.forEach((c) => assert.ok(plate(c), `${c.spot} on the floor`));
  cubs.forEach((c) => assert.ok(L.placeCubicle(cubs, c.spot, c.box.x, c.box.y) || !Number.isInteger(c.box.x), `${c.spot} clear of Michael and the others`));
});
