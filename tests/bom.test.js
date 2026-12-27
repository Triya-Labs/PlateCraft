import test from 'node:test';
import assert from 'node:assert/strict';

import { defaultParams } from '../src/core/model.js';
import { makeFlat } from '../src/core/flat.js';
import { evaluatePart } from '../src/parts/evaluate.js';
import { PRESETS, presetParams } from '../src/core/presets.js';
import { flattenRing, ringArea, ringBounds } from '../src/output/flat.js';
import { blankOf, nest, nestedFiles, place } from '../src/output/nest.js';
import { addOffcut, afterCutting, cleanOffcuts } from '../src/output/offcuts.js';
import { bomCSV, bomPDF, costGaps, costOf, formatBlank, groupKey, plateBOM, sheetLine, tooBigLine } from '../src/output/bom.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b}`);
const plate = (w, h, over = {}) => makeFlat({ tag: 'P', name: 'Plate', qty: 1, thickness: 3, density: 7850, face: 'outside', outline: [[0, 0], [w, 0], [w, h], [0, h]], ...over });
const segGap = (a, b, c, d) => {
  const pt = (p, u, v) => {
    const dx = v[0] - u[0], dy = v[1] - u[1], L = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - u[0]) * dx + (p[1] - u[1]) * dy) / L));
    return Math.hypot(p[0] - u[0] - t * dx, p[1] - u[1] - t * dy);
  };
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return 0;
  return Math.min(pt(a, c, d), pt(b, c, d), pt(c, a, b), pt(d, a, b));
};
const inside = (p, r) => r.reduce((hit, a, i) => {
  const b = r[(i + 1) % r.length];
  return (a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0] ? !hit : hit;
}, false);
/** Checks a nest by geometry alone, without the grid that made it. */
function checkNest(r, parts) {
  const { length, width, margin, gap } = r.options;
  const count = {};
  for (const s of r.sheets) {
    const rings = s.placed.map((p) => {
      count[p.tag] = (count[p.tag] || 0) + 1;
      const q = place(p);
      const b = ringBounds(q.outline);
      assert.ok(b.minx >= margin - 1e-6 && b.miny >= margin - 1e-6 && b.maxx <= length - margin + 1e-6 && b.maxy <= width - margin + 1e-6, `${p.tag} is on the sheet`);
      near(ringArea(q.outline), ringArea(p.part.outline), 1e-3);
      return { out: flattenRing(q.outline, 0.05), holes: q.holes.map((h) => flattenRing(h, 0.05)) };
    });
    for (let i = 0; i < rings.length; i++) for (let j = 0; j < i; j++) {
      const A = rings[i], B = rings[j];
      let d = Infinity;
      for (const u of [A.out, ...A.holes]) for (const v of [B.out, ...B.holes]) {
        u.forEach((p, a) => v.forEach((q, b) => { d = Math.min(d, segGap(p, u[(a + 1) % u.length], q, v[(b + 1) % v.length])); }));
      }
      assert.ok(d >= gap - 0.1, `parts ${d.toFixed(2)} mm apart, asked for ${gap}`);
      const over = (x, y) => inside(x.out[0], y.out) && !y.holes.some((h) => inside(x.out[0], h));
      assert.ok(!over(A, B) && !over(B, A), 'no part lies on another');
    }
  }
  for (const p of parts) if (!r.tooBig.some((t) => t.part.tag === p.tag)) assert.equal(count[p.tag], p.qty, `${p.tag}: every piece is placed`);
}

test('the blank is the smallest rectangle, whichever way the part is drawn', () => {
  const a = Math.PI / 7, c = Math.cos(a), s = Math.sin(a);
  const turned = plate(1, 1, { outline: [[0, 0], [300, 0], [300, 100], [0, 100]].map(([x, y]) => [x * c - y * s, x * s + y * c]) });
  const b = blankOf(turned);
  near(b.l, 300, 1e-6); near(b.w, 100, 1e-6);
  near(blankOf(makeFlat({ outline: [[-50, 0, 1], [50, 0, 1]] })).l, 100, 0.2);
});

