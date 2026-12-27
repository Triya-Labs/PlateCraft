/**
 * Bent profiles and trays, checked by hand arithmetic and by folding the
 * finished blank back up here, without the code that laid it out.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { evaluatePart } from '../src/parts/evaluate.js';
import { presetParams, SHAPE_PRESETS } from '../src/core/presets.js';
import { cleanParams } from '../src/core/params.js';
import { ringToPoints } from '../src/core/flat.js';

const close = (a, b, tol = 1e-9, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a} (tol ${tol})`);
const part = (mode, own, metal = {}) => evaluatePart({
  ...presetParams(mode === 'tray' ? 'tray-plain' : 'profile-channel'), thickness: 2, bend: { radius: 2, k: 0.44 }, ...metal,
  [mode]: { ...presetParams(mode === 'tray' ? 'tray-plain' : 'profile-channel')[mode], ...own },
});
const width = (r) => { assert.equal(r.issues.filter((i) => i.level === 'error').length, 0, r.issues.map((i) => i.text).join()); return r.flats[0].bounds.w; };
const Q = Math.PI / 2;

test('90° sections come out as the bend tables give them', () => {
  // t = 2, r = 2, K = 0.44: each bend takes 2(2 + 2) − (π/2)(2 + 0.88) = 3.47611 off the outside sizes.
  close(width(part('profile', { legs: [50, 100, 50], turns: [90, 90] })), 200 - 2 * 3.47611, 1e-4);
  close(width(part('profile', { legs: [50, 100, 50], turns: [90, -90] })), 200 - 2 * 3.47611, 1e-4, 'a Z takes the same');
  // From inside sizes each bend takes 2·2 − 4.52389 = −0.52389.
  close(width(part('profile', { legs: [50, 100, 50], turns: [90, 90], sizeRef: 'id' })), 200 + 2 * 0.52389, 1e-4);
  // A 60° bend: 2·tan 30°·4 − (π/3)·2.88 = 1.60287.
  close(width(part('profile', { legs: [40, 60], turns: [60] })), 100 - 1.60287, 1e-4);
  // A closed hem: 2·2 − π·0.88 = 1.23540.
  close(width(part('profile', { legs: [40, 60], turns: [90], hem1: 15 })), 115 - 3.47611 - 1.2354, 1e-4);
});

test('any profile folds back to the sizes that were entered', () => {
  let seed = 11;
  const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + ((b - a) * seed) / 2147483647; };
  let done = 0;
  for (let n = 0; n < 200; n++) {
    const count = 2 + Math.floor(rnd(0, 4)), t = rnd(0.5, 4), r = rnd(0.5, 6), k = rnd(0.3, 0.5), ref = ['id', 'mean', 'od'][n % 3];
    const legs = Array.from({ length: count }, () => rnd(60, 200)), turns = legs.slice(1).map(() => rnd(20, 110) * (rnd(0, 1) < 0.5 ? -1 : 1));
    const res = part('profile', { legs, turns, sizeRef: ref }, { thickness: t, bend: { radius: r, k } });
    if (!res.flats.length) continue; // folded into itself
    done++;
    const f = res.flats[0];
    assert.equal(f.folds.length, turns.length);
    // Directions of the legs, and their distance between the sharp corners of the chosen face.
    let x = 0;
    legs.forEach((leg, i) => {
      const half = (j) => (Math.abs(turns[j]) * Math.PI) / 360;
      const arc = (j) => 2 * half(j) * (r + k * t);
      const end = i < turns.length ? f.folds[i].a[0] - arc(i) / 2 : f.bounds.w;
      const depth = { id: 0, mean: t / 2, od: t }[ref];
      const got = end - x + (i ? Math.tan(half(i - 1)) * (r + depth) : 0) + (i < turns.length ? Math.tan(half(i)) * (r + depth) : 0);
      close(got, leg, 1e-9, `side ${i + 1}`);
      if (i < turns.length) { assert.equal(f.folds[i].dir, turns[i] > 0 ? 'up' : 'down'); x = end + arc(i); }
    });
  }
  assert.ok(done > 100, String(done));
});

test('a section that runs into itself, or has no room for its bends, is refused', () => {
  assert.equal(part('profile', { legs: [80, 30, 80, 30, 80], turns: [90, 90, 90, 90] }).flats.length, 0);
  assert.equal(part('profile', { legs: [50, 5, 50], turns: [90, 90] }).flats.length, 0);
  assert.equal(part('profile', { legs: [50, 50], turns: [0] }).flats.length, 0);
  assert.equal(part('profile', { legs: [50, 50, 50], turns: [90] }).flats.length, 0);
  assert.throws(() => cleanParams({ ...presetParams('profile-angle'), profile: { legs: ['x', 5], turns: [90], length: 100 } }));
});

/** Fold a tray blank up: each point goes to [across, along, height] of the inside face of the metal. */
function folder({ w, l, h, t, r, k, lip = 0, out = false }) {
  const BA = Q * (r + k * t);
  const one = (v, half, face) => { // distance out from the middle -> [plan distance, height] of the face `face` above the inside face
    const s = Math.sign(v) || 1;
    let d = Math.abs(v);
    const t1 = half - r, wall = h - (r + t) - (lip ? r + t : 0);
    if (d <= t1) return [s * d, t + face];
    d -= t1;
    if (d < BA) { const a = (d / BA) * Q; return [s * (t1 + (r - face) * Math.sin(a)), t + r - (r - face) * Math.cos(a)]; }
    d -= BA;
    if (d <= wall + 1e-9) return [s * (half - face), t + r + d];
    d -= wall;
    const z = t + r + wall, way = out ? -1 : 1, R = out ? r + t + face : r - face;
    if (d < BA) { const a = (d / BA) * Q; return [s * (half - face - way * R * (1 - Math.cos(a))), z + R * Math.sin(a)]; }
    d -= BA;
    return [s * (half - face - way * (R + d)), z + R];
  };
  return (p, face = 0) => ({ x: one(p[0], w / 2, face), y: one(p[1], l / 2, face) });
}

