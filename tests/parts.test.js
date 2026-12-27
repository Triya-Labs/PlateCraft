import test from 'node:test';
import assert from 'node:assert/strict';

import { defaultParams } from '../src/core/model.js';
import { ALL_PRESETS, presetParams } from '../src/core/presets.js';
import { cleanParams } from '../src/core/params.js';
import {
  makeFlat, bulgeArc, ringArea, ringLength, runBounds, ringToPoints, edgePoints, flatWeight, mergeSame,
} from '../src/core/flat.js';
import { PARTS } from '../src/parts/index.js';
import { evaluatePart, patternSheet } from '../src/parts/evaluate.js';
import { Drawing } from '../src/draw/drawing.js';
import { toDXF } from '../src/export/dxf.js';
import { renderSVG } from '../src/render/svg.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`);
const CIRCLE = [[50, 0, 1], [-50, 0, 1]];
const kinds = (model) => new Set(model.warnings.map((w) => w.level));

/* ---------------------------------------------------------------- flat parts */

test('a full circle keeps its true area, length and extents', () => {
  close(ringArea(CIRCLE), Math.PI * 2500, 1e-9);
  close(ringLength(CIRCLE), Math.PI * 100, 1e-9);
  const b = runBounds(CIRCLE);
  for (const [k, v] of [['minx', -50], ['maxx', 50], ['miny', -50], ['maxy', 50]]) close(b[k], v, 1e-9, k);
});

test('a bulge runs anticlockwise when positive, clockwise when negative', () => {
  const quarter = Math.tan(Math.PI / 8);
  const ccw = bulgeArc([10, 0], [0, 10], quarter);
  close(ccw.r, 10, 1e-9); close(ccw.centre[0], 0, 1e-9); close(ccw.centre[1], 0, 1e-9); close(ccw.sweep, Math.PI / 2, 1e-9);
  const cw = bulgeArc([10, 0], [0, 10], -quarter);
  close(cw.centre[0], 10, 1e-9); close(cw.centre[1], 10, 1e-9); close(cw.sweep, -Math.PI / 2, 1e-9);
  assert.equal(bulgeArc([0, 0], [1, 0], 0), null);
});

test('an arc turned into points stays within the tolerance asked for', () => {
  const pts = ringToPoints(CIRCLE, 0.1);
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length];
    close(Math.hypot(...p), 50, 1e-9);
    assert.ok(50 - Math.hypot((p[0] + q[0]) / 2, (p[1] + q[1]) / 2) <= 0.1 + 1e-9);
  });
});

test('a clockwise outline is turned round, with its arcs, holes and edges', () => {
  // 100 × 60 plate drawn clockwise with one rounded end, and a hole.
  const flat = makeFlat({
    outline: [[0, 0], [0, 60], [100, 60, -1], [100, 0], [0, 0]],
    edges: [{ id: 'left', name: 'Left', from: 0, to: 1 }, { id: 'round', name: 'Round', from: 2, to: 3 }],
    holes: [[[60, 30, 1], [40, 30, 1]]],
    thickness: 2, density: 7850,
  });
  assert.equal(flat.problem, '');
  assert.ok(ringArea(flat.outline) > 0);
  close(flat.area, 6000 + (Math.PI * 900) / 2 - Math.PI * 100, 1e-9);
  close(flat.bounds.w, 130, 1e-9);
  const at = (id) => edgePoints(flat, flat.edges.find((e) => e.id === id)).map((p) => p.slice(0, 2));
  assert.deepEqual(at('left'), [[0, 60], [0, 0]]);
  assert.deepEqual(at('round'), [[100, 0], [100, 60]]);
  close(flatWeight(flat), flat.area * 2 * 7850e-9, 1e-12);
});

test('named runs join into one outline, and a gap between them is refused', () => {
  const runs = [
    { id: 'a', pts: [[0, 0], [10, 0], [20, 0]] }, { id: 'b', pts: [[20, 0], [20, 5]] },
    { id: 'c', pts: [[20, 5], [0, 5]] }, { id: 'd', pts: [[0, 5], [0, 0]] },
  ];
  const flat = makeFlat({ runs });
  assert.ok(flat.ok);
  assert.equal(flat.outline.length, 5);
  assert.deepEqual(edgePoints(flat, flat.edges[0]), [[0, 0], [10, 0], [20, 0]]);
  assert.deepEqual(edgePoints(flat, flat.edges[3]), [[0, 5], [0, 0]]);
  const open = makeFlat({ runs: [...runs.slice(0, 3), { id: 'd', pts: [[0, 6], [0, 0]] }] });
  assert.ok(!open.ok && /does not close/.test(open.problem));
});

test('an edge can be the whole outline', () => {
  const disc = makeFlat({ runs: [{ id: 'rim', pts: [...CIRCLE, CIRCLE[0]] }] });
  assert.ok(disc.ok, disc.problem);
  assert.equal(edgePoints(disc, disc.edges[0]).length, 3);
});

