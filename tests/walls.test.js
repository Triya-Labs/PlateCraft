/**
 * Later shapes, checked against closed forms, numerical integration and
 * patterns rolled back up with code of their own.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHAPE_PRESETS, presetParams } from '../src/core/presets.js';
import { evaluatePart } from '../src/parts/evaluate.js';
import { edgePoints, ringLength } from '../src/core/flat.js';

const TAU = 2 * Math.PI, rad = (d) => (d * Math.PI) / 180;
const close = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a} (tol ${tol})`);
const run = (id, own = {}, thickness = 0.001) => {
  const { part } = SHAPE_PRESETS.find((p) => p.part.id === id);
  return part.build({ mode: id, thickness, density: 7850, allowance: 0, bend: { radius: thickness, k: 0.5 }, [id]: { ...part.defaults, ...own } });
};
const errors = (m) => m.warnings.filter((w) => w.level === 'error');
const good = (m) => { assert.deepEqual(errors(m), []); assert.ok(m.dev.ok); return m.dev.pieces; };
const edge = (f, id) => edgePoints(f, f.edges.find((e) => e.id === id)).map((p) => p.slice(0, 2));
const dist = (a, b) => Math.hypot(...a.map((c, k) => c - b[k]));
const length = (pts) => pts.slice(1).reduce((s, p, i) => s + dist(p, pts[i]), 0);
/** Length of an edge with its arcs. */
const arcs = (f, e) => { const q = edgePoints(f, e); return q.slice(1).reduce((s, p, i) => { const c = dist(p.slice(0, 2), q[i].slice(0, 2)), b = Math.abs(q[i][2] || 0); return s + (b ? (c * (1 + b * b) * 4 * Math.atan(b)) / (4 * b) : c); }, 0); };
const named = (ps, re) => ps.find((p) => re.test(p.name));

test('reducing elbow: heel is tangent at both ends and as long as traced', () => {
  for (const o of [{ w1: 600, w2: 400, throat: 400, angle: 90 }, { w1: 400, w2: 550, throat: 450, angle: 60 }, { w1: 500, w2: 450, throat: 200, angle: 120 }]) {
    const ps = good(run('reducingElbow', { ...o, sizeRef: 'mean' })), a = rad(o.angle), A = o.throat + o.w1, B = o.throat + o.w2;
    // Trace: straight up from the inlet, one circular turn, straight to the outlet.
    const m = run('reducingElbow', o), R = m.data.heel, st = m.data.straight;
    const ends = [[0, st], [st, 0]].map(([s1, s2]) => [A - R + R * Math.cos(a) - s2 * Math.sin(a), s1 + R * Math.sin(a) + s2 * Math.cos(a)]);
    const want = [B * Math.cos(a), B * Math.sin(a)];
    assert.ok(ends.some((e) => dist(e, want) < 0.01), `${ends} ${want}`);
    close(named(ps, /^Heel/).bounds.w * named(ps, /^Heel/).bounds.h, (R * a + st) * 400, 3, 'heel');
    close(named(ps, /^Throat/).area, o.throat * a * 400, 1, 'throat');
  }
});

