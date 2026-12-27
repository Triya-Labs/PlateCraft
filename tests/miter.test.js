import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildMiter, developMiter, miterDevError, pieceSchedule, ordinateTable, jointTable,
  miterCSV, miterFullReport, defaultMiterParams,
} from '../src/core/miter.js';
import { MITER_PRESETS, presetParams } from '../src/core/presets.js';
import { defaultParams } from '../src/core/model.js';
import { buildMiterSheet, buildMiterViews } from '../src/draw/miter.js';
import { toDXF } from '../src/export/dxf.js';
import { toOBJ, toSTL } from '../src/export/mesh3d.js';
import { renderSVG } from '../src/render/svg.js';
import { dist3 } from '../src/core/vec.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a} (tol ${tol})`);
const rad = (d) => (d * Math.PI) / 180;
const build = (miter, extra = {}) => {
  const model = buildMiter({ ...defaultParams(), thickness: 0, ...extra, mode: 'miter', miter: { ...defaultMiterParams(), ...miter } });
  return { model, dev: developMiter(model) };
};

test('cut angle is θ/(2(n−1)) for every piece count', () => {
  for (const n of [2, 3, 4, 5, 6, 7, 8]) {
    for (const angle of [30, 45, 60, 90, 120]) {
      const { model } = build({ pieces: n, angle });
      close(model.metrics.alphaDeg, angle / (2 * (n - 1)), 1e-12, `n=${n} θ=${angle}`);
      assert.equal(model.layout.length, n);
    }
  }
});

test('heel, throat and centreline lengths match the shop formulas', () => {
  const R = 915, d = 610, a = d / 2, Lt = 50;
  for (const n of [3, 4, 5, 6]) {
    const { model } = build({ d, sizeRef: 'mean', radius: R, angle: 90, pieces: n, tangent: Lt });
    const ta = Math.tan(rad(90 / (2 * (n - 1))));
    const rows = pieceSchedule(model);
    for (const r of rows) {
      if (r.type === 'Middle') {
        close(r.heel, 2 * (R + a) * ta, 1e-9, 'middle heel');
        close(r.throat, 2 * (R - a) * ta, 1e-9, 'middle throat');
        close(r.centre, 2 * R * ta, 1e-9, 'middle centreline');
      } else {
        close(r.heel, (R + a) * ta + Lt, 1e-9, 'end heel');
        close(r.throat, (R - a) * ta + Lt, 1e-9, 'end throat');
      }
    }
    assert.equal(rows.filter((r) => r.type === 'Middle').length, n - 2);
  }
});

test('the outlet lands where a smooth bend of radius R would put it', () => {
  for (const angle of [30, 45, 90, 135]) {
    const R = 1200, Lt = 75;
    const { model } = build({ radius: R, angle, pieces: 5, tangent: Lt });
    const th = rad(angle);
    const c = (ring) => ring.reduce((s, p) => s.map((v, i) => v + p[i] / ring.length), [0, 0, 0]);
    const out = c(model.top), inl = c(model.base);
    const want = [R * Math.sin(th) + Lt * Math.cos(th), 0, R - R * Math.cos(th) + Lt * Math.sin(th)];
    for (let i = 0; i < 3; i++) close(out[i], want[i], 1e-6, `outlet ${angle}°`);
    close(inl[0], -Lt, 1e-6); close(inl[2], 0, 1e-6);
    close(model.metrics.centreToFace, R * Math.tan(th / 2) + Lt, 1e-9);
  }
});

test('neighbouring pieces meet on exactly the same joint curve', () => {
  for (const miter of [{ section: 'circle' }, { section: 'rect', w: 800, h: 500 }, { section: 'rect', w: 900, h: 450, r: 100 }]) {
    for (const n of [2, 4, 6]) {
      const { model } = build({ ...miter, pieces: n, angle: 75 });
      const nr = model.path.pts.length - 1;
      for (let k = 0; k < n - 1; k++) {
        const a = model.layout[k], b = model.layout[k + 1];
        let worst = 0;
        for (let i = 0; i < nr; i++) worst = Math.max(worst, dist3(model.verts[a.hi0 + i], model.verts[b.lo0 + i]));
        assert.ok(worst < 1e-8, `${JSON.stringify(miter)} n=${n} joint ${k + 1} gap ${worst}`);
      }
    }
  }
});

