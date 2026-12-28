/**
 * Round work beyond a single shell or cone: tank courses, tapered bends,
 * dished ends, insulation cladding and screw flights.
 *
 * @module core/shapes/revolve
 */

import { unrollCylinder, unrollCone, unrollConeTrimmed, coneOf, coneRho, halfTurn, TAU } from '../flat/rolled.js';
import { rectPath, arcPath } from '../flat/path.js';
import { squareCutOverlap, bevelAdvice } from '../bend.js';
import { Mesh } from '../flat/mesh.js';
import { norm3, dot } from '../vec.js';
import { readNumbers, metalChecks, failed, shapeModel, toMean, rad, deg, err, warn, info } from './common.js';

const N = 72;
const ring = (r, z, from = 0) => Array.from({ length: N }, (_, i) => { const a = from + (TAU * i) / N; return [r * Math.cos(a), r * Math.sin(a), z]; });
const disc = (r, hole = 0) => ({ contour: arcPath([0, 0], r, 0, TAU).slice(0, -1), edges: Array(4).fill('free'), holes: hole ? [arcPath([0, 0], hole, 0, TAU).slice(0, -1)] : [], face: 'outside' });

/* ------------------------------------------------------------- tank courses */

export const COURSES = { d: 6000, sizeRef: 'id', height: 5400, plateL: 6000, plateW: 1500, stagger: 'half' };

/** Tank shell in courses, each of equal plates butted end to end. */
export function buildCourses(params) {
  const { v, warnings } = readNumbers(params.courses, 'courses', {
    d: ['Tank diameter', 0, 1e5], height: ['Shell height', 0, 1e5], plateL: ['Longest plate', 0, 1e5], plateW: ['Course height', 0, 1e5],
  });
  warnings.push(...metalChecks(params));
  const stop = () => shapeModel('courses', params, { warnings });
  if (failed(warnings)) return stop();
  const t = Number(params.thickness) || 0, r = (v.d + toMean(v.sizeRef, t)) / 2, girth = TAU * r;
  if (r * 2 <= t) { warnings.push(err('The plate is too thick for this diameter.', 'courses.d')); return stop(); }
  const plates = Math.ceil(girth / v.plateL - 1e-9), rows = Math.ceil(v.height / v.plateW - 1e-9);
  if (plates > 60 || rows > 60) { warnings.push(err('This needs more than 60 plates in a row. Use a longer or wider plate.', plates > 60 ? 'courses.plateL' : 'courses.plateW')); return stop(); }
  const full = v.height - (rows - 1) * v.plateW < v.plateW - 1e-6 ? rows - 1 : rows, last = v.height - full * v.plateW;
  const L = girth / plates, shift = { half: 1 / 2, third: 1 / 3 }[v.stagger] ?? 1 / 2;
  const plate = (h, qty, name, row) => ({ contour: rectPath(L, h), edges: ['end1', 'seam2', 'end2', 'seam1'], qty, name, row, face: 'outside' });
  const raws = [];
  if (full) raws.push(plate(v.plateW, full * plates, 'Course plate', 0));
  if (last > 1e-6) raws.push(plate(last, plates, 'Top course plate', 1));
  if (last > 1e-6 && last < 300) warnings.push(info(`The top course is only ${last.toFixed(0)} mm high. Another course height may use the plate better.`));

  const mesh = new Mesh();
  for (let c = 0; c < rows; c++) {
    const z0 = c * v.plateW, z1 = Math.min(v.height, z0 + v.plateW), a0 = (TAU / plates) * shift * (v.stagger === 'half' ? c % 2 : c % 3);
    const k = Math.max(1, Math.round(N / plates)), pts = (z) => Array.from({ length: k * plates }, (_, i) => { const a = a0 + (TAU * i) / (k * plates); return [r * Math.cos(a), r * Math.sin(a), z]; });
    mesh.grid([pts(z0), pts(z1)], { closed: true, seams: Array.from({ length: plates }, (_, i) => i * k) });
  }
  return shapeModel('courses', params, {
    raws, mesh, warnings, base: ring(r, 0), top: ring(r, v.height),
    data: { r, girth, plates, rows, plate: L, last, offset: L * shift, volume: Math.PI * (r - t / 2) ** 2 * v.height, vertical: rows > 0 ? v.height * plates : 0, round: girth * (rows - 1) },
  });
}

