/**
 * What every flat-part shape shares: reading inputs, thickness, totals.
 * @module core/shapes/common
 */

import { flatWeight } from '../flat.js';
import { finish } from '../flat/piece.js';
import { materialWarnings } from '../miter.js';

export const rad = (d) => (d * Math.PI) / 180;
export const deg = (r) => (r * 180) / Math.PI;

/** What to add to an entered diameter or width to reach the mid-thickness size. */
export const toMean = (ref, t) => ({ id: t, od: -t }[ref] ?? 0);
/** What to add to an entered width to reach the inside size. */
export const toInside = (ref, t) => ({ mean: -t, od: -2 * t }[ref] ?? 0);

export const err = (text, field) => ({ level: 'error', text, ...(field ? { field } : {}) });
export const warn = (text, field) => ({ level: 'warn', text, ...(field ? { field } : {}) });
export const info = (text) => ({ level: 'info', text });
export const failed = (warnings) => warnings.some((w) => w.level === 'error');

/**
 * Read the shape's numbers and report blank or impossible ones. Nothing is
 * replaced by a default: a blank field stops the pattern.
 * @param {object} raw params[id]
 * @param {string} id
 * @param {Record<string, [string, number, number]>} rules key → [label, lowest, highest];
 *        a lowest of 0 means more than zero, use -0 to allow zero itself
 */
export function readNumbers(raw, id, rules) {
  const v = { ...raw }, warnings = [];
  for (const [key, [label, lo, hi]] of Object.entries(rules)) {
    const x = raw?.[key];
    const n = x === '' || x === null || x === undefined || typeof x === 'boolean' ? NaN : Number(x);
    v[key] = n;
    const field = `${id}.${key}`;
    if (!Number.isFinite(n)) warnings.push(err(`${label} is blank.`, field));
    else if (Object.is(lo, 0) && n <= 0) warnings.push(err(`${label} must be more than zero.`, field));
    else if (n < lo || n > hi) warnings.push(err(`${label} must be between ${lo + 0} and ${hi}.`, field));
  }
  return { v, warnings };
}

/** Problems with the shared metal and bend inputs. */
export function metalChecks(params, folds) {
  const out = materialWarnings(params);
  if (folds) {
    const { radius, k } = params.bend || {};
    const r = radius === undefined ? 0 : radius, kf = k === undefined ? 0.44 : k;
    if (r === '' || !Number.isFinite(Number(r)) || Number(r) < 0) out.push(err('Inside bend radius must be zero or more.', 'bend.radius'));
    if (kf === '' || !Number.isFinite(Number(kf)) || Number(kf) < 0 || Number(kf) > 1) out.push(err('K-factor must be between 0 and 1.', 'bend.k'));
  }
  return out;
}

/** The model every screen and export reads. `raws` are the undressed patterns. */
export function shapeModel(kind, params, { raws = [], mesh = null, warnings = [], data = {}, base = [], top = [], solid = false }) {
  let dev = { pieces: [], ok: false };
  if (!failed(warnings)) {
    const { thickness, density } = params;
    dev = finish(raws, { thickness: Number(thickness) || 0, density: Number(density) || 0 });
    for (const p of dev.pieces) if (!p.ok) warnings.push(err(`${p.name}: ${p.problem}`));
    if (failed(warnings)) dev = { pieces: dev.pieces, ok: false };
  }
  const total = (f) => dev.pieces.reduce((s, p) => s + f(p) * p.qty, 0);
  const areaM2 = total((p) => p.area) / 1e6;
  const weight = total(flatWeight) * (1 + (Number(params.allowance) || 0) / 100);
  const { verts = [], tris = [], edgeKinds = new Map() } = mesh ? mesh.done() : {};
  return {
    kind, params, verts, tris, edgeKinds, base, top, solid, warnings, data, dev,
    metrics: { areaM2, weight, triangleCount: tris.filter((t) => !t.degenerate).length },
  };
}

export const developShape = (model) => (failed(model.warnings) ? { pieces: [], ok: false } : model.dev);