test('a folded tray has its entered sizes, and its corners meet along the inside edge', () => {
  const t = 2, r = 3, k = 0.42;
  for (const relief of ['none', 'square', 'round']) {
    const { flats, issues } = part('tray', { w: 304, l: 404, h: 100, relief }, { thickness: t, bend: { radius: r, k } });
    assert.ok(flats.length, issues.map((i) => i.text).join());
    const f = flats[0], c = [(f.bounds.minx + f.bounds.maxx) / 2, (f.bounds.miny + f.bounds.maxy) / 2];
    const o = ringToPoints(f.outline).map((p) => [p[0] - c[0], p[1] - c[1]]);
    const up = folder({ w: 300, l: 400, h: 100, t, r, k });
    let rim = 0;
    for (const p of o) {
      const q = up(p), side = q.x[1] > 99.99;
      if (!side && q.y[1] < 99.99) continue;
      rim++;
      // A wall folds about one axis only, so its ends stay where the blank has them.
      const [wall, end] = side ? [q.x, [p[1], 200]] : [q.y, [p[0], 150]];
      close(wall[1], 100, 1e-9, 'depth'); close(Math.abs(wall[0]), side ? 150 : 200, 1e-9, 'inside face'); close(Math.abs(end[0]), end[1], 1e-9, 'corner');
    }
    assert.equal(rim, 8);
    assert.equal(f.folds.length, 4);
    // Relief clears the square where two bends cross.
    const BA = Q * (r + k * t);
    if (relief !== 'none') for (const p of o) assert.ok(!(Math.abs(p[0]) > 147 + 1e-6 && Math.abs(p[1]) > 197 + 1e-6 && Math.abs(p[0]) < 147 + BA - 1e-6 && Math.abs(p[1]) < 197 + BA - 1e-6), `${relief} ${p}`);
  }
});

test('the blank of a plain tray matches a hand calculation', () => {
  // 400 × 600 × 80 outside, t = 2, r = 2: width 400 + 2·80 − 2·3.47611, corners cut out square.
  const f = part('tray', { w: 400, l: 600, h: 80, relief: 'none' }).flats[0];
  close(f.bounds.w, 560 - 6.95222, 1e-4); close(f.bounds.h, 760 - 6.95222, 1e-4);
  close(f.area, f.bounds.w * f.bounds.h - 4 * ((f.bounds.w - 396) / 2) * ((f.bounds.h - 596) / 2), 1e-6);
  const inside = part('tray', { w: 396, l: 596, h: 78, sizeRef: 'id', relief: 'none' }).flats[0];
  close(inside.area, f.area, 1e-6, 'inside sizes give the same blank');
});