/* ---------------------------------------------------------- tapered lobster */

export const TAPER_BEND = { d1: 600, d2: 400, sizeRef: 'id', radius: 900, angle: 90, pieces: 5, divisions: 16 };

/**
 * Bend that also reduces. A straight cone is cut by planes that lean by the
 * same angle to alternate sides; turning every second piece half a turn about
 * its cut makes the bend, because a cone cut by a plane is symmetric about the
 * middle of the cut.
 */
export function buildTaperBend(params) {
  const { v, warnings } = readNumbers(params.taperBend, 'taperBend', {
    d1: ['Inlet diameter', 0, 1e5], d2: ['Outlet diameter', 0, 1e5], radius: ['Centre line radius', 0, 1e6], angle: ['Bend angle', 0, 180],
    pieces: ['Pieces', 2, 12], divisions: ['Marking lines', 4, 96],
  });
  warnings.push(...metalChecks(params));
  const stop = () => shapeModel('taperBend', params, { warnings });
  if (failed(warnings)) return stop();
  if (Math.abs(v.d1 - v.d2) < 1e-6) { warnings.push(err('Both diameters are the same. Use a miter bend instead.', 'taperBend.d2')); return stop(); }
  const n = Math.round(v.pieces), beta = rad(v.angle) / (2 * (n - 1)), T = Math.tan(beta), L = 2 * (n - 1) * v.radius * T;
  const t = Number(params.thickness) || 0;
  // Sizes are read on the chosen face in the plane of each end.
  const k = (v.d2 - v.d1) / 2 / L, A = v.d1 / 2 + (toMean(v.sizeRef, t) / 2) * Math.hypot(1, k);
  if (Math.min(A, A + k * L) * 2 <= t) { warnings.push(err('The plate is too thick for the small end.', 'taperBend.d2')); return stop(); }
  const cone = coneOf(A, A + k * L, L);
  const tilt = (j) => (j === 0 || j === n ? 0 : j % 2 ? T : -T), at = (j) => (j === 0 ? 0 : j === n ? L : (2 * j - 1) * v.radius * T);
  const height = (j) => (a) => (at(j) + tilt(j) * A * Math.cos(a)) / (1 - tilt(j) * k * Math.cos(a));
  for (let j = 0; j < n; j++) for (let i = 0; i < N; i++) {
    const a = (TAU * i) / N;
    if (height(j + 1)(a) - height(j)(a) <= 0) { warnings.push(err('The cuts cross on the inside of the bend. Use a larger radius or fewer pieces.', 'taperBend.radius')); return stop(); }
  }
  // At the heel or throat the cone's own slope adds to the lean of the cut.
  warnings.push(...bevelAdvice(squareCutOverlap(beta + Math.atan(Math.abs(k)), t)));
  const from = Math.PI / 2, raws = [], pieces = [];
  for (let j = 0; j < n; j++) {
    const lo = height(j), hi = height(j + 1);
    const u = unrollConeTrimmed(cone, from, from + TAU, v.divisions, (a) => coneRho(cone, lo(a)), (a) => coneRho(cone, hi(a)));
    const edges = u.edges.map((e) => ((e === 'end1' && j > 0) || (e === 'end2' && j < n - 1) ? 'joint1' : e));
    raws.push({ ...u, edges, edgeNames: { joint1: 'Joint between pieces' }, name: `Piece ${j + 1}`, row: Math.floor(j / 3), marks: u.rays.slice(1, -1).map((q) => ({ a: q.a, b: q.b })), points: u.rays.map((q) => ({ label: String(q.n), p: q.a })) });
    pieces.push({ lo, hi, rays: u.rays });
  }

  // Put the pieces together: half a turn about the normal through each cut's middle.
  const mesh = new Mesh();
  let move = (p) => p, end = null, axis = null;
  const on = (a, z) => { const r = A + k * z; return [r * Math.cos(a), r * Math.sin(a), z]; };
  let base = [], top = [];
  for (let j = 0; j < n; j++) {
    if (j) {
      const p = on(0, height(j)(0)), q = on(Math.PI, height(j)(Math.PI)), c = p.map((x, i) => (x + q[i]) / 2), m = norm3([-tilt(j), 0, 1]), prev = move;
      move = (x) => { const d = x.map((w, i) => w - c[i]), s = 2 * dot(d, m); return prev(d.map((w, i) => c[i] + m[i] * s - w)); };
    }
    const rows = [height(j), height(j + 1)].map((f) => Array.from({ length: N }, (_, i) => { const a = from + (TAU * i) / N; return move(on(a, f(a))); }));
    mesh.grid(rows, { closed: true, seams: [0], wires: [18, 54] });
    if (!j) [base] = rows;
    if (j === n - 1) { [, top] = rows; end = move([0, 0, L]); axis = move([0, 0, L + 1]).map((x, i) => x - end[i]); }
  }
  return shapeModel('taperBend', params, {
    raws, mesh, warnings, base, top,
    data: { cone, beta, turn: Math.acos(Math.max(-1, Math.min(1, axis[2]))), length: L, end: [Math.hypot(end[0], end[1]), end[2]], pieces: pieces.map((p) => p.rays), n },
  });
}

