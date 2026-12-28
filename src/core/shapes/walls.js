/**
 * More flat-plate work: reducing elbow, rectangular Y-branch, polygon to
 * round, and flat plates such as flanges, gussets and baffles.
 *
 * @module core/shapes/walls
 */

import { cheeked } from './cheeks.js';
import { wrapStrip } from '../flat/panels.js';
import { arcPath, rectPath, reversePath } from '../flat/path.js';
import { unrollStrip, level } from '../flat/ruled.js';
import { runPoints } from '../flat.js';
import { bendOf } from '../bend.js';
import { Mesh } from '../flat/mesh.js';
import { TAU } from '../flat/rolled.js';
import { readNumbers, metalChecks, failed, shapeModel, toInside, toMean, rad, err, warn } from './common.js';

const xy = (r, a) => [r * Math.cos(a), r * Math.sin(a), 0];
const gap = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
/** Join pieces of path, dropping points that repeat. An arc's own end gives way to the start of what follows. */
const join = (...parts) => parts.flat().filter((p, i, all) => i === all.length - 1 || gap(p, all[i + 1]) > 1e-9);

/* ------------------------------------------------- reducing rectangular elbow */

export const REDUCING_ELBOW = { w1: 600, w2: 400, h: 400, throat: 400, angle: 90, sizeRef: 'id' };

/** Elbow whose width changes and depth stays, so the cheeks are flat. The heel is one bend with a straight at the wider side. */
export function buildReducingElbow(params) {
  const { v, warnings } = readNumbers(params.reducingElbow, 'reducingElbow', {
    w1: ['Inlet width', 0, 1e5], w2: ['Outlet width', 0, 1e5], h: ['Depth', 0, 1e5], throat: ['Throat radius', 0, 1e5], angle: ['Bend angle', 0, 150],
  });
  warnings.push(...metalChecks(params));
  const stop = () => shapeModel('reducingElbow', params, { warnings });
  if (failed(warnings)) return stop();
  const t = Number(params.thickness) || 0, s = toInside(v.sizeRef, t), a = rad(v.angle);
  const w1 = v.w1 + s, w2 = v.w2 + s, h = v.h + s, r = v.throat - s / 2;
  if (Math.min(w1, w2, h) <= 0) warnings.push(err('The plate is too thick for this opening.', 'reducingElbow.w2'));
  if (r - t <= 0) warnings.push(err('The throat radius must be more than the thickness.', 'reducingElbow.throat'));
  if (failed(warnings)) return stop();
  // Heel lines from both ends meet at X; the shorter one sets the bend.
  const A = r + w1, B = r + w2, l1 = (B - A * Math.cos(a)) / Math.sin(a), l2 = (A - B * Math.cos(a)) / Math.sin(a);
  if (Math.min(l1, l2) <= 1e-6) { warnings.push(err('The two widths differ too much for this angle and throat radius. Use a larger angle or throat.', 'reducingElbow.w2')); return stop(); }
  const T = Math.min(l1, l2), rh = T / Math.tan(a / 2);
  const c = [A - rh, l1 - T], end = xy(B, a);
  const heel = join([[A, 0, 0]], arcPath(c, rh, 0, a), [end]);
  if (rh < 5 * t) warnings.push(warn('The heel bend is tight for the thickness.'));
  return cheeked('reducingElbow', params, {
    right: { path: heel, name: 'Heel' }, left: { path: arcPath([0, 0], r, 0, a), name: 'Throat' }, h, symmetric: Math.abs(w1 - w2) < 1e-9, warnings,
    data: { w1, w2, throat: r, heel: rh, straight: Math.abs(l1 - l2), angle: a },
  });
}

/* ------------------------------------------------------- rectangular Y-branch */

export const RECT_Y = { w: 900, h: 400, wl: 450, al: 90, rl: 300, wr: 450, ar: 90, rr: 300, start: 100, end: 0, sizeRef: 'id' };

/**
 * Duct split into two legs, each turning away on its own throat radius and
 * keeping its own width; an angle of zero runs straight on. The heels meet at
 * the crotch. Depth is constant, so both cheeks are flat.
 */
