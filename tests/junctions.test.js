/**
 * Junction shapes, checked by rolling the finished patterns back up with code
 * of their own and testing the result against solid pipes and cones.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildYPiece, YPIECE } from '../src/core/shapes/ypiece.js';
import { buildConeTap, CONE_TAP, buildPipeCone, PIPE_CONE, buildNode, NODE, buildTap, TAP } from '../src/core/shapes/taps.js';
import { edgePoints, ringLength } from '../src/core/flat.js';

const rad = (d) => (d * Math.PI) / 180, TAU = 2 * Math.PI;
const close = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a} (tol ${tol})`);
const make = (build, defaults, id) => (own = {}, thickness = 0) => build({ thickness, density: 7850, bend: { radius: 0, k: 0.44 }, [id]: { ...defaults, ...own } });
const ypiece = make(buildYPiece, YPIECE, 'ypiece'), coneTap = make(buildConeTap, CONE_TAP, 'coneTap'), pipeCone = make(buildPipeCone, PIPE_CONE, 'pipeCone');
const node = make(buildNode, NODE, 'node'), tap = make(buildTap, TAP, 'tap');
const errors = (m) => m.warnings.filter((w) => w.level === 'error');
const good = (m) => { assert.deepEqual(errors(m), []); assert.ok(m.dev.ok); return m.dev.pieces; };
const edge = (f, id) => edgePoints(f, f.edges.find((e) => e.id === id)).map((p) => p.slice(0, 2));
const length = (pts) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(...p.map((c, k) => c - pts[i][k])), 0);
const polar = (p, c) => [Math.hypot(p[0] - c[0], p[1] - c[1]), Math.atan2(p[1] - c[1], p[0] - c[0])];

/** Centre of the circle through three points. */
function centre([a, b, c]) {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  const q = (p) => p[0] ** 2 + p[1] ** 2;
  return [(q(a) * (b[1] - c[1]) + q(b) * (c[1] - a[1]) + q(c) * (a[1] - b[1])) / d, (q(a) * (c[0] - b[0]) + q(b) * (a[0] - c[0]) + q(c) * (b[0] - a[0])) / d];
}

test('Y-piece legs have true rails, seams and area', () => {
  for (const own of [{}, { legs: 3, d1: 600, d2: 300, spread: 650, height: 650 }, { legs: 4, d1: 800, d2: 300, spread: 900, height: 900 }, { d1: 400, d2: 400, spread: 900 }]) {
    const { d1, d2, spread, height: H, legs } = { ...YPIECE, ...own };
    const [f, ...rest] = good(ypiece({ ...own, sizeRef: 'mean' }));
    assert.equal(rest.length, 0); assert.equal(f.qty, legs); assert.equal(f.face, 'outside');
    // Leg as x(a, k); cut by stepping along each line to the nearest sector plane.
    const R = d1 / 2, r = d2 / 2, S = spread / 2, w = Math.PI / legs;
    const P = (a, k) => [(1 - k) * R * Math.cos(a) + k * (S + r * Math.cos(a)), ((1 - k) * R + k * r) * Math.sin(a), k * H];
    const inside = (p) => Math.abs(Math.atan2(p[1], p[0])) <= w;
    const cut = (a) => { if (inside(P(a, 1e-12))) return 0; let lo = 0, hi = 1; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (inside(P(a, m))) hi = m; else lo = m; } return hi; };
    const N = 20000;
    let area = 0; const foot = [];
    for (let i = 0; i <= N; i++) foot.push(P((TAU * i) / N, cut((TAU * i) / N)));
    for (let i = 0; i < N; i++) {
      const a = (TAU * (i + 0.5)) / N, k0 = cut(a);
      const du = (k) => [-Math.sin(a) * ((1 - k) * R + k * r), Math.cos(a) * ((1 - k) * R + k * r), 0], dk = [S + (r - R) * Math.cos(a), (r - R) * Math.sin(a), H];
      const g = (k) => { const u = du(k); return Math.hypot(u[1] * dk[2], -u[0] * dk[2], u[0] * dk[1] - u[1] * dk[0]); };
      area += (TAU / N) * ((1 - k0) / 6) * (g(k0) + 4 * g((1 + k0) / 2) + g(1));
    }
    close(length(edge(f, 'end2')), Math.PI * d2, 0.05, 'outlet');
    const base = f.edges.filter((e) => e.id === 'joint1' || e.id === 'end1').reduce((s, e) => s + length(edgePoints(f, e).map((p) => p.slice(0, 2))), 0);
    close(base, length(foot), 0.12, 'inlet and crotch');
    close(f.area, area, area * 2e-4, 'area');
    const seam = length([P(Math.PI, cut(Math.PI)), P(Math.PI, 1)]);
    for (const id of ['seam1', 'seam2']) close(length(edge(f, id)), seam, 1e-6, id);
    // Symmetric about the line opposite the seam.
    const e = edge(f, 'end2'); const m = Math.floor(e.length / 2);
    close(length(e.slice(0, m + 1)), length(e.slice(m)), 1e-6 + length(e) / 300, 'symmetric');
  }
});

