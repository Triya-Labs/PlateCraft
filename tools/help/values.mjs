/** Numbers quoted in the help, worked out by the app's own engine. */

import { evaluatePart } from '../../src/parts/evaluate.js';
import { buildMiter, developMiter } from '../../src/core/miter.js';
import { presetParams } from '../../src/core/presets.js';

/** The part made in "Make your first part". Also used by the screenshots. */
export const FIRST_PART = {
  ...presetParams('square-round'),
  base: { kind: 'rect', x: 600, y: 600, radius: [0, 0, 0, 0] },
  top: { kind: 'circle', d: 400 },
  height: 400, thickness: 1.2, pieces: 1, sizeRef: 'mean',
};

export function miterExample() {
  const model = buildMiter(presetParams('miter-90-5'));
  return { model, dev: developMiter(model) };
}

const one = evaluatePart(FIRST_PART);
const two = evaluatePart({ ...FIRST_PART, pieces: 2 });
const { dev } = miterExample();
const end = dev.pieces[0];

function ordinates() {
  // The curve is the same on both sides of heel and throat, but a marker reads
  // straight across the sheet, so every line is listed.
  const rows = end.marks.map((m) => `<tr><td>${m.n}</td><td>${(m.x - end.bounds.minx).toFixed(0)}</td><td>${(m.hi - end.bounds.miny).toFixed(0)}</td></tr>`);
  return `<table class="num"><tr><th>Line</th><th>From left (mm)</th><th>Up (mm)</th></tr>${rows.join('')}</table>`;
}

const channel = evaluatePart(presetParams('profile-channel'));

export const VALUES = {
  channelW: channel.flats[0].bounds.w.toFixed(1),
  firstW: one.flats[0].bounds.w.toFixed(0),
  firstH: one.flats[0].bounds.h.toFixed(0),
  firstKg: one.model.metrics.weight.toFixed(1),
  first2W: two.flats[0].bounds.w.toFixed(0),
  first2H: two.flats[0].bounds.h.toFixed(0),
  miterGirth: end.bounds.w.toFixed(0),
  miterTable: ordinates(),
};