export function buildRectY(params) {
  const { v, warnings } = readNumbers(params.rectY, 'rectY', {
    w: ['Main width', 0, 1e5], h: ['Depth', 0, 1e5], wl: ['Left leg width', 0, 1e5], wr: ['Right leg width', 0, 1e5],
    al: ['Left leg angle', -0, 120], ar: ['Right leg angle', -0, 120], rl: ['Left throat radius', 0, 1e5], rr: ['Right throat radius', 0, 1e5], start: ['Straight at the inlet', -0, 1e5], end: ['Straight at the outlets', -0, 1e5],
  });
  warnings.push(...metalChecks(params));
  const stop = () => shapeModel('rectY', params, { warnings });
  if (failed(warnings)) return stop();
  const t = Number(params.thickness) || 0, s = toInside(v.sizeRef, t), W = v.w + s, h = v.h + s, wl = v.wl + s, wr = v.wr + s;
  const rl = v.rl - s / 2, rr = v.rr - s / 2, al = rad(v.al), ar = rad(v.ar);
  if (Math.min(W, h, wl, wr) <= 0) warnings.push(err('The plate is too thick for this opening.', 'rectY.w'));
  if (al + ar < rad(10)) warnings.push(err('At least one leg has to turn away.', 'rectY.al'));
  if ((al && rl <= t) || (ar && rr <= t)) warnings.push(err('The throat radius must be more than the thickness.', al && rl <= t ? 'rectY.rl' : 'rectY.rr'));
  if (wl + wr < W - 1e-6) warnings.push(err('The two legs together must be at least as wide as the main.', 'rectY.wl'));
  if (wl >= W + (al ? 1e9 : 0) || wr >= W + (ar ? 1e9 : 0)) warnings.push(err('A straight leg must be narrower than the main.', wl >= W ? 'rectY.wl' : 'rectY.wr'));
  if (failed(warnings)) return stop();

  // Each leg in the frame of a left turn: throat on x = 0, flow up, turning to -x.
  // A straight leg runs to the top of the other one.
  const tall = (r, w, a) => (a ? (r + w) * Math.sin(Math.min(a, Math.PI / 2)) + v.end * Math.max(0, Math.cos(a)) : 0);
  const top = Math.max(tall(rl, wl, al), tall(rr, wr, ar));
  const wall = (r, w, a) => (a
    ? join(arcPath([-r, 0], r + w, 0, a), v.end ? [[-r + (r + w) * Math.cos(a) - v.end * Math.sin(a), (r + w) * Math.sin(a) + v.end * Math.cos(a), 0]] : [])
    : [[w, 0, 0], [w, top, 0]]);
  const mirror = (path) => path.map((q) => [-q[0], q[1], q[2] ? -q[2] : 0]);
  const shift = (path, x) => path.map((q) => [q[0] + x, q[1], q[2]]);
  const left = { throat: shift(wall(rl, 0, al), -W / 2), heel: shift(wall(rl, wl, al), -W / 2) };
  const right = { throat: shift(mirror(wall(rr, 0, ar)), W / 2), heel: shift(mirror(wall(rr, wr, ar)), W / 2) };

  // Where the heels cross. Left heel x falls and right heel x rises with height.
  const xl = (y) => (al ? -W / 2 - rl + Math.sqrt(Math.max(0, (rl + wl) ** 2 - y * y)) : -W / 2 + wl);
  const xr = (y) => (ar ? W / 2 + rr - Math.sqrt(Math.max(0, (rr + wr) ** 2 - y * y)) : W / 2 - wr);
  const most = Math.min(al ? (rl + wl) * Math.sin(Math.min(al, Math.PI / 2)) : top, ar ? (rr + wr) * Math.sin(Math.min(ar, Math.PI / 2)) : top);
  if (xl(most) > xr(most) + 1e-9) { warnings.push(err('The legs do not come apart. Make them narrower or turn them further.', v.al < v.ar ? 'rectY.al' : 'rectY.ar')); return stop(); }
  let lo = 0, hi = most;
  for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (xl(m) > xr(m)) lo = m; else hi = m; }
  const y = wl + wr > W + 1e-9 ? (lo + hi) / 2 : 0, crotch = [xl(y), y];
  // The heels carry their thickness into the gap between the legs, where they are side by side. Their outer faces
  // cross at a point above the crotch, and each heel starts where its outer corner is that point: the two touch and
  // do not overlap. The cheeks are cut straight across under them, which closes the slit below.
  const Ol = rl + wl + t, Or = rr + wr + t;
  const ol = (q) => (al ? -W / 2 - rl + Math.sqrt(Math.max(0, Ol * Ol - q * q)) : -W / 2 + wl + t);
  const or = (q) => (ar ? W / 2 + rr - Math.sqrt(Math.max(0, Or * Or - q * q)) : W / 2 - wr - t);
  const reach = Math.min(al ? Ol * Math.sin(Math.min(al, Math.PI / 2)) : top, ar ? Or * Math.sin(Math.min(ar, Math.PI / 2)) : top);
  if (ol(reach) >= or(reach) - 1e-9) { warnings.push(err('The legs do not come apart enough for this thickness. Turn them further.', v.al < v.ar ? 'rectY.al' : 'rectY.ar')); return stop(); }
  let below = y, above = reach;
  for (let i = 0; i < 80; i++) { const m = (below + above) / 2; if (ol(m) > or(m)) below = m; else above = m; }
  const touch = (below + above) / 2, fl = Math.asin(Math.min(1, touch / Ol)), fr = Math.asin(Math.min(1, touch / Or));
  /** Trim a heel to its start at the crotch. */
  const trim = (path, a, r, w, side) => {
    if (!a) return [[crotch[0], touch, 0], path.at(-1)];
    const from = side < 0 ? fl : fr, arc = join(arcPath([-r, 0], r + w, from, a), v.end ? [[-r + (r + w) * Math.cos(a) - v.end * Math.sin(a), (r + w) * Math.sin(a) + v.end * Math.cos(a), 0]] : []);
    return side < 0 ? shift(arc, -W / 2) : shift(mirror(arc), W / 2);
  };
  const neck = y + v.start;
  if (neck < 1) { warnings.push(err('The legs part right at the main opening, so the cheek would fall in two. Add a straight at the inlet.', 'rectY.start')); return stop(); }
  if (neck < 0.05 * W) warnings.push(warn(`Only ${neck.toFixed(1)} mm of the cheek is left between the main opening and the crotch. A longer straight at the inlet is stronger.`, 'rectY.start'));
  left.heel = trim(left.heel, al, rl, wl, -1); right.heel = trim(right.heel, ar, rr, wr, 1);

  if (v.start) { left.throat.unshift([-W / 2, -v.start, 0]); right.throat.unshift([W / 2, -v.start, 0]); }

  const rev = (path) => { const q = reversePath([...path.slice(0, -1), [...path.at(-1).slice(0, 2), 0]]); return [...q.slice(0, -1), [...q.at(-1).slice(0, 2), 0]]; };
  // Anticlockwise: up the right throat, across its outlet, down the right heel, up the left heel, its outlet, down the left throat.
  const parts = [right.throat, rev(right.heel), left.heel, rev(left.throat)], ends = ['end2', 'free', 'end2', 'end1'];
  const contour = [], edges = [];
  parts.forEach((path, i) => path.forEach((q, j) => {
    const last = j === path.length - 1;
    if (last && i === 1 && gap(q, parts[2][0]) < 1e-9) return; // the crotch starts the next path
    contour.push([q[0], q[1], last ? 0 : q[2] || 0]); edges.push(last ? ends[i] : 'seam1');
  }));
  const same = Math.abs(v.wl - v.wr) + Math.abs(v.al - v.ar) + Math.abs(v.rl - v.rr) < 1e-9;
  /** @type {Record<string, any>[]} */
  const raws = [{ contour, edges, name: 'Cheek', qty: 2, edgeNames: { free: 'Cut across the crotch' }, hand: same ? 'any' : 'pair', face: 'inside' }];
  const bend = bendOf(params), mesh = new Mesh();
  const flat = runPoints([...contour, contour[0]], h / 400 + 0.5).slice(0, -1);
  for (const z of [h / 2, -h / 2]) mesh.polygon(z > 0 ? flat : flat.slice().reverse(), (p) => [p[0], p[1], z], 'seam');
  const lengths = {};
  for (const [path, inside, name] of [[left.throat, 'right', 'Left throat'], [right.throat, 'left', 'Right throat'], [left.heel, 'left', 'Left heel'], [right.heel, 'right', 'Right heel']]) {
    if (path.length < 2 || path.every((q) => gap(q, path[0]) < 1e-9)) continue;
    const strip = wrapStrip(path, h, inside, bend);
    const heel = /heel/.test(name);
    raws.push({ ...strip, edges: strip.edges.map((e) => (heel && e === 'end1' ? 'joint1' : e)), edgeNames: { joint1: 'Edge at the crotch' }, name, face: 'inside', row: 1 });
    lengths[name] = strip.length;
    const line = runPoints(path, h / 400 + 0.5), up = inside === 'left' ? 1 : -1;
    mesh.grid([line.map((p) => [p[0], p[1], (-up * h) / 2]), line.map((p) => [p[0], p[1], (up * h) / 2])]);
  }
  return shapeModel('rectY', params, { raws, mesh, warnings, data: { crotch: neck, notch: Math.min(left.heel[0][1], right.heel[0][1]) + v.start, lengths, areas: [W * h, wl * h, wr * h], contour, h } });
}

