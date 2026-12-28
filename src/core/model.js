/**
 * Builds the 3D triangulated surface of a transition piece from user parameters.
 *
 * Both openings are sampled with the same station ring (see core/profiles.js),
 * so the surface is one closed strip of quads between corresponding ring
 * indices. Each quad is split by a diagonal into two triangles — that is what
 * makes the surface developable strip by strip, which is exactly how a
 * sheet-metal worker triangulates the job on the bench.
 *
 * @module core/model
 */

import {
  add, sub, mul, cross, norm3, dist3, triArea, triNormal, rad, deg, dot,
} from './vec.js';
import {
  ringPoints, offsetShape, ringRegions, ringSize, stationIndices, normalizeShape,
  profilePerimeter, profileArea, STATION_NAMES,
} from './profiles.js';
import { defaultMiterParams, materialWarnings } from './miter.js';

/** Default parameter set (also the app's cold-start state). */
export function defaultParams() {
  return {
    mode: 'transition', // 'transition' | 'miter'
    miter: defaultMiterParams(),
    base: { kind: 'rect', x: 1200, y: 1000, radius: [0, 0, 0, 0] },
    top: { kind: 'rect', x: 500, y: 800, radius: [0, 0, 0, 0] },
    sizeRef: 'mean',  // both openings are given as 'id' (inside) | 'mean' (mid-thickness) | 'od' (outside)
    height: 600,
    collar1: 0,       // straight collar on the bottom opening, square to it; 0 for none
    collar2: 0,       // the same on the top opening
    offsetX: 0,
    offsetY: 0,
    tiltAngle: 0,     // degrees; inclination of the TOP opening plane
    tiltAzimuth: 0,   // degrees; plan direction the top opening leans toward (its low side)
    topRotation: 0,   // degrees; in-plane rotation of the top profile
    divisions: 16,    // circle divisions, 8..24 in steps of 4
    roundEnds: 'arc', // 'arc' (curved edges cut to true arc length) | 'chord' (straight facets between points on the size)
    diagonal: 'auto', // 'auto' (shortest) | 'forward' | 'backward'
    seamStation: 0,   // index into STATION_NAMES
    pieces: 1,        // 1 | 2 | 4
    thickness: 0.8,
    density: 7850,
    bend: { radius: 0, k: 0.44 }, // press-brake corners: inside radius (0 = same as thickness) and K-factor
    allowance: 0,     // % added to weight for seams/locks
  };
}

/**
 * Orthonormal frame of the top opening: origin plus in-plane axes.
 * A tilt rotates the plane about the horizontal axis perpendicular to the
 * azimuth direction, so `tiltAngle` is the true dihedral between the two
 * openings and `height` stays the vertical rise to the top centre. The opening
 * leans toward the azimuth: at 0 its normal tips toward +X and its +X edge drops.
 */
export function topFrame(p) {
  const origin = [p.offsetX || 0, p.offsetY || 0, p.height || 0];
  const az = rad(p.tiltAzimuth || 0);
  const axis = [-Math.sin(az), Math.cos(az), 0]; // horizontal, ⟂ to azimuth
  const a = rad(p.tiltAngle || 0);
  const rot = (v) => {
    const c = Math.cos(a), s = Math.sin(a);
    return add(add(mul(v, c), mul(cross(axis, v), s)), mul(axis, dot(axis, v) * (1 - c)));
  };
  return { origin, ex: norm3(rot([1, 0, 0])), ey: norm3(rot([0, 1, 0])), normal: norm3(rot([0, 0, 1])) };
}

/**
 * Build the complete model.
 * @param {object} params see {@link defaultParams}
 */
