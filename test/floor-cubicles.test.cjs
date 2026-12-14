'use strict';
/**
 * Round dbm5, the owner: "the office needs way more space, it's getting too
 * crowded. Every manager should have his own little cubicle section too with his
 * team surrounding him." The floor's geometry: every pod stands in a walled
 * cubicle; no two cubicles, Michael's glass office, the channel row or any open
 * name card overlap; a manager's helper desks sit inside his own cubicle; the
 * whole floor fits the stage.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');

const L = loadTs('src/renderer/src/scene/studio/layout.ts');
const iso = loadTs('src/renderer/src/scene/studio/iso.ts');

const DEPTS = ['Sales', 'Support', 'Finance', 'Marketing', 'HR', 'IT', 'Inventory', 'Admin', 'Tea'];
const office = (sizes) => L.planStudio(sizes.flatMap((n, d) => Array.from({ length: n }, (_, i) => ({ id: `d${d}p${i}`, character: 'x', description: DEPTS[d] }))));

/** Gap between two convex polygons (negative when they overlap): the best separating axis. */
function gap(A, B) {
  let best = -Infinity;
  for (const poly of [A, B]) for (let i = 0; i < poly.length; i++) {
    const p = poly[i]; const q = poly[(i + 1) % poly.length];
    const nx = q[1] - p[1]; const ny = p[0] - q[0]; const n = Math.hypot(nx, ny) || 1;
    const pr = (X) => X.map((v) => (v[0] * nx + v[1] * ny) / n);
    const a = pr(A); const b = pr(B);
    best = Math.max(best, Math.min(...a) - Math.max(...b), Math.min(...b) - Math.max(...a));
  }
  return best;
}
const rect = (b) => [[b.l, b.t], [b.r, b.t], [b.r, b.b], [b.l, b.b]];
const hub = (() => { const o = []; for (const a of [-1.6, 1.6]) for (const b of [-1.6, 1.6]) for (const z of [0, 112]) o.push(iso.P(a, b, z)); return o; })();
/** Convex hull of the hub's points. */
const hull = (pts) => { const s = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); const lo = []; for (const p of s) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); } const up = []; for (const p of s.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); } return lo.slice(0, -1).concat(up.slice(0, -1)); };
const hubHull = hull(hub);
const chan = (() => { const o = []; for (const gx of [L.ROW_START - 0.4, L.ROW_END + 0.4]) for (const gy of [L.POST_GY - 0.5, L.POST_GY + 0.5]) for (const z of [0, 90]) o.push(iso.P(gx, gy, z)); return hull(o); })();

const SCENES = {
  'nine departments of four': Array(9).fill(4),
  'nine departments of one': Array(9).fill(1),
  'a mixed office': [2, 1, 3, 1, 4, 2, 1, 2, 3],
  'one department': [3]
};