/* ------------------------------------------------------------ polygon to round */

export const POLY_ROUND = { sides: 8, flats: 600, d: 300, height: 400, offX: 0, offY: 0, sizeRef: 'id', split: 1 };

/** Regular polygon below, circle above: flat triangles on the sides, cone corners between. */
export function buildPolyRound(params) {
  const { v, warnings } = readNumbers(params.polyRound, 'polyRound', {
    sides: ['Number of sides', 3, 24], flats: ['Size across the flats', 0, 1e5], d: ['Round diameter', 0, 1e5], height: ['Height', 0, 1e5],
    offX: ['Shift sideways', -1e5, 1e5], offY: ['Shift front to back', -1e5, 1e5], split: ['Pieces', 1, 2],
  });
  warnings.push(...metalChecks(params));
  const stop = () => shapeModel('polyRound', params, { warnings });
  if (failed(warnings)) return stop();
  const t = Number(params.thickness) || 0, s = toMean(v.sizeRef, t), n = Math.round(v.sides), r = (v.d + s) / 2, F = (v.flats + s) / 2;
  if (Math.min(r, F) * 2 <= t) { warnings.push(err('The plate is too thick for this opening.', 'polyRound.d')); return stop(); }
  const step = TAU / n, corner = F / Math.cos(step / 2), H = v.height, fine = Math.max(4, Math.ceil(360 / n));
  // Side 0 faces the front; sides run anticlockwise. Each side's triangle stands on the circle point facing it.
  const facing = (k) => -Math.PI / 2 + k * step;
  const mid = (k) => [F * Math.cos(facing(k)), F * Math.sin(facing(k)), 0];
  const node = (k) => [corner * Math.cos(facing(k) + step / 2), corner * Math.sin(facing(k) + step / 2), 0];
  const on = (a) => [v.offX + r * Math.cos(a), v.offY + r * Math.sin(a), H];
  const strip = (from, count) => {
    const A = [mid(from)], B = [on(facing(from))], lines = [];
    for (let k = from; k < from + count; k++) {
      for (let i = 0; i <= fine; i++) { A.push(node(k)); B.push(on(facing(k) + (step * i) / fine)); if (i === 0 || i === fine) lines.push(A.length - 1); }
      A.push(mid(k + 1)); B.push(B.at(-1));
    }
    const u = unrollStrip(A, B);
    const marks = lines.map((i) => ({ a: u.a[i], b: u.b[i], kind: 'tangent' }));
    return level({ ...u, marks }, u.a[0], u.a.at(-1));
  };
  const two = Number(v.split) === 2;
  const parts = two ? [strip(0, Math.floor(n / 2)), strip(Math.floor(n / 2), Math.ceil(n / 2))] : [strip(0, n)];
  const raws = parts.map((p, i) => ({ ...p, name: two ? `Half ${i + 1}` : 'Transition' }));
  const mesh = new Mesh(), base = [], top = [];
  const a3 = [], b3 = [], seams = [];
  for (let k = 0; k < n; k++) {
    if (k === 0 || (two && k === Math.floor(n / 2))) { seams.push(a3.length); a3.push(mid(k)); b3.push(on(facing(k))); }
    const m = Math.max(3, Math.round(72 / n));
    for (let i = 0; i <= m; i++) { a3.push(node(k)); b3.push(on(facing(k) + (step * i) / m)); }
  }
  mesh.grid([a3, b3], { closed: true, seams });
  for (let k = 0; k < n; k++) base.push(node(k));
  for (let i = 0; i < 72; i++) top.push(on((TAU * i) / 72));
  return shapeModel('polyRound', params, { raws, mesh, warnings, base, top, data: { n, side: 2 * F * Math.tan(step / 2), corner: corner * 2, girth: TAU * r, r, F, H } });
}

