/**
 * Rectangular fittings made of flat walls: straight duct, hopper and angled
 * offset. All three are a stack of four-cornered rings joined by flat faces,
 * worked out on the inside surface.
 *
 * Axes: x across the width, y across the depth (front is −y), z up.
 *
 * @module core/shapes/tubes
 */

import { tubeBlanks, tubeCorners, tubeFaces, foldedCorners, planarity, SIDES } from '../flat/panels.js';
import { bendOf } from '../bend.js';
import { Mesh } from '../flat/mesh.js';
import { norm3, dot, dist3 } from '../vec.js';
import { readNumbers, metalChecks, failed, shapeModel, toInside, rad, deg, err, warn, info } from './common.js';

/** Corners of a w × h opening centred at (x, y, z), anticlockwise from front left. */
const ring = (w, h, x = 0, y = 0, z = 0) => [[x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z]];

function tubeModel(kind, params, rings, split, warnings, data) {
  const bend = bendOf(params);
  const steps = rings.length - 1;
  let raws = [];
  const blocked = noRoom(rings, split, bend);
  if (blocked) warnings.push(err(`There is not enough flat left beside the bend on the ${blocked}. Use a smaller bend radius or thinner plate.`, 'bend.radius'));
  else raws = tubeBlanks(rings, split, bend);
  const mesh = new Mesh().tube(rings, foldedCorners(split, steps));
  return shapeModel(kind, params, { raws, mesh, warnings, base: rings[0], top: rings.at(-1), data: { rings, bend, steps, ...data } });
}

/** The first wall whose bends would run into each other, or ''. */
export function noRoom(rings, split, bend) {
  const steps = rings.length - 1;
  const faces = tubeFaces(rings);
  const reach = (a) => (bend.r + bend.t) * Math.tan(Math.min(a, Math.PI * 0.95) / 2);
  const folded = foldedCorners(split, steps);
  const corners = tubeCorners(rings);
  for (let j = 0; j < 4; j++) {
    const k = (j + 1) % 4;
    if (steps === 1) {
      const need = (folded.includes(j) ? reach(corners[j].bend) : 0) + (folded.includes(k) ? reach(corners[k].bend) : 0);
      const least = Math.min(dist3(rings[0][j], rings[0][k]), dist3(rings[1][j], rings[1][k]));
      if (need > least + 1e-9) return `${SIDES[j]} wall`;
    } else {
      const turns = [];
      for (let i = 1; i < steps; i++) turns.push(Math.acos(Math.max(-1, Math.min(1, dot(normal(faces[j][i - 1].pts), normal(faces[j][i].pts))))));
      for (let i = 0; i < steps; i++) {
        const need = (i > 0 ? reach(turns[i - 1]) : 0) + (i < steps - 1 ? reach(turns[i]) : 0);
        if (need > stripHeight(faces[j][i].pts) + 1e-9) return `${SIDES[j]} wall`;
      }
    }
  }
  return '';
}
const normal = ([a, b, c]) => {
  const u = b.map((x, i) => x - a[i]), w = c.map((x, i) => x - a[i]);
  return norm3([u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]);
};
/** Shortest free edge of a wall section, end to end. */
const stripHeight = (p) => Math.min(dist3(p[1], p[2]), dist3(p[3], p[0]));

/* ------------------------------------------------------------ straight duct */

export const DUCT = { w: 600, h: 400, length: 1200, sizeRef: 'id', split: 'halves' };

export function buildDuct(params) {
  const { v, warnings } = readNumbers(params.duct, 'duct', { w: ['Width', 0, 1e5], h: ['Depth', 0, 1e5], length: ['Length', 0, 1e5] });
  warnings.push(...metalChecks(params, v.split !== 'panels'));
  if (failed(warnings)) return shapeModel('duct', params, { warnings });
  const s = toInside(v.sizeRef, Number(params.thickness) || 0);
  const w = v.w + s, h = v.h + s;
  if (!(w > 0 && h > 0)) { warnings.push(err('The plate is too thick for this opening.', 'duct.w')); return shapeModel('duct', params, { warnings }); }
  return tubeModel('duct', params, [ring(w, h), ring(w, h, 0, 0, v.length)], v.split, warnings, { w, h, length: v.length });
}

/* ------------------------------------------------------------------- hopper */

export const HOPPER = {
  w1: 300, h1: 300, w2: 1500, h2: 1200, sizeRef: 'id', by: 'height', height: 1100, angle: 60,
  offX: 0, offY: 0, skirt1: 0, skirt2: 0, split: 'panels',
};

/**
 * Hopper: outlet below, inlet above. Every wall is flat because the two
 * openings are parallel and square to each other, wherever the outlet sits.
 */