/* -------------------------------------------------------------- dished ends */

export const DOME = { d: 2000, sizeRef: 'id', form: 'toris', make: 'petals', count: 24, crown: 700, skirt: 40, crownR: 2000, knuckle: 200 };

/** Meridian of a dished end from its centre to the rim: `at(s)` gives radius, height below the crown and dr/ds. */
export function meridian(form, R, crownR = 2 * R, knuckle = 0.2 * R) {
  if (form === 'hemi') return { S: (R * Math.PI) / 2, at: (s) => ({ r: R * Math.sin(s / R), h: R * (1 - Math.cos(s / R)), dr: Math.cos(s / R) }) };
  if (form === 'toris') {
    const f = Math.asin((R - knuckle) / (crownR - knuckle)), s1 = crownR * f, S = s1 + knuckle * (Math.PI / 2 - f);
    const h1 = crownR * (1 - Math.cos(f));
    return { S, at: (s) => {
      if (s <= s1) return { r: crownR * Math.sin(s / crownR), h: crownR * (1 - Math.cos(s / crownR)), dr: Math.cos(s / crownR) };
      const w = f + (s - s1) / knuckle;
      return { r: R - knuckle + knuckle * Math.sin(w), h: h1 + knuckle * (Math.cos(f) - Math.cos(w)), dr: Math.cos(w) };
    } };
  }
  // 2:1 ellipse, tabulated by arc length.
  const M = 4000, w = (i) => (Math.PI / 2) * (i / M), speed = (x) => R * Math.hypot(Math.cos(x), Math.sin(x) / 2), len = [0];
  for (let i = 0; i < M; i++) len.push(len[i] + ((w(1)) * (speed(w(i)) + 4 * speed(w(i + 0.5)) + speed(w(i + 1)))) / 6);
  return { S: len[M], at: (s) => {
    let lo = 0, hi = M;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (len[m] <= s) lo = m; else hi = m; }
    const x = w(lo + Math.min(1, (s - len[lo]) / (len[hi] - len[lo])));
    return { r: R * Math.sin(x), h: (R / 2) * (1 - Math.cos(x)), dr: (R * Math.cos(x)) / speed(x) };
  } };
}