for (const [name, sizes] of Object.entries(SCENES)) {
  test(`cubicles: ${name}: no cubicle overlaps another, Michael, the channel row or any open card`, () => {
    const plan = office(sizes);
    assert.equal(plan.compact, false);
    const cubs = L.cubicles(plan);
    assert.equal(cubs.length, plan.pods.length);
    const hulls = cubs.map((c) => L.cubicleHull(c));
    const cards = plan.pods.map((p) => rect(L.cardBox(p.slot, p.members.length)));
    hulls.forEach((h, i) => {
      assert.ok(gap(h, hubHull) > 0, `cubicle ${i} touches Michael's office`);
      assert.ok(gap(h, chan) > 0, `cubicle ${i} touches the channel row`);
      assert.ok(gap(cards[i], hubHull) > 0, `card ${i} covers Michael's office`);
      hulls.forEach((g, j) => {
        if (j > i) assert.ok(gap(h, g) > 0, `cubicles ${i} and ${j} overlap`);
        if (j > i) assert.ok(gap(cards[i], cards[j]) > 0, `cards ${i} and ${j} overlap`);
        if (j !== i) assert.ok(gap(cards[i], g) > 0, `card ${i} covers cubicle ${j}`);
      });
      assert.ok(gap(cards[i], h) > 0, `card ${i} covers its own cubicle`);
    });
  });

  test(`cubicles: ${name}: every desk and helper seat is inside its manager's cubicle, the floor inside the stage`, () => {
    const plan = office(sizes);
    const cubs = L.cubicles(plan);
    cubs.forEach((c, i) => {
      const { x, y, w, d } = c.box;
      const inBox = ([gx, gy]) => gx >= x + 0.4 && gx <= x + w - 0.4 && gy >= y + 0.4 && gy <= y + d - 0.4;
      assert.ok(inBox(c.manager), `manager ${i}`);
      assert.deepEqual(c.manager, plan.pods[i].grid, 'the manager sits at the pod point, the cubicle centre');
      assert.equal(c.seats.length, 3);
      assert.equal(c.helperSeats.length, L.MAX_HELPER_SEATS);
      const all = [c.manager, ...c.seats, ...c.helperSeats];
      all.forEach((s) => assert.ok(inBox(s), `seat ${s} of cubicle ${i} outside its walls`));
      all.forEach((s, a) => all.slice(a + 1).forEach((t) => assert.ok(Math.abs(iso.P(...s)[0] - iso.P(...t)[0]) >= 64 || Math.abs(iso.P(...s)[1] - iso.P(...t)[1]) >= 38, `two desks on one spot in cubicle ${i}`)));
      assert.ok(inBox(c.label) || c.label[1] <= y + d, 'label on the front edge');
      // helperSpots and helperLayouts hand back exactly these seats, on the stage.
      const pods = plan.pods.map((p) => ({ slot: p.slot, members: p.members.length, open: true }));
      const r = L.helperSpots(pods, i, 8);
      assert.equal(r.shown, 8);
      r.at.forEach((pt, k) => { const g = iso.G(pt[0], pt[1]); assert.ok(Math.abs(g[0] - c.helperSeats[k][0]) < 1e-9 && Math.abs(g[1] - c.helperSeats[k][1]) < 1e-9, 'seat order'); assert.ok(inBox(g), 'helper outside his manager\'s cubicle'); });
    });
    // Two managers with a full eight helpers each never share a spot.
    const pods = plan.pods.map((p) => ({ slot: p.slot, members: p.members.length, open: true }));
    const lays = L.helperLayouts(pods, pods.map((_, i) => (i < 2 ? 8 : 0)));
    assert.equal(lays.slice(0, 2).reduce((n, l) => n + l.shown, 0), 8 * Math.min(2, pods.length));
    // The whole floor and every cubicle, and a two-person card, lie inside the stage.
    const A = L.FLOOR_A;
    for (const [gx, gy] of [[-A, -A], [A, -A], [A, A], [-A, A]]) { const [px, py] = iso.P(gx, gy); assert.ok(px >= 0 && px <= iso.STAGE_W && py >= 0 && py + 60 <= iso.STAGE_H, `platform corner ${gx},${gy}`); }
    cubs.forEach((c, i) => { L.cubicleHull(c).forEach(([px, py]) => assert.ok(px >= 0 && px <= iso.STAGE_W && py >= 0 && py <= iso.STAGE_H, `cubicle ${i} off the stage`)); const { x, y, w, d } = c.box; assert.ok(x >= -A && x + w <= A && y >= -A && y + d <= A, `cubicle ${i} off the platform`); });
    plan.pods.forEach((p) => { if (p.members.length <= 2) { const b = L.cardBox(p.slot, p.members.length); assert.ok(b.l >= 0 && b.r <= iso.STAGE_W && b.t >= 0 && b.b <= iso.STAGE_H, `a card of ${p.dept} off the stage`); } });
  });
}

test('the stage is big enough to fit the whole office at the default view: 9 slots, 36 people stay a ring', () => {
  assert.equal(L.SLOTS.length, 9);
  assert.equal(L.planStudio(office(Array(9).fill(4)).pods.flatMap((p) => p.members)).compact, false);
  assert.ok(iso.STAGE_W >= 4 * L.FLOOR_A * iso.S, 'the stage is as wide as the platform');
});
