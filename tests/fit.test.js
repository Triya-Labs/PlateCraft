/**
 * Do the plates go together? Every flat here is stood up as a solid of the full
 * thickness on the walls worked out from the entered sizes, and the solids must
 * touch without sharing metal. A flat can have the right size on one surface
 * and still clash with its neighbour, so checking sizes alone is not enough.
 *
 * A new kind of part has to be added to STOOD_UP or to NOT_STOOD_UP below.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { evaluatePart } from '../src/parts/evaluate.js';
import { findKind, PARTS } from '../src/parts/index.js';
import { presetParams } from '../src/core/presets.js';

/* ------------------------------------------------------------------ vectors */

const add = (a, b) => a.map((x, i) => x + b[i]);
const sub = (a, b) => a.map((x, i) => x - b[i]);
const mul = (a, s) => a.map((x) => x * s);
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => mul(a, 1 / Math.hypot(...a));
const next = (list, i) => list[(i + 1) % list.length];

let seed = 7;
const random = (lo, hi) => { seed = (seed * 16807) % 2147483647; return lo + ((hi - lo) * seed) / 2147483647; };
const pick = (list) => list[Math.floor(random(0, list.length))];

/* ------------------------------------------------------------- solid plates */

/** How far a point lies inside a convex polygon; negative outside. */
const depthIn = (poly, [x, y]) => Math.min(...poly.map((p, i) => {
  const q = next(poly, i), L = Math.hypot(q[0] - p[0], q[1] - p[1]);
  return L < 1e-9 ? Infinity : ((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])) / L;
}));

const mirrored = (f) => {
  const n = f.outline.length;
  return { ...f, outline: f.outline.map((p) => [-p[0], p[1]]).reverse(), edges: f.edges.map((e) => ({ ...e, from: n - 1 - e.to, to: n - 1 - e.from })) };
};

/**
 * Lay the flat that suits this wall best on it, by the middle of its bottom edge.
 * `wall` is the wall's inside face: [bottom right, bottom left, top left, top
 * right], anticlockwise seen from inside, and `centre` is a point inside the part.
 */
function standUp(wall, flats, centre) {
  const u = unit(sub(wall[1], wall[0])), n = unit(cross(u, sub(wall[3], wall[0]))), v = cross(n, u);
  const flatWall = wall.map((p) => [dot(sub(p, wall[0]), u), dot(sub(p, wall[0]), v)]);
  const half = flatWall[1][0] / 2;
  let best = null;
  for (const f of flats.flatMap((x) => (x.hand === 'pair' ? [x, mirrored(x)] : [x]))) {
    const e = f.edges.find((x) => x.id === 'end1');
    if (!e) continue;
    const a = f.outline[e.from], b = f.outline[e.to], d = unit([b[0] - a[0], b[1] - a[1]]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const poly = f.outline.map((p) => { const x = p[0] - m[0], y = p[1] - m[1]; return [x * d[0] + y * d[1] + half, y * d[0] - x * d[1]]; });
    const off = Math.max(...flatWall.map((p) => Math.min(...poly.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])))));
    if (!best || off < best.off) best = { off, poly };
  }
  return { ...best, at: wall[0], u, v, out: dot(sub(wall[0], centre), n) > 0 ? n : mul(n, -1) };
}

/** Greatest depth to which any plate runs into another. */
function sharedMetal(plates, t) {
  let deepest = 0;
  for (const A of plates) for (const B of plates) {
    if (A === B) continue;
    A.poly.forEach((p, i) => {
      const q = next(A.poly, i), L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (L < 1e-6) return;
      const along = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
      for (const s of [0.1, 0.3, 0.5, 0.7, 0.9]) for (const h of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) for (const back of [0, 0.2 * t]) {
        const x = p[0] + along[0] * L * s - along[1] * back, y = p[1] + along[1] * L * s + along[0] * back;
        const d = sub(add(add(add(A.at, mul(A.u, x)), mul(A.v, y)), mul(A.out, h * t)), B.at), z = dot(d, B.out);
        deepest = Math.max(deepest, Math.min(z, t - z, depthIn(B.poly, [dot(d, B.u), dot(d, B.v)])));
      }
    });
  }
  return deepest;
}

function assertFits(walls, flats, t, what) {
  const centre = mul(walls.flat().reduce(add), 1 / walls.flat().length);
  const plates = walls.map((w) => standUp(w, flats, centre));
  assert.ok(sharedMetal(plates, t) < 1e-6, `${what}: plates share ${sharedMetal(plates, t).toFixed(3)} mm of metal`);
  for (const p of plates) assert.ok(p.off < 1e-6, `${what}: a plate stops ${p.off.toFixed(3)} mm away from its corner`);
}

