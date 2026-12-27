import test from 'node:test';
import assert from 'node:assert/strict';

import { buildModel, defaultParams } from '../src/core/model.js';
import { developModel } from '../src/core/develop.js';
import { buildPatternSheet, buildPiece } from '../src/draw/pattern.js';
import { buildViews } from '../src/draw/views.js';
import { Drawing, LAYER_STYLE } from '../src/draw/drawing.js';
import { toDXF } from '../src/export/dxf.js';
import { renderSVG } from '../src/render/svg.js';
import { toOBJ, toSTL, toSTLAscii, surfaceTriangles } from '../src/export/mesh3d.js';
import { toCSV, fullReport, summaryCards } from '../src/core/tables.js';
import { PRESETS, presetParams } from '../src/core/presets.js';

const setup = (over = {}) => {
  const model = buildModel({ ...defaultParams(), base: { kind: 'rect', x: 1200, y: 1000, radius: 0 }, top: { kind: 'circle', d: 800 }, pieces: 2, ...over });
  return { model, dev: developModel(model) };
};

/** Minimal DXF group-code reader, so the tests read the file the way a CAD does. */
function parseDXF(text) {
  const lines = text.split(/\r\n/);
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([lines[i].trim(), lines[i + 1]]);
  const entities = [];
  let inEnt = false, cur = null;
  const header = {};
  for (let i = 0; i < pairs.length; i++) {
    const [code, val] = pairs[i];
    if (code === '0' && val === 'SECTION') inEnt = pairs[i + 1] && pairs[i + 1][1] === 'ENTITIES';
    if (code === '9') header[val] = pairs[i + 1] ? pairs[i + 1][1] : null;
    if (!inEnt) continue;
    if (code === '0') {
      if (cur) entities.push(cur);
      cur = val === 'ENDSEC' ? null : { type: val, g: {} };
      if (val === 'ENDSEC') inEnt = false;
    } else if (cur) {
      (cur.g[code] ||= []).push(val);
    }
  }
  return { header, entities, pairs };
}

test('DXF is well formed, in millimetres, and layered', () => {
  const { model, dev } = setup();
  const dxf = toDXF(buildPatternSheet(model, dev, { dimensions: 'full' }));
  assert.ok(dxf.startsWith('999'), 'starts with a comment group');
  assert.ok(dxf.endsWith('EOF'), 'ends with EOF');
  assert.equal((dxf.match(/\r\n/g) || []).length % 2, 1, 'group codes come in pairs');
  const { header, entities } = parseDXF(dxf);
  assert.equal(header.$INSUNITS, '4', 'millimetres');
  assert.equal(header.$ACADVER, 'AC1009', 'R12');
  assert.ok(entities.length > 50, `expected geometry, got ${entities.length} entities`);
  const kinds = new Set(entities.map((e) => e.type));
  for (const t of ['LINE', 'POLYLINE', 'TEXT', 'SOLID']) assert.ok(kinds.has(t), `missing ${t}`);
  const layers = new Set(entities.flatMap((e) => e.g['8'] || []));
  for (const l of ['CUT', 'BEND', 'DIM', 'TEXT', 'NOTE']) assert.ok(layers.has(l), `nothing on layer ${l}`);
  for (const name of Object.keys(LAYER_STYLE)) assert.ok(dxf.includes(`\r\n${name}\r\n`), `layer ${name} not declared`);
});

test('DXF carries no NaN and only printable ASCII', () => {
  for (const preset of PRESETS) {
    const model = buildModel(presetParams(preset.id));
    const dev = developModel(model);
    const sheet = buildPatternSheet(model, dev, { dimensions: 'full' });
    sheet.merge(buildViews(model, { side: true }), 5000, 0);
    const dxf = toDXF(sheet);
    assert.ok(!/NaN|Infinity|undefined/.test(dxf), `${preset.id}: bad number in DXF`);
    assert.ok(!/[^\x20-\x7E\r\n]/.test(dxf), `${preset.id}: non-ASCII in DXF`);
  }
});

test('DXF geometry is at true scale', () => {
  const { model, dev } = setup({ pieces: 1 });
  const piece = dev.pieces[0];
  const dxf = toDXF(buildPiece(model, piece, { dimensions: 'none', numbers: false }));
  const { entities } = parseDXF(dxf);
  const poly = entities.filter((e) => e.type === 'VERTEX');
  const xs = poly.map((v) => parseFloat(v.g['10'][0]));
  const ys = poly.map((v) => parseFloat(v.g['20'][0]));
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  assert.ok(Math.abs(w - piece.bounds.w) < 0.01, `width ${w} vs ${piece.bounds.w}`);
  assert.ok(Math.abs(h - piece.bounds.h) < 0.01, `height ${h} vs ${piece.bounds.h}`);
});

