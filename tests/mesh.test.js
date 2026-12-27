import test from 'node:test';
import assert from 'node:assert/strict';
import { ALL_PRESETS, SHAPE_PRESETS, presetParams } from '../src/core/presets.js';
import { evaluatePart } from '../src/parts/evaluate.js';
import { surfaceTriangles, toOBJ, toSTL } from '../src/export/mesh3d.js';

const round = (p) => p.map((v) => (Math.round(v * 100) + 0) / 100).join();

test('every shape saves as a 3D model whose faces all look the same way', () => {
  for (const { id } of [...ALL_PRESETS, ...SHAPE_PRESETS]) {
    const { model } = evaluatePart(presetParams(id));
    const obj = toOBJ(model);
    assert.ok(!/undefined|NaN/.test(obj), id);
    const count = surfaceTriangles(model, { caps: true }).length;
    assert.equal(toSTL(model).byteLength, 84 + 50 * count, id);
    // Two faces that share an edge run along it in opposite directions.
    const seen = new Set();
    for (const t of surfaceTriangles(model)) {
      for (let i = 0; i < 3; i++) {
        const edge = `${round(t[i])}>${round(t[(i + 1) % 3])}`;
        assert.ok(!seen.has(edge), `${id}: ${edge}`);
        seen.add(edge);
      }
    }
  }
});

test('parts with flat cheeks have both cheeks whole in 3D', () => {
  for (const id of ['elbow-90', 'elbow-45', 'square-elbow-radius', 'offset-curve']) {
    const { model } = evaluatePart(presetParams(id));
    const cheeks = {};
    for (const t of model.tris) {
      const z = new Set(t.v.map((i) => model.verts[i][2]));
      if (z.size === 1) cheeks[[...z][0]] = (cheeks[[...z][0]] || 0) + t.area;
    }
    const [a, b] = Object.values(cheeks);
    assert.ok(a > 0 && Math.abs(a - b) < 1e-6 * a, `${id}: ${a} and ${b}`);
  }
});
