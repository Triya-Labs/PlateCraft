/**
 * Independent checks. Expected values here come from closed forms or from
 * re-assembling the pattern in 3D, never from the engine's own formulas.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { buildModel, defaultParams } from '../src/core/model.js';
import { developModel, pieceInteriorLines } from '../src/core/develop.js';
import { trueLengthTable, bendTable, patternCoordinates, girthTable, toCSV } from '../src/core/tables.js';
import { describeShape, offsetShape, profilePerimeter } from '../src/core/profiles.js';
import {
  buildMiter, developMiter, jointTable, ordinateTable, miterCSV, defaultMiterParams,
} from '../src/core/miter.js';
import { buildPiece, buildPatternSheet, noteLines } from '../src/draw/pattern.js';
import { buildMiterSheet, buildMiterViews } from '../src/draw/miter.js';
import { elevationView } from '../src/draw/views.js';
import { dimStyle } from '../src/draw/dims.js';
import { toDXF } from '../src/export/dxf.js';
import { PRESETS, presetParams } from '../src/core/presets.js';
import { evaluatePart } from '../src/parts/evaluate.js';
import { DOME, TAPER_BEND } from '../src/core/shapes/revolve.js';

const rad = (d) => (d * Math.PI) / 180;
const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a} (tol ${tol})`);
const transition = (over) => { const model = buildModel({ ...defaultParams(), ...over }); return { model, dev: developModel(model) }; };
const miter = (over, thickness = 0) => {
  const model = buildMiter({ ...defaultParams(), mode: 'miter', thickness, miter: { ...defaultMiterParams(), ...over } });
  return { model, dev: developMiter(model) };
};
const NAMES = ['E', 'NE', 'N', 'NW', 'W', 'SW', 'S', 'SE'];

/* ------------------------------------------------------------- transitions */

test('concentric cone develops to the closed-form sector as N grows', () => {
  // Slant radius L = R·√(H² + (R−r)²)/(R−r); sector angle = 2πR/L.
  const R = 500, r = 300, H = 800;
  const slant = Math.hypot(H, R - r);
  const area = Math.PI * (R + r) * slant;
  let prev = Infinity;
  for (const divisions of [8, 16, 32, 64, 128]) {
    const { model } = transition({ base: { kind: 'circle', d: 2 * R }, top: { kind: 'circle', d: 2 * r }, height: H, divisions, roundEnds: 'chord' });
    const e = area - model.area;
    assert.ok(e > 0 && e < prev / 3.5, `N=${divisions} converges quadratically`);
    prev = e;
  }
  // Leading term: chord shortfall π²/6N² plus the facet slant term.
  const predicted = (Math.PI ** 2 / 128 ** 2) * (1 / 6 + (R - r) ** 2 / (2 * slant ** 2));
  close(prev / area, predicted, predicted * 0.01);
  // True-girth ends are already within 0.1 % at N = 16.
  const { model } = transition({ base: { kind: 'circle', d: 2 * R }, top: { kind: 'circle', d: 2 * r }, height: H });
  close(model.area, area, area * 1e-3);
});

test('oblique cone lateral area converges to numerical integration', () => {
  const R = 500, r = 300, H = 700, ex = 200;
  let area = 0; // ∫∫ |P_θ × P_s|, P = (1−s)·base(θ) + s·top(θ)
  const n = 720, m = 40;
  for (let i = 0; i < n; i++) {
    const th = (2 * Math.PI * (i + 0.5)) / n, c = Math.cos(th), s = Math.sin(th);
    for (let j = 0; j < m; j++) {
      const q = R + (r - R) * ((j + 0.5) / m);
      const a = [-q * s, q * c, 0], b = [(r - R) * c + ex, (r - R) * s, H];
      area += Math.hypot(a[1] * b[2], -a[0] * b[2], a[0] * b[1] - a[1] * b[0]) * ((2 * Math.PI) / n) / m;
    }
  }
  const { model } = transition({ base: { kind: 'circle', d: 2 * R }, top: { kind: 'circle', d: 2 * r }, height: H, offsetX: ex, divisions: 128 });
  close(model.area, area, area * 2e-4);
});

