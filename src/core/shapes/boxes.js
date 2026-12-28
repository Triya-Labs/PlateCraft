/**
 * Boxes with openings: end cap, plenum box, hood and rainwater head. All are
 * worked out on their inside faces, where plates that are welded at a corner meet
 * along the inside corner line and the outside is open for weld.
 *
 * Axes: x across the width, y from front to back, z up. Openings in a wall are placed
 * from its lower left corner as seen from outside, and those in the top or bottom
 * from the front left corner as seen from above.
 *
 * @module core/shapes/boxes
 */

import { unfoldNet, showFace, roundHole, rectHole, holesClash } from '../flat/net.js';
import { rectPath } from '../flat/path.js';
import { ovalOf, ovalRing } from '../flat/section.js';
import { SIDES } from '../flat/panels.js';
import { TAU } from '../flat/rolled.js';
import { Mesh } from '../flat/mesh.js';
import { bendOf } from '../bend.js';
import { dist3 } from '../vec.js';
import { readNumbers, metalChecks, failed, shapeModel, toInside, err, warn, info } from './common.js';

const ring = (w, d, z, y = 0) => [[-w / 2, y - d / 2, z], [w / 2, y - d / 2, z], [w / 2, y + d / 2, z], [-w / 2, y + d / 2, z]];
const title = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;

/** Flat faces of wall `j` going up through the rings, each folded from the one below. */
function wall(rings, j, { bottom = 'end1', top = 'end2' } = {}) {
  const k = (j + 1) % 4, seam = j % 2 ? 'seam2' : 'seam1', out = [];
  for (let i = 0; i < rings.length - 1; i++) {
    out.push({
      side: SIDES[j], pts: [rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k]],
      edges: [i ? 'fold' : bottom, seam, i < rings.length - 2 ? 'fold' : top, seam], ...(i ? { on: i - 1 } : {}),
    });
  }
  return out;
}
/** Top or bottom plate, listed as seen from inside. */
const lid = (r, up, edge = 'corner') => ({ side: up ? 'top' : 'bottom', pts: up ? [r[1], r[0], r[3], r[2]] : r, edges: [edge, edge, edge, edge] });

/** Opening in a face, from the person's own measurements. Faces are drawn from inside, so those read from outside are mirrored. */
function opening(face, o) {
  const x = face.side === 'bottom' ? o.x : dist3(face.pts[0], face.pts[1]) - o.x;
  return o.shape === 'rect' ? rectHole(x, o.y, o.w, o.h) : roundHole(x, o.y, o.w);
}

/** Unfold each group of faces, or explain on the right input why it cannot be made. */
function blanks(groups, bend, warnings, holeField) {
  return groups.flatMap(({ name, faces, more = {} }) => {
    const raw = unfoldNet(faces, bend);
    const side = faces[raw.face]?.side;
    if (raw.problem === 'bend') warnings.push(err(`There is not enough flat left beside the bend on the ${side}. Use a smaller bend radius or thinner plate.`, 'bend.radius'));
    else if (raw.problem) warnings.push(err(`An opening in the ${side} runs into its edge or a bend. Move it or make it smaller.`, holeField));
    return raw.problem ? [] : [{ ...raw, name, face: 'inside', edgeNames: { corner: 'Welded corner' }, ...more }];
  });
}

/** Place openings, check that they do not overlap, and return them by face. */
function cutOpenings(faces, list, warnings, field) {
  const placed = [];
  list.forEach((o, i) => {
    const face = faces.find((f) => f.side === o.face);
    if (!face) { warnings.push(err(`Opening ${i + 1} is in the ${o.face}, which is left open.`, field(i))); return; }
    const hole = opening(face, o);
    const other = placed.findIndex((p) => p.face === face && holesClash(p.hole, hole));
    if (other >= 0) warnings.push(err(`Openings ${placed[other].i + 1} and ${i + 1} overlap.`, field(i)));
    placed.push({ face, hole, i });
    face.holes = [...(face.holes || []), hole];
  });
}