test('rectangular Y: crotch, cheek area and wrappers agree with a scan of the plan', () => {
  for (const o of [{ w: 900, wl: 450, wr: 450, al: 90, ar: 90, rl: 300, rr: 300 }, { w: 700, wl: 450, wr: 400, al: 45, ar: 60, rl: 500, rr: 350, end: 150 }, { w: 900, wl: 600, al: 0, wr: 400, ar: 90, rr: 250 }]) {
    const m = run('rectY', { end: 0, start: 100, ...o }), ps = good(m), e = o.end || 0;
    // A point is in a leg when its angle and radius about the throat centre say so.
    const top = Math.max(...m.data.contour.map((p) => p[1]));
    const inLeg = (x, y, r, w, a) => { // left leg, throat on x = 0
      if (!a) return x >= 0 && x <= w && y >= 0 && y <= top;
      const q = Math.hypot(x + r, y), f = Math.atan2(y, x + r);
      if (f >= 0 && f <= a && q >= r && q <= r + w) return true;
      const px = x + r, along = -px * Math.sin(a) + y * Math.cos(a), out = px * Math.cos(a) + y * Math.sin(a);
      return along >= 0 && along <= e && out >= r && out <= r + w;
    };
    const inside = (x, y) => inLeg(x + o.w / 2, y, o.rl, o.wl, rad(o.al)) || inLeg(o.w / 2 - x, y, o.rr, o.wr, rad(o.ar));
    let n = 0; const S = 2, X = 1600;
    for (let x = -X + S / 2; x < X; x += S) for (let y = S / 2; y < X; y += S) if (inside(x, y)) n++;
    close(named(ps, /^Cheek/).area - 100 * o.w, n * S * S, n * S * S * 0.002, 'cheek');
    let y = 0; // the crotch is where the middle first opens
    for (let q = 0.5; q < top; q += 0.5) { let shut = true; for (let x = -o.w; x < o.w && shut; x += 0.5) if (!inside(x, q) && inside(x - 40, q) && [...Array(200)].some((_, k) => inside(x + k * 5, q))) shut = false; if (!shut) { y = q; break; } }
    if (o.wl + o.wr > o.w) close(m.data.crotch, y + 100, 1.5, 'crotch');
    const wrap = ps.filter((p) => !/^Cheek/.test(p.name)).reduce((s, p) => s + p.area * p.qty, 0);
    const outline = ringLength(named(ps, /^Cheek/).outline) - o.w - o.wl - o.wr;
    // The heels stop short of the crotch, by up to sqrt(2 R t) each where they start side by side.
    const short = outline * 400 - wrap;
    assert.ok(short > -60 && short < 2 * 400 * Math.sqrt(2 * 950 * 0.001) + 60, `wrappers follow the cheek, ${short}`);
  }
});

test('rectangular Y: the two heel plates meet at the crotch and do not overlap at full thickness', () => {
  for (const [t, o] of [[1, {}], [6, {}], [3, { w: 700, wl: 450, wr: 400, al: 45, ar: 60, rl: 500, rr: 350, end: 150 }], [2, { w: 900, wl: 600, al: 0, wr: 400, ar: 90, rr: 250 }], [2, { w: 900, wl: 400, al: 90, wr: 600, ar: 0, rl: 250 }], [3, { w: 728, wl: 364, wr: 364, al: 109.18, ar: 60, rl: 476.1, rr: 394, end: 100, start: 143 }]]) {
    const v = { w: 900, wl: 450, wr: 450, al: 90, ar: 90, rl: 300, rr: 300, start: 100, end: 0, ...o }, m = run('rectY', { ...v, sizeRef: 'id' }, t), ps = good(m);
    // Each plate as a band of its cut length, t thick on the outside of its leg, measured back from the outlet.
    const band = (name, a, r, w, side) => {
      const f = ps.find((p) => p.name.includes(name) || p.name.includes(name.toLowerCase())), L = Math.max(f.bounds.w, f.bounds.h) === 400 ? Math.min(f.bounds.w, f.bounds.h) : f.bounds.w;
      if (!a) return { straight: true, x: side * (v.w / 2 - w), side, long: L, top: Math.max(...m.data.contour.map((p) => p[1])) };
      const R = r + w; // rolled at mid-thickness
      return { cx: side * (v.w / 2 + r), R, side, from: rad(a) - (L - v.end) / (R + t / 2) };
    };
    const L = band('Left heel', v.al, v.rl, v.wl, -1), R = band('Right heel', v.ar, v.rr, v.wr, 1);
    const spots = (b) => Array.from({ length: 400 }, (_, i) => [0.02, 0.5, 0.98].map((d) => {
      const q = b.R + d * t, f = b.from + 0.0005 + i * 0.002;
      return [b.cx - b.side * q * Math.cos(f), q * Math.sin(f)];
    })).flat();
    const within = (b, [x, y]) => {
      if (b.straight) { const d = (b.x - x) * b.side; return d > 1e-6 && d < t - 1e-6; }
      const dx = (b.cx - x) * b.side, q = Math.hypot(dx, y), f = Math.atan2(y, dx);
      return q > b.R + 1e-6 && q < b.R + t - 1e-6 && f > b.from + 1e-6;
    };
    for (const [a, b] of [[L, R], [R, L]]) if (!a.straight) for (const p of spots(a)) assert.ok(!within(b, p), `${t} ${JSON.stringify(o)} at ${p}`);
    // The outer corners of the two plates are one point, so they touch.
    const spot = (b, d, up) => (b.straight ? [b.x - b.side * d, up] : [b.cx - b.side * (b.R + d) * Math.cos(b.from), (b.R + d) * Math.sin(b.from)]);
    const bent = L.straight ? R : L, up = spot(bent, t)[1];
    assert.ok(dist(spot(L, t, up), spot(R, t, up)) < 0.01, 'the plates touch');
    for (const b of [L, R]) if (b.straight) close(b.long, b.top - up, 0.01, 'the straight wall starts level with that point');
    // The cheek is cut straight across under both plates, from inside corner to inside corner.
    const cut = edge(named(ps, /^Cheek/), 'free'), wide = dist(cut[0], cut[1]);
    close(wide, dist(spot(L, 0, up), spot(R, 0, up)), 0.01, 'cut across');
    assert.ok(wide <= 2 * t + 0.01, 'no wider than the two plates that stand on it');
  }
});

