/**
 * From parameters to metal: the one call that screens, exports and jobs use.
 * It cleans the inputs, builds and develops the shape, applies joints, and
 * collects everything wrong with it.
 *
 * @module parts/evaluate
 */

import { cleanParams } from '../core/params.js';
import { mergeSame, flatWeight } from '../core/flat.js';
import { applyJoints, setFace } from '../core/joints.js';
import { addStiffening, isStiffening } from '../core/stiffen.js';
import { bendNote } from '../core/bend.js';
import { allowanceAdvice } from '../core/advice.js';
import { limitWarnings } from '../core/limits.js';
import { formatter } from '../core/units.js';
import { buildFlatSheet } from '../draw/flatSheet.js';
import { kindOf } from './index.js';

const FAILED = { level: 'error', text: 'This part could not be worked out. Check the sizes' };
const NO_DEV = { pieces: [], ok: false, seam: { cuts: [], stationName: '-' } };

const NOTHING = { pieces: 0, area: 0, weight: 0 };

/** What the whole part takes, from the blanks as cut. Area in mm², weight in kg. */
function totalsOf(flats, params) {
  const sum = (f) => flats.reduce((s, x) => s + f(x) * x.qty, 0);
  return { pieces: sum(() => 1), area: sum((x) => x.area), weight: sum(flatWeight) * (1 + (params.allowance || 0) / 100) };
}

/**
 * @param {Record<string, any>} raw parameters, possibly from outside
 * @param {{limits?: Record<string, {on:boolean, value:number}>}} [shop] the shop's design limits, see core/limits.js
 * @returns {Record<string, any>} `{ok, def, params, model, dev, flats, issues, totals}`
 *   `flats` is empty whenever an issue has level `error`. A flat that must not be cut has `ok: false`.
 */
export function evaluatePart(raw, { limits } = {}) {
  /** @type {Record<string, any>} */
  const out = { ok: false, def: null, params: null, model: null, dev: NO_DEV, flats: [], issues: [], totals: NOTHING };
  try {
    out.params = cleanParams(raw);
  } catch (err) {
    out.issues = [{ level: 'error', text: err.message }];
    return out;
  }
  const { params } = out;
  const def = kindOf(params);
  out.def = def;
  try {
    out.model = def.build(params);
    out.issues = [...out.model.warnings];
    if (out.issues.some((w) => w.level === 'error')) return out;
    out.issues.push(...limitWarnings(def.limits?.(out.model), limits));
    out.dev = def.develop(out.model);
    const plain = def.flats ? def.flats(out.model, out.dev) : out.dev.pieces;
    const flatWalls = def.stiffen?.(params);
    const net = flatWalls ? addStiffening(plain, params.stiffen, flatWalls === 'halved') : plain;
    if (net !== plain && !net.some((f) => f.marks.some(isStiffening))) out.issues.push({ level: 'info', text: 'No flat panel here is wide or long enough to stiffen with these settings' });
    out.issues.push(...allowanceAdvice(net, params, { corners: def.cornerSeams?.(params) }));
    const cut = applyJoints(net, params.joints, { thickness: params.thickness });
    out.flats = mergeSame(setFace(cut, params.faceUp));
    const advice = out.issues.filter((w) => w.print).map((w) => w.text);
    if (advice.length) out.flats = out.flats.map((f) => ({ ...f, advice }));
  } catch (err) {
    console.error(err);
    return { ...out, dev: NO_DEV, flats: [], issues: [...out.issues, FAILED] };
  }
  if (params.material) out.flats = out.flats.map((f) => ({ ...f, material: params.material }));
  out.totals = totalsOf(out.flats, params);
  if (!out.flats.length) out.issues.push(FAILED);
  for (const f of out.flats) if (!f.ok) out.issues.push({ level: 'warn', text: `${f.name}: ${f.problem}` });
  out.ok = out.flats.length > 0 && out.flats.every((f) => f.ok);
  return out;
}

/** The pattern sheet for an evaluated part. Options are those of buildFlatSheet. */
export function patternSheet(result, opts = {}) {
  const { def, params, model, dev, flats } = result;
  return buildFlatSheet(flats, {
    title: def.name(params),
    lines: [...(def.notes?.(model, dev, formatter(opts.units)) || []), ...(flats.some((f) => f.bent) ? [bendNote(params, formatter(opts.units))] : []),
      ...(flats[0]?.advice || []).map((s) => s.toUpperCase().replace(/(\d) MM\b/g, '$1 mm'))],
    ...opts,
  });
}

const seen = new WeakMap();

/**
 * Evaluate every part of a job. Parts whose parameters are the same object as
 * last time are not worked out again.
 *
 * @param {import('../core/job.js').Job} job
 * @returns {{ok:boolean, parts:object[], flats:object[], issues:object[], totals:object}}
 *   `parts` is the job's list with a `result` on each. `flats` holds every blank of the job, with `part` (the
 *   part's mark), a tag unique in the job and the quantity for the whole job.
 */
export function evaluateJob(job) {
  const out = { ok: job.parts.length > 0, parts: [], flats: [], issues: [], totals: { ...NOTHING } };
  for (const part of job.parts) {
    let result;
    if (part.problem) result = { ok: false, def: null, params: null, model: null, dev: NO_DEV, flats: [], issues: [{ level: 'error', text: part.problem }], totals: NOTHING };
    else {
      result = seen.get(part.params) || evaluatePart(part.params);
      seen.set(part.params, result);
    }
    out.parts.push({ ...part, result });
    out.ok &&= result.ok;
    out.issues.push(...result.issues.map((w) => ({ ...w, part: part.mark })));
    for (const f of result.flats) {
      out.flats.push({ ...f, part: part.mark, tag: result.flats.length > 1 ? `${part.mark}-${f.tag}` : part.mark, qty: f.qty * part.qty });
    }
    for (const k of Object.keys(out.totals)) out.totals[k] += result.totals[k] * part.qty;
  }
  return out;
}