test('lips meet on the mitre without overlapping, turned in or out', () => {
  const t = 1.5, r = 2, k = 0.44;
  for (const lipSide of ['in', 'out']) {
    const f = part('tray', { w: 303, l: 403, h: 100, lip: 25, lipSide, relief: 'round' }, { thickness: t, bend: { radius: r, k } }).flats[0];
    const c = [(f.bounds.minx + f.bounds.maxx) / 2, (f.bounds.miny + f.bounds.maxy) / 2];
    const o = ringToPoints(f.outline).map((p) => [p[0] - c[0], p[1] - c[1]]);
    const up = folder({ w: 300, l: 400, h: 100, t, r, k, lip: 25, out: lipSide === 'out' });
    const s = lipSide === 'in' ? -1 : 1;
    let tips = 0;
    for (const p of o) {
      const q = up(p);
      const [far, along, half, other] = q.x[1] > q.y[1] ? [q.x, p[1], 150, 200] : [q.y, p[0], 200, 150];
      const e = s * (Math.abs(far[0]) - half); // how far the lip reaches from the inside plane of its wall
      if (far[1] < 97) continue;
      const past = s * (Math.abs(along) - other);
      // On the mitre line both lips are the same distance from the inside corner.
      if (s < 0) assert.ok(past >= e - 1e-6, `${past} ${e}`); else assert.ok(past <= e + 1e-6, `${past} ${e}`);
      if (e > 23) { tips++; close(past, e, 1e-6, 'tip on the mitre'); close(e, lipSide === 'in' ? 23.5 : 25, 1e-6, 'lip width'); }
    }
    assert.equal(tips, 8);
    assert.deepEqual([...new Set(f.folds.map((d) => d.dir))].sort(), lipSide === 'in' ? ['up'] : ['down', 'up']);
  }
});

test('a lid clears its box by the clearance entered', () => {
  const r = part('tray', { use: 'lid', w: 400, l: 600, h: 30, clearance: 1 });
  assert.deepEqual(r.model.data.inside.map((v) => +v.toFixed(9)), [402, 602, 30]);
  assert.deepEqual(r.model.data.outside.map((v) => +v.toFixed(9)), [406, 606, 32]);
});

test('corner tabs lie against the inside of the next wall', () => {
  const t = 2, r = 2, k = 0.44, BA = Q * (r + k * t);
  const f = part('tray', { w: 304, l: 404, h: 100, tab: 20 }).flats[0];
  assert.equal(f.folds.length, 8);
  const c = (f.bounds.minx + f.bounds.maxx) / 2;
  const tabs = f.folds.filter((d) => Math.abs(d.a[0] - d.b[0]) < 1e-9 && Math.abs(d.a[1] - d.b[1]) < 100);
  assert.equal(tabs.length, 4);
  // The wall stops one plate and one radius short of the next wall's inside face, where the tab's own bend begins.
  for (const d of tabs) close(Math.abs(d.a[0] - c) - BA / 2 + r + t, 150, 1e-9);
});

test('every folded example is ready to cut, and joints reach its corners', () => {
  for (const { id } of SHAPE_PRESETS.filter((p) => /^(profile|tray)/.test(p.id))) {
    const r = evaluatePart(presetParams(id));
    assert.equal(r.ok, true, `${id}: ${r.issues.map((i) => i.text).join()}`);
    assert.ok(r.flats.every((f) => f.bent && f.folds.length));
    assert.ok(r.def.reportData(r.model, r.flats).cards.every((x) => Number.isFinite(x.value)), id);
    for (const d of r.def.dims(r.model)) assert.ok([...d.a, ...d.b].every(Number.isFinite), id);
  }
  const p = presetParams('tray-plain'), net = evaluatePart(p).flats[0];
  const lap = evaluatePart({ ...p, joints: { seam: { type: 'lap', size: 15 } } });
  assert.equal(lap.ok, true, lap.issues.map((i) => i.text).join());
  assert.ok(lap.flats[0].area > net.area + 4 * 60 * 15 && lap.flats[0].area < net.area + 4 * 80 * 15);
});