test('nested parts keep their gap, stay on the sheet and are all there', () => {
  const T = (over, tag, times) => evaluatePart({ ...defaultParams(), ...over }).flats.map((f) => ({ ...f, tag: `${tag}${f.tag}`, qty: f.qty * times }));
  const parts = [
    ...T({ base: { kind: 'rect', x: 400, y: 300, radius: [0, 0, 0, 0] }, top: { kind: 'circle', d: 200 }, height: 250, pieces: 2 }, 'A', 5),
    ...T({ mode: 'miter', miter: { ...defaultParams().miter, d: 250, radius: 375 } }, 'B', 2),
    plate(200, 150, { tag: 'pair', qty: 4, hand: 'pair', outline: [[0, 0], [200, 0], [0, 150]] }),
    plate(700, 700, { tag: 'ring', holes: [[[100, 100], [100, 600], [600, 600], [600, 100]]] }),
    makeFlat({ tag: 'disc', qty: 6, outline: [[-60, 0, 1], [60, 0, 1]] }),
  ];
  for (const o of [{}, { gap: 0 }, { gap: 20, grain: true }]) {
    const r = nest(parts, { ...o, tries: 8 });
    checkNest(r, parts);
    if (o.grain) for (const s of r.sheets) for (const p of s.placed) near(Math.sin(p.angle), 0, 1e-9);
    assert.equal(r.sheets.flatMap((s) => s.placed).filter((p) => p.flipped).length, 2, 'half a pair is mirrored');
  }
});

test('simple rectangles fill the sheet as they should', () => {
  const r = nest([plate(500, 250, { qty: 25 })], { length: 2500, width: 1250, margin: 0, gap: 0 });
  assert.equal(r.count, 1); near(r.use, 1, 1e-9);
  assert.equal(nest([plate(500, 250, { qty: 26 })], { length: 2500, width: 1250, margin: 0, gap: 0 }).count, 2);
  assert.equal(nest([plate(2480, 1230)], {}).count, 1, 'a blank exactly the size of the clear area fits');
});

test('a blank larger than the sheet is named, not dropped quietly', () => {
  const r = nest([plate(3000, 500, { tag: 'BIG' }), plate(100, 100, { tag: 'S' })], {});
  assert.equal(r.count, 1);
  assert.deepEqual(r.tooBig.map((t) => t.part.tag), ['BIG']);
  assert.match(tooBigLine(r, 'mm')[0], /BIG needs 3000 × 500 mm and does not fit/);
  assert.throws(() => nest([plate(1000, 1000, { qty: 50 })], { maxSheets: 10 }), /more than 10 sheets/);
});

test('the same job always nests the same way, and quickly', () => {
  const parts = [plate(310, 140, { tag: 'a', qty: 60 }), plate(90, 420, { tag: 'b', qty: 60 })];
  const t = Date.now();
  assert.deepEqual(nest(parts, {}).sheets.map((s) => s.used), nest(parts, {}).sheets.map((s) => s.used));
  assert.ok(Date.now() - t < 20000);
});

test('BOM totals match a job added up by hand', () => {
  // 1000 × 500 × 3 mm steel: 0.5 m², 11.775 kg. 200 × 100 × 6: 0.02 m², 0.942 kg.
  const parts = [plate(1000, 500, { tag: 'A', qty: 4 }), plate(200, 100, { tag: 'B', qty: 10, thickness: 6 }), plate(1000, 500, { tag: 'C', qty: 2 })];
  const bom = plateBOM(parts);
  assert.equal(bom.groups.length, 2);
  const g3 = bom.groups.find((g) => g.thickness === 3), g6 = bom.groups.find((g) => g.thickness === 6);
  near(g3.area, 3, 1e-9); near(g3.weight, 70.65, 1e-9); assert.equal(g3.qty, 6);
  near(g6.area, 0.2, 1e-9); near(g6.weight, 9.42, 1e-9);
  near(g3.cut, 18, 1e-9);
  near(bom.weight, 80.07, 1e-9); assert.equal(bom.qty, 16);
});