/** Smallest signed gap of a wall line to a solid, over the plate thickness. */
const gapOf = (points, dist) => Math.min(...points.map(dist));

test('a conical branch rolls up to touch the main and never cut into it', () => {
  for (const [own, t] of [[{}, 1], [{ offset: 50, main: 600, base: 300, d: 180, reach: 480 }, 6], [{ base: 330, reach: 380 }, 12]]) {
    const v = { ...CONE_TAP, ...own };
    const [f, hole] = good(coneTap({ ...own, sizeRef: 'od' }, t));
    const Ro = v.main / 2, run = (v.base - v.d) / 2, rise = v.reach - Ro, sl = Math.hypot(run, rise), sin = run / sl, cos = rise / sl;
    const arc = edge(f, 'end2');
    const c = centre([arc[0], arc[Math.floor(arc.length / 2)], arc.at(-1)]);
    // Mid-thickness radius at the free end, from outside diameters read at the plate edge.
    const r2 = v.d / 2 - (t / 2) * cos;
    close(polar(arc[0], c)[0], r2 / sin, 1e-6, 'small arc');
    const s1 = edge(f, 'seam1')[0], s2 = edge(f, 'seam2').at(-1);
    let sweep = Math.abs(polar(s1, c)[1] - polar(s2, c)[1]); sweep = Math.min(sweep, TAU - sweep);
    const want = TAU * sin; close(Math.min(want, TAU - want), sweep, 1e-6, 'sector');
    const seamAt = polar(edge(f, 'joint1')[0], c)[1];
    let last = 0, prev = seamAt;
    let low = Infinity, high = -Infinity;
    for (const p of edge(f, 'joint1')) {
      const [rho, w] = polar(p, c);
      let d = w - prev; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; last += d; prev = w;
      const a = Math.PI + last / sin, r = rho * sin, z = v.reach - (t / 2) * sin - (rho - r2 / sin) * cos;
      const wall = Array.from({ length: 41 }, (_, i) => { const q = t * (i / 40 - 0.5); return [(r + q * cos) * Math.cos(a), v.offset + (r + q * cos) * Math.sin(a), z + q * sin]; });
      const g = gapOf(wall, (q) => Math.hypot(q[1], q[2]) - Ro);
      low = Math.min(low, g); high = Math.max(high, g);
    }
    close(Math.abs(last), TAU * sin, 1e-6, 'swept');
    assert.ok(low > -0.003 * t - 1e-6 && high < 0.003 * t + 1e-6, `gap ${low} to ${high}`);
    // The hole: its rim lies on the inside face of the cone, at the outside of the main.
    const [mx, my] = [hole.marks.find((m) => m.label === 'BRANCH CENTRE').a[0], hole.marks.find((m) => m.label === 'TOP OF MAIN').a[1]];
    const Rm = Ro - v.mainT / 2;
    for (const p of hole.holes[0]) {
      const a = (p[1] - my) / Rm, q = [p[0] - mx, Ro * Math.sin(a) - v.offset, Ro * Math.cos(a)];
      const bore = v.d / 2 - t * cos + (v.reach - t * sin - q[2]) * (sin / cos);
      close(Math.hypot(q[0], q[1]), bore, 1e-6, 'hole');
    }
  }
});

