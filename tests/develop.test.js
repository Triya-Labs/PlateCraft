import test from 'node:test';
import assert from 'node:assert/strict';

import { buildModel, defaultParams } from '../src/core/model.js';
import { developModel, developmentError, arcIntersect, pieceInteriorLines } from '../src/core/develop.js';
import { PRESETS, presetParams } from '../src/core/presets.js';
import { dist2, dist3 } from '../src/core/vec.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a} (tol ${tol})`);
const build = (over) => {
  const model = buildModel({ ...defaultParams(), ...over });
  return { model, dev: developModel(model) };
};

test('arc intersection picks the side away from the reference point', () => {
  const p = arcIntersect([0, 0], 5, [8, 0], 5, [4, -10]);
  close(p[0], 4, 1e-12); close(p[1], 3, 1e-12);
  const q = arcIntersect([0, 0], 5, [8, 0], 5, [4, 10]);
  close(q[1], -3, 1e-12);
  assert.equal(arcIntersect([0, 0], 1, [50, 0], 1, null), null, 'circles too far apart');
});

test('every developed edge is a true length, for every catalogue geometry', () => {
  for (const preset of PRESETS) {
    const model = buildModel(presetParams(preset.id));
    const dev = developModel(model);
    assert.ok(dev.ok, `${preset.id} failed to develop`);
    assert.ok(developmentError(dev.pieces) < 1e-6, `${preset.id} distortion ${developmentError(dev.pieces)}`);
  }
});

test('no catalogue pattern self-overlaps', () => {
  for (const preset of PRESETS) {
    const dev = developModel(buildModel(presetParams(preset.id)));
    for (const p of dev.pieces) assert.equal(p.selfOverlap, false, `${preset.id} piece ${p.index + 1} overlaps`);
  }
});

test('a cylinder unrolls to a rectangle of girth by height', () => {
  const { model, dev } = build({
    base: { kind: 'circle', d: 1000 }, top: { kind: 'circle', d: 1000 }, height: 1000, divisions: 24,
  });
  const b = dev.pieces[0].bounds;
  close(b.w, model.metrics.baseGirth, 1e-6, 'pattern width = girth');
  close(b.h, 1000, 1e-6, 'pattern height');
});

test('a concentric cone frustum unrolls to a true annular sector', () => {
  const R1 = 500, R2 = 300, H = 800, N = 24;
  const { dev } = build({
    base: { kind: 'circle', d: 2 * R1 }, top: { kind: 'circle', d: 2 * R2 }, height: H, divisions: N, roundEnds: 'chord',
  });
  const piece = dev.pieces[0];
  const b0 = piece.dev[piece.baseIdx[0]], t0 = piece.dev[piece.topIdx[0]];
  const half = Math.floor(piece.baseIdx.length / 2);
  const b1 = piece.dev[piece.baseIdx[half]], t1 = piece.dev[piece.topIdx[half]];
  const apex = lineIntersect(t0, b0, t1, b1);
  assert.ok(apex, 'the rays must converge on a developed apex');
  const radii = piece.baseIdx.map((i) => dist2(apex, piece.dev[i]));
  const mean = radii.reduce((a, c) => a + c, 0) / radii.length;
  for (const r of radii) close(r, mean, 1e-6, 'base points equidistant from the apex');
  // The developed sector angle must equal girth / slant radius.
  const girth = piece.baseIdx.slice(1).reduce((s, id, i) => s + dist2(piece.dev[piece.baseIdx[i]], piece.dev[id]), 0);
  const chord = 2 * R1 * Math.sin(Math.PI / N);
  close(girth, N * chord, 1e-6, 'developed base girth');
});

