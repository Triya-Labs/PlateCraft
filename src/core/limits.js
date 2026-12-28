/**
 * Design limits a shop can turn on: usual rules for bends, reducers and
 * branches. They differ by country and contract, so every one starts off, its
 * value can be changed, and it only ever warns.
 *
 * A shape says what it measures with `limits(model)`, by the ids below. See
 * docs/parts.md.
 *
 * @module core/limits
 */

/** `least` warns below the value, otherwise above it. */
export const LIMITS = [
  { id: 'rectBend', name: 'Rectangular elbow, least radius', unit: '× width', value: 1.5, min: 0.1, max: 10, least: true, says: 'centre line radius is', note: 'Centre line radius. Common in duct specifications.' },
  { id: 'roundBend', name: 'Round bend, least radius', unit: '× diameter', value: 1.5, min: 0.1, max: 10, least: true, says: 'centre line radius is', note: 'Centre line radius. SMACNA 1995 gives 0.6 to 1.5, rising with air speed.' },
  { id: 'miterCut', name: 'Miter cut, greatest angle', unit: '°', value: 22.5, min: 1, max: 45, says: 'miter cut is', note: 'Pressure pipe rules often change above 22.5°.' },
  { id: 'taper', name: 'Reducer, greatest taper', unit: '°', value: 30, min: 1, max: 120, says: 'taper is', note: 'Whole angle between opposite walls. One duct specification gives 30° narrowing and 20° widening.' },
  { id: 'branchSize', name: 'Round branch, greatest size', unit: '× main', value: 0.67, min: 0.1, max: 1, says: 'branch diameter is', note: 'Branch joined straight to a round main. SMACNA 1995 gives two-thirds.' },
  { id: 'branchAngle', name: 'Branch, greatest entry angle', unit: '°', value: 45, min: 15, max: 90, says: 'branch angle is', note: 'Angle between the branch and the main. 45° is common for airflow.' },
];

/** Starting settings: usual values, all off. */
export const defaultLimits = () => Object.fromEntries(LIMITS.map((l) => [l.id, { on: false, value: l.value }]));

/** Check settings from storage. Anything unreadable goes back to its starting value. */
export function cleanLimits(raw) {
  const out = defaultLimits();
  for (const { id, min, max } of LIMITS) {
    const r = raw && typeof raw === 'object' && Object.hasOwn(raw, id) ? raw[id] : null;
    if (!r || typeof r !== 'object') continue;
    if (typeof r.value === 'number' && r.value >= min && r.value <= max) out[id].value = r.value;
    out[id].on = r.on === true;
  }
  return out;
}

const show = (v, unit) => `${+v.toFixed(2)}${unit === '°' ? '' : ' '}${unit}`;

/** Warnings for what a shape measures, `{ [limit id]: value }`, against the limits that are on. */
export function limitWarnings(measured, limits) {
  if (!limits) return [];
  return LIMITS.flatMap((l) => {
    const v = measured?.[l.id], set = limits[l.id];
    if (!set?.on || !Number.isFinite(v)) return [];
    if (l.least ? v >= set.value - 1e-6 : v <= set.value + 1e-6) return [];
    return [{ level: 'warn', limit: l.id, text: `The ${l.says} ${show(v, l.unit)}. Your limit is ${show(set.value, l.unit)}.` }];
  });
}

/** Greatest whole angle between opposite walls of a reducer, in degrees, from its two end rings. */
export function taperOf({ base, top }) {
  if (!base?.length || !top?.length) return NaN;
  const span = (pts, k) => [Math.min(...pts.map((p) => p[k])), Math.max(...pts.map((p) => p[k]))];
  const rise = Math.abs(top.reduce((s, p) => s + p[2], 0) / top.length - base.reduce((s, p) => s + p[2], 0) / base.length);
  return Math.max(...[0, 1].map((k) => {
    const [a0, a1] = span(base, k), [b0, b1] = span(top, k);
    return (Math.abs(Math.atan2(b1 - a1, rise) - Math.atan2(b0 - a0, rise)) * 180) / Math.PI;
  }));
}