test('polygon to round: triangles, corner cones and rims have true sizes', () => {
  for (const o of [{}, { sides: 6, offX: 100, split: 2 }, { sides: 3, offX: -50, offY: 80 }, { sides: 12 }]) {
    const v = { sides: 8, flats: 600, d: 300, height: 400, offX: 0, offY: 0, ...o }, ps = good(run('polyRound', { ...o, sizeRef: 'mean' }));
    const n = v.sides, F = v.flats / 2, C = F / Math.cos(Math.PI / n), r = v.d / 2;
    const top = (a) => [v.offX + r * Math.cos(a), v.offY + r * Math.sin(a), v.height];
    const tri = (a, b, c) => { const u = b.map((x, i) => x - a[i]), w = c.map((x, i) => x - a[i]); return Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2; };
    let area = 0;
    for (let k = 0; k < n; k++) {
      const f = -Math.PI / 2 + (TAU * k) / n, h = Math.PI / n, A = [C * Math.cos(f - h), C * Math.sin(f - h), 0], B = [C * Math.cos(f + h), C * Math.sin(f + h), 0];
      area += tri(A, B, top(f));
      for (let i = 0; i < 2000; i++) area += tri(B, top(f + (2 * h * i) / 2000), top(f + (2 * h * (i + 1)) / 2000));
    }
    close(ps.reduce((s, p) => s + p.area * p.qty, 0), area, area * 2e-4, 'area');
    const total = (id) => ps.reduce((s, p) => s + length(edge(p, id)) * p.qty, 0);
    close(total('end1'), n * 2 * F * Math.tan(Math.PI / n), 1e-4, 'polygon'); close(total('end2'), Math.PI * v.d, 0.03, 'round');
  }
});