test('a pipe on a cone rolls up to touch the cone and never cut into it', () => {
  for (const [own, t] of [[{}, 4], [{ angle: 30, level: 200 }, 8], [{ offset: 180, d: 150, level: 300 }, 3], [{ d1: 300, d2: 1000, level: 500, angle: -20 }, 5]]) {
    const v = { ...PIPE_CONE, ...own };
    const pieces = good(pipeCone({ ...own }, t));
    const f = pieces.find((p) => p.name === 'Pipe'), sheet = pieces.find((p) => p.name === 'Cone with hole');
    const lean = Math.atan((v.d1 - v.d2) / 2 / v.height), rm = (v.d - t) / 2, A = rad(v.angle);
    // Outside diameters are read at the outer plate edge, so that face is the entered cone.
    const outR = (z) => v.d1 / 2 - z * Math.tan(lean);
    const top = edge(f, 'end2'), y0 = top[0][1];
    let low = Infinity, high = -Infinity;
    const cut = edge(f, 'joint1'), x0 = Math.min(...cut.map((p) => p[0])), W = Math.max(...cut.map((p) => p[0])) - x0;
    close(W, TAU * rm, 1e-6);
    for (const [x, y] of cut) {
      const dist = v.reach - Math.abs(y - y0);
      // Half-turned, seam at angle 0; outside up makes the angle grow against x.
      const b = -(x - x0) / rm;
      const wall = Array.from({ length: 41 }, (_, i) => {
        const r = rm + t * (i / 40 - 0.5), u = r * Math.cos(b), w = r * Math.sin(b);
        return [u * Math.sin(A) + dist * Math.cos(A), v.offset + w, v.level - u * Math.cos(A) + dist * Math.sin(A)];
      });
      const g = gapOf(wall, (q) => (Math.hypot(q[0], q[1]) - outR(q[2])) * Math.cos(lean));
      low = Math.min(low, g); high = Math.max(high, g);
    }
    assert.ok(low > -0.004 * t && high < 0.004 * t, `${JSON.stringify(own)} gap ${low} to ${high}`);
    // Hole, rolled up and pushed out to the outer face, lies on the pipe bore.
    const arc = edgePoints(sheet, sheet.edges.filter((e) => e.id === 'end1').sort((p, q) => length(edgePoints(sheet, q)) - length(edgePoints(sheet, p)))[0]), c = centre([arc[0], arc[Math.floor(arc.length / 2)], arc.at(-1)]);
    const L = sheet.marks.find((m) => m.label === 'PIPE SIDE'), zero = polar(L.a, c)[1], sin = Math.sin(Math.abs(lean));
    const T = v.coneT;
    for (const p of sheet.holes[0]) {
      const [rho, w] = polar(p, c); let d = w - zero; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU;
      const a = d / sin, r = rho * sin + (T / 2) * Math.cos(lean), z = (v.d1 / 2 - r) / Math.tan(lean); // on the outer face
      const q = [r * Math.cos(a) , r * Math.sin(a) - v.offset, z - v.level];
      const s = q[0] * Math.cos(A) + q[2] * Math.sin(A);
      close(Math.hypot(q[0] - s * Math.cos(A), q[1], q[2] - s * Math.sin(A)), rm - t / 2, 1e-6, 'hole');
    }
  }
});

