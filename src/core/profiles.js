/**
 * Cross-section profiles.
 *
 * Every profile the app supports is expressed as a *station ring*: a closed,
 * counter-clockwise list of 2D points that always has the same structure:
 *
 *     [ E-mid , NE arc (k+1 pts) , N-mid , NW arc (k+1) ,
 *       W-mid , SW arc (k+1)     , S-mid , SE arc (k+1) ]
 *
 * so a ring always holds `M = 4*k + 8` points, where `k = divisions / 4` is the
 * number of segments used for one corner. Because both ends of a transition are
 * sampled with the same `k`, ring index `i` on the base always corresponds to
 * ring index `i` on the top — which is what makes a single triangulation routine
 * work for every geometry combination.
 *
 * Degenerate regions are intentional and carry meaning:
 *   - a square corner (radius 0) collapses its whole arc onto one point, so the
 *     corner region becomes a triangle fan (the classic square-to-round gore);
 *   - a circle has zero-length straight sides, so each side region collapses to
 *     a single flat triangle.
 *
 * @module core/profiles
 */

import { dist2 } from './vec.js';

/** Shape kinds exposed in the UI. */
export const SHAPE_KINDS = ['rect', 'circle', 'obround', 'ellipse'];

export const STATION_NAMES = ['E', 'NE', 'N', 'NW', 'W', 'SW', 'S', 'SE'];
export const STATION_LABELS = {
  E: 'East side centre (+X)',
  NE: 'North-east corner',
  N: 'North side centre (+Y)',
  NW: 'North-west corner',
  W: 'West side centre (−X)',
  SW: 'South-west corner',
  S: 'South side centre (−Y)',
  SE: 'South-east corner',
};

/**
 * Reduce a UI shape spec to the two internal primitives: a rounded rectangle
 * (which also covers squares, circles and flat ovals) or an ellipse.
 * @param {Record<string, any>} spec shape spec from the UI
 * @returns {{kind:'rrect'|'ellipse', x:number, y:number, radii:number[]}}
 */
export function normalizeShape(spec) {
  const s = spec || {};
  switch (s.kind) {
    case 'circle': {
      const d = Math.max(0, s.d || 0);
      return { kind: 'rrect', x: d, y: d, radii: [d / 2, d / 2, d / 2, d / 2] };
    }
    case 'obround': {
      const x = Math.max(0, s.x || 0), y = Math.max(0, s.y || 0);
      const r = Math.min(x, y) / 2;
      return { kind: 'rrect', x, y, radii: [r, r, r, r] };
    }
    case 'ellipse':
      return { kind: 'ellipse', x: Math.max(0, s.dx || 0), y: Math.max(0, s.dy || 0), radii: [0, 0, 0, 0] };
    case 'rect':
    default: {
      const x = Math.max(0, s.x || 0), y = Math.max(0, s.y || 0);
      const raw = Array.isArray(s.radius) ? s.radius : [s.radius, s.radius, s.radius, s.radius];
      const radii = clampRadii(raw.map((v) => Math.max(0, Number(v) || 0)), x, y);
      return { kind: 'rrect', x, y, radii };
    }
  }
}

/**
 * Clamp corner radii so neighbouring fillets cannot overlap.
 * Order is [NE, NW, SW, SE].
 */
export function clampRadii(r, x, y) {
  const out = r.slice(0, 4).map((v) => Math.max(0, Math.min(v, Math.min(x, y) / 2)));
  // Pairs sharing a side: N side = NE+NW, W = NW+SW, S = SW+SE, E = SE+NE
  const pairs = [[0, 1, x], [1, 2, y], [2, 3, x], [3, 0, y]];
  for (const [a, b, span] of pairs) {
    const sum = out[a] + out[b];
    if (sum > span && sum > 0) {
      const f = span / sum;
      out[a] *= f;
      out[b] *= f;
    }
  }
  return out;
}

/**
 * The same opening on a parallel surface: `d` mm larger overall (`d / 2` per
 * side), negative for smaller. Corner radii follow, but a square corner stays
 * square. An opening with no size stays empty, so a blank field is never
 * turned into a real part by its thickness.
 */
