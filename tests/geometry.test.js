import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ringPoints, ringSize, stationIndices, clampRadii,
  profilePerimeter, profileArea,
} from '../src/core/profiles.js';
import { buildModel, defaultParams, topFrame } from '../src/core/model.js';
import { dist3, deg } from '../src/core/vec.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a} (tol ${tol})`);
/** Distinct-point key that treats -0 and 0 as the same coordinate. */
const key = (p) => p.map((v) => (Math.round(v * 1e6) / 1e6 + 0 === 0 ? 0 : Math.round(v * 1e6) / 1e6)).join();

test('ring size and station indices follow 4k+8', () => {
  for (const N of [8, 12, 16, 20, 24]) {
    const k = N / 4;
    const ring = ringPoints({ kind: 'circle', d: 1000 }, k);
    assert.equal(ring.length, ringSize(k));
    assert.equal(ring.length, 4 * k + 8);
    const st = stationIndices(k);
    assert.equal(st.length, 8);
    assert.ok(st.every((i) => i >= 0 && i < ring.length));
    assert.deepEqual(st.slice().sort((a, b) => a - b), st, 'stations must be in ring order');
  }
});

test('a square corner collapses its arc, a circle collapses its sides', () => {
  const k = 4;
  const rect = ringPoints({ kind: 'rect', x: 1200, y: 1000, radius: 0 }, k);
  assert.equal(new Set(rect.map(key)).size, 8, 'square rect has 8 distinct ring points');
  const circ = ringPoints({ kind: 'circle', d: 1000 }, k);
  assert.equal(new Set(circ.map(key)).size, 4 * k, 'circle has N distinct points');
});

test('circle ring points sit on the circle at even angles', () => {
  const k = 6, R = 400;
  const ring = ringPoints({ kind: 'circle', d: 2 * R }, k);
  for (const p of ring) close(Math.hypot(p[0], p[1]), R, 1e-9, 'radius');
});

test('rounded rectangle keeps its straight sides and fillets', () => {
  const ring = ringPoints({ kind: 'rect', x: 1000, y: 800, radius: 100 }, 4);
  for (const p of ring) {
    assert.ok(Math.abs(p[0]) <= 500 + 1e-9 && Math.abs(p[1]) <= 400 + 1e-9, 'inside the envelope');
  }
  assert.ok(ring.some((p) => Math.abs(p[0] - 500) < 1e-9), 'touches the east face');
  assert.ok(ring.some((p) => Math.abs(p[1] - 400) < 1e-9), 'touches the north face');
});

test('radii are clamped so neighbouring fillets cannot overlap', () => {
  const r = clampRadii([900, 900, 0, 0], 1000, 800);
  assert.ok(r[0] + r[1] <= 1000 + 1e-9);
  assert.ok(r.every((v) => v <= 400 + 1e-9));
});

test('profile perimeter and area match the closed forms', () => {
  close(profilePerimeter({ kind: 'circle', d: 1000 }), Math.PI * 1000, 1e-9, 'circle perimeter');
  close(profileArea({ kind: 'circle', d: 1000 }), (Math.PI * 1000 ** 2) / 4, 1e-6, 'circle area');
  close(profilePerimeter({ kind: 'rect', x: 1200, y: 800, radius: 0 }), 4000, 1e-9, 'rect perimeter');
  close(profileArea({ kind: 'rect', x: 1200, y: 800, radius: 0 }), 960000, 1e-9, 'rect area');
  // A rounded rectangle with r = min/2 is a flat oval: two semicircles + two straights.
  close(profilePerimeter({ kind: 'obround', x: 1000, y: 400 }), Math.PI * 400 + 2 * 600, 1e-9, 'obround perimeter');
  close(profileArea({ kind: 'obround', x: 1000, y: 400 }), Math.PI * 200 ** 2 + 600 * 400, 1e-6, 'obround area');
  close(profilePerimeter({ kind: 'ellipse', dx: 1000, dy: 1000 }), Math.PI * 1000, 1e-3, 'ellipse = circle');
});

test('ellipse is sampled at equal arc length', () => {
  const ring = ringPoints({ kind: 'ellipse', dx: 1000, dy: 500 }, 6);
  const quad = ring.slice(1, 8); // NE quadrant arc points
  const segs = [];
  for (let i = 0; i < quad.length - 1; i++) segs.push(Math.hypot(quad[i + 1][0] - quad[i][0], quad[i + 1][1] - quad[i][1]));
  const mean = segs.reduce((a, b) => a + b, 0) / segs.length;
  for (const s of segs) close(s, mean, mean * 0.02, 'equal chord');
});

test('rect to rect area agrees with the closed form', () => {
  const p = { ...defaultParams(), base: { kind: 'rect', x: 1200, y: 1000, radius: 0 }, top: { kind: 'rect', x: 500, y: 800, radius: 0 }, height: 600 };
  const m = buildModel(p);
  const expect = (1200 + 500) * Math.hypot(600, (1000 - 800) / 2) + (1000 + 800) * Math.hypot(600, (1200 - 500) / 2);
  close(m.area, expect, 1e-6, 'lateral area');
  close(m.metrics.weight, (expect / 1e6) * (0.8 / 1000) * 7850, 1e-9, 'weight');
});