const preview = (groups) => { const mesh = new Mesh(); groups.forEach((g) => g.faces.forEach((f) => showFace(mesh, f))); return mesh; };
const inner = (v, params, a, b) => { const s = toInside(v.sizeRef, Number(params.thickness) || 0); return [v[a] + s, v[b] + s]; };

/* --------------------------------------------------------------- plenum box */

export const PLENUM = {
  w: 800, d: 500, h: 400, sizeRef: 'id', open: 'none', make: 'panels',
  openings: [{ face: 'front', shape: 'round', w: 200, h: 200, x: 250, y: 200 }, { face: 'front', shape: 'round', w: 200, h: 200, x: 550, y: 200 }],
};
export const MAX_OPENINGS = 24;

export function buildPlenum(params) {
  const { v, warnings } = readNumbers(params.plenum, 'plenum', { w: ['Width', 0, 1e5], d: ['Depth', 0, 1e5], h: ['Height', 0, 1e5] });
  const list = (Array.isArray(v.openings) ? v.openings : []).map((o, i) => {
    const r = readNumbers(o, `plenum.openings.${i}`, {
      w: [`Size of opening ${i + 1}`, 0, 1e5], ...(o?.shape === 'rect' ? { h: [`Height of opening ${i + 1}`, 0, 1e5] } : {}),
      x: [`Position of opening ${i + 1}`, -1e5, 1e5], y: [`Position of opening ${i + 1}`, -1e5, 1e5],
    });
    warnings.push(...r.warnings);
    return r.v;
  });
  if (list.length > MAX_OPENINGS) warnings.push(err(`Use at most ${MAX_OPENINGS} openings.`));
  warnings.push(...metalChecks(params, v.make !== 'panels'));
  const stop = () => shapeModel('plenum', params, { warnings });
  if (failed(warnings)) return stop();
  const [w, d] = inner(v, params, 'w', 'd'), h = v.h + toInside(v.sizeRef, Number(params.thickness) || 0);
  if (Math.min(w, d, h) <= 0) { warnings.push(err('The plate is too thick for this box.', 'plenum.w')); return stop(); }

  const rings = [ring(w, d, 0), ring(w, d, h)], open = (s) => v.open === s;
  const edge = { bottom: open('bottom') ? 'end1' : 'corner', top: open('top') ? 'end2' : 'corner' };
  const walls = SIDES.map((_, j) => wall(rings, j, edge)[0]);
  const lids = [...(open('bottom') ? [] : [lid(rings[0], false)]), ...(open('top') ? [] : [lid(rings[1], true)])];
  const used = walls.filter((f) => !open(f.side));
  // The walls beside an open front are left with a free edge there.
  if (v.open === 'front') { walls[1].edges[1] = 'end1'; walls[3].edges[3] = 'end1'; lids.forEach((l) => { l.edges[0] = 'end1'; }); }
  cutOpenings([...used, ...lids], list, warnings, (i) => `plenum.openings.${i}.x`);
  if (failed(warnings)) return stop();

  const wrap = v.make === 'wrap';
  // Seen from inside, the walls follow each other right to left.
  const order = v.open === 'front' ? [1, 2, 3] : [0, 1, 2, 3];
  const groups = [
    ...(wrap ? [{ name: 'Walls, folded', faces: order.map((j, i) => ({ ...walls[j], on: i ? i - 1 : undefined })) }] : used.map((f) => ({ name: title(f.side), faces: [f] }))),
    ...lids.map((f) => ({ name: title(f.side), faces: [f] })),
  ];
  const raws = blanks(groups, bendOf(params), warnings, 'plenum.w');
  return shapeModel('plenum', params, {
    raws, mesh: preview(groups), warnings, base: rings[0], top: rings[1], solid: v.open === 'none' && !list.length,
    data: { w, d, h, volume: w * d * h, openings: list.length, openArea: list.reduce((s, o) => s + (o.shape === 'rect' ? o.w * o.h : (Math.PI * o.w * o.w) / 4), 0) },
  });
}

