/**
 * Checks a parameter set that came from outside: a job file, a shared link or
 * an older saved job. Unknown keys are dropped and choices must be ones the app
 * offers. A setting that did not exist when the part was saved takes its
 * default, but a size that is missing or unreadable refuses the part: a
 * plausible wrong part is worse than none.
 *
 * What a shape accepts comes from its definition: `defaults`, `choices` and
 * `required` (sizes that must be present).
 *
 * @module core/params
 */

import { defaultParams } from './model.js';
import { STIFFEN_TYPES } from './stiffen.js';
import { SHAPE_KINDS } from './profiles.js';
import { findKind, kindOf } from '../parts/index.js';

const SHARED_CHOICES = { sizeRef: ['id', 'mean', 'od'], faceUp: ['inside', 'outside'] };
const TRANSITION_CHOICES = {
  ...SHARED_CHOICES,
  roundEnds: ['arc', 'chord'],
  diagonal: ['auto', 'forward', 'backward'],
  divisions: [8, 12, 16, 20, 24],
  pieces: [1, 2, 4],
};

const bad = (key) => new Error(`This part cannot be opened: its ${key} is missing or unreadable`);
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** A finite number, or an error naming the input. Never a guess. */
function num(v, key) {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw bad(key);
  return n;
}

function cleanShape(s, end) {
  if (!isObject(s) || !SHAPE_KINDS.includes(s.kind)) throw bad(`${end} opening`);
  const f = (k) => num(s[k], `${end} opening size`);
  switch (s.kind) {
    case 'circle': return { kind: s.kind, d: f('d') };
    case 'obround': return { kind: s.kind, x: f('x'), y: f('y') };
    case 'ellipse': return { kind: s.kind, dx: f('dx'), dy: f('dy') };
    default: {
      const r = Array.isArray(s.radius) ? s.radius : Array(4).fill(s.radius ?? 0);
      return { kind: s.kind, x: f('x'), y: f('y'), radius: [0, 1, 2, 3].map((i) => num(r[i], `${end} corner radius`)) };
    }
  }
}

/** Every key of `defaults`, read from `raw`. The default decides the type. */
function cleanOwn(raw, defaults, choices = {}, required = []) {
  const out = {};
  for (const [k, d] of Object.entries(defaults)) {
    const v = raw[k];
    if (v === undefined) {
      if (required.includes(k)) throw bad(k);
      out[k] = JSON.parse(JSON.stringify(d));
    } else if (choices[k]) out[k] = choices[k].includes(v) ? v : d;
    else if (typeof d === 'number') out[k] = num(v, k);
    else if (typeof d === 'boolean') out[k] = v === true;
    else if (typeof d === 'string') out[k] = String(v).slice(0, 200);
    else if (Array.isArray(d)) {
      if (!Array.isArray(v)) throw bad(k);
      const item = d[0];
      out[k] = v.slice(0, 500).map((x) => {
        if (!isObject(item)) return num(x, k);
        if (!isObject(x)) throw bad(k);
        return cleanOwn(x, item, choices, Object.keys(item));
      });
    } else if (isObject(d)) {
      if (!isObject(v)) throw bad(k);
      out[k] = cleanOwn(v, d, choices);
    }
  }
  return out;
}

const NAME = /^[a-z]\w{0,30}$/i;
const UNSAFE = ['constructor', 'prototype', 'hasOwnProperty', 'toString', 'valueOf'];

/** Plain settings of any shape: numbers, short words and yes/no, up to two levels deep. */
function cleanSettings(raw, key, depth = 2) {
  if (!isObject(raw)) throw bad(key);
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!NAME.test(k) || UNSAFE.includes(k)) continue;
    if (typeof v === 'number') out[k] = num(v, key);
    else if (typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string' && NAME.test(v)) out[k] = v;
    else if (isObject(v) && depth > 1) out[k] = cleanSettings(v, key, depth - 1);
    else if (v !== undefined) throw bad(key);
  }
  return out;
}

/**
 * @param {Record<string, any>} raw anything parsed from JSON
 * @returns {Record<string, any>} a full, safe parameter set
 * @throws {Error} with a message for the user when the part cannot be trusted
 */
export function cleanParams(raw) {
  if (!isObject(raw)) throw new Error('This is not a saved part');
  if (raw.mode !== undefined && !findKind(raw.mode)) {
    throw new Error('This part was made with a newer version of the app, or is damaged');
  }
  const def = kindOf(raw);
  const { miter, base, top, mode, ...flat } = defaultParams(); // eslint-disable-line no-unused-vars
  const shared = {};
  if (raw.joints !== undefined) shared.joints = cleanSettings(raw.joints, 'joints');
  if (isObject(raw.stiffen) && raw.stiffen.type !== 'none' && STIFFEN_TYPES.some(([t]) => t === raw.stiffen.type)) shared.stiffen = cleanSettings(raw.stiffen, 'stiffening');
  if (raw.faceUp !== undefined && SHARED_CHOICES.faceUp.includes(raw.faceUp)) shared.faceUp = raw.faceUp;
  const required = ['thickness', 'density'];
  // The metal's name, for the BOM and labels. Weight always comes from the density.
  if (typeof raw.material === 'string' && raw.material.trim()) shared.material = raw.material.trim().slice(0, 60);

  if (def.id !== 'transition' && def.id !== 'miter') {
    if (!isObject(raw[def.id])) throw bad('sizes');
    const { thickness, density, allowance, sizeRef, bend } = flat;
    return {
      mode: def.id,
      [def.id]: cleanOwn(raw[def.id], def.defaults, def.choices, def.required),
      ...cleanOwn(raw, { thickness, density, allowance, sizeRef, bend }, SHARED_CHOICES, required),
      ...shared,
    };
  }

  // The two original shapes share one object, so that switching keeps both.
  const bend = def.id === 'miter';
  if (bend && !isObject(raw.miter)) throw bad('sizes');
  const section = raw.miter?.section === 'rect' ? ['w', 'h'] : ['d'];
  /** @type {Record<string, any>} */
  const p = {
    mode: def.id,
    ...cleanOwn(raw, flat, TRANSITION_CHOICES, bend ? required : [...required, 'height']),
    miter: isObject(raw.miter) || bend
      ? cleanOwn(raw.miter, miter, findKind('miter').choices, bend ? [...section, 'radius', 'angle', 'pieces'] : [])
      : miter,
    base: bend && !raw.base ? base : cleanShape(raw.base, 'bottom'),
    top: bend && !raw.top ? top : cleanShape(raw.top, 'top'),
    ...shared,
  };
  p.seamStation = ((Math.round(p.seamStation) % 8) + 8) % 8;
  return p;
}
