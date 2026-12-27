import test from 'node:test';
import assert from 'node:assert/strict';

import {
  GAUGE_SYSTEMS, gaugeThickness, gaugeList, gaugeOf, defaultShop, cleanShop, sheetsThatFit, ductThickness,
} from '../src/core/shop.js';
import { evaluatePart } from '../src/parts/evaluate.js';
import { cleanParams } from '../src/core/params.js';
import { defaultParams } from '../src/core/model.js';

test('gauges match the published tables, in inches', () => {
  const published = { // gauge: steel, galvanised, stainless, aluminium
    10: [0.1345, 0.1382, 0.1406, 0.1019], 14: [0.0747, 0.0785, 0.0781, 0.0641], 16: [0.0598, 0.0635, 0.0625, 0.0508],
    20: [0.0359, 0.0396, 0.0375, 0.0320], 24: [0.0239, 0.0276, 0.0250, 0.0201], 26: [0.0179, 0.0217, 0.0188, 0.0159],
  };
  for (const [n, row] of Object.entries(published)) {
    ['steel', 'galvanised', 'stainless', 'aluminium'].forEach((s, i) => {
      const inches = gaugeThickness(s, Number(n)) / 25.4;
      assert.ok(Math.abs(inches - row[i]) < 1.01e-4, `${n} ga ${s}: ${inches}`);
    });
  }
  // BS 3737, in mm
  for (const [n, mm] of [[10, 3.251], [12, 2.642], [14, 2.032], [16, 1.626], [18, 1.219], [20, 0.914], [22, 0.711], [24, 0.559], [26, 0.457]]) {
    assert.ok(Math.abs(gaugeThickness('swg', n) - mm) < 0.0011, `${n} SWG`);
  }
});

test('a gauge is always shown with its thickness, and nothing is guessed', () => {
  for (const { id } of GAUGE_SYSTEMS) {
    const list = gaugeList(id);
    assert.equal(list.length, 21);
    list.forEach((g, i) => {
      assert.match(g.label, /^\d+ ga, \d+\.\d\d mm, 0\.\d{4} in$/);
      assert.equal(gaugeOf(id, g.thickness), g.gauge);
      if (i) assert.ok(g.thickness < list[i - 1].thickness);
    });
  }
  for (const [s, n] of [['steel', 9], ['steel', 16.5], ['steel', '16'], ['zinc', 16], ['constructor', 16]]) assert.equal(gaugeThickness(s, n), null);
  assert.equal(gaugeOf('steel', 1.6), null, '1.6 mm is not 16 ga');
});

test('shop tables survive saving, and unreadable rows are named, not guessed', () => {
  const mine = defaultShop();
  mine.materials.push({ id: 'corten', name: 'Corten', density: 7850, gauge: 'steel' });
  mine.sheets = [{ id: 'roll', name: 'Roll end', length: 900, width: 6000 }];
  mine.joints = { seam: { lap: { size: 25 }, pittsburgh: { size: 24, size2: 8 } }, end: { lap: { size: 40 } } };
  const { shop, problems } = cleanShop(JSON.parse(JSON.stringify(mine)));
  assert.deepEqual(problems, []);
  assert.deepEqual(shop.materials, mine.materials);
  assert.deepEqual(shop.sheets, [{ id: 'roll', name: 'Roll end', length: 6000, width: 900 }]);
  assert.deepEqual(shop.joints, mine.joints);
  const bad = cleanShop({ materials: [{ id: 'x', name: 'Odd', density: '7850' }, null], sheets: 'none', joints: { seam: { lap: { size: -1 } } } });
  assert.equal(bad.problems.length, 3);
  assert.match(bad.problems[0], /Metal Odd/);
  assert.deepEqual(bad.shop.sheets, defaultShop().sheets);
  assert.deepEqual(bad.shop.joints, {});
  assert.deepEqual(cleanShop(undefined).shop, defaultShop());
});

test('a blank finds the sheets it fits on, turned either way', () => {
  const { sheets } = defaultShop();
  assert.deepEqual(sheetsThatFit(sheets, { w: 1200, h: 2400 }).map((s) => s.id), ['s4', 's2', 's5', 's3', 's6']);
  assert.deepEqual(sheetsThatFit(sheets, { w: 1000, h: 2000 }, 1).map((s) => s.id)[0], 's4');
  assert.deepEqual(sheetsThatFit(sheets, { w: 1600, h: 1600 }), []);
});

test('the metal chosen for a part reaches its blanks', () => {
  const p = cleanParams({ ...defaultParams(), material: 'Stainless 304' });
  assert.equal(p.material, 'Stainless 304');
  assert.ok(evaluatePart(p).flats.every((f) => f.material === 'Stainless 304'));
  assert.ok(!('material' in cleanParams(defaultParams())));
});

test('duct thickness comes only from the rows a shop entered', () => {
  assert.deepEqual(defaultShop().ducts, [], 'no values are supplied');
  assert.equal(ductThickness([], { shape: 'rect', size: 300, pressure: 250 }), null);
  // Made-up numbers, chosen to tell the rows apart.
  const row = (id, shape, size, pressure, thickness, material = '') => ({ id, shape, material, size, pressure, thickness });
  const raw = [
    row('a', 'rect', 1000, 500, 3), row('b', 'rect', 500, 500, 1), row('c', 'rect', 500, 1000, 2),
    row('d', 'rect', 500, -500, 4), row('e', 'rect', 1000, 500, 5, 'Aluminium'), row('f', 'round', 500, 500, 6),
  ];
  const { shop, problems } = cleanShop(JSON.parse(JSON.stringify({ ducts: raw })));
  assert.deepEqual(problems, []);
  assert.deepEqual(shop.ducts, raw);
  const pick = (size, pressure, o = {}) => ductThickness(shop.ducts, { shape: 'rect', size, pressure, ...o })?.id ?? null;
  assert.equal(pick(500, 500), 'b', 'the limits themselves are covered');
  assert.equal(pick(500.1, 500), 'a');
  assert.equal(pick(400, 501), 'c');
  assert.equal(pick(1000.1, 100), null, 'too large for every row');
  assert.equal(pick(600, 501), null, 'too much pressure for every row');
  assert.equal(pick(400, -500), 'd');
  assert.equal(pick(600, -100), null, 'a pressure row does not cover suction');
  assert.equal(pick(400, 100, { material: 'Aluminium' }), 'e', 'the metal has its own row');
  assert.equal(pick(400, 100, { material: 'Copper' }), 'b');
  assert.equal(pick(400, 100, { shape: 'round' }), 'f');
  assert.equal(pick(NaN, 100), null);
  assert.equal(pick(400, undefined), null);

  const bad = cleanShop({ ducts: [row('x', 'oval', 1, 1, 1), row('y', 'rect', 100, 0, 1), row('z', 'rect', 100, 5, '1'), row('b', 'rect', 100, 5, 1), row('b', 'rect', 200, 5, 1)] });
  assert.equal(bad.problems.length, 4);
  assert.match(bad.problems[0], /row 1/);
  assert.deepEqual(bad.shop.ducts.map((r) => r.id), ['b']);
});