test('developed girth is the true perimeter on the chosen surface', () => {
  const t = 10;
  close(build({ d: 610, sizeRef: 'od' }, { thickness: t }).model.metrics.girth, Math.PI * 600, 1e-9, 'OD → neutral');
  close(build({ d: 590, sizeRef: 'id' }, { thickness: t }).model.metrics.girth, Math.PI * 600, 1e-9, 'ID → neutral');
  close(build({ d: 610, sizeRef: 'od', surface: 'outside' }, { thickness: t }).model.metrics.girth, Math.PI * 610, 1e-9, 'wrap template on OD');
  close(build({ section: 'rect', w: 800, h: 500, sizeRef: 'mean' }).model.metrics.girth, 2 * 1300, 1e-9, 'sharp rectangle');
  const r = 100;
  close(build({ section: 'rect', w: 900, h: 450, r, sizeRef: 'mean' }).model.metrics.girth, 2 * 1350 - (8 - 2 * Math.PI) * r, 1e-9, 'radiused rectangle');
});

test('surface area equals girth × centreline length, and the patterns tile it', () => {
  for (const miter of [{}, { section: 'rect', w: 800, h: 500 }, { section: 'rect', rectSplit: 'panels', w: 1000, h: 600, pieces: 4 }, { pieces: 3, tangent: 120 }]) {
    const { model, dev } = build(miter);
    const mt = model.metrics;
    close(mt.areaM2, (mt.girth * mt.centreTotal) / 1e6, 1e-12);
    const tiled = dev.pieces.reduce((s, p) => s + p.area * p.qty, 0) / 1e6;
    close(tiled, mt.areaM2, 1e-9, `${JSON.stringify(miter)} patterns × qty`);
    // The faceted 3D mesh agrees closely (exactly, for flat-sided ducts)
    close(mt.meshAreaM2, mt.areaM2, miter.section === 'rect' ? 1e-9 : mt.areaM2 * 2e-4);
  }
});

test('round ordinates follow 2(R + r·cos φ)·tan α and the pattern is exact', () => {
  const R = 1371, d = 914, a = d / 2;
  const { model, dev } = build({ d, sizeRef: 'mean', radius: R, angle: 90, pieces: 4, divisions: 24, seam: 'heel' });
  const ta = Math.tan(rad(15));
  const rows = ordinateTable(model);
  assert.equal(rows.length, 25);
  rows.forEach((r, j) => {
    const phi = (2 * Math.PI * j) / 24;
    close(r.middle, 2 * (R + a * Math.cos(phi)) * ta, 1e-6, `line ${j + 1}`);
    close(r.s, a * phi, 1e-6, 'girth position is arc length');
  });
  const mid = dev.pieces.find((p) => p.type === 'middle');
  assert.equal(mid.marks.length, 25);
  close(mid.bounds.w, Math.PI * d, 1e-6, 'pattern width = girth');
  close(mid.bounds.h, 2 * (R + a) * ta, 1e-6, 'pattern height = heel length');
  assert.ok(miterDevError(dev) < 1e-9);
});

test('weld length per joint is the ellipse the cut makes', () => {
  const a = 300;
  const { model } = build({ d: 2 * a, sizeRef: 'mean', radius: 900, pieces: 4, divisions: 48 });
  const b = a / Math.cos(model.alpha);
  const h = ((b - a) ** 2) / ((a + b) ** 2);
  const ellipse = Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
  close(model.metrics.jointWeld, ellipse, ellipse * 1e-4);
});

