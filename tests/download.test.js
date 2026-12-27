import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileStem } from '../src/export/download.js';
import { defaultParams } from '../src/core/model.js';
import { evaluatePart } from '../src/parts/evaluate.js';
import { PARTS } from '../src/parts/index.js';
import { collect } from '../src/ui/outputs.js';

test('every shape gets a file name that any system accepts, and a different size a different one', () => {
  for (const d of PARTS) {
    const params = { ...defaultParams(), mode: d.id, ...(d.defaults ? { [d.id]: d.defaults } : {}) };
    const stem = fileStem(evaluatePart(params).model);
    assert.match(stem, /^[\w.-]{4,150}$/, d.id);
    assert.equal(collect([{ params, qty: 1, name: '' }]).stem, stem);
    const key = d.defaults && (d.required || []).find((k) => typeof d.defaults[k] === 'number');
    if (key) assert.notEqual(fileStem({ params: { ...params, [d.id]: { ...d.defaults, [key]: d.defaults[key] + 10 } } }), stem, d.id);
  }
});