test('pieces tile the model exactly once', () => {
  for (const pieces of [1, 2, 4]) {
    const { model, dev } = build({
      base: { kind: 'rect', x: 1200, y: 1000, radius: 0 }, top: { kind: 'circle', d: 800 }, pieces, divisions: 16,
    });
    assert.equal(dev.pieces.length, pieces);
    const spans = dev.pieces.reduce((s, p) => s + p.span, 0);
    assert.equal(spans, model.M, 'spans cover the whole ring');
    const area = dev.pieces.reduce((s, p) => s + p.area, 0);
    close(area, model.area, 1e-6, 'piece areas sum to the model area');
  }
});

test('the seam station chooses where the pattern opens', () => {
  for (let s = 0; s < 8; s++) {
    const { model, dev } = build({ top: { kind: 'circle', d: 800 }, seamStation: s, pieces: 2 });
    assert.equal(dev.pieces.length, 2);
    assert.equal(dev.pieces[0].startRing, model.stations[s % 8] < model.stations[(s + 4) % 8] ? model.stations[s % 8] : model.stations[(s + 4) % 8]);
    assert.ok(dev.ok, `seam ${s} developed`);
  }
});

test('a single piece opens at the seam instead of closing on itself', () => {
  const { dev } = build({ base: { kind: 'circle', d: 900 }, top: { kind: 'circle', d: 500 }, pieces: 1, divisions: 16 });
  const p = dev.pieces[0];
  const first = p.dev[p.baseIdx[0]], last = p.dev[p.baseIdx.at(-1)];
  assert.ok(dist2(first, last) > 1, 'the seam edges are separate points on the sheet');
  assert.notEqual(p.baseIdx[0], p.baseIdx.at(-1), 'and separate vertices');
});

test('the outline is closed and non-degenerate', () => {
  for (const preset of PRESETS) {
    const dev = developModel(buildModel(presetParams(preset.id)));
    for (const p of dev.pieces) {
      assert.ok(p.outline.length >= 4, `${preset.id}: outline too short`);
      close(dist2(p.outline[0], p.outline.at(-1)), 0, 1e-9, `${preset.id}: outline not closed`);
      assert.ok(p.bounds.w > 0 && p.bounds.h > 0, `${preset.id}: empty bounds`);
    }
  }
});

test('interior fold lines carry their true 3D length', () => {
  const { dev } = build({ base: { kind: 'rect', x: 1200, y: 1000, radius: 0 }, top: { kind: 'circle', d: 800 } });
  const lines = pieceInteriorLines(dev.pieces[0]);
  assert.ok(lines.length > 0);
  for (const l of lines) close(l.length, l.true3d, 1e-9, 'fold line true length');
});

test('developed pieces are oriented base-down, left to right', () => {
  for (const preset of PRESETS) {
    const dev = developModel(buildModel(presetParams(preset.id)));
    for (const p of dev.pieces) {
      const baseY = p.baseIdx.reduce((s, i) => s + p.dev[i][1], 0) / p.baseIdx.length;
      const topY = p.topIdx.reduce((s, i) => s + p.dev[i][1], 0) / p.topIdx.length;
      assert.ok(topY > baseY, `${preset.id}: top run should sit above the base run`);
    }
  }
});

test('increasing N reduces the facet shortfall', () => {
  let prev = Infinity;
  for (const N of [8, 12, 16, 20, 24]) {
    const m = buildModel({ ...defaultParams(), top: { kind: 'circle', d: 800 }, divisions: N, roundEnds: 'chord' });
    assert.ok(m.metrics.topFacetLoss < prev, `N=${N} should be closer than N-4`);
    prev = m.metrics.topFacetLoss;
  }
  assert.ok(prev < 0.35, 'N=24 within 0.35 % of the true circle');
});