test('BOM weight and area agree with the report for every catalogue shape', () => {
  for (const pr of PRESETS) {
    const r = evaluatePart({ ...presetParams(pr.id), allowance: 5 });
    if (!r.ok) continue;
    const bom = plateBOM(r.flats.map((f) => ({ ...f, extra: 5 })));
    near(bom.weight, r.totals.weight, 1e-6, pr.id);
    near(bom.area, r.totals.area / 1e6, 1e-9, pr.id);
  }
});

test('cost follows the shop rates and says what it leaves out', () => {
  const parts = [plate(1000, 500, { tag: 'A', qty: 4 }), plate(200, 100, { tag: 'B', thickness: 6 })];
  const bom = plateBOM(parts), nests = Object.fromEntries(bom.groups.map((g) => [g.key, nest(g.parts, {})]));
  assert.equal(costOf(bom, nests, {}), null);
  const k = groupKey(parts[0]);
  const c = costOf(bom, nests, { perKg: { [k]: 2 }, perMetre: 1, hours: 2, perHour: 30, margin: 10 });
  const sheet = 2.5 * 1.25 * 3 * 7.85 * nests[k].count;
  near(c.total, (sheet * 2 + 12.6 + 60) * 1.1, 1e-6);
  assert.match(costGaps(c)[0], /no price entered for 7850 kg\/m³, 6 mm/);
  const net = costOf(bom, nests, { perKg: { [k]: 2 }, basis: 'net', waste: 20 });
  near(net.total, 47.1 * 1.2 * 2, 1e-6);
  const big = plateBOM([plate(5000, 100, { tag: 'X' })]);
  assert.match(costGaps(costOf(big, { [k]: nest(big.groups[0].parts, {}) }, { perKg: { [k]: 1 } }))[0], /material for X, which fits no sheet/);
});