test('identical pieces share one pattern; quantities add up to n', () => {
  for (const n of [2, 3, 5, 8]) {
    const { dev } = build({ pieces: n });
    assert.equal(dev.pieces.length, n > 2 ? 2 : 1);
    assert.equal(dev.pieces.reduce((s, p) => s + p.qty, 0), n);
  }
  const { dev } = build({ section: 'rect', rectSplit: 'panels', pieces: 5 });
  const names = dev.pieces.map((p) => `${p.type}:${p.panel}:${p.qty}`).sort();
  assert.deepEqual(names, ['end:cheek:4', 'end:heel:2', 'end:throat:2', 'middle:cheek:6', 'middle:heel:3', 'middle:throat:3'].sort());
  // A middle cheek is a symmetric trapezoid: parallel sides are the heel and throat lengths.
  const cheek = dev.pieces.find((p) => p.type === 'middle' && p.panel === 'cheek');
  const ends = cheek.marks.map((m) => m.hi - m.lo);
  const { model } = build({ section: 'rect', rectSplit: 'panels', pieces: 5 });
  const mid = model.metrics.midPiece;
  close(Math.max(...ends), mid.heel, 1e-9); close(Math.min(...ends), mid.throat, 1e-9);
});

test('impossible and doubtful inputs are reported', () => {
  assert.ok(build({ d: 1000, radius: 400 }).model.warnings.some((w) => w.level === 'error'), 'R inside the pipe');
  assert.equal(build({ d: 1000, radius: 400 }).dev.pieces.length, 0);
  assert.ok(build({ pieces: 2 }).model.warnings.some((w) => /22\.5/.test(w.text)), 'steep single miter');
  assert.ok(!build({ pieces: 5 }, { thickness: 6 }).model.warnings.some((w) => w.level !== 'info'), 'the default is clean');
});

test('every miter preset builds, develops exactly and draws', () => {
  for (const preset of MITER_PRESETS) {
    const params = presetParams(preset.id);
    assert.equal(params.mode, 'miter', preset.id);
    const model = buildMiter(params);
    const dev = developMiter(model);
    assert.ok(dev.ok && dev.pieces.length, `${preset.id} did not develop`);
    assert.ok(miterDevError(dev) < 1e-9, `${preset.id} accuracy`);
    assert.ok(!model.warnings.some((w) => w.level === 'error'), `${preset.id} has errors`);
    const sheet = buildMiterSheet(model, dev);
    const views = buildMiterViews(model);
    for (const dw of [sheet, views]) {
      const b = dw.bounds();
      assert.ok([b.minx, b.miny, b.maxx, b.maxy].every(Number.isFinite), `${preset.id} bounds`);
    }
    assert.ok(views.prims.some((p) => p.layer === 'DIM') && views.prims.some((p) => p.layer === 'CENTER'));
    assert.ok(jointTable(model).length === model.m.pieces - 1);
  }
});

test('miter exports: DXF, SVG, OBJ, STL, CSV and JSON', () => {
  const model = buildMiter(presetParams('miter-90-5'));
  const dev = developMiter(model);
  const dxf = toDXF(buildMiterSheet(model, dev));
  assert.ok(dxf.includes('AC1009') && dxf.includes('POLYLINE') && dxf.includes('PLATECRAFT MITER BEND'));
  assert.ok(/\r\n8\r\nMARK\r\n/.test(dxf), 'ordinate lines on their own layer');
  assert.ok(!/NaN|Infinity/.test(dxf));
  // eslint-disable-next-line no-control-regex
  assert.ok(/^[\x00-\x7F]*$/.test(dxf), 'DXF is ASCII');
  assert.ok(/width="[\d.]+mm"/.test(renderSVG(buildMiterSheet(model, dev), { responsive: false })));
  const obj = toOBJ(model);
  assert.ok(/^o miter_bend/m.test(obj) && /^f /m.test(obj));
  const stl = toSTL(model);
  const n = new DataView(stl).getUint32(80, true);
  assert.equal(stl.byteLength, 84 + 50 * n);
  const csv = miterCSV(model, dev);
  assert.ok(csv.includes('Piece schedule') && csv.includes('Ordinates') && !/NaN/.test(csv));
  const json = JSON.parse(JSON.stringify(miterFullReport(model, dev)));
  assert.equal(json.pieces.length, 5);
});