/** The four walls between two rings of corners that run anticlockwise from the front left. */
const walls = (lo, hi) => [0, 1, 2, 3].map((j) => { const k = (j + 1) % 4; return [lo[k], lo[j], hi[j], hi[k]]; });
const ring = (w, h, z, x = 0, y = 0) => [[x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z], [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z]];

/* -------------------------------------------------------------------- parts */

const make = (mode, own, t, bend = { radius: t, k: 0.44 }) => {
  const r = evaluatePart({ mode, [mode]: { ...findKind(mode).defaults, ...own }, thickness: t, density: 7850, allowance: 0, bend });
  return r.issues.some((i) => i.level === 'error') ? null : r.flats.filter((f) => !f.template);
};
const REFS = ['id', 'mean', 'od'];
const inside = (size, ref, t) => size - { id: 0, mean: 1, od: 2 }[ref] * t;

const STOOD_UP = {
  duct(t, sizeRef) {
    const o = { w: random(200, 1500), h: random(200, 1000), length: random(300, 1500), sizeRef, split: 'panels' };
    const w = inside(o.w, sizeRef, t), h = inside(o.h, sizeRef, t);
    return [walls(ring(w, h, 0), ring(w, h, o.length)), make('duct', o, t)];
  },
  hopper(t, sizeRef) {
    const o = { w2: random(600, 1600), h2: random(600, 1300), w1: random(150, 500), h1: random(150, 500), by: 'height', height: random(400, 1300), offX: pick([0, random(-300, 300)]), offY: pick([0, random(-300, 300)]), skirt1: 0, skirt2: 0, sizeRef, split: 'panels' };
    const i = (x) => inside(x, sizeRef, t);
    return [walls(ring(i(o.w1), i(o.h1), 0, o.offX, o.offY), ring(i(o.w2), i(o.h2), o.height)), make('hopper', o, t)];
  },
  tap(t, sizeRef) {
    const o = { style: 'straight', w: random(200, 600), h: random(150, 500), length: random(80, 300), sizeRef, split: 'panels' };
    const w = inside(o.w, sizeRef, t), h = inside(o.h, sizeRef, t);
    return [walls(ring(w, h, 0), ring(w, h, o.length)), make('tap', o, t)];
  },
  transition(t, sizeRef) {
    // Sizes are read at mid-thickness in the plane of each end, and plates are cut square to themselves.
    const grow = { id: t, mean: 0, od: -t }[sizeRef], k = random(0.6, 1.3), x = random(400, 1200), y = random(400, 1200), height = random(300, 900), offsetX = pick([0, random(-150, 150)]);
    const rect = (a, b) => ({ kind: 'rect', x: a, y: b, radius: [0, 0, 0, 0] });
    const r = evaluatePart({ ...presetParams('rr-straight'), base: rect(x, y), top: rect((x + grow) * k - grow, (y + grow) * k - grow), offsetX, offsetY: 0, tiltAngle: 0, height, pieces: 4, seamStation: 1, thickness: t, sizeRef, bend: { radius: t, k: 0.44 } });
    const mid = walls(ring(x + grow, y + grow, 0), ring((x + grow) * k, (y + grow) * k, height, offsetX));
    // Inside planes, half a plate in from the mid-thickness walls, facing out.
    const planes = mid.map(([a, b, c]) => { const n = unit(cross(sub(a, b), sub(c, b))); return { n, d: dot(n, a) - t / 2 }; });
    const corner = (j, z) => { // where the inside planes of walls j − 1 and j cross at this height
      const p = planes[(j + 3) % 4], q = planes[j], D = p.n[0] * q.n[1] - p.n[1] * q.n[0], c = p.d - p.n[2] * z, d = q.d - q.n[2] * z;
      return [(c * q.n[1] - d * p.n[1]) / D, (p.n[0] * d - q.n[0] * c) / D, z];
    };
    return [planes.map(({ n }, j) => { const lo = (-n[2] * t) / 2, hi = height + lo, m = (j + 1) % 4; return [corner(m, lo), corner(j, lo), corner(j, hi), corner(m, hi)]; }), r.flats];
  },
};

/** Why the other parts are not stood up here, and what covers them. */
const NOT_STOOD_UP = {
  rectY: 'checked below in plan, because its heels are curved',
  elbow: 'the wrappers stand between flat cheeks and never meet each other',
  squareElbow: 'as the elbow',
  reducingElbow: 'as the elbow',
  offset: 'every wall is folded, so there is no flat plate to stand up; walls end on the inside corner lines like the duct',
  miter: 'corner plates are checked in validation.test.js; angled joints say how much square edges overlap',
  tray: 'one folded blank; its corners are checked in folded.test.js',
  profile: 'one folded blank',
  ...Object.fromEntries(['hood', 'plenum', 'cap', 'rainwater', 'cricket'].map((k) => [k, 'folded walls on the inside corner lines, checked by shape in the tests for these parts'])),
  ...Object.fromEntries(['taperBend', 'dome', 'cladding', 'ovalElbow', 'ypiece'].map((k) => [k, 'angled joints between rolled pieces, which say how much square edges overlap'])),
  stack: 'sections already stop where their square edges touch',
  ...Object.fromEntries(['branch', 'coneTap', 'pipeCone', 'node', 'ovalTee', 'pipeFlashing', 'landing'].map((k) => [k, 'cut where the first point through the wall touches the other part'])),
  ...Object.fromEntries(['cylinder', 'cone', 'polyRound', 'courses', 'flight', 'plate'].map((k) => [k, 'no corner joint: only butt seams within one surface, or a single plate'])),
};