/** Dished end from pressed petals and a crown plate, or from cone rings and a flat crown. */
export function buildDome(params) {
  const p = params.dome, petals = p?.make !== 'rings', toris = p?.form === 'toris';
  const { v, warnings } = readNumbers(p, 'dome', {
    d: ['Diameter', 0, 1e5], crown: ['Crown plate diameter', 0, 1e5], skirt: ['Straight flange', -0, 1e5], count: petals ? ['Number of petals', 3, 48] : ['Number of rings', 1, 24],
    ...(toris ? { crownR: ['Crown radius', 0, 1e6], knuckle: ['Knuckle radius', 0, 1e5] } : {}),
  });
  warnings.push(...metalChecks(params));
  const stop = () => shapeModel('dome', params, { warnings });
  if (failed(warnings)) return stop();
  const t = Number(params.thickness) || 0, R = (v.d + toMean(v.sizeRef, t)) / 2, n = Math.round(v.count);
  if (R * 2 <= t) { warnings.push(err('The plate is too thick for this diameter.', 'dome.d')); return stop(); }
  // Dish radii are given on the inside, like a head is ordered.
  const Rc = v.crownR + t / 2, Rk = v.knuckle + t / 2;
  if (toris && Rk >= R) { warnings.push(err('The knuckle radius must be less than half the diameter.', 'dome.knuckle')); return stop(); }
  if (toris && Rc < R) { warnings.push(err('The crown radius must be at least half the diameter.', 'dome.crownR')); return stop(); }
  const m = meridian(v.form, R, Rc, Rk), rc = v.crown / 2;
  if (rc >= R - 1) { warnings.push(err('The crown plate must be smaller than the head.', 'dome.crown')); return stop(); }
  let lo = 0, hi = m.S;
  for (let i = 0; i < 60; i++) { const c = (lo + hi) / 2; if (m.at(c).r < rc) lo = c; else hi = c; }
  const sc = (lo + hi) / 2, H = m.at(m.S).h;
  const raws = [], mesh = new Mesh();
  let excess = 0;
  const seam = -Math.PI / 2, z = (h) => H + v.skirt - h;
  if (petals) {
    warnings.push(warn('This surface cannot be flattened exactly. Make one as a trial before you cut the rest.'));
    // Every ring of the petal keeps its true length, drawn as the arc of the
    // cone that touches the head there, spaced truly along the middle line.
    const steps = 60, side = [];
    const spot = (s) => { const { r, dr } = m.at(Math.min(s, m.S)), half = (Math.PI * r) / n, straight = s > m.S || dr < 1e-6; return straight ? { half, y: s, q: Infinity } : { half, q: r / dr, y: s }; };
    const put = (c, x) => (c.q === Infinity ? [x, -c.y] : [c.q * Math.sin(x / c.q), -(c.y - c.q * (1 - Math.cos(x / c.q)))]);
    const stops = [...Array.from({ length: steps + 1 }, (_, i) => sc + ((m.S - sc) * i) / steps), ...(v.skirt ? [m.S + v.skirt] : [])];
    for (const s of stops) side.push(spot(s));
    const line = (c, a, b) => (c.q === Infinity ? [put(c, a), put(c, b)] : Array.from({ length: 17 }, (_, i) => put(c, a + ((b - a) * i) / 16)));
    // The drawn edge is a little longer than the seam it becomes; that is the error of the flat petal.
    const rim = side.map((c) => put(c, c.half));
    excess = rim.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - rim[i][0], q[1] - rim[i][1]), 0) - (m.S - sc + v.skirt);
    const long = m.S - sc + v.skirt;
    if (excess > 0.01 * long) {
      const enough = Math.ceil(n * Math.sqrt(excess / (0.0095 * long))); // the error falls with the square of the number
      warnings.push(warn(`Each petal's edge is ${excess.toFixed(0)} mm longer than the seam it becomes. ${enough <= 48 ? `Use about ${enough} petals` : 'Use more petals or a larger crown plate'} to bring it under 1%.`, 'dome.count'));
    }
    const outer = line(side.at(-1), -side.at(-1).half, side.at(-1).half), right = side.slice(1, -1).reverse().map((c) => put(c, c.half));
    const inner = line(side[0], side[0].half, -side[0].half), left = side.slice(1, -1).map((c) => put(c, -c.half));
    const contour = [...outer, ...right, ...inner, ...left].map((q) => [...q, 0]);
    const edges = contour.map((_, i) => (i < outer.length - 1 ? 'end1' : i < outer.length + right.length ? 'seam2' : i < outer.length + right.length + inner.length - 1 ? 'end2' : 'seam1'));
    raws.push({ contour, edges, name: 'Petal', qty: n, approx: true, face: 'outside', edgeNames: { end1: 'Rim', end2: 'Edge at the crown' } },
      { ...disc(sc), name: 'Crown plate', approx: true, row: 1 });
    const prof = [...Array.from({ length: 13 }, (_, i) => sc + ((m.S - sc) * i) / 12)].reverse().map((s) => m.at(s));
    const rows = [...(v.skirt ? [ring(R, 0, seam)] : []), ...prof.map((q) => ring(q.r, z(q.h), seam))];
    mesh.grid(rows, { closed: true, seams: Array.from({ length: n }, (_, i) => Math.round((i * N) / n)) });
    const cap = Array.from({ length: 6 }, (_, i) => m.at(sc * (1 - i / 5)));
    mesh.grid(cap.map((q) => ring(q.r, z(q.h), seam)), { closed: true });
  } else {
    const cuts = Array.from({ length: n + 1 }, (_, i) => sc + ((m.S - sc) * i) / n);
    const pts = cuts.map((s) => m.at(s));
    // Slopes from the rim to the flat crown. Each joint shares its turn between the two plates.
    const slopes = [...(v.skirt ? [Math.PI / 2] : []), ...pts.slice(1).map((q, i) => Math.atan2(q.h - pts[i].h, q.r - pts[i].r)).reverse(), 0];
    warnings.push(...bevelAdvice(Math.max(...slopes.slice(1).map((q, i) => squareCutOverlap((slopes[i] - q) / 2, t)))));
    if (v.skirt) { raws.push({ ...unrollCylinder({ r: R, lo: () => 0, hi: () => v.skirt, edgeLo: 'end1', edgeHi: 'joint1' }), ordinates: [], name: 'Straight flange' }); mesh.grid([ring(R, 0, seam), ring(R, v.skirt, seam)], { closed: true, seams: [0] }); }
    for (let i = n - 1; i >= 0; i--) {
      const a = pts[i + 1], b = pts[i], u = unrollCone(coneOf(a.r, b.r, a.h - b.h), 0, TAU);
      raws.push({ ...u, edges: u.edges.map((e) => (e === 'end2' || (e === 'end1' && (i < n - 1 || v.skirt)) ? 'joint1' : e)), edgeNames: { joint1: 'Joint between rings' }, name: `Ring ${n - i}` });
      mesh.grid([ring(a.r, z(a.h), seam), ring(b.r, z(b.h), seam)], { closed: true, seams: [i % 2 ? 0 : N / 2] });
    }
    raws.push({ ...disc(rc), name: 'Crown plate' });
    const rim = ring(rc, z(pts[0].h), seam);
    mesh.polygon(rim.map((q) => [q[0], q[1]]), (q) => [q[0], q[1], z(pts[0].h)]);
  }
  raws.forEach((q, i) => { if (!q.row) q.row = petals ? 0 : Math.floor(i / 3); });
  let dished = 0;
  for (let i = 0; i < 400; i++) dished += TAU * m.at((m.S * (i + 0.5)) / 400).r * (m.S / 400);
  return shapeModel('dome', params, {
    raws, mesh, warnings, base: ring(R, 0, seam), top: [],
    data: { R, S: m.S, crownArc: sc, depth: H, count: n, petals, excess, petalWidth: (TAU * R) / n, petalLength: m.S - sc + v.skirt, dished: dished + TAU * R * v.skirt, blank: 2 * (m.S + v.skirt) },
  });
}