export function buildModel(params) {
  const p = { ...defaultParams(), ...params };
  const k = Math.max(1, Math.round(p.divisions / 4));
  const M = ringSize(k);

  const arc = p.roundEnds !== 'chord';
  // The surface is developed at mid-thickness, whichever way the sizes are given.
  const t = Math.max(0, Number(p.thickness) || 0);
  const toMean = { id: t, mean: 0, od: -t }[p.sizeRef] ?? 0;
  const baseShape = offsetShape(p.base, toMean), topShape = offsetShape(p.top, toMean);
  const base2 = ringPoints(baseShape, k, 0, arc);
  // Turning a round opening in its own plane changes nothing physical; applying it
  // would only twist the facets against the base.
  const top2 = ringPoints(topShape, k, p.top.kind === 'circle' ? 0 : p.topRotation, arc);
  const frame = topFrame(p);

  const base = base2.map(([u, v]) => [u, v, 0]);
  const top = top2.map(([u, v]) => add(frame.origin, add(mul(frame.ex, u), mul(frame.ey, v))));

  // Combined vertex buffer: base 0..M-1, top M..2M-1
  const verts = base.concat(top);
  // Weld coincident neighbours so a square corner (whole arc on one point) or a
  // zero-length side (circle) collapses to a single vertex. Without this the
  // triangle strip loses edge connectivity wherever a region degenerates.
  const weldBase = weldRing(base);
  const weldTop = weldRing(top);
  const bi = (i) => weldBase[i % M];
  const ti = (i) => M + weldTop[i % M];

  const quads = [];
  const tris = [];
  for (let i = 0; i < M; i++) {
    const a0 = bi(i), a1 = bi(i + 1), b0 = ti(i), b1 = ti(i + 1);
    const dFwd = dist3(verts[a0], verts[b1]);  // base i  -> top i+1
    const dBack = dist3(verts[a1], verts[b0]); // base i+1 -> top i
    let useForward;
    if (p.diagonal === 'forward') useForward = true;
    else if (p.diagonal === 'backward') useForward = false;
    else useForward = dFwd <= dBack;
    // Both orderings enter on edge (a0,b0) and leave on edge (a1,b1) so the
    // strip stays edge-connected regardless of the diagonal chosen.
    // Winding is outward-facing (used by the 3D view and the volume integral).
    const pair = useForward
      ? [[a0, b1, b0], [a0, a1, b1]]
      : [[a0, a1, b0], [a1, b1, b0]];
    const quad = {
      index: i, a0, a1, b0, b1, forward: useForward,
      diagonal: useForward ? [a0, b1] : [a1, b0],
      diagonalLength: useForward ? dFwd : dBack,
      tris: [],
    };
    for (const t of pair) {
      const A = triArea(verts[t[0]], verts[t[1]], verts[t[2]]);
      const tri = { v: t, quad: i, area: A, degenerate: A < 1e-9 };
      quad.tris.push(tris.length);
      tris.push(tri);
    }
    quads.push(quad);
  }

  const area = tris.reduce((s, t) => s + t.area, 0);
  const regions = ringRegions(k);
  const stations = stationIndices(k);

  const model = {
    params: p, baseShape, topShape, k, M, verts, base, top, quads, tris, regions, stations, frame,
    weldBase, weldTop,
    area,
    baseNode: nodeLabels(base),
    topNode: nodeLabels(top),
  };
  model.metrics = metrics(model);
  model.warnings = validate(model);
  return model;
}

/**
 * Canonical index for every ring position: a position that repeats its
 * predecessor's point maps back to it, and the ring closure is honoured.
 * @param {number[][]} ring
 * @returns {number[]} canonical index per ring position
 */
export function weldRing(ring, eps = 1e-7) {
  const M = ring.length;
  const w = new Array(M);
  w[0] = 0;
  for (let i = 1; i < M; i++) w[i] = dist3(ring[i], ring[i - 1]) < eps ? w[i - 1] : i;
  if (dist3(ring[M - 1], ring[0]) < eps) {
    const last = w[M - 1];
    for (let i = 0; i < M; i++) if (w[i] === last) w[i] = 0;
  }
  return w;
}

/**
 * Map ring indices to display labels, collapsing coincident points (a square
 * corner repeats the same physical point across its whole arc).
 */
function nodeLabels(ring) {
  const M = ring.length;
  const id = new Array(M).fill(0);
  let n = 0;
  id[0] = 0;
  for (let i = 1; i < M; i++) {
    id[i] = dist3(ring[i], ring[i - 1]) < 1e-7 ? id[i - 1] : ++n;
  }
  // The ring closes: if the last point coincides with the first, share the id.
  if (dist3(ring[M - 1], ring[0]) < 1e-7) {
    const last = id[M - 1];
    for (let i = 0; i < M; i++) if (id[i] === last) id[i] = 0;
  }
  const unique = [];
  const seen = new Set();
  for (let i = 0; i < M; i++) if (!seen.has(id[i])) { seen.add(id[i]); unique.push(i); }
  return { id, unique, count: seen.size };
}