test('pipes at one point clear the main and each other', () => {
  for (const [own, t] of [[{}, 6], [{ count: 3 }, 6], [{ count: 3, a1: 60, a2: 60, turn2: 70, a3: 120, turn3: 35, d3: 114.3 }, 8]]) {
    const v = { ...NODE, ...own };
    const pieces = good(node(own, t));
    // Merging lists equal pieces once, so match each branch by name.
    const dir = (i) => { const a = rad(v[`a${i}`]), w = rad(v[`turn${i}`]); return [Math.cos(a), Math.sin(a) * Math.sin(w), Math.sin(a) * Math.cos(w)]; };
    const off = (p, d) => { const s = p.reduce((q, c, k) => q + c * d[k], 0); return [s, Math.hypot(...p.map((c, k) => c - s * d[k]))]; };
    for (let i = 1; i <= v.count; i++) {
      const f = pieces.find((p) => new RegExp(`ranch ${i}`).test(p.name)); assert.ok(f);
      const d = dir(i), ro = v[`d${i}`] / 2, a0 = rad(v[`a${i}`]), w0 = rad(v[`turn${i}`]);
      const heel = [Math.sin(a0), -Math.cos(a0) * Math.sin(w0), -Math.cos(a0) * Math.cos(w0)];
      const side = [d[1] * heel[2] - d[2] * heel[1], d[2] * heel[0] - d[0] * heel[2], d[0] * heel[1] - d[1] * heel[0]];
      const cut = edge(f, 'joint1'), y0 = edge(f, 'end2')[0][1], x0 = Math.min(...cut.map((p) => p[0]));
      let low = Infinity, high = -Infinity;
      for (const [x, y] of cut) {
        const b = Math.PI - (x - x0) / ro, dist = v[`l${i}`] - Math.abs(y - y0);
        const wall = Array.from({ length: 41 }, (_, k) => { const r = ro - (t * k) / 40; return d.map((c, j) => c * dist + r * Math.cos(b) * heel[j] + r * Math.sin(b) * side[j]); });
        const g = gapOf(wall, (q) => {
          let m = Math.hypot(q[1], q[2]) - v.main / 2;
          for (let j = 1; j < i; j++) { const [s, h] = off(q, dir(j)); if (s > 0) m = Math.min(m, h - v[`d${j}`] / 2); }
          return m;
        });
        low = Math.min(low, g); high = Math.max(high, g);
      }
      assert.ok(low > -0.01 * t && high < 0.01 * t, `${JSON.stringify(own)} branch ${i} gap ${low} to ${high}`);
    }
  }
});

test('duct taps match hand calculations', () => {
  const area = (own, t = 0) => good(tap(own, t)).filter((f) => !f.template).reduce((s, f) => s + f.area * f.qty, 0);
  // Shoe 100 long at 45°, on 300 × 200 with a 150 collar.
  close(area({ sizeRef: 'mean' }), 2 * (300 * 250 + 0.5 * 100 * 100) + 200 * 250 + 200 * (150 + 100 * Math.SQRT2), 1e-6);
  const hole = (own, t = 0) => good(tap(own, t)).find((f) => f.template).holes[0];
  close(ringLength(hole({})), 2 * (400 + 200), 1e-9);
  close(area({ style: 'straight' }), 1000 * 150, 1e-6);
  close(area({ style: 'round', sizeRef: 'id' }, 1), Math.PI * 201 * 150, 1e-6);
  close(ringLength(hole({ style: 'round' }, 1)), Math.PI * 200, 1e-6);
  const s = Math.hypot(150, 50);
  close(area({ style: 'cone', sizeRef: 'mean' }), Math.PI * 250 * s, 1e-6);
  close(ringLength(hole({ style: 'cone' })), Math.PI * 300, 1e-6);
});

test('junctions that cannot be made say so', () => {
  const bad = (m, field) => { assert.ok(errors(m).some((w) => w.field === field), JSON.stringify(m.warnings)); assert.equal(m.dev.pieces.length, 0); };
  bad(ypiece({ spread: 300 }), 'ypiece.spread');
  bad(coneTap({ base: 250 }), 'coneTap.base'); bad(coneTap({ base: 700 }), 'coneTap.base'); bad(coneTap({ reach: 200 }), 'coneTap.reach');
  bad(pipeCone({ level: 880 }), 'pipeCone.level'); bad(pipeCone({ reach: 200 }), 'pipeCone.reach'); bad(pipeCone({ d2: 1000 }), 'pipeCone.d2'); bad(pipeCone({ offset: 600 }), 'pipeCone.level');
  bad(node({ d1: 300 }), 'node.d1'); bad(node({ a2: 47 }), 'node.a2'); bad(node({ l1: 100 }), 'node.l1');
  bad(tap({ style: 'cone', base: 100 }), 'tap.base');
  for (const [m, key] of [[ypiece, 'height'], [coneTap, 'd'], [pipeCone, 'angle'], [node, 'l2'], [tap, 'shoe']]) for (const x of ['', null, NaN]) assert.ok(errors(m({ [key]: x })).length, key);
});

test('the overlap of square-cut Y-piece plates, by hand at the crotch', () => {
  // d1 600, d2 400, 300 out, 700 up: the inner line leans 400 in 700, so its wall meets the shared plane at a slope of 700/400.
  close(buildYPiece({ thickness: 10, density: 7850, ypiece: { d1: 600, d2: 400, legs: 2, spread: 600, height: 700, sizeRef: 'mean' } }).data.past, 5 * (700 / 400), 0.01);
});