test('the diagonal choice matters exactly where the quads are warped', () => {
  // Square corners into a circle give triangles, not quads: the choice is moot.
  const flat = ['forward', 'backward'].map((diagonal) => build({ top: { kind: 'circle', d: 800 }, diagonal }));
  close(flat[0].model.area, flat[1].model.area, 1e-9, 'no warped quads to choose between');

  // Offsetting alone keeps the side quads planar (the edges stay parallel);
  // rotating the outlet warps every one of them, so the split then matters.
  const over = { base: { kind: 'rect', x: 1200, y: 1000, radius: 0 }, top: { kind: 'rect', x: 500, y: 800, radius: 0 }, offsetX: 250, offsetY: -140, topRotation: 25 };
  const a = build({ ...over, diagonal: 'forward' });
  const b = build({ ...over, diagonal: 'backward' });
  const c = build({ ...over, diagonal: 'auto' });
  assert.ok(Math.abs(a.model.area - b.model.area) > 1e-6, 'warped quads differ by diagonal');
  assert.ok(c.model.area <= Math.max(a.model.area, b.model.area) + 1e-9);
  for (const x of [a, b, c]) assert.ok(developmentError(x.dev.pieces) < 1e-6);
});

test('extreme but legal geometry still develops', () => {
  const cases = [
    { base: { kind: 'rect', x: 2000, y: 300, radius: 0 }, top: { kind: 'circle', d: 250 }, height: 200 },
    { base: { kind: 'circle', d: 1200 }, top: { kind: 'rect', x: 100, y: 100, radius: 0 }, height: 1500 },
    { base: { kind: 'rect', x: 800, y: 800, radius: 400 }, top: { kind: 'rect', x: 800, y: 800, radius: 0 }, height: 400 },
    { base: { kind: 'ellipse', dx: 1400, dy: 400 }, top: { kind: 'obround', x: 600, y: 500 }, height: 700, divisions: 24 },
    { base: { kind: 'rect', x: 1000, y: 1000, radius: 0 }, top: { kind: 'circle', d: 600 }, tiltAngle: 45, height: 900 },
  ];
  for (const c of cases) {
    const { dev } = build(c);
    assert.ok(dev.ok, `failed: ${JSON.stringify(c)}`);
    assert.ok(developmentError(dev.pieces) < 1e-6);
  }
});

test('the developed base and top runs equal the chord girths', () => {
  for (const preset of PRESETS) {
    const model = buildModel({ ...presetParams(preset.id), thickness: 0 }) /* no bend deduction */;
    const dev = developModel(model);
    const run = (piece, ids) => ids.slice(1).reduce((s, id, i) => s + dist2(piece.dev[ids[i]], piece.dev[id]), 0);
    const base = dev.pieces.reduce((s, p) => s + run(p, p.baseIdx), 0);
    const top = dev.pieces.reduce((s, p) => s + run(p, p.topIdx), 0);
    close(base, model.metrics.baseGirth, 1e-6, `${preset.id}: base girth`);
    close(top, model.metrics.topGirth, 1e-6, `${preset.id}: top girth`);
  }
});

test('true lengths in the pattern match the 3D model', () => {
  const { model, dev } = build({ base: { kind: 'rect', x: 1200, y: 1000, radius: 0 }, top: { kind: 'circle', d: 800 }, pieces: 1 });
  const p = dev.pieces[0];
  for (let s = 0; s < p.baseIdx.length; s++) {
    const r = p.ringAt[s];
    const b3 = model.verts[model.weldBase[r]], t3 = model.verts[model.M + model.weldTop[r]];
    close(dist2(p.dev[p.baseIdx[s]], p.dev[p.topIdx[s]]), dist3(b3, t3), 1e-9, `ray ${s}`);
  }
});

function lineIntersect(p1, p2, p3, p4) {
  const d = (p2[0] - p1[0]) * (p4[1] - p3[1]) - (p2[1] - p1[1]) * (p4[0] - p3[0]);
  if (Math.abs(d) < 1e-12) return null;
  const t = ((p3[0] - p1[0]) * (p4[1] - p3[1]) - (p3[1] - p1[1]) * (p4[0] - p3[0])) / d;
  return [p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1])];
}
