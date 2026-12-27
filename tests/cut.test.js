import test from 'node:test';
import assert from 'node:assert/strict';

import { buildModel, defaultParams } from '../src/core/model.js';
import { developModel } from '../src/core/develop.js';
import { buildMiter, developMiter } from '../src/core/miter.js';
import { PRESETS, presetParams } from '../src/core/presets.js';
import {
  flatParts, ringArea, signedArea, ringBounds, windRing, cleanRing, offsetRing, flattenRing, mirrorRing,
} from '../src/output/flat.js';
import { cutFiles, cutLayout, cutPart, gapFor, roomiest } from '../src/output/cut.js';
import { toZip, crc32 } from '../src/export/zip.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b}`);
const make = (p) => {
  const miter = p.mode === 'miter';
  const model = miter ? buildMiter(p) : buildModel(p);
  return { model, flats: flatParts(model, miter ? developMiter(model) : developModel(model)) };
};
const plate = (outline, over = {}) => ({
  tag: 'P1', name: 'Plate', qty: 1, hand: 'any', material: '', thickness: 3, density: 7850, face: 'outside',
  outline, holes: [], folds: [], marks: [], points: [], area: ringArea(outline), extra: 0, problem: '', ...over,
});
const square = [[0, 0], [100, 0], [100, 100], [0, 100]];
/** Reads POLYLINEs back the way a CAM program does. */
function read(dxf) {
  const L = dxf.split('\r\n');
  const polys = [], types = [], layers = new Set();
  let cur = null, v = null, ent = false;
  for (let i = 0; i + 1 < L.length; i += 2) {
    const c = L[i].trim(), x = L[i + 1];
    if (c === '2' && x === 'ENTITIES') ent = true;
    if (!ent) continue;
    if (c === '0') { if (x !== 'VERTEX') types.push(x); if (x === 'POLYLINE') { cur = { pts: [], closed: false }; polys.push(cur); v = null; } else if (x === 'VERTEX') { v = []; cur.pts.push(v); } else v = null; }
    if (c === '8') layers.add(x);
    if (c === '70' && cur && !v) cur.closed = x.trim() === '1';
    if (v && c === '10') v[0] = +x;
    if (v && c === '20') v[1] = +x;
    if (v && c === '42') v[2] = +x;
  }
  return { polys, types: new Set(types), layers };
}

test('every catalogue shape gives flat parts whose area and weight match the report', () => {
  for (const pr of PRESETS) {
    const { model, flats } = make(presetParams(pr.id));
    assert.ok(flats.length, pr.id);
    const area = flats.reduce((s, f) => s + f.area * f.qty, 0) / 1e6;
    near(area / model.metrics.areaM2, 1, 2e-3, `${pr.id} area`);
    const kg = flats.reduce((s, f) => s + (f.area * f.qty * f.thickness * f.density) / 1e9 * (1 + f.extra / 100), 0);
    near(kg / model.metrics.weight, 1, 2e-3, `${pr.id} weight`);
    assert.equal(new Set(flats.map((f) => f.tag)).size, flats.length);
    for (const f of flats) assert.equal(new Set(f.points.map((q) => q.label)).size, f.points.length, `${pr.id}: point names repeat`);
  }
});

test('a cut file holds closed outlines on one layer and nothing else', () => {
  for (const pr of PRESETS) {
    const { flats } = make(presetParams(pr.id));
    if (flats.some((f) => f.problem)) { assert.throws(() => cutFiles(flats, {}, { format: 'dxf', stem: 'x' })); continue; }
    const [file] = cutFiles(flats, {}, { format: 'dxf', stem: 'x' });
    const { polys, types, layers } = read(file.text);
    assert.deepEqual([...types].sort(), ['ENDSEC', 'EOF', 'POLYLINE', 'SEQEND'], pr.id);
    assert.deepEqual([...layers], ['CUT']);
    assert.equal(polys.length, flats.length);
    polys.forEach((p, i) => {
      assert.ok(p.closed);
      assert.ok(signedArea(p.pts) > 0, 'outlines run anticlockwise');
      near(ringArea(p.pts), ringArea(flats[i].outline), ringArea(flats[i].outline) * 1e-5 + 0.5, `${pr.id} area in file`);
      near(ringBounds(p.pts).w, ringBounds(flats[i].outline).w, 0.001);
    });
  }
});