test('the pattern sheet lays pieces out without overlapping', () => {
  const { model, dev } = setup({ pieces: 4 });
  const sheet = buildPatternSheet(model, dev, {});
  assert.ok(sheet.prims.length > 100);
  const single = buildPiece(model, dev.pieces[0], {});
  assert.ok(sheet.bounds().w > single.bounds().w * 3, 'four pieces are laid side by side');
});

test('SVG renders every primitive kind and is well formed', () => {
  const dw = new Drawing('t');
  dw.line([0, 0], [10, 0]).poly([[0, 0], [10, 0], [10, 10]], 'CUT', true)
    .arc([0, 0], 5, 0, 90).circle([0, 0], 3).solid([[0, 0], [1, 0], [0, 1]])
    .text([5, 5], 'A & B <ok>', 2, { rot: 30 });
  const svg = renderSVG(dw);
  assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'));
  assert.ok(svg.includes('A &amp; B &lt;ok&gt;'), 'text is escaped');
  assert.ok(svg.includes('<circle'), 'circle primitive');
  assert.ok(svg.includes('rotate('), 'rotated text');
  assert.ok(!/NaN/.test(svg));
  assert.equal((svg.match(/</g) || []).length, (svg.match(/>/g) || []).length, 'balanced tags');
});

test('SVG export is dimensioned in real millimetres', () => {
  const { model, dev } = setup();
  const svg = renderSVG(buildPatternSheet(model, dev, {}), { responsive: false });
  const m = /width="([\d.]+)mm" height="([\d.]+)mm"/.exec(svg);
  assert.ok(m, 'physical size attributes');
  assert.ok(parseFloat(m[1]) > 500, 'roughly the size of the pattern');
});

test('OBJ contains a closed, valid triangle soup', () => {
  const { model } = setup();
  const obj = toOBJ(model);
  const vs = (obj.match(/^v /gm) || []).length;
  const fs = (obj.match(/^f /gm) || []).length;
  assert.equal(fs, model.metrics.triangleCount, 'one face per element');
  assert.ok(vs > 3 && vs <= model.verts.length, 'vertices are welded');
  for (const line of obj.split('\n')) {
    if (line.startsWith('f ')) {
      for (const idx of line.slice(2).split(' ')) {
        const i = Number(idx);
        assert.ok(Number.isInteger(i) && i >= 1 && i <= vs, `face index ${idx} out of range`);
      }
    }
  }
});

test('binary STL has the right size and triangle count', () => {
  const { model } = setup();
  const tris = surfaceTriangles(model, { caps: true }).length;
  const buf = toSTL(model);
  assert.equal(buf.byteLength, 84 + tris * 50);
  const dv = new DataView(buf);
  assert.equal(dv.getUint32(80, true), tris);
  const ascii = toSTLAscii(model);
  assert.equal((ascii.match(/facet normal/g) || []).length, tris);
  assert.ok(!/NaN/.test(ascii));
});

test('CSV report holds the summary and every table', () => {
  const { model, dev } = setup();
  const csv = toCSV(model, dev);
  for (const h of ['Summary', 'True lengths', 'Base girth', 'Top girth', 'Elements', 'Pattern coordinates']) {
    assert.ok(csv.includes(h), `missing ${h}`);
  }
  assert.ok(!/NaN/.test(csv));
  const report = fullReport(model, dev);
  assert.ok(report.trueLengths.length > 0 && report.elements.length > 0 && report.pattern.length === 2);
  assert.equal(summaryCards(model, dev).length, 10);
});

test('report summary reports zero development error', () => {
  const { model, dev } = setup();
  const acc = summaryCards(model, dev).find((c) => c.k === 'Pattern accuracy');
  assert.equal(acc.v, '±0.000');
});

test('plan and elevation views are produced for every catalogue entry', () => {
  for (const preset of PRESETS) {
    const model = buildModel(presetParams(preset.id));
    const dw = buildViews(model, { plan: true, elevation: true, side: true });
    const b = dw.bounds();
    assert.ok(b.w > 0 && b.h > 0, `${preset.id}: empty views`);
    assert.ok(dw.prims.some((p) => p.layer === 'DIM'), `${preset.id}: views are not dimensioned`);
    assert.ok(dw.prims.some((p) => p.layer === 'CENTER'), `${preset.id}: no centre lines`);
  }
});