test('patterns that must not be cut say why', () => {
  assert.match(makeFlat({ outline: [[0, 0], [10, 10], [10, 0], [0, 30]] }).problem, /overlaps itself/);
  assert.match(makeFlat({ outline: [[0, 0], [NaN, 0], [5, 5]] }).problem, /could not be developed/);
  assert.match(makeFlat({ outline: [] }).problem, /no area/);
  const plate = [[0, 0], [100, 0], [100, 100], [0, 100]];
  assert.match(makeFlat({ outline: plate, holes: [[[110, 50, 1], [90, 50, 1]]] }).problem, /breaks through/);
});

/* --------------------------------------------------------------- definitions */

test('every definition has what the app needs, under a unique id', () => {
  assert.equal(new Set(PARTS.map((d) => d.id)).size, PARTS.length);
  for (const d of PARTS) {
    for (const k of ['id', 'title', 'tabs']) assert.ok(d[k], `${d.id} has no ${k}`);
    for (const k of ['name', 'fields', 'dims', 'build', 'develop']) assert.equal(typeof d[k], 'function', `${d.id}.${k}`);
  }
});

test('every preset evaluates to flat parts that match its development', () => {
  for (const { id } of ALL_PRESETS) {
    const r = evaluatePart(presetParams(id));
    assert.ok(!kinds(r.model).has('error'), id);
    assert.equal(r.flats.length, r.dev.pieces.length, id);
    r.flats.forEach((f) => {
      const piece = r.dev.pieces[f.piece];
      assert.equal(f.qty, piece.qty ?? 1, `${id} quantity`);
      close(f.area, piece.area, 1e-3 * piece.area, `${id} area`);
      close(f.bounds.w, piece.bounds.w, 1e-6, `${id} width`);
      close(f.bounds.h, piece.bounds.h, 1e-6, `${id} height`);
      assert.ok(ringArea(f.outline) > 0, `${id} runs anticlockwise`);
      assert.ok(f.points.length > 2 && f.thickness > 0 && f.density > 0, id);
      // Named edges go once round the outline, each starting where the last ended.
      f.edges.forEach((e, k) => assert.equal(e.to, f.edges[(k + 1) % f.edges.length].from, `${id} edges`));
      const names = new Set(r.def.edges(r.params).map((e) => e.id));
      assert.ok(f.edges.every((e) => names.has(e.id) || names.has(e.id.replace(/\d$/, ''))), `${id} edge ids are declared`);
      if (piece.selfOverlap !== undefined) assert.equal(f.ok, !piece.selfOverlap, `${id} overlap`);
    });
  }
});

test('flat parts carry the quantity, hand and folds of the job', () => {
  const panels = evaluatePart(presetParams('miter-rect-panels')).flats;
  assert.ok(panels.filter((f) => /cheek/.test(f.name)).every((f) => f.hand === 'pair' && f.qty % 2 === 0));
  assert.equal(new Set(panels.map((f) => f.tag)).size, panels.length);
  const wrap = evaluatePart(presetParams('miter-rect-90-5')).flats[0];
  assert.ok(wrap.folds.length === 3 && wrap.folds.every((f) => f.angle === 90 && f.dir === 'down'));
  const box = evaluatePart(presetParams('rr-straight')).flats[0];
  assert.equal(box.face, 'inside');
  assert.ok(box.folds.length >= 4);
});

test('an input error gives no flat parts and does not throw', () => {
  const r = evaluatePart({ ...defaultParams(), height: 0 });
  assert.equal(r.ok, false);
  assert.deepEqual(r.flats, []);
  assert.ok(r.issues.some((w) => w.level === 'error' && /Height/.test(w.text)));
  for (const junk of [null, [], 'x', 7, { mode: 'nothing' }]) {
    const j = evaluatePart(junk);
    assert.ok(!j.ok && j.issues[0].level === 'error' && !j.flats.length);
  }
});

test('totals come from the blanks and agree with the closed-form weight', () => {
  for (const id of ['rr-offset', 'miter-90-5', 'miter-rect-panels', 'miter-wrap-template']) {
    const r = evaluatePart({ ...presetParams(id), allowance: 5 });
    close(r.totals.weight, r.model.metrics.weight, 1e-3 * r.model.metrics.weight, id);
  }
  assert.equal(evaluatePart(presetParams('miter-90-5')).totals.pieces, 5);
});