test('inch files are the same size in inches, and say so', () => {
  const { flats } = make(presetParams(PRESETS[0].id));
  const mm = cutFiles(flats, { unit: 'mm' }, { format: 'dxf', stem: 'a' })[0];
  const inch = cutFiles(flats, { unit: 'in' }, { format: 'dxf', stem: 'a' })[0];
  assert.match(mm.name, /-mm\.dxf$/); assert.match(inch.name, /-in\.dxf$/);
  assert.match(inch.text, /\$INSUNITS\r\n70\r\n1\r\n/); assert.match(mm.text, /\$INSUNITS\r\n70\r\n4\r\n/);
  near(ringBounds(read(inch.text).polys[0].pts).w * 25.4, ringBounds(read(mm.text).polys[0].pts).w, 1e-3);
});

test('fold marks, layout lines and tags come only when asked, on their own layers', () => {
  const { flats } = make({ ...defaultParams() });
  const all = read(cutFiles(flats, { folds: 'lines', marks: true, tags: true }, { format: 'dxf', stem: 'a' })[0].text);
  assert.ok(all.layers.has('BEND') && all.layers.has('TEXT') && all.layers.has('CUT'));
  const ticks = cutPart(flats[0], { folds: 'ticks' }).prims.filter((p) => p.layer === 'BEND');
  assert.ok(ticks.length >= flats[0].folds.length * 2);
  for (const t of ticks) near(Math.hypot(t.b[0] - t.a[0], t.b[1] - t.a[1]), 12, 1e-9);
});

test('parts sit apart by the gap, and copies follow the quantity', () => {
  const a = plate(square, { qty: 3 }), b = plate([[0, 0], [250, 0], [250, 40], [0, 40]], { tag: 'P2' });
  const dw = cutLayout([a, b], { gap: 7, copies: true });
  const boxes = dw.prims.map((p) => ringBounds(p.pts));
  assert.equal(boxes.length, 4);
  for (let i = 0; i < boxes.length; i++) for (let j = 0; j < i; j++) {
    const p = boxes[i], q = boxes[j];
    const clear = Math.max(p.minx - q.maxx, q.minx - p.maxx, p.miny - q.maxy, q.miny - p.maxy);
    assert.ok(clear >= 7 - 1e-9, `gap ${clear}`);
  }
  assert.equal(gapFor({ method: 'laser', gap: null }, [plate(square, { thickness: 12 })]), 12, 'never closer than the plate is thick');
  assert.equal(gapFor({ method: 'plasma', gap: 0 }, [a]), 0, 'zero is a valid choice');
});

test('half of a pair is cut to the other hand', () => {
  const tri = plate([[0, 0], [100, 0], [0, 50]], { qty: 2, hand: 'pair' });
  const [p, q] = cutLayout([tri], { copies: true }).prims.map((x) => x.pts);
  const right = (r) => r.reduce((s, v) => s + v[0], 0) / 3 - ringBounds(r).minx;
  near(right(p) + right(q), 100, 1e-9);
  assert.ok(Math.abs(right(p) - right(q)) > 30);
});

test('hand torch kerf moves the cut line out by half, holes in, and is marked', () => {
  const part = plate(square, { holes: [[[40, 40], [60, 40], [60, 60], [40, 60]]] });
  const dw = cutPart(part, { method: 'hand', kerf: 3 });
  near(ringArea(dw.prims[0].pts), 17 * 17, 1e-6);
  near(ringArea(dw.prims[1].pts), 103 * 103, 1e-6);
  const [f] = cutFiles([part], { method: 'hand', kerf: 3 }, { format: 'dxf', stem: 'a' });
  assert.match(f.name, /kerf3mm-added/);
  assert.match(f.text, /DO NOT CORRECT FOR KERF AGAIN/);
  assert.ok(read(f.text).layers.has('CUT_KERF_ADDED'));
  near(ringArea(cutPart(part, { method: 'laser', kerf: 3 }).prims[1].pts), 1e4, 1e-6, 'machine files stay true size');
  assert.throws(() => cutPart(plate([[0, 0], [100, 0], [100, 100], [52, 100], [52, 50], [50, 50], [50, 100], [0, 100]]), { method: 'hand', kerf: 6 }), /too tight/);
});