/* ------------------------------------------------------- insulation cladding */

export const CLADDING = { part: 'elbow', pipe: 168.3, ins: 50, length: 1000, radius: 229, angle: 90, pieces: 7, pipe2: 114.3, reducer: 140, divisions: 16 };

/** Metal jacket over insulated pipe: straight, elbow gores, reducer or end cap. */
export function buildCladding(params) {
  const part = params.cladding?.part;
  const { v, warnings } = readNumbers(params.cladding, 'cladding', {
    pipe: ['Pipe outside diameter', 0, 1e5], ins: ['Insulation thickness', -0, 1e4], divisions: ['Marking lines', 4, 96],
    ...(part === 'straight' ? { length: ['Length', 0, 1e5] } : {}),
    ...(part === 'elbow' ? { radius: ['Elbow radius', 0, 1e5], angle: ['Bend angle', 0, 180], pieces: ['Pieces', 3, 24] } : {}),
    ...(part === 'reducer' ? { pipe2: ['Small pipe outside diameter', 0, 1e5], reducer: ['Length', 0, 1e5] } : {}),
  });
  warnings.push(...metalChecks(params));
  const stop = () => shapeModel('cladding', params, { warnings });
  if (failed(warnings)) return stop();
  const t = Number(params.thickness) || 0, D = v.pipe + 2 * v.ins, r = (D + t) / 2;
  const mesh = new Mesh(), raws = [], data = { D, girth: TAU * r };
  let base = ring(r, 0), top = [];
  if (part === 'straight') {
    raws.push({ ...unrollCylinder({ r, lo: () => 0, hi: () => v.length, edgeLo: 'end1', edgeHi: 'end2' }), ordinates: [], name: 'Jacket' });
    top = ring(r, v.length);
    mesh.grid([base, top], { closed: true, seams: [0] });
  } else if (part === 'elbow') {
    const n = Math.round(v.pieces), beta = rad(v.angle) / (2 * (n - 1));
    if (v.radius <= r) { warnings.push(err(`The elbow radius must be more than half the insulated diameter, ${r.toFixed(1)} mm.`, 'cladding.radius')); return stop(); }
    const wide = (a) => (v.radius - r * Math.cos(a)) * Math.tan(beta); // a = 0 at the throat
    warnings.push(...bevelAdvice(squareCutOverlap(beta, t)));
    const gore = (o) => unrollCylinder({ r, from: 0, to: TAU, divisions: v.divisions, edgeLo: 'end1', edgeHi: 'end2', ...o });
    raws.push({ ...gore({ lo: (a) => -wide(a), hi: wide }), name: 'Gore', qty: n - 2 }, { ...halfTurn(gore({ lo: (a) => -wide(a), hi: () => 0 })), name: 'End gore', qty: 2, row: 1 });
    const plane = (w) => Array.from({ length: N }, (_, i) => { const a = (TAU * i) / N, q = v.radius - r * Math.cos(a); return [v.radius - q * Math.cos(w), r * Math.sin(a), q * Math.sin(w)]; });
    // Joint planes; between two of them the gore runs straight.
    const rows = [plane(0)];
    for (let j = 0; j < n - 1; j++) rows.push(plane((2 * j + 1) * beta).map((p) => [v.radius - (v.radius - p[0]) / Math.cos(beta), p[1], p[2] / Math.cos(beta)]));
    rows.push(plane(rad(v.angle)));
    mesh.grid(rows, { closed: true, seams: [0] });
    [base] = rows; top = rows.at(-1);
    Object.assign(data, { heel: 2 * wide(Math.PI), throat: 2 * wide(0), n });
  } else if (part === 'reducer') {
    const d2 = v.pipe2 + 2 * v.ins;
    if (d2 >= D) { warnings.push(err('The small pipe must be smaller than the large one.', 'cladding.pipe2')); return stop(); }
    const s = Math.hypot(v.reducer, (D - d2) / 2), dr = (t / 2) * (v.reducer / s), cone = coneOf(D / 2 + dr, d2 / 2 + dr, v.reducer);
    raws.push({ ...unrollCone(cone, 0, TAU), name: 'Reducer' });
    base = ring(cone.r1, 0); top = ring(cone.r2, v.reducer);
    mesh.grid([base, top], { closed: true, seams: [0] });
    Object.assign(data, { outer: cone.rho1, inner: cone.rho2, sector: cone.sector, D2: d2 });
  } else {
    raws.push({ ...disc(D / 2 + t, v.pipe / 2), edges: Array(4).fill('end1'), edgeNames: { end1: 'Outside edge' }, name: 'End cap' });
    mesh.grid([ring(v.pipe / 2, 0).reverse(), ring(D / 2 + t, 0).reverse()], { closed: true });
  }
  return shapeModel('cladding', params, { raws, mesh, warnings, base, top, data });
}