export function offsetShape(spec, d) {
  const s = spec || {};
  const n = normalizeShape(s);
  if (!d || !(n.x > 0 && n.y > 0)) return s;
  const x = Math.max(0, n.x + d), y = Math.max(0, n.y + d);
  switch (s.kind) {
    case 'circle': return { kind: 'circle', d: x };
    case 'obround': return { kind: 'obround', x, y };
    case 'ellipse': return { kind: 'ellipse', dx: x, dy: y };
    default: return { kind: 'rect', x, y, radius: n.radii.map((r) => (r > 0 ? Math.max(0, r + d / 2) : 0)) };
  }
}

/** Number of ring points for a given corner resolution `k`. */
export const ringSize = (k) => 4 * k + 8;

/**
 * Indices of the eight seam stations inside a ring, in ring order.
 * @param {number} k segments per corner
 */
export function stationIndices(k) {
  const mid = Math.floor(k / 2);
  return [
    0,                 // E
    1 + mid,           // NE
    k + 2,             // N
    k + 3 + mid,       // NW
    2 * k + 4,         // W
    2 * k + 5 + mid,   // SW
    3 * k + 6,         // S
    3 * k + 7 + mid,   // SE
  ];
}

/**
 * Region descriptor for every ring index: which corner/side it belongs to.
 * @param {number} k segments per corner
 * @returns {{type:'side'|'corner', q:number, name:string, i:number}[]}
 */
export function ringRegions(k) {
  const out = [];
  const cornerNames = ['NE', 'NW', 'SW', 'SE'];
  const sideNames = ['E', 'N', 'W', 'S'];
  for (let q = 0; q < 4; q++) {
    out.push({ type: 'side', q, name: sideNames[q], i: 0 });
    for (let i = 0; i <= k; i++) out.push({ type: 'corner', q, name: cornerNames[q], i });
  }
  return out;
}

/**
 * Sample a profile into its station ring.
 * @param {Record<string, any>} spec shape spec
 * @param {number} k segments per corner (divisions / 4)
 * @param {number} [rotation] in-plane rotation in degrees, applied after sampling
 * @param {boolean} [trueGirth] push curved edges out slightly so their chords add
 *        up to the true arc length; straight edges stay straight
 * @returns {number[][]} `4k+8` points as [u, v]
 */
