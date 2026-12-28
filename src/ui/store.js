/**
 * What the app remembers, and the current part's geometry.
 *
 * `saved` survives a reload; `view` lasts as long as the page. Screens change
 * the part only through `edit`, so undo always works.
 *
 * @module ui/store
 */

import { cleanParams } from '../core/params.js';
import { presetParams } from '../core/presets.js';
import { formatLength, formatWeight, entryUnit, isImperial, LENGTH_UNITS, WEIGHT_UNITS } from '../core/units.js';
import { cleanLimits, defaultLimits } from '../core/limits.js';
import { kindOf } from '../parts/index.js';
import { evaluatePart } from '../parts/evaluate.js';

const KEY = 'oet.fab.v1';
const OLD_KEY = 'oet.duct.job'; // the single part kept by version 1.1 and earlier

export const saved = {
  length: 'mm',
  weight: 'kg',
  sheet: [2500, 1250],
  ductPressure: 500, // Pa, for the shop's duct thickness table; negative is suction
  params: presetParams('rc-concentric'),
  marking: { step: 0, piece: 0, xy: false },
  exportDims: 'labels',
  exportNumbers: true,
  limits: defaultLimits(),
  jobId: '',
  partId: '', // the job's part being worked on, or '' for a loose one
  scope: 'part', // what Print or cut works on: 'part' or 'job'
};
saved.params.pieces = 1;

export const view = {
  stage: '3d', tab: 'size', pad: null, query: '', family: '',
  perCorner: { base: false, top: false },
  undo: [], redo: [],
  camera: null, flat: null,
};

export function resetViews() {
  view.camera = { ...kindOf(saved.params).camera, zoom: 1, x: 0, y: 0 };
  view.flat = { zoom: 1, x: 0, y: 0 };
}

/* ------------------------------------------------------------ remembering */

export function load() {
  let raw = null, old = null;
  try { raw = JSON.parse(localStorage.getItem(KEY)); old = JSON.parse(localStorage.getItem(OLD_KEY)); } catch { /* unreadable or private mode */ }
  if (raw) {
    if (LENGTH_UNITS.some((u) => u.id === raw.length)) saved.length = raw.length;
    if (WEIGHT_UNITS.some((u) => u.id === raw.weight)) saved.weight = raw.weight;
    if (Array.isArray(raw.sheet) && raw.sheet.length === 2 && raw.sheet.every((v) => v > 0)) saved.sheet = raw.sheet.map(Number);
    if (Number.isFinite(raw.ductPressure) && raw.ductPressure !== 0 && Math.abs(raw.ductPressure) <= 1e6) saved.ductPressure = raw.ductPressure;
    if (['none', 'labels', 'full'].includes(raw.exportDims)) saved.exportDims = raw.exportDims;
    saved.exportNumbers = raw.exportNumbers !== false;
    saved.limits = cleanLimits(raw.limits);
    for (const k of ['jobId', 'partId']) if (typeof raw[k] === 'string') saved[k] = raw[k];
    const m = raw.marking;
    if (m && Number.isInteger(m.step) && Number.isInteger(m.piece)) saved.marking = { step: Math.max(0, m.step), piece: Math.max(0, m.piece), xy: !!m.xy };
  }
  try { saved.params = cleanParams(raw?.params || old); } catch { /* first visit: keep the starting part */ }
  resetViews();
}

export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* private mode */ }
}

/* -------------------------------------------------------------- the part */

/** Start on a different part: a preset, a link, or `partId` from the job. */
export function openPart(params, partId = '') {
  saved.partId = partId;
  saved.scope = 'part';
  saved.params = structuredClone(params);
  saved.marking = { step: 0, piece: 0, xy: saved.marking.xy };
  Object.assign(view, { undo: [], redo: [], pad: null, tab: 'size', stage: '3d', perCorner: { base: false, top: false } });
  resetViews();
  save();
}

/** Remember the part as it is now, before a change. */
export function checkpoint() {
  view.undo.push(JSON.stringify(saved.params));
  if (view.undo.length > 100) view.undo.shift();
  view.redo = [];
}

let listener = null;
/** Called after every change to the current part. */
export const onPartChange = (fn) => { listener = fn; };

export function changed() {
  saved.marking.step = 0;
  saved.marking.piece = 0;
  save();
  listener?.();
}

/** Step back or forward through the changes. */
export function travel(from, to) {
  const last = view[from].pop();
  if (!last) return;
  view[to].push(JSON.stringify(saved.params));
  saved.params = JSON.parse(last);
  changed();
}

const cache = new Map();

/** The evaluated part, with `error` set when there is nothing to draw. */
export function geometry(params = saved.params) {
  const key = JSON.stringify([params, saved.limits]);
  if (cache.has(key)) return cache.get(key);
  const result = evaluatePart(params, { limits: saved.limits });
  const out = {
    ...result, params, kind: result.def || kindOf(params),
    error: result.issues.find((w) => w.level === 'error')?.text || '',
  };
  if (cache.size > 100) cache.clear();
  cache.set(key, out);
  return out;
}

/** Things worth checking that do not stop the part being made. */
export const cautions = ({ issues }) => issues.filter((w) => w.level === 'warn').map((w) => w.text);

const fitsSheet = ({ w, h }) => {
  const [L, W] = saved.sheet;
  return (w <= L && h <= W) || (h <= L && w <= W);
};
export const allFit = (flats) => flats.length > 0 && flats.every((f) => fitsSheet(f.bounds));
export const largestBlank = (flats) => flats.map((f) => f.bounds).reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a));

/** The smallest split that brings every blank onto the sheet, or 0. */
export function splitToFit(params) {
  return kindOf(params).splits(params).find((pieces) => {
    const g = geometry({ ...params, pieces });
    return !g.error && allFit(g.flats);
  }) || 0;
}

/* --------------------------------------------------------------- numbers */

/** The choice of units, as reports and sheets take it. */
export const units = () => ({ length: saved.length, weight: saved.weight });
export const len = (mm, dp = 0) => formatLength(mm, saved.length, dp);
export const weight = (kg, dp = 1) => formatWeight(kg, saved.weight, dp);

/** One inch of water gauge, in Pa. */
export const INCH_WATER = 249.089;

/** How a field's number is typed: label, size of one unit, and the ± step. */
export function fieldUnit(f) {
  if (f.unit === 'length') return entryUnit(saved.length);
  if (f.unit === 'thick') return isImperial(saved.length) ? { label: 'in', mm: 25.4, step: 0.005 } : { label: 'mm', mm: 1, step: 0.1 };
  if (f.unit === 'pressure') return isImperial(saved.length) ? { label: 'in. w.g.', mm: INCH_WATER, step: 0.5 } : { label: 'Pa', mm: 1, step: 50 };
  const step = { angle: 5, mm: 0.1, '%': 1, 'kg/m³': 10 }[f.unit] ?? 1;
  return { label: f.unit === 'angle' ? '°' : f.unit, mm: 1, step };
}

export function showField(f, value) {
  if (f.unit === 'length') return len(value, 1);
  if (f.unit === 'thick') return isImperial(saved.length) ? `${(value / 25.4).toFixed(4)}″` : `${+value.toFixed(3)} mm`;
  if (f.unit === 'angle') return `${+value.toFixed(1)}°`;
  if (f.unit === 'pressure') { const u = fieldUnit(f); return `${+(value / u.mm).toFixed(2)} ${u.label}`; }
  return `${+value.toFixed(2)} ${f.unit}`.trim();
}