test('end pieces stay apart when their joints make them different', () => {
  const r = evaluatePart(presetParams('miter-90-5'));
  const net = r.def.flats(r.model, r.dev);
  assert.deepEqual(net.map((f) => [f.tag, f.name, f.qty]), [['A', 'End piece, inlet', 1], ['B', 'Middle piece', 3], ['C', 'End piece, outlet', 1]]);
  assert.deepEqual(net.map((f) => f.edges.map((e) => e.id)), [
    ['end1', 'seam2', 'joint2', 'seam1'], ['joint1', 'seam2', 'joint2', 'seam1'], ['end2', 'seam2', 'joint1', 'seam1'],
  ]);
  assert.deepEqual(r.flats.map((f) => [f.tag, f.name, f.qty]), [['A', 'End piece', 2], ['B', 'Middle piece', 3]]);
  const longer = makeFlat({ ...net[2], outline: net[2].outline.map(([x, y]) => [x, y === net[2].bounds.miny ? y - 25 : y]) });
  assert.equal(mergeSame([net[0], net[1], longer]).length, 3);
});

/* --------------------------------------------------------------------- sheet */

test('one sheet drawing serves every shape', () => {
  for (const { id } of ALL_PRESETS) {
    const r = evaluatePart(presetParams(id));
    const dw = patternSheet(r, { dimensions: 'full' });
    const cuts = dw.prims.filter((p) => p.layer === 'CUT');
    assert.equal(cuts.length, r.flats.length, `${id}: one cut line per piece`);
    cuts.forEach((c, i) => close(Math.abs(ringArea(c.pts)), r.flats[i].area, 1e-3 * r.flats[i].area, id));
    const dxf = toDXF(dw);
    assert.ok(!/NaN|Infinity|undefined/.test(dxf) && !/[^\x20-\x7E\r\n]/.test(dxf), id);
    const bends = dw.prims.filter((p) => p.t === 'line' && p.layer === 'BEND').length;
    assert.equal(bends, r.flats.reduce((s, f) => s + f.folds.length, 0), `${id}: folds only on BEND`);
  }
});

test('true arcs reach the drawing, the SVG and the DXF', () => {
  const dw = new Drawing('disc');
  dw.merge(new Drawing('d').poly(CIRCLE, 'CUT', true), 200, 100);
  close(dw.bounds().maxx, 250, 1e-9);
  close(dw.bounds().miny, 50, 1e-9);
  assert.equal((renderSVG(dw).match(/A50\.000 50\.000 0 0 0/g) || []).length, 2);
  assert.equal((toDXF(dw).match(/\r\n42\r\n1\.0{8}/g) || []).length, 2);
});

/* -------------------------------------------------------------- saved params */

test('a saved part of every shape opens unchanged', () => {
  for (const { id } of ALL_PRESETS) {
    const p = { mode: 'transition', ...presetParams(id) };
    assert.deepEqual(cleanParams(JSON.parse(JSON.stringify(p))), cleanParams(p), id);
    assert.deepEqual(evaluatePart(cleanParams(p)).model.metrics, evaluatePart(p).model.metrics, id);
  }
  const p = cleanParams(defaultParams());
  assert.deepEqual(cleanParams(p), p);
});

test('a missing or unreadable size refuses the part instead of guessing', () => {
  const damage = [
    (p) => { delete p.height; }, (p) => { p.height = null; }, (p) => { p.height = '12,5'; }, (p) => { p.height = '6oo'; },
    (p) => { delete p.base.x; }, (p) => { p.top = {}; }, (p) => { delete p.thickness; }, (p) => { p.top.kind = 'star'; },
  ];
  for (const f of damage) {
    const p = defaultParams();
    f(p);
    assert.throws(() => cleanParams(p), /cannot be opened/, String(f));
  }
  const m = { ...defaultParams(), mode: 'miter' };
  delete m.miter.d;
  assert.throws(() => cleanParams(m), /cannot be opened/);
  assert.throws(() => cleanParams({ mode: 'later-shape' }), /newer version/);
  assert.throws(() => cleanParams([]), /not a saved part/);
});

test('settings added since a part was saved take their defaults, and unknown ones are dropped', () => {
  const p = defaultParams();
  for (const k of ['sizeRef', 'roundEnds', 'mode', 'miter']) delete p[k];
  p.extra = '<img src=x>';
  p.diagonal = 'sideways';
  const c = cleanParams(p);
  assert.equal(c.mode, 'transition');
  assert.equal(c.sizeRef, 'mean');
  assert.equal(c.diagonal, 'auto');
  assert.ok(!('extra' in c));
});

test('joint and bend settings survive, without anything unexpected in them', () => {
  const p = {
    ...defaultParams(), faceUp: 'outside', bend: { radius: 3, k: 0.44 },
    joints: JSON.parse('{"seam1":{"type":"lap","size":25,"note":"a b"},"__proto__":{"size":1}}'),
  };
  assert.throws(() => cleanParams(p), /joints/);
  delete p.joints.seam1.note;
  const c = cleanParams(p);
  assert.deepEqual(c.joints, { seam1: { type: 'lap', size: 25 } });
  assert.deepEqual(c.bend, { radius: 3, k: 0.44 });
  assert.equal(c.faceUp, 'outside');
});