test('no pattern triangle is mirrored', () => {
  for (const preset of PRESETS) {
    const dev = developModel(buildModel(presetParams(preset.id)));
    for (const p of dev.pieces) for (const t of p.tris) {
      const [a, b, c] = t.v.map((i) => p.dev[i]);
      // Triangles are wound outward, so inside-up on the sheet they run clockwise.
      assert.ok((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0, preset.id);
    }
  }
});

test('each piece is named after the stations it is cut at', () => {
  for (const pieces of [1, 2, 4]) for (let seamStation = 0; seamStation < 8; seamStation++) {
    const { model, dev } = transition({ pieces, seamStation });
    for (const p of dev.pieces) {
      const at = (r) => NAMES[model.stations.indexOf(r)];
      assert.ok(p.name.endsWith(pieces === 1 ? `seam at ${at(p.startRing)}` : `${at(p.startRing)} to ${at(p.endRing)}`), p.name);
    }
  }
});

test('true-length table gives the real corner diagonals of a rect to rect', () => {
  // 1200×1000 → 500×800, H 600, from each corner to the next side centre.
  const { model } = transition({});
  const rows = Object.fromEntries(trueLengthTable(model).map((r) => [r.station, r]));
  close(rows.NE.ray, Math.hypot(350, 100, 600), 1e-9);
  const diag = Math.min(Math.hypot(600, 100, 600), Math.hypot(250, 100, 600));
  close(rows.NE.diagonal, diag, 1e-9, 'NE corner to N centre');
  for (const r of trueLengthTable(model)) assert.ok(Math.abs(r.diagonal - r.ray) > 1, `${r.station} diagonal repeats the ray`);
});

test('a triangular region reports no diagonal', () => {
  const { model, dev } = transition({ top: { kind: 'circle', d: 800 } });
  assert.ok(trueLengthTable(model).every((r) => r.diagonal === null));
  assert.ok(!/null|NaN|undefined/.test(toCSV(model, dev)));
});

test('flat faces carry layout lines, not folds', () => {
  const { model, dev } = transition({ offsetX: 250, offsetY: -100 });
  const lines = pieceInteriorLines(dev.pieces[0]);
  assert.equal(lines.filter((l) => !l.flat).length, 4, 'a square duct has four folds');
  const dw = buildPiece(model, dev.pieces[0], {});
  assert.equal(dw.prims.filter((p) => p.layer === 'BEND').length, 4);
  assert.equal(dw.prims.filter((p) => p.layer === 'MARK').length, lines.length - 4);
});

test('fold direction: a convex duct only folds up, a twisted one also folds down', () => {
  const dirs = (over) => new Set(bendTable(transition(over).model).filter((b) => b.angle > 0.5).map((b) => b.direction));
  assert.deepEqual([...dirs({ top: { kind: 'circle', d: 800 } })], ['up']);
  assert.deepEqual([...dirs({ base: { kind: 'rect', x: 1000, y: 1000, radius: 0 }, top: { kind: 'rect', x: 700, y: 700, radius: 0 }, topRotation: 45 })].sort(), ['down', 'up']);
});

test('point numbers on every piece agree with the girth table', () => {
  const { model, dev } = transition({ top: { kind: 'circle', d: 800 }, pieces: 2, seamStation: 3 });
  for (const side of ['base', 'top']) {
    const chord = new Map(girthTable(model, side).map((r) => [`${r.from}>${r.to}`, r.chord]));
    for (const piece of dev.pieces) {
      const dw = buildPiece(model, piece, { dimensions: 'none' });
      const run = side === 'base' ? piece.baseIdx : piece.topIdx;
      const pts = run.map((i) => piece.dev[i]).filter((p, i, a) => !i || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 1e-7);
      const labels = dw.prims.filter((p) => p.t === 'text' && (side === 'base' ? /^\d+$/ : /^\d+'$/).test(p.s)).map((p) => p.s);
      assert.equal(labels.length, pts.length);
      for (let i = 0; i + 1 < pts.length; i++) {
        close(Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]), chord.get(`${labels[i]}>${labels[i + 1]}`), 1e-6, `${labels[i]}-${labels[i + 1]}`);
      }
    }
  }
});

test('pattern coordinates start at the lower-left corner, as the report says', () => {
  for (const preset of PRESETS) {
    for (const p of patternCoordinates(developModel(buildModel(presetParams(preset.id))))) {
      close(Math.min(...p.points.map((q) => q.x)), 0, 1e-9); close(Math.min(...p.points.map((q) => q.y)), 0, 1e-9);
    }
  }
});

test('turning a round outlet in its own plane changes nothing', () => {
  const over = { base: { kind: 'circle', d: 900 }, top: { kind: 'circle', d: 600 } };
  close(transition({ ...over, topRotation: 45 }).model.area, transition(over).model.area, 1e-9);
});

test('incline azimuth points to the low side of the opening', () => {
  for (const az of [0, 90, 180, 270]) {
    const { model } = transition({ tiltAngle: 20, tiltAzimuth: az });
    const along = (p) => p[0] * Math.cos(rad(az)) + p[1] * Math.sin(rad(az));
    const far = model.top.reduce((a, b) => (along(b) > along(a) ? b : a));
    assert.ok(far[2] < 600 - 50, `az ${az}`);
  }
});

test('clamped radii and a dipping outlet are reported', () => {
  const base = { kind: 'rect', x: 1200, y: 1000, radius: 700 };
  assert.ok(transition({ base }).model.warnings.some((w) => /radius/.test(w.text)));
  assert.ok(describeShape(base).includes('R500'), 'drawings state the radius actually cut');
  assert.ok(transition({ tiltAngle: 60, height: 100 }).model.warnings.some((w) => /below the base/.test(w.text)));
  assert.equal(transition({}).model.warnings.length, 0);
});

test('front elevation is labelled with the direction it is seen from', () => {
  const { model } = transition({ offsetX: 300 });
  const dw = elevationView(model, 20, dimStyle(20), 'front');
  assert.ok(dw.prims.some((p) => p.s === 'ELEVATION (LOOKING +Y)'), '+X to the right with Z up means looking along +Y');
});

/* ------------------------------------------------------------------ miters */

test('a miter pattern rolled back into a pipe is cut by a flat plane at α', () => {
  for (const seam of ['side', 'heel', 'throat']) for (const pieces of [2, 4, 5]) {
    const { model, dev } = miter({ d: 610, radius: 915, pieces, angle: 80, seam }, 10);
    const a = 300; // OD 610 less one thickness, halved
    const alpha = rad(80 / (2 * (pieces - 1)));
    const seamAngle = { heel: 0, side: Math.PI / 2, throat: Math.PI }[seam];
    for (const p of dev.pieces) for (const [x, y] of p.upper) {
      const heelward = a * Math.cos(x / a + seamAngle);
      close(y, (915 + heelward) * Math.tan(alpha), 1e-9);
    }
    close(dev.pieces[0].bounds.w, 2 * Math.PI * a, 1e-9);
    close(model.metrics.weight / 7850 / 0.01, (2 * Math.PI * a * model.metrics.centreTotal) / 1e6, 1e-9, 'volume of the plate');
  }
});

test('joint centres are where the piece axes meet', () => {
  for (const [angle, pieces, R] of [[90, 5, 915], [90, 3, 500], [45, 2, 700], [120, 6, 1200]]) {
    const { model } = miter({ d: 400, radius: R, angle, pieces });
    const half = R * Math.tan(rad(angle / (2 * (pieces - 1))));
    let x = 0, z = 0, dir = 0;
    jointTable(model).forEach((j, k) => { // walk the centreline, turning 2α at each joint
      const len = k === 0 ? half : 2 * half;
      x += len * Math.cos(dir); z += len * Math.sin(dir); dir += rad(angle / (pieces - 1));
      close(j.x, x, 1e-9, `joint ${j.n} x`); close(j.z, z, 1e-9, `joint ${j.n} z`);
    });
  }
});

test('corner radius moves with the surface', () => {
  const t = 6, girth = (w, h, r) => 2 * (w + h) - 8 * r + 2 * Math.PI * r;
  const g = (over) => miter({ section: 'rect', w: 900, h: 450, r: 100, ...over }, t).model.metrics.girth;
  close(g({ sizeRef: 'od' }), girth(894, 444, 97), 1e-9);
  close(g({ sizeRef: 'id' }), girth(906, 456, 103), 1e-9);
  close(g({ sizeRef: 'id', surface: 'outside' }) - g({ sizeRef: 'id' }), Math.PI * t, 1e-9, 'parallel offset by t/2');
  close(g({ r: 0, sizeRef: 'id', rectSplit: 'panels' }), girth(906, 456, 0), 1e-9, 'separate panels keep sharp corners');
});

test('panel ordinates carry the same line numbers as the table', () => {
  for (const seam of ['side', 'corner', 'heel']) {
    const { model, dev } = miter({ section: 'rect', w: 1000, h: 600, radius: 1000, pieces: 4, rectSplit: 'panels', seam });
    const rows = new Map(ordinateTable(model).map((r) => [r.n, r]));
    for (const p of dev.pieces) for (const mk of p.marks) {
      const r = rows.get(mk.n);
      assert.ok(r, `line ${mk.n}`);
      close(mk.u, r.u, 1e-9); close(mk.v, r.v, 1e-9);
      close(mk.hi - mk.lo, p.type === 'end' ? r.end : r.middle, 1e-9);
    }
  }
});

test('a 180° return states centre to centre; two pieces is refused', () => {
  const { model, dev } = miter({ angle: 180, pieces: 6 });
  assert.equal(model.metrics.centreToFace, null);
  close(model.metrics.centreToCentre, 1830, 1e-9);
  const out = toDXF(buildMiterSheet(model, dev)) + miterCSV(model, dev);
  assert.ok(/CENTRE TO CENTRE 1830\.0/.test(out) && !/NaN|null|Infinity|e\+/.test(out));
  assert.equal(miter({ angle: 180, pieces: 2 }).dev.pieces.length, 0);
});

/* ------------------------------------------------------------------ output */

test('DXF text loses no symbols', () => {
  const t = transition({ pieces: 2, top: { kind: 'circle', d: 800 }, tiltAngle: 10 });
  const m = miter({});
  for (const dw of [buildPatternSheet(t.model, t.dev), buildMiterSheet(m.model, m.dev), buildMiterViews(m.model)]) {
    const lines = toDXF(dw).split('\r\n');
    for (let i = 0; i + 1 < lines.length; i += 2) if (lines[i] === '1') assert.ok(!lines[i + 1].includes('?'), lines[i + 1]);
  }
});

/* -------------------------------------------------------------- round ends */

test('round, oval, elliptical and radiused ends are cut to their true girth', () => {
  const ends = [
    [{ kind: 'circle', d: 500 }, Math.PI * 500],
    [{ kind: 'obround', x: 900, y: 400 }, Math.PI * 400 + 2 * 500],
    [{ kind: 'rect', x: 1200, y: 1000, radius: [200, 150, 100, 0] }, 4400 - (2 - Math.PI / 2) * 450],
    [{ kind: 'ellipse', dx: 900, dy: 500 }, (() => { // numerical arc length
      let s = 0; const n = 20000;
      for (let i = 0; i < n; i++) { const t = (2 * Math.PI * (i + 0.5)) / n; s += Math.hypot(450 * Math.sin(t), 250 * Math.cos(t)); }
      return (s * 2 * Math.PI) / n;
    })()],
  ];
  for (const [shape, girth] of ends) for (const divisions of [8, 12, 16, 20, 24]) for (const end of ['base', 'top']) {
    const { dev } = transition({ base: { kind: 'rect', x: 1500, y: 1500, radius: 0 }, height: 800, divisions, pieces: 2, thickness: 0, [end]: shape });
    const run = dev.pieces.reduce((sum, p) => {
      const ids = end === 'base' ? p.baseIdx : p.topIdx;
      return sum + ids.slice(1).reduce((s, id, i) => s + Math.hypot(p.dev[id][0] - p.dev[ids[i]][0], p.dev[id][1] - p.dev[ids[i]][1]), 0);
    }, 0);
    close(run, girth, 0.05, `${shape.kind} ${end} N=${divisions}`);
  }
  const chord = transition({ top: { kind: 'circle', d: 500 }, roundEnds: 'chord' }).model.metrics.topGirth;
  close(chord, 16 * 500 * Math.sin(Math.PI / 16), 1e-9, 'facet option keeps the points on the size');
});

test('true girth keeps straight sides straight and raises no false warning', () => {
  const { model, dev } = transition({ base: { kind: 'rect', x: 1200, y: 1000, radius: 150 }, top: { kind: 'rect', x: 1200, y: 1000, radius: 150 } });
  assert.equal(model.warnings.length, 0);
  close(dev.pieces[0].bounds.h, 600, 1e-6); // a straight duct is a plain rectangle
  close(dev.pieces[0].bounds.w, 4400 - (8 - 2 * Math.PI) * 150, 0.02);
});

test('blank or impossible inputs never give a pattern', () => {
  const bad = (warnings) => warnings.some((w) => w.level === 'error');
  for (const over of [
    { height: 0 }, { height: null }, { height: NaN }, { height: -50 }, { thickness: -1 }, { density: -1 },
    { base: { kind: 'circle', d: 0 } }, { top: { kind: 'rect', x: 0, y: 500, radius: 0 } }, { top: { kind: 'ellipse', dx: 500, dy: 0 } },
  ]) assert.ok(bad(buildModel({ ...defaultParams(), ...over }).warnings), JSON.stringify(over));
  for (const over of [{ d: 0 }, { radius: 0 }, { angle: 0 }, { angle: -90 }, { section: 'rect', w: 0 }, { section: 'rect', h: 0 }]) {
    const { model, dev } = miter(over, 6);
    assert.ok(bad(model.warnings), JSON.stringify(over));
    assert.equal(dev.pieces.length, 0);
  }
  for (const over of [{ thickness: 0 }, { density: 0 }]) {
    assert.ok(buildModel({ ...defaultParams(), ...over }).warnings.some((w) => /weight is zero/.test(w.text)));
  }
});

/* ------------------------------------------------------ inside and outside */

test('inside, mean and outside sizes of the same part give the same pattern', () => {
  const t = 6;
  const as = (d) => ({
    base: { kind: 'rect', x: 1200 + d, y: 1000 + d, radius: [100, 80, 60, 40].map((r) => r + d / 2) },
    top: { kind: 'circle', d: 700 + d }, thickness: t, offsetX: 150, tiltAngle: 10,
  });
  const [id, mean, od] = [['id', -t], ['mean', 0], ['od', t]].map(([sizeRef, d]) => transition({ ...as(d), sizeRef }));
  for (const x of [id, od]) {
    x.dev.pieces[0].outline.forEach((p, i) => p.forEach((v, j) => close(v, mean.dev.pieces[0].outline[i][j], 1e-6)));
    close(x.model.metrics.weight, mean.model.metrics.weight, 1e-9);
    close(x.model.metrics.topArea, (Math.PI * 694 ** 2) / 4e6, 1e-9, 'free area is the bore');
  }
});

test('thickness moves the girth by πt, or 4t on square corners', () => {
  const g = (sizeRef, end) => transition({ base: end, top: end, thickness: 3, sizeRef }).model.metrics.topGirth;
  close(g('id', { kind: 'circle', d: 500 }), Math.PI * 503, 1e-6);
  close(g('od', { kind: 'circle', d: 500 }), Math.PI * 497, 1e-6);
  close(g('id', { kind: 'rect', x: 800, y: 500, radius: 0 }), 2612, 1e-9);
  close(g('id', { kind: 'obround', x: 900, y: 400 }), Math.PI * 403 + 1000, 1e-6);
  // A curve parallel to any smooth closed one is longer by exactly 2π × offset.
  const e = { kind: 'ellipse', dx: 900, dy: 500 };
  close(profilePerimeter(offsetShape(e, 3)) - profilePerimeter(e), Math.PI * 3, 0.1 * 3, 'ellipse, to a tenth of the thickness');
});

test('thickness never turns a blank or impossible size into a part', () => {
  const err = (over) => transition(over).model.warnings.some((w) => w.level === 'error');
  assert.ok(err({ top: { kind: 'circle', d: 0 }, thickness: 6, sizeRef: 'id' }));
  assert.ok(err({ top: { kind: 'circle', d: 5 }, thickness: 6, sizeRef: 'od' }));
  assert.equal(transition({ thickness: 6, sizeRef: 'od' }).model.warnings.length, 0);
});

/* ------------------------------------------------------------ brake corners */

// Hand calculation, t = 3, r = 3, K = 0.44: the bend eats (π/2)(3 + 0.44·3) of
// flat, and each inside dimension loses one radius at each end.
const foldedGirth = (w, h, r = 3, t = 3, k = 0.44) => 2 * (w + h) - 8 * r + 4 * (Math.PI / 2) * (r + k * t);
const steel3 = { thickness: 3, bend: { radius: 3, k: 0.44 } };

test('a folded 3 mm duct has the girth a brake operator works out', () => {
  close(foldedGirth(800, 500), 2603.143, 1e-3);
  const duct = { kind: 'rect', x: 800, y: 500, radius: 0 };
  const { dev } = transition({ base: duct, top: duct, sizeRef: 'id', height: 600, ...steel3 });
  close(dev.pieces[0].bounds.w, foldedGirth(800, 500), 1e-9, 'straight duct');
  close(dev.pieces[0].bounds.h, 600, 1e-9);
  const m = buildMiter({ ...defaultParams(), ...steel3, miter: { ...defaultMiterParams(), section: 'rect', w: 800, h: 500, sizeRef: 'id', radius: 800 } });
  close(m.metrics.girth, foldedGirth(800, 500), 1e-9, 'mitre duct');
  const seam = buildMiter({ ...m.params, miter: { ...m.m, seam: 'corner' } });
  close(seam.metrics.girth, 2600 + 3 * ((Math.PI / 2) * 4.32 - 2 * 3), 1e-9, 'inside girth with three bends: the seam corner is not one');
});

test('plates welded at a square corner meet along the inside corner line', () => {
  const box = { kind: 'rect', x: 600, y: 400, radius: 0 }, steel4 = { thickness: 4, bend: { radius: 4, k: 0.44 } };
  // 600 × 400 outside in 4 mm plate: 592 and 392 inside.
  const four = transition({ base: box, top: box, sizeRef: 'od', height: 500, pieces: 4, seamStation: 1, ...steel4 }).dev.pieces;
  assert.deepEqual(four.map((p) => Math.round(p.bounds.w * 1e6) / 1e6).sort(), [392, 392, 592, 592]);
  // Tapered: walls lean 150 in 500 and 100 in 500, so the angle between them comes from their normals.
  const top = { kind: 'rect', x: 300, y: 200, radius: 0 };
  const [n1, n2] = [[0, -500, 100], [500, 0, 150]], cosine = 15000 / (Math.hypot(...n1) * Math.hypot(...n2));
  const gap = 2 * Math.tan(Math.acos(cosine) / 2);
  const slope = Math.hypot(500, 100), edge = Math.hypot(slope, 150); // front wall: 600 to 300 over its slope
  const taper = transition({ base: box, top, sizeRef: 'mean', height: 500, pieces: 4, seamStation: 1, ...steel4 }).dev.pieces;
  close(Math.max(...taper.map((p) => p.bounds.w)), 600 - (2 * gap * edge) / slope, 1e-9, 'front wall');

  const bend = (more) => developMiter(buildMiter({ ...defaultParams(), ...steel4, miter: { ...defaultMiterParams(), section: 'rect', w: 800, h: 500, sizeRef: 'id', radius: 800, ...more } }));
  for (const p of bend({ rectSplit: 'panels' }).pieces) close(p.bounds.w, p.panel === 'cheek' ? 800 : 500, 1e-9, p.name);
  close(bend({ rectSplit: 'panels', sizeRef: 'od', surface: 'outside' }).pieces.find((p) => p.panel === 'cheek').bounds.w, 792, 1e-9, 'template');
});

test('a zero bend radius means the plate thickness', () => {
  const duct = { kind: 'rect', x: 800, y: 500, radius: 0 };
  const w = (radius) => transition({ base: duct, top: duct, thickness: 3, bend: { radius, k: 0.44 } }).dev.pieces[0].bounds.w;
  close(w(0), w(3), 1e-9); assert.ok(w(0) < w(1), 'a bigger radius takes a shorter path');
});

test('tapered corners lose exactly the deduction for their own angle, square to the fold', () => {
  const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = (a) => Math.hypot(...a);
  const { dev } = transition({ offsetX: 250, offsetY: -100, thickness: 6, bend: { radius: 9, k: 0.4 } });
  // 1200×1000 to 500×800 offset, H 600. Side centres and corner folds, straight from the sizes.
  const mids = { N: [0, 500, 0], W: [-600, 0, 0], S: [0, -500, 0], E: [600, 0, 0] };
  const folds = { NE: [[600, 500, 0], [500, 300, 600]], NW: [[-600, 500, 0], [0, 300, 600]], SW: [[-600, -500, 0], [0, -500, 600]], SE: [[600, -500, 0], [500, -500, 600]] };
  const p = dev.pieces[0];
  const find = (q) => { const i = p.lverts.findIndex((v) => v && len(sub(v, q)) < 1e-6); assert.ok(i >= 0, String(q)); return p.dev[i]; };
  for (const [c, m1, m2] of [['NW', 'N', 'W'], ['SW', 'W', 'S']]) {
    const [a, b] = folds[c], f = sub(b, a), L = len(f);
    const away = (m) => len(cross(sub(mids[m], a), f)) / L;
    const n1 = cross(f, sub(mids[m1], a)), n2 = cross(sub(mids[m2], a), f);
    const th = Math.acos(dot(n1, n2) / len(n1) / len(n2));
    const deduct = 2 * Math.tan(th / 2) * (9 + 3) - th * (9 + 0.4 * 6);
    const A = find(a), B = find(b), l = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const u = [(B[0] - A[0]) / l, (B[1] - A[1]) / l], P = find(mids[m1]), Q = find(mids[m2]);
    const across = Math.abs((Q[0] - P[0]) * u[1] - (Q[1] - P[1]) * u[0]);
    close(across, away(m1) + away(m2) - deduct, 0.01, c);
  }
});

test('bends leave rolled ends at their true girth', () => {
  const { dev } = transition({ top: { kind: 'circle', d: 800 }, ...steel3 });
  const p = dev.pieces[0];
  const run = p.topIdx.slice(1).reduce((s, id, i) => s + Math.hypot(p.dev[id][0] - p.dev[p.topIdx[i]][0], p.dev[id][1] - p.dev[p.topIdx[i]][1]), 0);
  close(run, Math.PI * 800, 1e-6);
});

test('impossible bend settings are refused, and the sheet states the ones used', () => {
  const warn = (bend) => buildModel({ ...defaultParams(), bend }).warnings.filter((w) => w.level === 'error').length;
  assert.equal(warn({ radius: 0, k: 0.44 }), 0);
  for (const bend of [{ radius: -1, k: 0.44 }, { radius: 2, k: 0 }, { radius: 2, k: 1.5 }]) assert.ok(warn(bend) > 0, JSON.stringify(bend));
  const { model, dev } = transition({ thickness: 3, bend: { radius: 4, k: 0.4 } });
  assert.match(noteLines(model, dev).join(' '), /INSIDE RADIUS 4 mm, K 0.4 /);
});

test('angled joints cut at mid-thickness say how far square edges overlap', () => {
  const said = (r) => r.issues.map((i) => /overlap by up to ([\d.]+) mm/.exec(i.text)?.[1]).filter(Boolean).map(Number);
  // 8 mm plate meeting its mirror image at 45°: half the plate, 4 mm, times tan 45°.
  const p = presetParams('miter-rect-90-5');
  Object.assign(p, { thickness: 8, bend: { radius: 8, k: 0.44 } });
  Object.assign(p.miter, { pieces: 2 });
  assert.deepEqual(said(evaluatePart(p)), [4]);
  // Five pieces: 4 tan 11.25° = 0.80 mm, too little to mention.
  p.miter.pieces = 5;
  assert.deepEqual(said(evaluatePart(p)), []);
  const run = (mode, own, thickness) => said(evaluatePart({ ...presetParams('duct-panels'), mode, thickness, [mode]: { ...own } }));
  // Hemisphere from two cone rings and a point-sized crown: plates turn 45° at most, 6 tan 22.5° = 2.49.
  assert.deepEqual(run('dome', { ...DOME, form: 'hemi', make: 'rings', count: 2, d: 2000, crown: 0.01, skirt: 0, sizeRef: 'mean' }, 12), [2.5]);
  // Taper bend: 600 to 400 over 8 × 900 tan 11.25° = 1432.2 mm. Slope 3.99° + cut 11.25° = 15.24°; 10 tan 15.24° = 2.72.
  assert.deepEqual(run('taperBend', { ...TAPER_BEND, sizeRef: 'mean' }, 20), [2.7]);
});