/* -------------------------------------------------------------- screw flight */

export const FLIGHT = { d: 200, shaft: 100, clear: 3, pitch: 250, qty: 4, hand: 'right' };

/** One pitch of a screw flight, cut as a split ring and pulled to pitch. */
export function buildFlight(params) {
  const { v, warnings } = readNumbers(params.flight, 'flight', {
    d: ['Screw diameter', 0, 1e5], shaft: ['Shaft diameter', 0, 1e5], clear: ['Clearance on the shaft', -0, 1000], pitch: ['Pitch', 0, 1e5], qty: ['Number of flights', 1, 1000],
  });
  warnings.push(...metalChecks(params));
  const stop = () => shapeModel('flight', params, { warnings });
  if (failed(warnings)) return stop();
  const di = v.shaft + v.clear, wide = (v.d - di) / 2;
  if (wide <= 0) { warnings.push(err('The screw must be larger than the shaft.', 'flight.d')); return stop(); }
  const inner = Math.hypot(Math.PI * di, v.pitch), outer = Math.hypot(Math.PI * v.d, v.pitch);
  const ri = (wide * inner) / (outer - inner), ro = ri + wide, sweep = outer / ro;
  if (v.pitch > 1.5 * v.d) warnings.push(warn('The pitch is long for this diameter. The flat ring stretches a lot, so make one as a trial.', 'flight.pitch'));
  warnings.push(warn('This surface cannot be flattened exactly. Make one as a trial before you cut the rest.'));
  const half = sweep / 2, o = arcPath([0, 0], ro, Math.PI / 2 - half, Math.PI / 2 + half);
  const back = arcPath([0, 0], ri, Math.PI / 2 + half, Math.PI / 2 - half);
  const contour = [...o, ...back], edges = contour.map((_, j) => (j === o.length - 1 ? 'seam1' : j === contour.length - 1 ? 'seam2' : 'free'));
  const qty = Math.round(v.qty), left = v.hand === 'left' ? -1 : 1;
  const mesh = new Mesh();
  const turns = Math.min(qty, 6), helix = (r) => Array.from({ length: turns * 48 + 1 }, (_, j) => { const a = (TAU * j) / 48; return [r * Math.cos(a), left * r * Math.sin(a), (v.pitch * j) / 48]; });
  const rows = [helix(di / 2), helix(v.d / 2)];
  mesh.grid(left > 0 ? rows.reverse() : rows, { seams: Array.from({ length: turns + 1 }, (_, j) => j * 48) });
  mesh.grid([ring(v.shaft / 2, 0), ring(v.shaft / 2, turns * v.pitch)], { closed: true });
  return shapeModel('flight', params, {
    raws: [{ contour, edges, name: 'Flight', qty, approx: true, face: 'outside', marks: [{ a: [-ri * 0.15, 0], b: [ri * 0.15, 0], kind: 'centre' }, { a: [0, -ri * 0.15], b: [0, ri * 0.15], kind: 'centre' }] }],
    mesh, warnings, data: { inner, outer, ri, ro, sweep, gap: TAU - sweep, wide, stretch: deg(sweep) },
  });
}