test('BOM files are complete, and a name cannot become a formula', () => {
  const parts = [plate(1000, 500, { tag: '=1+1', qty: 4, name: 'Say "hi"' }), plate(3000, 100, { tag: 'L' })];
  const bom = plateBOM(parts), nests = Object.fromEntries(bom.groups.map((g) => [g.key, nest(g.parts, {})]));
  const csv = bomCSV(bom, nests, costOf(bom, nests, { perHour: 5, hours: 1 }));
  assert.match(csv, /"'=1\+1","Say ""hi""/);
  assert.match(csv, /"Total weight \(kg\)"/); assert.ok(!/NaN|undefined/.test(csv));
  const many = Array.from({ length: 70 }, (_, i) => plate(100 + i, 50, { tag: `T${i}` }));
  const b2 = plateBOM(many), pdf = bomPDF(b2, { [b2.groups[0].key]: nest(many, { tries: 1 }) }, null, { unit: 'in', weightUnit: 'lb' });
  assert.ok(pdf.pages.length >= 4);
  const text = pdf.pages.map((p) => p.ops.join('\n')).join('\n');
  assert.ok(!/NaN|undefined/.test(text));
  for (let i = 0; i < 70; i++) assert.ok(text.includes(`<${Buffer.from(`T${i}`).toString('hex')}>`), `T${i} is listed`);
});

test('blank sizes round up, never down', () => {
  assert.equal(formatBlank(1000.2, 499.99, 'mm'), '1001 × 500 mm');
  assert.equal(formatBlank(1000, 500, 'mm'), '1000 × 500 mm');
  assert.equal(formatBlank(25.5, 25.4, 'in'), '1 1/16″ × 1″');
});

test('nested cut files keep parts where the picture shows them', () => {
  const r = nest([plate(500, 250, { qty: 30 })], { gap: 5 });
  const files = nestedFiles(r, { unit: 'mm' }, { stem: 'j', format: 'dxf' });
  assert.equal(files.length, r.count);
  assert.equal(files.reduce((s, f) => s + (f.text.match(/\r\nPOLYLINE\r\n/g) || []).length, 0), 30);
  const min = Math.min(...[...files[0].text.split('ENTITIES')[1].matchAll(/VERTEX\r\n8\r\nCUT\r\n10\r\n([\d.-]+)/g)].map((m) => Number(m[1])));
  near(min, 10, 1e-3);
});

test('offcuts are filled first and every piece is still placed once', () => {
  const parts = [plate(400, 300, { tag: 'A', qty: 7 }), makeFlat({ tag: 'B', name: 'Gusset', qty: 5, hand: 'pair', thickness: 3, density: 7850, outline: [[0, 0], [500, 0], [0, 250]] })];
  const offcuts = [{ id: 'R1', length: 900, width: 700 }, { id: 'R2', length: 450, width: 350 }, { id: 'R3', length: 200, width: 100 }];
  const r = nest(parts, { offcuts });
  assert.deepEqual(r.sheets.filter((s) => s.offcut).map((s) => s.offcut), ['R2', 'R1']);
  assert.equal(r.count, r.sheets.filter((s) => !s.offcut).length);
  for (const s of r.sheets) checkNest({ options: { ...r.options, length: s.length, width: s.width }, sheets: [s], tooBig: parts.map((part) => ({ part })) }, parts);
  const all = r.sheets.flatMap((s) => s.placed);
  assert.equal(all.filter((p) => p.tag === 'A').length, 7);
  assert.equal(all.filter((p) => p.tag === 'B' && p.flipped).length, 2);
  assert.equal(all.filter((p) => p.tag === 'B' && !p.flipped).length, 3);
  assert.equal(parts[0].qty, 7, 'the parts given are not changed');
  const names = nestedFiles(r, { unit: 'mm' }, { format: 'dxf', stem: 'job' }).map((f) => f.name);
  assert.match(names[0], /^job-offcutR2-450x350mm-mm\.dxf$/); assert.match(names.at(-1), /-sheet1of1-2500x1250mm/);
});

test('a job that fits its offcuts needs and costs no new sheet', () => {
  const part = plate(400, 300), key = groupKey(part), bom = plateBOM([part]);
  const nests = { [key]: nest([part], { offcuts: [{ id: 'R4', length: 1000, width: 500 }] }) };
  assert.equal(nests[key].count, 0);
  assert.match(sheetLine(nests[key]), /None, it all comes from offcut R4/);
  assert.equal(costOf(bom, nests, { perKg: { [key]: 2 }, perHour: 10, hours: 1 }).total, 10);
  assert.match(bomCSV(bom, nests), /"R4"/);
  assert.ok(bomPDF(bom, nests).toBytes().length);
});

test('after cutting, used offcuts go and long leftovers come in', () => {
  const part = plate(400, 300), key = groupKey(part), bom = plateBOM([part]);
  const list = [{ id: 'R4', key, material: 'x', thickness: 3, length: 1000, width: 500 }];
  const nests = { [key]: nest([part], { offcuts: list }) };
  const [s] = nests[key].sheets;
  const right = Math.max(...place(s.placed[0]).outline.map((p) => p[0]));
  const out = afterCutting(list, bom.groups, nests, 300);
  assert.deepEqual(out.used, ['R4']); assert.deepEqual(out.added, ['R5']);
  const [o] = out.list;
  assert.equal(out.list.length, 1);
  const strip = o.width === 500 ? o.length : o.width;
  assert.ok(right + strip <= 1000, 'the leftover is really there');
  assert.equal(afterCutting(list, bom.groups, nests, 900).list.length, 0);
});

test('a register from outside is checked', () => {
  const good = { id: 'R1', key: 'x|3', material: 'x', thickness: 3, length: 500, width: 200 };
  assert.deepEqual(cleanOffcuts([good, good, null, { ...good, id: '<b>' }, { ...good, id: 'R2', length: -1 }]), [good]);
  assert.deepEqual(cleanOffcuts('no'), []);
  assert.throws(() => addOffcut([], { ...good, length: null }), /length and width/);
  assert.equal(addOffcut([good], { ...good, length: 100 })[1].length, 200);
});
