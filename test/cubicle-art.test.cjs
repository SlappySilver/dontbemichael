'use strict';

/**
 * Every department pod is a walled cubicle (owner, round dbm5): low partition
 * walls in the department's colours with the door side open, the manager's desk
 * in the middle, his people around him, his helpers' desks inside the walls.
 * These pin the drawing; where things sit is layout.ts (cubicles()).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (rel) => fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8');
const dir = 'src/renderer/src/scene/studio/';
const art = read(dir + 'StudioArt.tsx');
const stage = read(dir + 'StudioStage.tsx');
const helpers = read(dir + 'HelperDesks.tsx');

test('a pod draws back walls, then its desks, then front walls, with the door side left out', () => {
  // Value: protects=desks stay visible and walls sort right; fails_when=walls move after/before the wrong layer or the door is walled shut; why_new=dbm5 cubicles; seam=none
  const pod = art.slice(art.indexOf('export function Pod('), art.indexOf('const WALL_T'));
  const iBack = pod.indexOf('<CubWalls cub={cub} c={c} T={T} back />');
  const iDesks = pod.indexOf('<Station');
  const iFront = pod.indexOf('<CubWalls cub={cub} c={c} T={T} />');
  assert.ok(iBack > 0 && iBack < iDesks && iDesks < iFront, 'back walls, desks, front walls');
  assert.match(art, /sides\.filter\(\(s\) => !OPEN\[cub\.door\]\.includes\(s\.id\)\)/);
  // layout.ts's door: left = the +gy edge (the 'front' wall here, gy = y + d), right = the +gx edge ('right', gx = x + w), front = both.
  assert.match(art, /const OPEN: Record<Cubicle\['door'\], string\[\]> = \{ front: \['front', 'right'\], left: \['front'\], right: \['right'\] \};/);
  assert.match(art, /\{ id: 'front', gx: x, gy: y \+ d - WALL_T, w, d: WALL_T \}, \{ id: 'right', gx: x \+ w - WALL_T, gy: y, w: WALL_T, d \}/);
  assert.match(art, /top=\{c\.l\} left=\{c\.m\} right=\{c\.d\} T=\{T\} opacity=\{back \? 0\.9 : 0\.62\}/, "department colours, a bit see-through");
  assert.match(art, /\[cub\.manager, \.\.\.cub\.seats\]/, 'manager in the middle, members around him');
});

test('the stage seats everyone and every helper from the cubicle', () => {
  // Value: protects=helpers sit inside their manager's walls and messages fly to the real desk; fails_when=the stage goes back to pod-grid guesses; why_new=dbm5 cubicles; seam=none
  assert.match(stage, /cubs\[pi\]\.helperSeats/);
  assert.match(stage, /cubs\[pi\]\.label/);
  assert.match(stage, /cub=\{cubs\[plan\.pods\.indexOf\(pod\)\]\}/);
  assert.match(read(dir + 'life.tsx'), /P\(seat\.at\[0\], seat\.at\[1\] - 0\.4, 72\)/);
  assert.match(helpers, /HelperDesk\(\{ at: \[gx, gy\]/, 'a helper takes a grid seat');
});