test('tapered bend pieces meet: matching rims are the same length and the turn adds up', () => {
  for (const o of [{}, { d1: 400, d2: 250, radius: 700, angle: 45, pieces: 3 }, { d1: 300, d2: 500, radius: 1000, angle: 90, pieces: 4 }]) {
    const v = { d1: 600, d2: 400, radius: 900, angle: 90, pieces: 5, ...o }, m = run('taperBend', { ...o, sizeRef: 'mean' }), ps = good(m);
    close(m.data.turn, rad(v.angle), 1e-9);
    assert.equal(ps.length, v.pieces);
    const rims = ps.map((p) => p.edges.filter((e) => /^(end|joint)/.test(e.id)).map((e) => length(edgePoints(p, e).map((q) => q.slice(0, 2)))).sort((a, b) => a - b));
    // Rims computed in space: a tilted cut of the straight cone.
    const b = rad(v.angle) / (2 * (v.pieces - 1)), T = Math.tan(b), L = 2 * (v.pieces - 1) * v.radius * T, k = (v.d2 - v.d1) / 2 / L;
    const rim = (z0, s) => { const pts = []; for (let i = 0; i <= 7200; i++) { const a = (TAU * i) / 7200; let z = z0; for (let j = 0; j < 60; j++) z = z0 + s * (v.d1 / 2 + k * z) * Math.cos(a); const q = v.d1 / 2 + k * z; pts.push([q * Math.cos(a), q * Math.sin(a), z]); } return length(pts); };
    const cuts = [rim(0, 0), ...Array.from({ length: v.pieces - 1 }, (_, i) => rim((2 * i + 1) * v.radius * T, T)), rim(L, 0)];
    ps.forEach((p, i) => { const w = [cuts[i], cuts[i + 1]].sort((a, c) => a - c); rims[i].forEach((x, j) => close(x, w[j], 0.1, `piece ${i} rim ${j}`)); });
    const slant = Math.hypot(L, (v.d1 - v.d2) / 2);
    close(ps.reduce((s, p) => s + p.area, 0), (Math.PI * (v.d1 + v.d2) * slant) / 2, 60, 'together they are the whole cone');
    // In the assembled preview both end rings are square to their own directions.
    const c = m.top.reduce((s, p) => s.map((x, i) => x + p[i] / m.top.length), [0, 0, 0]);
    const d = [Math.sin(rad(v.angle)), Math.cos(rad(v.angle))], side = Math.sign(c[0]);
    for (const p of m.top) close((p[0] - c[0]) * side * d[0] + (p[2] - c[2]) * d[1], 0, 1e-6, 'outlet plane');
    for (const p of m.top) close(dist(p, c), v.d2 / 2, 0.001, 'outlet size');
  }
});

test('dished ends: depth, surface and petal match integration', () => {
  const D = 2000, R = D / 2;
  // Korbbogen by its two circles; ellipse and sphere from closed forms.
  const Rc = 2000, rk = 200, depth = Rc - Math.sqrt((Rc - rk) ** 2 - (R - rk) ** 2);
  const e = Math.sqrt(3) / 2;
  const area = { hemi: TAU * R * R, ellip: Math.PI * R * R * (1 + ((1 - e * e) / e) * Math.atanh(e)) };
  for (const [form, h] of [['hemi', R], ['ellip', R / 2], ['toris', depth]]) {
    const o = { form, sizeRef: 'mean', d: D, crown: 700, skirt: 0, crownR: Rc, knuckle: rk, count: 8 };
    const m = run('dome', o), ps = good(m);
    close(m.data.depth, h, 0.01, form);
    if (area[form]) close(m.data.dished, area[form], area[form] * 1e-4, form);
    const petal = named(ps, /Petal/), crown = named(ps, /Crown/);
    assert.ok(petal.approx && crown.approx && petal.qty === 8);
    close(length(edge(petal, 'end1')), (Math.PI * D) / 8, 0.05, 'rim');
    const s = m.data.petalLength + Math.sqrt(crown.area / Math.PI);
    if (form === 'hemi') close(s, (Math.PI * R) / 2, 0.02);
    close(petal.area * 8 + crown.area, m.data.dished, m.data.dished * 0.04, 'flat metal is close to the surface');
    close(length(edge(petal, 'seam1')) - m.data.petalLength, m.data.excess, 0.5, 'edge excess'); assert.ok(m.data.excess > 0);
    // Cone rings: each touches the true profile at its edges.
    const rings = good(run('dome', { ...o, make: 'rings', count: 6 })), cones = rings.filter((p) => /Ring/.test(p.name));
    assert.equal(cones.length, 6);
    for (const p of cones) assert.ok(!p.approx);
    const edges = cones.map((p) => p.edges.filter((x) => /^(end|joint)/.test(x.id)).map((x) => arcs(p, x)).sort((a, b) => a - b));
    edges.sort((a, b) => b[1] - a[1]);
    for (let i = 1; i < edges.length; i++) close(edges[i][1], edges[i - 1][0], 0.05, 'rings meet');
    close(edges.at(-1)[0], Math.PI * 700, 0.05);
  }
});