export function buildHopper(params) {
  const by = params.hopper?.by;
  const { v, warnings } = readNumbers(params.hopper, 'hopper', {
    w2: ['Inlet width', 0, 1e5], h2: ['Inlet depth', 0, 1e5], w1: ['Outlet width', 0, 1e5], h1: ['Outlet depth', 0, 1e5],
    offX: ['Outlet shift sideways', -1e5, 1e5], offY: ['Outlet shift front to back', -1e5, 1e5],
    skirt1: ['Outlet collar', -0, 1e5], skirt2: ['Inlet collar', -0, 1e5],
    ...(by === 'height' ? { height: ['Height', 0, 1e5] } : { angle: ['Least slope', 0, 89.9] }),
  });
  const tall = v.skirt1 > 0 || v.skirt2 > 0;
  warnings.push(...metalChecks(params, tall || v.split !== 'panels'));
  const stop = () => shapeModel('hopper', params, { warnings });
  if (failed(warnings)) return stop();
  const s = toInside(v.sizeRef, Number(params.thickness) || 0);
  const [w1, h1, w2, h2] = [v.w1 + s, v.h1 + s, v.w2 + s, v.h2 + s];
  if (Math.min(w1, h1, w2, h2) <= 0) { warnings.push(err('The plate is too thick for the smaller opening.')); return stop(); }

  // How far each wall leans out from the outlet edge to the inlet edge.
  const lean = {
    front: h2 / 2 - h1 / 2 + v.offY, back: h2 / 2 - h1 / 2 - v.offY,
    left: w2 / 2 - w1 / 2 + v.offX, right: w2 / 2 - w1 / 2 - v.offX,
  };
  const most = Math.max(...Object.values(lean).map(Math.abs));
  const corner = Math.max(...['front', 'back'].flatMap((a) => ['left', 'right'].map((b) => Math.hypot(lean[a], lean[b]))));
  let H = v.height;
  if (by !== 'height') {
    const out = by === 'valley' ? corner : most;
    if (out < 1e-9) { warnings.push(err('The walls are upright, so set the height instead of a slope.', 'hopper.angle')); return stop(); }
    H = out * Math.tan(rad(v.angle));
  }
  const rings = [];
  if (v.skirt1 > 0) rings.push(ring(w1, h1, v.offX, v.offY, -v.skirt1));
  rings.push(ring(w1, h1, v.offX, v.offY, 0), ring(w2, h2, 0, 0, H));
  if (v.skirt2 > 0) rings.push(ring(w2, h2, 0, 0, H + v.skirt2));
  if (tall && v.split !== 'panels') warnings.push(info('With a collar folded on, the hopper is cut as four panels.'));

  const at = tall && v.skirt1 > 0 ? 1 : 0;
  const slope = (x) => Math.atan2(H, Math.abs(x));
  const walls = SIDES.map((side) => ({ side, slope: slope(lean[side]) }));
  const corners = tubeCorners(rings, at);
  const valley = Math.min(...corners.map((c) => c.slope));
  if (valley < rad(45)) warnings.push(warn(`The shallowest corner slopes only ${deg(valley).toFixed(1)}°. Many bulk materials will hang up there.`));
  return tubeModel('hopper', params, rings, v.split, warnings, { w1, h1, w2, h2, height: H, walls, corners, valley, volume: (H / 3) * frustum(w1, h1, w2, h2) });
}
/** Prismatoid: three times the mean area over the height. */
const frustum = (a, b, c, d) => (a * b + c * d + 4 * ((a + c) / 2) * ((b + d) / 2)) / 2;

/* ------------------------------------------------------------ angled offset */

/**
 * Offset with flat walls. `mitred` joints split the angle, so the duct keeps
 * its full section; `straight` joints are square to the ends, which is easier
 * to lay out but narrows the sloping part.
 */
export function angledOffset(params, v, warnings, w, h) {
  const { dx, dy, run, end1, end2 } = v;
  const L = Math.hypot(dx, dy, run);
  const d = [dx / L, dy / L, run / L];
  const n = v.joint === 'straight' ? [0, 0, 1] : norm3([d[0], d[1], d[2] + 1]);
  // Corner lines run straight up, then along d; they turn on the joint plane.
  const onPlane = (c, z0) => ring(w, h).map(([x, y]) => [c[0] + x, c[1] + y, z0 - (n[0] * x + n[1] * y) / n[2]]);
  const j1 = onPlane([0, 0], end1), j2 = onPlane([dx, dy], end1 + run);
  const top = end1 + run + end2;
  const rise = (Math.abs(n[0]) * w + Math.abs(n[1]) * h) / (2 * n[2]);
  if (n[2] < 1 && (end1 < rise - 1e-9 || end2 < rise - 1e-9)) {
    warnings.push(err(`Mitred joints need at least ${rise.toFixed(1)} mm of straight at each end. Lengthen the ends or use square joints.`, end1 < rise ? 'offset.end1' : 'offset.end2'));
    return null;
  }
  const rings = [j1, j2];
  // A square joint with no straight is just the end itself.
  if (end1 > 1e-9) rings.unshift(ring(w, h, 0, 0, 0));
  if (end2 > 1e-9) rings.push(ring(w, h, dx, dy, top));
  const turn = Math.acos(d[2]);
  const flatness = Math.max(...tubeFaces(rings).flat().map((f) => planarity(f.pts)));
  return { rings, turn, flatness, sloping: L, across: v.joint === 'straight' ? [w * Math.sqrt(1 - d[0] ** 2), h * Math.sqrt(1 - d[1] ** 2)] : [w, h] };
}

export { tubeModel };