/** Derived engineering numbers shown in the report. */
function metrics(model) {
  const p = model.params;
  const areaM2 = model.area / 1e6;
  const unitWeight = (p.thickness / 1000) * p.density;
  const weight = areaM2 * unitWeight * (1 + (p.allowance || 0) / 100);

  const basePerim = profilePerimeter(model.baseShape);
  const topPerim = profilePerimeter(model.topShape);
  const baseGirth = ringLength(model.base);
  const topGirth = ringLength(model.top);

  const zs = model.top.map((q) => q[2]);
  const minH = Math.min(...zs), maxH = Math.max(...zs);

  // Steepest side slope, useful as an air-flow / fabrication sanity check.
  let maxSlope = 0;
  for (let i = 0; i < model.M; i++) {
    const a = model.base[i], b = model.top[i];
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const rise = Math.abs(b[2] - a[2]);
    if (rise > 1e-9) maxSlope = Math.max(maxSlope, deg(Math.atan2(run, rise)));
  }

  // Dihedral angle across each interior edge -> tells real bends from flats.
  const bends = bendEdges(model);

  return {
    areaM2, weight, unitWeight,
    basePerimeter: basePerim, topPerimeter: topPerim,
    baseGirth, topGirth,
    baseFacetLoss: basePerim > 0 ? ((basePerim - baseGirth) / basePerim) * 100 : 0,
    topFacetLoss: topPerim > 0 ? ((topPerim - topGirth) / topPerim) * 100 : 0,
    // Free area is what the air sees: the inside of the sheet.
    baseArea: profileArea(offsetShape(model.baseShape, -p.thickness)) / 1e6,
    topArea: profileArea(offsetShape(model.topShape, -p.thickness)) / 1e6,
    minHeight: minH, maxHeight: maxH,
    maxSlopeDeg: maxSlope,
    triangleCount: model.tris.filter((t) => !t.degenerate).length,
    bendCount: bends.filter((b) => b.angle > 0.5).length,
    maxBend: bends.reduce((m, b) => Math.max(m, b.angle), 0),
    volume: prismVolume(model),
  };
}

const ringLength = (ring) => {
  let s = 0;
  for (let i = 0; i < ring.length; i++) s += dist3(ring[i], ring[(i + 1) % ring.length]);
  return s;
};

/** Interior edges with the dihedral angle between their two triangles. */
export function bendEdges(model) {
  const map = new Map();
  const key = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  model.tris.forEach((t, idx) => {
    if (t.degenerate) return;
    const [a, b, c] = t.v;
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const kk = key(u, v);
      if (!map.has(kk)) map.set(kk, []);
      map.get(kk).push(idx);
    }
  });
  const out = [];
  for (const [kk, list] of map) {
    if (list.length !== 2) continue;
    const [i, j] = list;
    const [a, b] = kk.split('_').map(Number);
    out.push({ a, b, ...foldAcross(model.verts, model.tris[i].v, model.tris[j].v, a), tris: [i, j] });
  }
  return out;
}

/** Below this an edge is a layout line on a flat (or nearly flat) face, not a fold. */
export const FLAT_FOLD_DEG = 0.5;

/**
 * Fold between two outward-wound triangles sharing the edge that starts at `a`.
 * `reverse` marks a fold that goes the opposite way to the body of the duct,
 * which happens on the diagonals of warped faces.
 */
export function foldAcross(verts, t1, t2, a) {
  const n1 = triNormal(...t1.map((v) => verts[v]));
  const n2 = triNormal(...t2.map((v) => verts[v]));
  const angle = deg(Math.acos(Math.max(-1, Math.min(1, dot(n1, n2)))));
  const apex = t2.find((v) => !t1.includes(v));
  const reverse = apex !== undefined && angle > FLAT_FOLD_DEG && dot(sub(verts[apex], verts[a]), n1) > 0;
  return { angle, reverse };
}