export function ringPoints(spec, k, rotation = 0, trueGirth = false) {
  const n = normalizeShape(spec);
  const pts = n.kind === 'ellipse' ? ellipseRing(n, k, trueGirth) : rrectRing(n, k, trueGirth);
  if (!rotation) return pts;
  const a = (rotation * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return pts.map(([u, v]) => [u * c - v * s, u * s + v * c]);
}

function rrectRing(n, k, trueGirth) {
  const { x, y, radii } = n;
  const half = Math.PI / (4 * k);              // half the angle of one facet
  const f = trueGirth ? half / Math.sin(half) : 1; // arc / chord
  const hx = x / 2, hy = y / 2;
  const [rNE, rNW, rSW, rSE] = radii;
  const centres = [
    [hx - rNE, hy - rNE],
    [-hx + rNW, hy - rNW],
    [-hx + rSW, -hy + rSW],
    [hx - rSE, -hy + rSE],
  ];
  const radiusOf = [rNE, rNW, rSW, rSE];
  // Keep each side centre on the straight line between its two tangent points.
  const g = radii.map((r) => r * (f - 1));
  const mid = (len, a, b, ga, gb) => { // a, b: distances from the side centre to the tangent points
    return len + (a + b > 1e-12 ? (ga * b + gb * a) / (a + b) : (ga + gb) / 2);
  };
  const sideMids = [
    [mid(hx, hy - rSE, hy - rNE, g[3], g[0]), 0],
    [0, mid(hy, hx - rNE, hx - rNW, g[0], g[1])],
    [-mid(hx, hy - rNW, hy - rSW, g[1], g[2]), 0],
    [0, -mid(hy, hx - rSW, hx - rSE, g[2], g[3])],
  ];
  const ring = [];
  for (let q = 0; q < 4; q++) {
    ring.push(sideMids[q]);
    const r = radiusOf[q], c = centres[q];
    const a0 = (Math.PI / 2) * q;
    for (let i = 0; i <= k; i++) {
      const th = a0 + (Math.PI / 2) * (i / k);
      ring.push([c[0] + r * f * Math.cos(th), c[1] + r * f * Math.sin(th)]);
    }
  }
  return ring;
}

function ellipseRing(n, k, trueGirth) {
  const a = n.x / 2, b = n.y / 2;
  const ring = [];
  const sideMids = [[a, 0], [0, b], [-a, 0], [0, -b]];
  for (let q = 0; q < 4; q++) {
    ring.push(sideMids[q]);
    const t0 = (Math.PI / 2) * q;
    // Equal-arc-length sampling keeps the facets even on a flattened ellipse.
    const ts = ellipseQuadrantParams(a, b, t0, k);
    for (const th of ts) ring.push([a * Math.cos(th), b * Math.sin(th)]);
  }
  if (trueGirth) {
    const chords = ring.reduce((s, p, i) => s + dist2(p, ring[(i + 1) % ring.length]), 0);
    const f = chords > 0 ? profilePerimeter({ kind: 'ellipse', dx: n.x, dy: n.y }) / chords : 1;
    return ring.map(([u, v]) => [u * f, v * f]);
  }
  return ring;
}

/** Parameters splitting one elliptical quadrant into `k` equal-length arcs. */
function ellipseQuadrantParams(a, b, t0, k) {
  const S = 400;
  const dt = (Math.PI / 2) / S;
  const cum = [0];
  let prev = [a * Math.cos(t0), b * Math.sin(t0)];
  for (let i = 1; i <= S; i++) {
    const t = t0 + i * dt;
    const p = [a * Math.cos(t), b * Math.sin(t)];
    cum.push(cum[i - 1] + dist2(prev, p));
    prev = p;
  }
  const total = cum[S];
  const out = [t0];
  for (let j = 1; j <= k; j++) {
    if (total <= 0) { out.push(t0 + (Math.PI / 2) * (j / k)); continue; }
    const target = (total * j) / k;
    let lo = 0;
    while (lo < S && cum[lo + 1] < target) lo++;
    const seg = cum[lo + 1] - cum[lo] || 1;
    const f = (target - cum[lo]) / seg;
    out.push(t0 + (lo + f) * dt);
  }
  return out;
}

/** Exact perimeter of a profile (analytic, not the faceted ring). */
export function profilePerimeter(spec) {
  const n = normalizeShape(spec);
  if (n.kind === 'ellipse') {
    const a = n.x / 2, b = n.y / 2;
    const h = ((a - b) ** 2) / ((a + b) ** 2 || 1);
    return Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h))); // Ramanujan II
  }
  const { x, y, radii } = n;
  const arcs = radii.reduce((s, r) => s + (Math.PI / 2) * r, 0);
  const straight = 2 * (x + y) - 2 * radii.reduce((s, r) => s + r, 0);
  return arcs + Math.max(0, straight);
}

/** Exact enclosed area of a profile. */
export function profileArea(spec) {
  const n = normalizeShape(spec);
  if (n.kind === 'ellipse') return (Math.PI * n.x * n.y) / 4;
  const { x, y, radii } = n;
  const cut = radii.reduce((s, r) => s + r * r * (1 - Math.PI / 4), 0);
  return x * y - cut;
}

/** How the entered sizes are to be read, for drawings and reports. */
export const sizeRefName = (ref) => ({ id: 'inside', od: 'outside' }[ref] || 'mid-thickness');

/** Human-readable one-line description of a shape spec. */
export function describeShape(spec, unit = 'mm', num = fmt) {
  const s = spec || {};
  const tail = unit ? ` ${unit}` : '';
  switch (s.kind) {
    case 'circle': return `Ø${num(s.d)}${tail}`;
    case 'obround': return `Flat-oval ${num(s.x)} × ${num(s.y)}${tail}`;
    case 'ellipse': return `Ellipse ${num(s.dx)} × ${num(s.dy)}${tail}`;
    default: {
      const r = normalizeShape(s).radii; // as cut, after clamping
      const anyR = r.some((v) => Number(v) > 0);
      const uniform = r.every((v) => Math.abs((Number(v) || 0) - (Number(r[0]) || 0)) < 1e-9);
      const rt = !anyR ? '' : uniform ? ` R${num(r[0])}` : ` R${r.map((v) => num(v)).join('/')}`;
      return `${num(s.x)} × ${num(s.y)}${rt}${tail}`;
    }
  }
}

const fmt = (v) => {
  const n = Number(v) || 0;
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
};