/* --------------------------------------------------------------------- hood */

export const HOOD = {
  w: 1500, d: 900, sizeRef: 'id', lip: 100, height: 600, topW: 1500, topD: 400, place: 'wall', count: 2, shape: 'round', size: 250, sizeD: 200,
};

/** Canopy hood: an upright lip, sloping sides and a flat top with evenly spaced outlets. */
export function buildHood(params) {
  const p = params.hood;
  const { v, warnings } = readNumbers(p, 'hood', {
    w: ['Width', 0, 1e5], d: ['Depth', 0, 1e5], lip: ['Lip height', -0, 1e5], height: ['Overall height', 0, 1e5], topW: ['Top width', 0, 1e5], topD: ['Top depth', 0, 1e5],
    count: ['Number of outlets', -0, 12], ...(Number(p?.count) > 0 || p?.count === '' ? { size: [p?.shape === 'rect' ? 'Outlet width' : 'Outlet diameter', 0, 1e5] } : {}),
    ...(p?.shape === 'rect' && Number(p?.count) > 0 ? { sizeD: ['Outlet depth', 0, 1e5] } : {}),
  });
  warnings.push(...metalChecks(params, v.lip > 0));
  const stop = () => shapeModel('hood', params, { warnings });
  if (failed(warnings)) return stop();
  const [w, d] = inner(v, params, 'w', 'd'), [tw, td] = inner(v, params, 'topW', 'topD');
  if (Math.min(w, d, tw, td) <= 0) { warnings.push(err('The sheet is too thick for this size.', 'hood.topD')); return stop(); }
  if (v.height <= v.lip) { warnings.push(err('The overall height must be more than the lip.', 'hood.height')); return stop(); }
  const back = v.place === 'wall' ? (d - td) / 2 : 0;
  const rings = [...(v.lip > 0 ? [ring(w, d, 0)] : []), ring(w, d, v.lip), ring(tw, td, v.height, back)];
  const cover = lid(rings.at(-1), true), n = Math.round(v.count);
  // Outlets sit in the middle of equal shares of the top.
  const list = Array.from({ length: n }, (_, i) => ({ face: 'top', shape: v.shape, w: v.size, h: v.sizeD, x: (tw * (i + 0.5)) / n, y: td / 2 }));
  cutOpenings([cover], list, warnings, () => 'hood.size');
  if (failed(warnings)) return stop();

  const walls = SIDES.map((s, j) => ({ name: title(s), faces: wall(rings, j, { top: 'corner' }) }));
  const groups = [...walls, { name: 'Top', faces: [cover] }];
  const raws = blanks(groups, bendOf(params), warnings, 'hood.size');
  const slope = (run) => (Math.atan2(v.height - v.lip, Math.abs(run)) * 180) / Math.PI;
  const run = { front: (d - td) / 2 + back, back: (d - td) / 2 - back, ends: (w - tw) / 2 };
  if (n) warnings.push(info('Outlet collars are not included. Make them as a cylinder shell or a straight duct.'));
  return shapeModel('hood', params, {
    raws, mesh: preview(groups), warnings, base: rings[0], top: rings.at(-1),
    data: { w, d, tw, td, slopes: { front: slope(run.front), back: slope(run.back), ends: slope(run.ends) }, openArea: list.reduce((s, o) => s + (o.shape === 'rect' ? o.w * o.h : (Math.PI * o.w * o.w) / 4), 0), pitch: n ? tw / n : 0, count: n },
  });
}

/* ----------------------------------------------------------- rainwater head */

export const RAINWATER = {
  w: 350, d: 220, sizeRef: 'id', box: 150, taper: 150, outW: 100, outD: 100, collar: 60, back: 40, outlet: 'rect', hole: 80, overflow: 'yes', slotW: 120, slotH: 40, slotUp: 90,
};