/* ----------------------------------------------------------------- flat plates */

export const PLATE_PART = {
  style: 'ring', d: 400, bore: 220, bolts: 8, pcd: 350, hole: 18, w: 600, h: 400, inW: 500, inH: 300, nx: 4, ny: 3, edge: 25,
  a: 200, b: 150, toe: 20, snipe: 25, cut: 25, qty: 1,
};

/** Flat plates that go with fabricated work: flanges, gussets, baffles and base plates. */
export function buildPlate(params) {
  const st = params.plate?.style;
  /** @type {Record<string, [string, number, number]>} */
  const rules = { qty: ['Number off', 1, 9999] };
  if (st === 'ring') Object.assign(rules, { d: ['Outside diameter', 0, 1e5], bore: ['Bore', -0, 1e5], bolts: ['Bolt holes', -0, 200], ...(Number(params.plate.bolts) ? { pcd: ['Bolt circle', 0, 1e5], hole: ['Hole diameter', 0, 1e4] } : {}) });
  if (st === 'frame') Object.assign(rules, { w: ['Outside width', 0, 1e5], h: ['Outside depth', 0, 1e5], inW: ['Opening width', -0, 1e5], inH: ['Opening depth', -0, 1e5], nx: ['Holes along the width', -0, 100], ny: ['Holes along the depth', -0, 100], ...(Number(params.plate.nx) || Number(params.plate.ny) ? { edge: ['Hole centre from the edge', 0, 1e4], hole: ['Hole diameter', 0, 1e4] } : {}) });
  if (st === 'gusset') Object.assign(rules, { a: ['Height', 0, 1e5], b: ['Width', 0, 1e5], toe: ['Toe', -0, 1e5], snipe: ['Corner cut-off', -0, 1e5] });
  if (st === 'baffle') Object.assign(rules, { d: ['Outside diameter', 0, 1e5], cut: ['Cut height, percent of the diameter', 0, 99] });
  const { v, warnings } = readNumbers(params.plate, 'plate', rules);
  warnings.push(...metalChecks(params));
  const stop = () => shapeModel('plate', params, { warnings });
  if (failed(warnings)) return stop();
  const circle = (x, y, d) => arcPath([x, y], d / 2, 0, TAU).slice(0, -1);
  let contour, holes = [], name, marks = [];
  if (st === 'ring') {
    const n = Math.round(v.bolts);
    if (v.bore >= v.d) warnings.push(err('The bore must be smaller than the outside.', 'plate.bore'));
    if (n && (v.pcd + v.hole >= v.d || v.pcd - v.hole <= v.bore)) warnings.push(err('The bolt holes run off the ring.', 'plate.pcd'));
    if (n > 1 && v.pcd * Math.sin(Math.PI / n) <= v.hole) warnings.push(err('The bolt holes touch each other.', 'plate.bolts'));
    contour = circle(0, 0, v.d);
    // Holes straddle the centre lines, as flanges are drilled.
    holes = [...(v.bore ? [circle(0, 0, v.bore)] : []), ...Array.from({ length: n }, (_, i) => { const a = Math.PI / 2 + ((i + 0.5) * TAU) / n; return circle((v.pcd / 2) * Math.cos(a), (v.pcd / 2) * Math.sin(a), v.hole); })];
    marks = [[[-v.d / 2, 0], [v.d / 2, 0]], [[0, -v.d / 2], [0, v.d / 2]]];
    name = v.bore ? 'Ring flange' : 'Blank flange';
  } else if (st === 'frame') {
    contour = rectPath(v.w, v.h, -v.w / 2, -v.h / 2);
    if ((v.inW && v.inW >= v.w) || (v.inH && v.inH >= v.h)) warnings.push(err('The opening must be smaller than the outside.', v.inW >= v.w ? 'plate.inW' : 'plate.inH'));
    const open = v.inW > 0 && v.inH > 0;
    if (open) holes.push(rectPath(v.inW, v.inH, -v.inW / 2, -v.inH / 2));
    const X = v.w / 2 - v.edge, Y = v.h / 2 - v.edge, nx = Math.round(v.nx), ny = Math.round(v.ny), at = new Map();
    const add = (x, y) => at.set(`${x.toFixed(6)},${y.toFixed(6)}`, [x, y]);
    for (let i = 0; i < nx; i++) for (const sy of [-1, 1]) add(nx > 1 ? -X + (2 * X * i) / (nx - 1) : 0, sy * Y);
    for (let i = 0; i < ny; i++) for (const sx of [-1, 1]) add(sx * X, ny > 1 ? -Y + (2 * Y * i) / (ny - 1) : 0);
    const centres = [...at.values()];
    if (centres.length) {
      if (v.edge <= v.hole / 2 || (open && centres.some(([x, y]) => Math.hypot(Math.max(0, Math.abs(x) - v.inW / 2), Math.max(0, Math.abs(y) - v.inH / 2)) <= v.hole / 2))) warnings.push(err('The holes run off the plate.', 'plate.edge'));
      else if (centres.some((p, i) => centres.some((q, j) => j > i && gap(p, q) <= v.hole))) warnings.push(err('The holes touch each other.', 'plate.nx'));
      holes.push(...centres.map(([x, y]) => circle(x, y, v.hole)));
    }
    name = open ? 'Frame flange' : 'Base plate';
  } else if (st === 'gusset') {
    if (v.toe + v.snipe >= Math.min(v.a, v.b)) warnings.push(err('The toe and corner cut-off use up the whole edge.', v.snipe > v.toe ? 'plate.snipe' : 'plate.toe'));
    contour = [[v.snipe, 0], [v.b, 0], [v.b, v.toe], [v.toe, v.a], [0, v.a], [0, v.snipe]].filter((p, i, all) => gap(p, all[(i + 1) % all.length]) > 1e-9).map((p) => [...p, 0]);
    name = 'Gusset';
  } else {
    const R = v.d / 2, y = R - (v.d * v.cut) / 100, a = Math.asin(y / R);
    // The cut takes the top off the disc.
    contour = arcPath([0, 0], R, Math.PI - a, TAU + a);
    marks = [[[-R, 0], [R, 0]]];
    name = 'Baffle';
  }
  if (failed(warnings)) return stop();
  const t = Number(params.thickness) || 0, mesh = solidPlate(contour, holes, t);
  return shapeModel('plate', params, {
    raws: [{ contour, edges: contour.map(() => 'free'), holes, name, qty: Math.round(v.qty), face: 'outside', marks: marks.map(([a, b]) => ({ a, b, kind: 'centre' })) }],
    mesh, warnings, solid: true, data: { holes: holes.length, ...(st === 'ring' && v.bolts > 1 ? { chord: v.pcd * Math.sin(Math.PI / Math.round(v.bolts)) } : {}), ...(st === 'baffle' ? { height: v.d * (1 - v.cut / 100), chord: 2 * Math.sqrt((v.d / 2) ** 2 - (v.d / 2 - (v.d * v.cut) / 100) ** 2) } : {}) },
  });
}

