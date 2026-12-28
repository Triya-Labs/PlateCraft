/** What a shop has to allow for is said on the part and on every sheet it works from. */
import test from 'node:test';
import assert from 'node:assert/strict';

import { evaluatePart, patternSheet } from '../src/parts/evaluate.js';
import { findKind, PARTS } from '../src/parts/index.js';
import { presetParams } from '../src/core/presets.js';
import { markoutPDF } from '../src/output/markout.js';
import { templatePDF } from '../src/output/print.js';
import { renderSVG, PALETTES } from '../src/render/svg.js';

const part = (mode, joints, own = {}, t = 2) => evaluatePart({ mode, [mode]: { ...findKind(mode).defaults, ...own }, thickness: t, density: 7850, allowance: 0, bend: { radius: t, k: 0.44 }, joints });
const said = (r, words) => r.issues.some((w) => w.level === 'warn' && words.test(w.text));
const textOf = (pdf) => pdf.pages.map((p) => p.ops.join('\n')).join('\n').match(/<([0-9a-f]*)> Tj/g).map((m) => Buffer.from(m.slice(1, -4), 'hex').toString('latin1')).join(' ');
const STRIPS = /Strips for laps, locks and flanges/, GAP = /weld gap of 3 mm at a square corner opens to about 2\.1 mm/;

test('laps and locks on corners say that the fold is not allowed for', () => {
  for (const type of ['lap', 'grooved', 'pittsburgh', 'each']) assert.ok(said(part('duct', { seam: { type, size: 10, size2: 8 } }), STRIPS), type);
  assert.ok(said(part('cylinder', { seam: { type: 'grooved', size: 6 } }), STRIPS), 'a lock is folded on any seam');
  assert.ok(said(part('cylinder', { end1: { type: 'flange', size: 25 } }), STRIPS), 'so is a flange');
  // A lap on a rolled seam and a slip end stay flat.
  assert.ok(!said(part('cylinder', { seam: { type: 'lap', size: 10 }, end1: { type: 'lap', size: 30 } }), STRIPS));
  assert.ok(!said(part('duct'), STRIPS));
});

test('a weld gap on a square corner says what it opens to', () => {
  const gap = { seam: { type: 'gap', size: 3 } };
  for (const mode of ['duct', 'hopper', 'elbow', 'rectY']) assert.ok(said(part(mode, gap), GAP), mode); // 3 / √2
  for (const mode of ['cylinder', 'cone', 'cricket']) assert.ok(!said(part(mode, gap), /weld gap/), mode);
  const p = presetParams('rr-straight');
  assert.ok(said(evaluatePart({ ...p, joints: gap }), GAP));
});

test('approximate patterns and angled joints say so on the part', () => {
  assert.ok(said(part('dome'), /cannot be flattened exactly/));
  assert.ok(said(part('flight'), /cannot be flattened exactly/));
  assert.ok(said(part('ypiece', undefined, {}, 8), /Bevel the edges/));
  assert.ok(part('duct').issues.some((w) => /K 0\.44\. Confirm it/.test(w.text)));
});

test('the sheets repeat it', () => {
  const p = presetParams('miter-rect-90-5');
  Object.assign(p, { thickness: 8, joints: { seam: { type: 'grooved', size: 10 } } });
  p.miter.pieces = 2;
  for (const r of [evaluatePart(p), part('duct', { seam: { type: 'lap', size: 20 } })]) {
    const svg = renderSVG(patternSheet(r), { palette: PALETTES.light, responsive: false });
    assert.match(svg, /ALLOW FOR THE METAL ITS BEND USES/);
    for (const pdf of [markoutPDF([{ flat: r.flats[0], plan: null }]), templatePDF([r.flats[0]]).pdf]) assert.match(textOf(pdf), /Strips for laps, locks/);
  }
  assert.match(renderSVG(patternSheet(evaluatePart(p)), { palette: PALETTES.light }), /PLATES OVERLAP BY UP TO 4\.0 mm/);
});

test('kinds with corner seams are marked, so their joints get the advice', () => {
  for (const d of PARTS) {
    const p = presetParams(d.presets?.[0]?.id ?? 'rr-straight');
    if ((d.edges?.(p) || []).some((e) => /corner seam/i.test(e.name))) assert.ok(d.cornerSeams?.(p), d.id);
  }
});