test('tank courses, flights, cladding and plates match hand calculations', () => {
  const tank = run('courses', { d: 6000, height: 5400, plateL: 6000, plateW: 1500, sizeRef: 'id' }, 6), tp = good(tank);
  close(tp[0].bounds.w, (Math.PI * 6006) / 4, 1e-6); assert.equal(tp[0].qty, 12); assert.equal(tp[1].qty, 4); close(tp[1].bounds.h, 900, 1e-9);

  const f = run('flight', { d: 200, shaft: 100, clear: 3, pitch: 250, qty: 1 });
  close(f.data.ri, 74.19, 0.005); close(f.data.ro, 122.69, 0.005); close((f.data.sweep * 180) / Math.PI, 315.8, 0.005);
  const [fl] = good(f); assert.ok(fl.approx);
  close(fl.area, (f.data.sweep / 2) * (f.data.ro ** 2 - f.data.ri ** 2), 0.5);

  // Elbow cladding: Ø268.3 over insulation, 7 pieces, 90° so 7.5° at each joint.
  const c = good(run('cladding', { part: 'elbow' })), g = named(c, /^Gore/), T = Math.tan(rad(7.5)), r = 134.15;
  assert.equal(g.qty, 5); assert.equal(named(c, /^End/).qty, 2);
  close(g.bounds.w, TAU * r, 0.01); close(g.bounds.h, 2 * (229 + r) * T, 0.001); close(length(edge(g, 'seam1')), 2 * (229 - r) * T, 0.001);
  close(c.reduce((s, p) => s + p.area * p.qty, 0), TAU * r * 229 * 12 * T, 2, 'girth times centre line');
  const cap = good(run('cladding', { part: 'cap' }))[0]; close(cap.area, Math.PI * (134.151 ** 2 - 84.15 ** 2), 2);

  const ring = good(run('plate', {}, 10))[0];
  close(ring.area, (Math.PI / 4) * (400 ** 2 - 220 ** 2 - 8 * 18 ** 2), 0.1); assert.equal(ring.holes.length, 9);
  const baffle = good(run('plate', { style: 'baffle', d: 800, cut: 25 }, 6))[0], h = Math.acos(0.5);
  close(baffle.area, Math.PI * 400 ** 2 - 400 ** 2 * (h - Math.sin(h) * Math.cos(h)), 0.1); close(baffle.bounds.h, 600, 1e-6);
  close(good(run('plate', { style: 'gusset' }))[0].area, 200 * 150 - (180 * 130) / 2 - (25 * 25) / 2, 1e-6);
  assert.equal(good(run('plate', { style: 'frame' }))[0].holes.length, 11);
});

test('previews show all the metal, outside out', () => {
  for (const id of ['taperBend', 'dome', 'cladding', 'courses', 'polyRound', 'ypiece', 'reducingElbow', 'rectY', 'plate']) {
    for (const p of SHAPE_PRESETS.filter((x) => x.part.id === id)) {
      const params = { ...presetParams(p.id), thickness: 0.01 }, { model, flats } = evaluatePart(params);
      const solid = id === 'plate', a = model.tris.reduce((s, t) => s + t.area, 0);
      // A plate shows both faces.
      const metal = flats.reduce((s, f) => s + (solid ? 2 * f.area : f.area * f.qty), 0);
      close(a, metal, metal * (id === 'dome' ? 0.05 : 0.005), p.id);
      if (solid || !model.base.length || !model.top.length) continue;
      const c = model.verts.reduce((s, q) => s.map((x, i) => x + q[i] / model.verts.length), [0, 0, 0]);
      const vol = (q) => { const [u, v, w] = q.map((k) => k.map((x, i) => x - c[i])); return u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0]); };
      assert.ok(model.tris.reduce((s, t) => s + vol(t.v.map((k) => model.verts[k])), 0) > 0, `${p.id} is inside out`);
    }
  }
});