/** The plate as a solid, with every hole through it. */
function solidPlate(contour, holes, t) {
  const loop = (path) => {
    const p = runPoints([...path, path[0]], 0.5).slice(0, -1).map((q) => q.slice(0, 2));
    return p.reduce((s, q, i) => s + q[0] * p[(i + 1) % p.length][1] - q[1] * p[(i + 1) % p.length][0], 0) > 0 ? p : p.reverse();
  };
  const rim = loop(contour), inner = holes.map((h) => loop(h).reverse());
  const mesh = new Mesh(), edges = [rim, ...inner].flatMap((l) => l.map((p, i) => [p, l[(i + 1) % l.length]]));
  // Cut the face into level bands at every corner. In each band the metal lies between pairs of edges.
  const levels = [...new Set(edges.map(([p]) => Math.round(p[1] * 1e6) / 1e6))].sort((a, b) => a - b);
  const at = ([p, q], y) => p[0] + ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1]);
  for (let k = 1; k < levels.length; k++) {
    const [y0, y1] = [levels[k - 1], levels[k]], y = (y0 + y1) / 2;
    const cut = edges.filter(([p, q]) => (p[1] - y) * (q[1] - y) < 0).sort((a, b) => at(a, y) - at(b, y));
    for (let i = 0; i + 1 < cut.length; i += 2) {
      const [l, r] = [cut[i], cut[i + 1]], quad = [[at(l, y0), y0], [at(r, y0), y0], [at(r, y1), y1], [at(l, y1), y1]];
      for (const z of [t / 2, -t / 2]) mesh.polygon(z > 0 ? quad : quad.slice().reverse(), (p) => [p[0], p[1], z], 'none');
    }
  }
  for (const path of [rim, ...inner]) mesh.grid([path.map((p) => [...p, -t / 2]), path.map((p) => [...p, t / 2])], { closed: true });
  return mesh;
}