/** Rainwater head: a box with an upright back, narrowing to the outlet, with an overflow in the front. */
export function buildRainwater(params) {
  const p = params.rainwater, round = p?.outlet === 'round', slot = p?.overflow === 'yes';
  const { v, warnings } = readNumbers(p, 'rainwater', {
    w: ['Width', 0, 1e5], d: ['Depth', 0, 1e5], box: ['Height of the box', 0, 1e5], taper: ['Height of the sloping part', 0, 1e5],
    outW: [round ? 'Width of the flat bottom' : 'Outlet width', 0, 1e5], outD: [round ? 'Depth of the flat bottom' : 'Outlet depth', 0, 1e5], back: ['Fixing strip above the back', -0, 1e5],
    ...(round ? { hole: ['Outlet hole', 0, 1e5] } : { collar: ['Outlet collar', -0, 1e5] }),
    ...(slot ? { slotW: ['Overflow width', 0, 1e5], slotH: ['Overflow height', 0, 1e5], slotUp: ['Overflow above the bottom of the box', 0, 1e5] } : {}),
  });
  warnings.push(...metalChecks(params, true));
  const stop = () => shapeModel('rainwater', params, { warnings });
  if (failed(warnings)) return stop();
  const [w, d] = inner(v, params, 'w', 'd'), [ow, od] = inner(v, params, 'outW', 'outD');
  if (Math.min(w, d, ow, od) <= 0) { warnings.push(err('The sheet is too thick for this size.', 'rainwater.outW')); return stop(); }
  if (ow > w + 1e-9 || od > d + 1e-9) { warnings.push(err('The outlet must not be larger than the box.', ow > w ? 'rainwater.outW' : 'rainwater.outD')); return stop(); }
  const collar = round ? 0 : v.collar, y = (d - od) / 2, z1 = collar + v.taper, z2 = z1 + v.box;
  const rings = [...(collar > 0 ? [ring(ow, od, 0, y)] : []), ring(ow, od, collar, y), ring(w, d, z1), ring(w, d, z2)];
  const walls = SIDES.map((s, j) => ({ name: title(s), faces: wall(rings, j, { bottom: round ? 'corner' : 'end1' }) }));
  if (slot) {
    const face = walls[0].faces.at(-1);
    face.holes = [rectHole(w / 2, v.slotUp + v.slotH / 2, v.slotW, v.slotH)];
  }
  if (v.back > 0) {
    const faces = walls[2].faces, below = faces.at(-1), [, , a, b] = below.pts;
    below.edges[2] = 'fold';
    faces.push({ side: 'back', pts: [b, a, [a[0], a[1], z2 + v.back], [b[0], b[1], z2 + v.back]], edges: ['fold', 'free', 'free', 'free'], on: faces.length - 1 });
  }
  const groups = [...walls];
  if (round) {
    const floor = lid(rings[0], false);
    floor.holes = [roundHole(ow / 2, od / 2, v.hole)];
    groups.push({ name: 'Bottom', faces: [floor] });
  }
  const raws = blanks(groups, bendOf(params), warnings, 'rainwater');
  for (const e of warnings) if (e.field === 'rainwater') e.field = / bottom /.test(e.text) ? 'rainwater.hole' : 'rainwater.slotW';
  const least = Math.atan2(v.taper, Math.max((w - ow) / 2, d - od));
  const outArea = round ? (Math.PI * v.hole ** 2) / 4 : ow * od;
  if (slot && v.slotW * v.slotH < outArea) warnings.push(info('The overflow is smaller than the outlet. Check that it can carry the flow if the outlet blocks.'));
  return shapeModel('rainwater', params, {
    raws, mesh: preview(groups), warnings, base: rings[0], top: rings.at(-1),
    data: { height: z2, slope: least, outArea, overflow: slot ? v.slotW * v.slotH : 0, volume: w * d * v.box + (v.taper / 6) * (ow * od + w * d + (ow + w) * (od + d)) },
  });
}