/** Enclosed volume of the transition (divergence theorem over the closed hull). */
function prismVolume(model) {
  let vol = 0;
  const acc = (p, q, r) => { vol += dot(p, cross(q, r)) / 6; };
  for (const t of model.tris) {
    if (t.degenerate) continue;
    const [a, b, c] = t.v.map((i) => model.verts[i]);
    acc(a, b, c);
  }
  // Cap both openings with a fan so the hull closes.
  const capFan = (ring, flip) => {
    const c = centroid(ring);
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length];
      if (flip) acc(c, q, p); else acc(c, p, q);
    }
  };
  capFan(model.base, true);
  capFan(model.top, false);
  return Math.abs(vol) / 1e9; // m³
}

export function centroid(pts) {
  const s = pts.reduce((a, p) => [a[0] + p[0], a[1] + p[1], a[2] + (p[2] || 0)], [0, 0, 0]);
  return mul(s, 1 / (pts.length || 1));
}

/** Non-fatal issues worth telling the user about. */
function validate(model) {
  const w = [];
  const p = model.params;
  const nb = normalizeShape(p.base), nt = normalizeShape(p.top);
  if (nb.x <= 0 || nb.y <= 0) w.push({ level: 'error', text: 'Base opening must have positive dimensions.' });
  if (nt.x <= 0 || nt.y <= 0) w.push({ level: 'error', text: 'Top opening must have positive dimensions.' });
  const mb = normalizeShape(model.baseShape), mt = normalizeShape(model.topShape);
  if (p.sizeRef === 'od' && nb.x > 0 && nb.y > 0 && nt.x > 0 && nt.y > 0 && Math.min(mb.x, mb.y, mt.x, mt.y) <= p.thickness) {
    w.push({ level: 'error', text: 'The outside size leaves no opening at this thickness.' });
  }
  if (!(p.height > 0)) w.push({ level: 'error', text: 'Height must be greater than zero.' });
  w.push(...materialWarnings(p));

  for (const [name, spec, n] of [['Base', p.base, nb], ['Top', p.top, nt]]) {
    if (spec.kind !== 'rect') continue;
    const raw = Array.isArray(spec.radius) ? spec.radius : Array(4).fill(spec.radius);
    if (raw.some((r, i) => (Number(r) || 0) > n.radii[i] + 1e-6)) {
      w.push({ level: 'warn', text: `${name} corner radius does not fit the opening. The pattern uses R${n.radii.map((r) => r.toFixed(1)).join('/')}.` });
    }
  }
  if (p.height > 0 && Math.min(...model.top.map((q) => q[2])) < -1e-6) {
    w.push({ level: 'warn', text: 'The low side of the tilted top opening falls below the base plane. Increase H or reduce the incline.' });
  }

  // Re-entrant surface: the top opening leaving the base footprint in plan
  // makes the sides fold back on themselves.
  // Judged on the entered sizes, not on the slightly larger true-girth facets.
  const { origin, ex, ey } = model.frame;
  const topInPlan = ringPoints(p.top, model.k, p.topRotation).map(([u, v]) => [origin[0] + ex[0] * u + ey[0] * v, origin[1] + ex[1] * u + ey[1] * v]);
  const outside = topInPlan.some(([x, y]) => Math.abs(x) > nb.x / 2 + 1e-6 || Math.abs(y) > nb.y / 2 + 1e-6);
  if (outside) {
    w.push({
      level: 'warn',
      text: 'The top opening extends past the base footprint in plan — the surface is re-entrant and the flat pattern may self-overlap. Check offsets and sizes.',
    });
  }
  if (model.metrics && model.metrics.maxSlopeDeg > 60) {
    w.push({ level: 'info', text: `Steepest side taper is ${model.metrics.maxSlopeDeg.toFixed(0)}° from vertical — consider a longer piece for better airflow.` });
  }
  if (p.divisions === 8 && (p.base.kind !== 'rect' || p.top.kind !== 'rect')) {
    w.push({ level: 'info', text: '8 divisions makes the round end an octagon. Fine for quick shop work; use 16+ where it must mate a rolled pipe or spigot.' });
  }
  return w;
}

/** Ring index of the seam, and the cut indices for the requested piece count. */
export function seamCuts(model) {
  const { stations } = model;
  const p = model.params;
  const s = ((p.seamStation % 8) + 8) % 8;
  const step = 8 / (p.pieces || 1);
  const cuts = [];
  for (let i = 0; i < (p.pieces || 1); i++) cuts.push(stations[(s + i * step) % 8]);
  return { cuts, stationName: STATION_NAMES[s] };
}