test('later shapes that cannot be made say so', () => {
  const bad = (id, own, field, t) => { const m = run(id, own, t); assert.ok(errors(m).some((w) => w.field === `${id}.${field}`), `${id} ${JSON.stringify(m.warnings)}`); assert.equal(m.dev.pieces.length, 0); };
  bad('reducingElbow', { w2: 50, throat: 100, angle: 30 }, 'w2'); bad('rectY', { wl: 300 }, 'wl'); bad('rectY', { al: 0, wl: 900 }, 'wl'); bad('rectY', { w: 700, wl: 650, wr: 650, al: 20, ar: 20, end: 0 }, 'ar');
  bad('polyRound', { sides: 2 }, 'sides'); bad('courses', { plateL: 100 }, 'plateL'); bad('taperBend', { radius: 250 }, 'radius'); bad('taperBend', { d2: 600 }, 'd2');
  bad('dome', { crown: 2000 }, 'crown'); bad('dome', { knuckle: 1000 }, 'knuckle'); bad('cladding', { radius: 100 }, 'radius'); bad('flight', { shaft: 200 }, 'd');
  bad('plate', { pcd: 395 }, 'pcd'); bad('plate', { style: 'frame', edge: 60 }, 'edge'); bad('plate', { style: 'gusset', toe: 140 }, 'toe');
  for (const { part } of SHAPE_PRESETS) {
    for (const x of ['', null]) {
      const hits = part.required.filter((k) => { const m = run(part.id, { [k]: x }); return errors(m).length && !m.dev.pieces.length; });
      assert.ok(hits.length >= 2, part.id);
    }
  }
});

test('a Y-branch needs metal between the inlet and the crotch', () => {
  const half = { w: 900, wl: 450, wr: 450, al: 90, ar: 90 };
  const m = run('rectY', { ...half, start: 0 });
  assert.ok(m.warnings.some((w) => w.level === 'error' && w.field === 'rectY.start'));
  good(run('rectY', { ...half, start: 100 }));
  close(run('rectY', { ...half, start: 100 }).data.crotch, 100, 1e-6);
  assert.ok(run('rectY', { ...half, start: 20 }).warnings.some((w) => w.level === 'warn' && w.field === 'rectY.start'));
});

test('too few petals say so, and the number suggested is enough', () => {
  const few = run('dome', { form: 'hemi', d: 3000, crown: 900, skirt: 0, count: 6 }), said = few.warnings.find((w) => w.field === 'dome.count');
  const n = Number(/about (\d+) petals/.exec(said.text)[1]);
  assert.ok(!run('dome', { form: 'hemi', d: 3000, crown: 900, skirt: 0, count: n }).warnings.some((w) => w.field === 'dome.count'));
});

test('a round hole is marked by its centre and radius', async () => {
  const { planFlat } = await import('../src/core/marking.js');
  const { evaluatePart } = await import('../src/parts/evaluate.js');
  const { presetParams } = await import('../src/core/presets.js');
  const r = evaluatePart(presetParams('plate-ring')), flat = r.flats[0];
  const plan = planFlat(r.model, flat), rounds = plan.steps.filter((s) => s.circles);
  assert.equal(rounds.length, flat.holes.length);
  assert.ok(!plan.steps.some((s) => /Hole.*mark \d/.test(s.text)));
  rounds.forEach((s, i) => {
    const [id, r0] = s.circles[0], c = plan.points[id].p;
    for (const q of flat.holes[i]) close(dist(q.slice(0, 2), c), r0, 1e-6);
    close(TAU * r0, ringLength(flat.holes[i]), 1e-6);
  });
});