/* ------------------------------------------------------------------ end cap */

export const CAP = { shape: 'rect', w: 400, h: 300, dia: 300, depth: 40, sizeRef: 'id', divisions: 16 };

/** Cap for the end of a duct: folded from one plate when rectangular, a disc and a rolled rim when round or flat oval. */
export function buildCap(params) {
  const p = params.cap, round = p?.shape === 'round', rect = !round && p?.shape !== 'oval';
  const { v, warnings } = readNumbers(p, 'cap', {
    ...(round ? { dia: ['Diameter', 0, 1e5] } : { w: ['Width', 0, 1e5], h: ['Height', 0, 1e5] }), depth: ['Depth of the rim', rect ? 0 : -0, 1e5],
  });
  warnings.push(...metalChecks(params, rect));
  const stop = () => shapeModel('cap', params, { warnings });
  if (failed(warnings)) return stop();
  const t = Number(params.thickness) || 0, s = toInside(v.sizeRef, t);
  const w = (round ? v.dia : v.w) + s, h = (round ? v.dia : v.h) + s;
  if (Math.min(w, h) <= 0) { warnings.push(err('The sheet is too thick for this size.', round ? 'cap.dia' : 'cap.w')); return stop(); }

  if (rect) {
    const low = ring(w, h, 0), high = ring(w, h, v.depth);
    const faces = [{ ...lid(low, false, 'fold') }, ...SIDES.map((_, j) => ({ ...wall([low, high], j)[0], on: 0 }))];
    const groups = [{ name: 'Cap', faces }];
    const raws = blanks(groups, bendOf(params), warnings, 'cap.w');
    return shapeModel('cap', params, { raws, mesh: preview(groups), warnings, base: [], top: high, data: { w, h, depth: v.depth, girth: 2 * (w + h), rect } });
  }
  // The disc covers the end of the rim, so its edge is flush with the outside.
  const o = ovalOf(w + 2 * t, h + 2 * t), mid = ovalOf(w + t, h + t);
  const b = Math.tan(Math.PI / 8), r = o.r;
  const contour = round || o.fu + o.fv < 1e-9
    ? [0, 1, 2, 3].map((q) => [r * Math.cos((q * TAU) / 4), r * Math.sin((q * TAU) / 4), b])
    : o.fu > 0 ? [[-o.fu, -r, 0], [o.fu, -r, b], [o.fu + r, 0, b], [o.fu, r, 0], [-o.fu, r, b], [-o.fu - r, 0, b]]
      : [[r, -o.fv, 0], [r, o.fv, b], [0, o.fv + r, b], [-r, o.fv, 0], [-r, -o.fv, b], [0, -o.fv - r, b]];
  const raws = [{ contour, edges: contour.map(() => 'free'), face: 'outside', name: round ? 'Disc' : 'End plate' }];
  if (v.depth > 0) raws.push({ contour: rectPath(mid.girth, v.depth), edges: ['joint1', 'seam2', 'end2', 'seam1'], face: 'outside', name: 'Rim', row: 1, edgeNames: { joint1: 'Joint to the end plate' } });
  if (v.depth > 0 && mid.r < 5 * t) warnings.push(warn('This is a tight roll for the thickness. Check that your rolls can make it.'));
  const around = ovalRing(mid), mesh = new Mesh(), at = (z) => around.map((q) => [q.u, q.v, z]);
  mesh.polygon(around.map((q) => [q.u, q.v]).reverse(), ([x, y]) => [x, y, 0]);
  if (v.depth > 0) mesh.grid([at(0), at(v.depth)], { closed: true, seams: [0] });
  return shapeModel('cap', params, { raws, mesh, warnings, base: [], top: v.depth > 0 ? at(v.depth) : [], data: { w, h, depth: v.depth, girth: mid.girth, rect } });
}