test('offsetting a real curved pattern keeps an even distance', () => {
  const { flats } = make({ ...defaultParams(), mode: 'miter' });
  const r = windRing(flats[0].outline);
  const g = offsetRing(r, 1);
  let per = 0; const c = cleanRing(r);
  c.forEach((p, i) => { const q = c[(i + 1) % c.length]; per += Math.hypot(p[0] - q[0], p[1] - q[1]); });
  near(ringArea(g) - ringArea(r), per, per * 0.01);
});

test('true arcs survive to the file, and turn with their ring', () => {
  const disc = [[-50, 0, 1], [50, 0, 1]];
  near(ringArea(disc), Math.PI * 2500, 6);
  near(ringBounds(disc).h, 100, 0.05);
  assert.ok(signedArea(disc) > 0);
  const cw = windRing(disc, false);
  near(signedArea(cw), -signedArea(disc), 1e-6);
  const d = [[0, 0], [100, 0, 0.5], [100, 60], [0, 60]];
  near(signedArea(windRing(d, false)), -signedArea(d), 1e-6);
  near(ringArea(mirrorRing(d)), ringArea(d), 1e-6);
  near(flattenRing(d).reduce((m, p) => Math.max(m, p[0]), 0), 100 + 30 * 0.5, 0.05);
  const part = plate(square, { holes: [[[60, 50, 1], [40, 50, 1]]] });
  const { polys } = read(cutFiles([part], {}, { format: 'dxf', stem: 'a' })[0].text);
  assert.ok(signedArea(polys[0].pts) < 0, 'holes run clockwise and come first');
  near(ringArea(polys[0].pts), Math.PI * 100, 1);
  assert.match(cutFiles([part], {}, { format: 'svg', stem: 'a' })[0].text, /A10 10 0 /);
});

test('SVG cut files are true size with no fill, background or theme colours', () => {
  const [f] = cutFiles([plate(square)], { unit: 'in' }, { format: 'svg', stem: 'a' });
  assert.match(f.text, /width="3\.93701in" height="3\.93701in" viewBox="0 0 3\.93701 3\.93701"/);
  assert.ok(!/<rect|<text/.test(f.text));
  assert.match(f.text, /fill="none"/);
});

test('straight edges are one move and nothing shifts', () => {
  const ring = [[0, 0], [30, 0], [70, 0], [100, 0], [100, 100], [50, 100], [0, 100], [0, 40]];
  assert.equal(cleanRing(ring).length, 4);
  near(ringArea(cleanRing(ring)), 1e4, 1e-9);
});

test('the tag sits on metal, not in a hole', () => {
  const part = plate([[0, 0], [300, 0], [300, 100], [0, 100]], { holes: [[[100, 10], [200, 10], [200, 90], [100, 90]]] });
  const { p } = roomiest(part);
  assert.ok(p[0] < 100 || p[0] > 200 || p[1] < 10 || p[1] > 90);
});

test('a pattern that overlaps itself is refused with a reason', () => {
  const bad = plate([[0, 0], [100, 100], [100, 0], [0, 100]], { problem: 'The pattern overlaps itself.' });
  assert.throws(() => cutFiles([bad], {}, { format: 'dxf', stem: 'a' }), /P1: The pattern overlaps/);
  assert.throws(() => cutFiles([], {}, { format: 'dxf', stem: 'a' }), /no pattern/);
});

test('separate files get their own names and pack into a valid ZIP', () => {
  const files = cutFiles([plate(square, { tag: 'A/1' }), plate(square, { tag: 'A 1', qty: 4 })], {}, { format: 'dxf', separate: true, stem: 'x' });
  assert.equal(new Set(files.map((f) => f.name)).size, 2);
  assert.match(files[1].name, /t3mm-qty4-mm\.dxf$/);
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const z = toZip(files), dv = new DataView(z.buffer);
  assert.equal(dv.getUint32(0, true), 0x04034b50);
  const end = z.length - 22;
  assert.equal(dv.getUint32(end, true), 0x06054b50);
  assert.equal(dv.getUint16(end + 10, true), 2);
  assert.equal(dv.getUint32(dv.getUint32(end + 16, true), true), 0x02014b50);
});