test('every kind of part is either stood up as solid plates or listed with a reason', () => {
  for (const { id } of PARTS) assert.ok(STOOD_UP[id] || NOT_STOOD_UP[id], `${id}: add it to STOOD_UP or NOT_STOOD_UP in fit.test.js`);
});

for (const [mode, example] of Object.entries(STOOD_UP)) {
  test(`plates go together at full thickness: ${mode}`, () => {
    seed = 7;
    let made = 0;
    for (let n = 0; n < 90; n++) {
      const t = pick([0.8, 1.5, 3, 6]), ref = REFS[n % 3], [faces, flats] = example(t, ref);
      if (!flats) continue;
      made++;
      assertFits(faces, flats, t, `${mode} in ${t} mm, sizes ${ref}`);
    }
    assert.ok(made > 60, `only ${made} could be made`);
  });
}

test('the check itself finds plates that are half a thickness too long', () => {
  const box = walls(ring(300, 200, 0), ring(300, 200, 400));
  const plate = (w) => ({ outline: [[0, 0], [w, 0], [w, 400], [0, 400]], edges: [{ id: 'end1', from: 0, to: 1 }] });
  assertFits(box, [plate(300), plate(200)], 4, 'inside sizes');
  assert.throws(() => assertFits(box, [plate(304), plate(204)], 4, 'mid-thickness sizes'), /share 2\.000 mm/);
});

test('plates go together at full thickness: rectangular Y', () => {
  seed = 7;
  let made = 0;
  for (let n = 0; n < 90; n++) {
    const t = pick([0.8, 1.5, 3, 6]), sizeRef = REFS[n % 3], s = { id: 0, mean: t / 2, od: t }[sizeRef];
    const o = { w: random(500, 1000), h: 300, al: pick([90, random(40, 115)]), ar: pick([90, random(40, 115)]), rl: random(150, 500), rr: random(150, 500), start: random(40, 200), end: pick([0, 100]), sizeRef };
    o.wl = random(0.55, 0.8) * o.w; o.wr = random(0.55, 0.8) * o.w;
    const flats = make('rectY', o, t);
    if (!flats) continue;
    made++;
    const i = (x) => inside(x, sizeRef, t);
    /** A heel in plan: metal from radius R to R + t about the bend centre, starting where its flat says. */
    const heel = (name, side, throat, width, angle) => {
      const f = flats.find((x) => x.name === name), R = throat + s + width, cx = side * (i(o.w) / 2 + throat + s), a = (angle * Math.PI) / 180;
      const from = a - (f.bounds.w - o.end) / (R + t / 2);
      const point = (r, w) => [cx - side * r * Math.cos(w), r * Math.sin(w)];
      return {
        start: point(R, from), tip: point(R + t, from),
        holds: ([x, y]) => { const r = Math.hypot(x - cx, y), w = Math.atan2(y, side * (cx - x)); return r > R + 1e-6 && r < R + t - 1e-6 && w > from + 1e-9 && w < a; },
        spots: Array.from({ length: 300 }, (_, k) => from + (a - from) * (k / 299) ** 2).flatMap((w) => [0, 0.5, 1].map((q) => point(R + q * t, w))),
      };
    };
    const L = heel('Left heel', -1, o.rl, i(o.wl), o.al), R = heel('Right heel', 1, o.rr, i(o.wr), o.ar), what = JSON.stringify({ t, ...o });
    assert.ok(!L.spots.some(R.holds) && !R.spots.some(L.holds), `heels share metal: ${what}`);
    assert.ok(Math.hypot(...sub(L.tip, R.tip)) < 1e-6, `heels do not touch: ${what}`);
    // The cheek is cut straight across under both heels.
    const across = Math.hypot(...sub(L.start, R.start)), cheek = flats.find((f) => f.name === 'Cheek').outline;
    assert.ok(across <= 2 * t + 1e-6 && cheek.some((p, k) => !p[2] && Math.abs(Math.hypot(next(cheek, k)[0] - p[0], next(cheek, k)[1] - p[1]) - across) < 1e-6), `cheek does not close under the heels: ${what}`);
  }
  assert.ok(made > 60, `only ${made} could be made`);
});