test('faceted cone frustum area agrees with the trapezoid sum', () => {
  const N = 24, R1 = 500, R2 = 300, H = 800;
  const m = buildModel({ ...defaultParams(), base: { kind: 'circle', d: 2 * R1 }, top: { kind: 'circle', d: 2 * R2 }, height: H, divisions: N, roundEnds: 'chord' });
  const chord = (R) => 2 * R * Math.sin(Math.PI / N);
  const apo = (R) => R * Math.cos(Math.PI / N);
  const slant = Math.hypot(H, apo(R1) - apo(R2));
  close(m.area, N * ((chord(R1) + chord(R2)) / 2) * slant, 1e-6, 'faceted lateral area');
});

test('a cylinder is girth times height', () => {
  const m = buildModel({ ...defaultParams(), base: { kind: 'circle', d: 1000 }, top: { kind: 'circle', d: 1000 }, height: 1000, divisions: 24 });
  close(m.area, m.metrics.baseGirth * 1000, 1e-6, 'area');
  close(m.metrics.baseFacetLoss, ((Math.PI * 1000 - m.metrics.baseGirth) / (Math.PI * 1000)) * 100, 1e-9, 'facet loss');
});

test('volume matches the prismatoid formula', () => {
  const m = buildModel({ ...defaultParams(), base: { kind: 'rect', x: 1200, y: 1000, radius: 0 }, top: { kind: 'rect', x: 500, y: 800, radius: 0 }, height: 600 });
  const mid = ((1200 + 500) / 2) * ((1000 + 800) / 2);
  const V = (600 / 6) * (1200 * 1000 + 4 * mid + 500 * 800);
  close(m.metrics.volume * 1e9, V, 1e-3, 'prismatoid volume');
});

test('offsets move the top opening and nothing else', () => {
  const a = buildModel({ ...defaultParams(), offsetX: 300, offsetY: -150 });
  for (let i = 0; i < a.M; i++) {
    close(a.base[i][2], 0, 1e-12, 'base stays on z=0');
  }
  const cx = a.top.reduce((s, p) => s + p[0], 0) / a.M;
  const cy = a.top.reduce((s, p) => s + p[1], 0) / a.M;
  close(cx, 300, 1e-9, 'top centre X');
  close(cy, -150, 1e-9, 'top centre Y');
});

test('tilt rotates the top plane by exactly the requested angle', () => {
  for (const A of [10, 25, 40]) {
    for (const az of [0, 45, 90]) {
      const m = buildModel({ ...defaultParams(), tiltAngle: A, tiltAzimuth: az });
      const f = topFrame(m.params);
      close(deg(Math.acos(Math.min(1, f.normal[2]))), A, 1e-9, `tilt ${A}@${az}`);
      const zs = m.top.map((p) => p[2]);
      close((Math.min(...zs) + Math.max(...zs)) / 2, m.params.height, 1e-6, 'height is to the centre');
    }
  }
});

test('the top profile keeps its true size in the tilted plane', () => {
  const flat = buildModel({ ...defaultParams(), top: { kind: 'rect', x: 500, y: 800, radius: 0 } });
  const tilt = buildModel({ ...defaultParams(), top: { kind: 'rect', x: 500, y: 800, radius: 0 }, tiltAngle: 30 });
  for (let i = 0; i < flat.M; i++) {
    const a = flat.top[i], b = flat.top[(i + 1) % flat.M];
    const c = tilt.top[i], d = tilt.top[(i + 1) % tilt.M];
    close(dist3(c, d), dist3(a, b), 1e-9, 'edge length unchanged by tilt');
  }
});

test('rotating the top profile preserves its edge lengths', () => {
  const a = buildModel({ ...defaultParams(), topRotation: 0 });
  const b = buildModel({ ...defaultParams(), topRotation: 37 });
  for (let i = 0; i < a.M; i++) {
    close(dist3(b.top[i], b.top[(i + 1) % b.M]), dist3(a.top[i], a.top[(i + 1) % a.M]), 1e-9);
  }
});

test('degenerate triangles are flagged, never counted', () => {
  const m = buildModel({ ...defaultParams() }); // rect to rect: corners collapse
  assert.equal(m.metrics.triangleCount, 16, '4 sides x 2 triangles, plus the mid-side splits');
  assert.ok(m.tris.some((t) => t.degenerate), 'collapsed corner regions exist');
  for (const t of m.tris) if (t.degenerate) close(t.area, 0, 1e-9);
});

test('a re-entrant plan raises a warning', () => {
  const m = buildModel({ ...defaultParams(), top: { kind: 'circle', d: 800 }, offsetX: 900 });
  assert.ok(m.warnings.some((w) => w.level === 'warn'), 'expected a re-entrant warning');
});

test('invalid input is reported rather than thrown', () => {
  const m = buildModel({ ...defaultParams(), height: 0 });
  assert.ok(m.warnings.some((w) => w.level === 'error'));
});
