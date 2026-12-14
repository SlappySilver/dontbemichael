'use strict';
/** Round dbm6: the drag and zoom maths (floorView.ts) and how StudioStage wires pointers to it. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const loadTs = require('./load-ts.cjs');

const L = loadTs('src/renderer/src/scene/studio/layout.ts');
const V = loadTs('src/renderer/src/scene/studio/floorView.ts');
const iso = loadTs('src/renderer/src/scene/studio/iso.ts');
const read = (rel) => fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8');

const DEPTS = ['Sales', 'Support', 'Finance'];
const plan = () => L.planStudio(DEPTS.flatMap((d, i) => [0, 1].map((n) => ({ id: `${d}${n}`, character: 'x', description: d }))));
const vp = { w: 1440, h: 840 };

test('opens centred on Michael at a desk size between 0.75 and 1 on 1440x900', () => {
  const v = V.homeView(vp);
  assert.ok(v.k >= 0.75 && v.k <= 1, `k ${v.k}`);
  assert.deepEqual([v.cx, v.cy], [iso.CX, iso.CY]);
});

test('a press on a cubicle finds it; a press on empty floor does not', () => {
  const cubs = L.cubicles(plan());
  const c = cubs[0];
  const [x, y] = iso.P(c.manager[0], c.manager[1]);
  assert.equal(V.hitCubicle(cubs, x, y).spot, c.spot);
  const [ex, ey] = iso.P(0, 0); // Michael's office, no cubicle there
  assert.equal(V.hitCubicle(cubs, ex, ey), null);
});

test('drag: the box follows the pointer in grid units, kept on the floor', () => {
  const start = { x: -4, y: -6 };
  assert.deepEqual(V.dragTo(start, [0, 0], [3, 2]), { x: -1, y: -4 });
  const far = V.dragTo(start, [0, 0], [100, 100]);
  assert.equal(far.x, L.FLOOR_A - L.CUB_W); assert.equal(far.y, L.FLOOR_A - L.CUB_D);
});

test('drop: a free cell snaps and is saved; Michael\'s office and another cubicle slide it back', () => {
  const cubs = L.cubicles(plan());
  const c = cubs[0];
  const free = V.dropResult(cubs, c.spot, 7.4, 6.6);
  assert.deepEqual(free, { save: { x: 7, y: 7 } });
  assert.deepEqual(V.dropResult(cubs, c.spot, -2.8, -2), { back: true }, 'Michael\'s glass office');
  const other = cubs[1];
  assert.deepEqual(V.dropResult(cubs, c.spot, other.box.x + 0.4, other.box.y), { back: true }, 'on top of another cubicle');
  const same = V.dropResult(cubs, c.spot, c.box.x, c.box.y);
  assert.ok(same.save || same.back, 'its own spot is not an overlap with itself');
});

test('end to end: pointer pixels -> grid -> drop -> saved spot, and the saved spot redraws there', () => {
  const cubs = L.cubicles(plan());
  const c = cubs[0];
  const v = V.homeView(vp);
  const at = (g) => { const [sx, sy] = iso.P(g[0], g[1]); return [vp.w / 2 + (sx - v.cx) * v.k, vp.h / 2 + (sy - v.cy) * v.k]; };
  const [px0, py0] = at(c.manager);
  assert.equal(V.hitCubicle(cubs, ...V.toStage(v, vp, px0, py0)).spot, c.spot);
  const g0 = V.toGrid(v, vp, px0, py0);
  const [dx, dy] = [7.2 - c.box.x, 6.9 - c.box.y]; // a free corner of the floor
  const [px1, py1] = at([c.manager[0] + dx, c.manager[1] + dy]);
  const live = V.dragTo(c.box, g0, V.toGrid(v, vp, px1, py1));
  assert.ok(Math.abs(live.x - 7.2) < 1e-6 && Math.abs(live.y - 6.9) < 1e-6);
  const res = V.dropResult(cubs, c.spot, live.x, live.y);
  assert.deepEqual(res, { save: { x: 7, y: 7 } });
  const moved = L.cubicles(plan(), { [c.spot]: res.save }).find((q) => q.spot === c.spot);
  assert.ok(Math.abs(moved.box.x - res.save.x) < 1e-9 && Math.abs(moved.box.y - res.save.y) < 1e-9);
});

test('a tap (under 5 px) is not a drag', () => {
  assert.equal(V.isTap(2, 2), true);
  assert.equal(V.isTap(4, 4), false);
  assert.equal(V.isTap(0, 5), false);
});

test('zoom keeps the point under the pointer still, and stays inside the floor and the zoom range', () => {
  const v = V.homeView(vp);
  const [px, py] = [900, 300];
  const s0 = V.toStage(v, vp, px, py);
  const z = V.zoomAt(v, vp, px, py, 1.2);
  assert.ok(Math.abs(z.k / v.k - 1.2) < 1e-9);
  const s1 = V.toStage(z, vp, px, py);
  assert.ok(Math.hypot(s0[0] - s1[0], s0[1] - s1[1]) < 1e-6);
  assert.equal(V.zoomAt(v, vp, px, py, 100).k, V.MAX_K);
  assert.ok(Math.abs(V.zoomAt(v, vp, px, py, 0.001).k - V.minK(vp)) < 1e-9);
  const out = V.zoomAt(v, vp, px, py, 0.001); // whole floor on screen: centred, no pan room
  assert.deepEqual([out.cx, out.cy].map(Math.round), [iso.CX, iso.CY]);
  const p = V.panBy(v, vp, -1e6, 1e6);
  assert.ok(p.cx - vp.w / (2 * p.k) >= L.FLOOR_EXTENT.x - 1e-6 && p.cx + vp.w / (2 * p.k) <= L.FLOOR_EXTENT.x + L.FLOOR_EXTENT.w + 1e-6, 'pan stops at the floor edge');
});

test('pinch: the point between the fingers stays between them as they move and spread', () => {
  const v = V.homeView(vp);
  const mid0 = { x: 700, y: 400 }; const s0 = V.toStage(v, vp, mid0.x, mid0.y);
  const mid1 = { x: 760, y: 380 };
  const z = V.pinchTo(v, vp, s0, mid1, 1.3);
  const s1 = V.toStage(z, vp, mid1.x, mid1.y);
  assert.ok(Math.hypot(s0[0] - s1[0], s0[1] - s1[1]) < 1e-6);
});

test('StudioStage: draws from saved spots, drags with pointer capture, keeps clicks and suppresses the one after a drag', () => {
  const src = read('src/renderer/src/scene/studio/StudioStage.tsx');
  assert.match(src, /withSpots\(basePlan, spotsNow\)/);
  assert.match(src, /cubicles\(basePlan, spotsNow\)/);
  assert.match(src, /setPointerCapture/);
  assert.match(src, /addEventListener\('wheel', onWheel, \{ passive: false \}\)/);
  assert.match(src, /touchAction: 'none'/);
  // capture only after the press moved, so a tap's click is the browser's own
  assert.match(src, /if \(isTap\(dx, dy\)\) return;[\s\S]{0,160}window\.clearTimeout\(holdTimer\.current\);\s*g\.moved = true;\s*try \{ hostRef\.current\?\.setPointerCapture/);
  assert.match(src, /onClickCapture=\{\(e\) => \{ if \(suppressClick\.current\)/);
  assert.match(src, /if \(!gest\.current\?\.moved\) setPeek\(key\)/);
  assert.match(src, /dropResult\(cubs, g\.spot, g\.live\.x, g\.live\.y\)/);
  assert.match(src, /\(moveCubicle \?\? window\.cth\.setFloorSpot\)\(spot, x, y\)/);
  assert.match(src, /slideBack\(g\.spot, g\.live, g\.origin\)/);
});

test('a cubicle is picked up only by press and hold (owner, 2026-12-13); moving sooner pans; a hold put back saves nothing', () => {
  const src = read('src/renderer/src/scene/studio/StudioStage.tsx');
  assert.ok(V.HOLD_MS >= 300 && V.HOLD_MS <= 700, 'about half a second');
  // the timer starts on a press over a cubicle and sets held, lifts it at its own spot
  assert.match(src, /holdTimer\.current = window\.setTimeout\(\(\) => \{[\s\S]{0,120}g\.held = true;[\s\S]{0,400}setDrag\(\{ spot: g\.spot!, x: g\.origin\.x, y: g\.origin\.y \}\)[\s\S]{0,80}\}, HOLD_MS\)/);
  // only a held press moves the cubicle; any other moving press pans
  assert.match(src, /if \(g\.held && g\.spot && g\.origin && g\.g0\) \{[\s\S]{0,200}\} else setUserView\(panBy/);
  // only a held press drops (saves); release cancels the timer
  assert.match(src, /if \(g\.id === e\.pointerId && g\.held\) finishDrop/);
  assert.match(src, /delete\(e\.pointerId\)\) return;\s*window\.clearTimeout\(holdTimer\.current\)/);
  assert.match(src, /g\.live\.x === g\.origin\.x && g\.live\.y === g\.origin\.y\) \{ setDrag\(null\); return; \}/);
  // a mouse hold must not turn into the browser's own drag (it cancels the pointer: found driving it, 2026-12-13)
  assert.match(src, /onDragStart=\{\(e\) => e\.preventDefault\(\)\}/);
  // the lift: the picked-up cubicle rises with a shadow
  assert.match(src, /drag\?\.spot === cubs\[plan\.pods\.indexOf\(pod\)\]\?\.spot \? \{ transform: 'translateY\(-8px\)'/);
});

test('phone: the office redraws from useOfficeConfig, zooms and pans in place, no sideways strip', () => {
  const office = read('src/phone/Office.tsx');
  assert.match(office, /useOfficeConfig\(\)/);
  assert.match(office, /moveCubicle=\{moveCubicle\}/);
  assert.doesNotMatch(office, /scrollLeft/);
  assert.match(read('src/phone/phone.css'), /\.pv-pic \{[^}]*touch-action: none/);
  assert.match(read('src/phone/main.tsx'), /link\.moveCubicle\(spot, x, y\)/);
});

test('the phone picture (358 x 480) opens at the desk size the spec keeps (0.55), not shrunk to fit the ring', () => {
  assert.equal(V.homeView({ w: 358, h: 480 }).k, 0.55);
});

test('at the real 1440x900 opening zoom no pod label covers another cubicle (busy pods show their chip, not an open card)', () => {
  const src = read('src/renderer/src/scene/studio/StudioStage.tsx');
  const lift = Number(/const CHIP_LIFT = (\d+);/.exec(src)[1]);
  // The app's stage box at 1440x900: the window under the 56 px top bar, less the Needs-you column; the bottom bar keeps 60 px.
  for (const w of [1440, 1440 - 380]) {
    const k = V.homeView({ w, h: 900 - 56 - 60 }).k;
    assert.equal(k, 0.75, `opening zoom at width ${w}`);
    const names = ['Sales', 'Support', 'Finance', 'Marketing', 'HR', 'IT', 'Operations', 'Front desk', 'Team'];
    const full = L.planStudio(names.flatMap((d, i) => [0, 1, 2, 3].map((n) => ({ id: `${i}x${n}`, name: `Person${n}`, character: 'x', description: d }))));
    const cubs = L.cubicles(full);
    full.pods.forEach((pod, i) => {
      // a chip: four avatars (62) + names capped at 76 + padding and gaps (20) + the in-progress badge (26) = 184 x 28 screen px; its bottom centre CHIP_LIFT over the slot
      const cw = 184 / k; const ch = 28 / k; const x0 = pod.slot.x - cw / 2; const y1 = pod.slot.y - lift; const y0 = y1 - ch;
      const pts = [[x0, y0], [x0 + cw, y0], [x0 + cw, y1], [x0, y1], [pod.slot.x, y0], [pod.slot.x, y1]];
      cubs.forEach((c, j) => { if (j !== i) for (const [x, y] of pts) assert.equal(V.hitCubicle([c], x, y), null, `${pod.dept}'s chip covers ${c.spot}`); });
    });
  }
  // Every zoom from all the way out to the opening one, PC and phone: chipLook's width (without badges) stays within CHIP_MAX.
  assert.match(src, /const look = chipLook\(pod\.members\.length, k\);/);
  for (const size of [1, 2, 4]) {
  const full = L.planStudio(['Sales', 'Support', 'Finance', 'Marketing', 'HR', 'IT', 'Operations', 'Front desk', 'Team'].flatMap((d, i) => Array.from({ length: size }, (_, n) => ({ id: `${i}z${n}`, character: 'x', description: d }))));
  const cubs = L.cubicles(full);
  for (const k of [V.minK({ w: 1440, h: 784 }), V.minK({ w: 1060, h: 784 }), V.homeView({ w: 358, h: 480 }).k, 0.5, 0.69, 0.75]) {
    full.pods.forEach((pod, i) => {
      const { w, scale } = V.chipLook(pod.members.length, k);
      const cw = (w * scale) / k; const ch = (28 * scale) / k; const x0 = pod.slot.x - cw / 2; const y1 = pod.slot.y - lift; const y0 = y1 - ch;
      assert.ok(cw <= V.CHIP_MAX + 1e-6);
      cubs.forEach((c, j) => { if (j !== i) for (const [x, y] of [[x0, y0], [x0 + cw, y0], [x0 + cw, y1], [x0, y1]]) assert.equal(V.hitCubicle([c], x, y), null, `k ${k.toFixed(2)}: ${pod.dept}'s chip covers ${c.spot}`); });
    });
  }
  }
  assert.ok(V.chipLook(1, V.homeView({ w: 358, h: 480 }).k).scale >= 0.7, 'a one-person chip on the phone keeps a readable name');
  assert.doesNotMatch(src, /bottomAt/, 'no card hangs open at its slot');
  assert.match(src, /maxWidth: 76, overflow: 'hidden', textOverflow: 'ellipsis' \}\}>\{members\.length > 2 \? `\$\{members\[0\]\.name\} \+\$\{members\.length - 1\}` : names\}/, 'chip names are capped');
});
