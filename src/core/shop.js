/**
 * The shop's own tables: metals, sheets in stock, usual joint sizes and duct
 * thicknesses. The
 * starting values can all be edited, and are kept under the setting `shop`.
 *
 * A gauge number means a different thickness in each system, so a gauge is
 * never shown or chosen without its thickness. Parts store only millimetres.
 *
 * @module core/shop
 */

const INCH = 25.4;
/** Weight of US sheet gauges 10 to 30 in ounces per square foot. */
const OUNCES = [90, 80, 70, 60, 50, 45, 40, 36, 32, 28, 24, 22, 20, 18, 16, 14, 12, 11, 10, 9, 8];
/** British Standard Wire Gauge 10 to 30, in thousandths of an inch. */
const SWG = [128, 116, 104, 92, 80, 72, 64, 56, 48, 40, 36, 32, 28, 24, 22, 20, 18, 16.4, 14.8, 13.6, 12.4];

/** Inches for a gauge from 10 to 30. */
const GAUGES = {
  // Sheet steel weighs 41.82 lb per square foot for each inch (Manufacturers' Standard).
  steel: { name: 'US steel gauge', inches: (n) => OUNCES[n - 10] / 669.12 },
  // Zinc adds 2.5 ounces per square foot to the steel gauge.
  galvanised: { name: 'US galvanised gauge', inches: (n) => (OUNCES[n - 10] + 2.5) / 669.12 },
  // The older US Standard, at 640 ounces per square foot for each inch.
  stainless: { name: 'US stainless gauge', inches: (n) => OUNCES[n - 10] / 640 },
  aluminium: { name: 'US aluminium gauge (AWG)', inches: (n) => 0.005 * 92 ** ((36 - n) / 39) },
  swg: { name: 'British gauge (SWG)', inches: (n) => SWG[n - 10] / 1000 },
};

export const GAUGE_SYSTEMS = Object.entries(GAUGES).map(([id, g]) => ({ id, name: g.name }));

/** Thickness in mm of a gauge from 10 to 30, or null. */
export function gaugeThickness(system, n) {
  const g = Object.hasOwn(GAUGES, system) ? GAUGES[system] : null;
  if (!g || !Number.isInteger(n) || n < 10 || n > 30) return null;
  return Math.round(g.inches(n) * INCH * 1000) / 1000;
}

/** Every gauge of a system, thick to thin: `{ gauge, thickness, label }`. The label always holds the thickness. */
export function gaugeList(system) {
  const out = [];
  for (let n = 10; n <= 30; n++) {
    const t = gaugeThickness(system, n);
    if (t !== null) out.push({ gauge: n, thickness: t, label: `${n} ga, ${t.toFixed(2)} mm, ${(t / INCH).toFixed(4)} in` });
  }
  return out;
}

/** The gauge a thickness is, or null when it is between gauges. */
export const gaugeOf = (system, thickness) => gaugeList(system).find((g) => Math.abs(g.thickness - thickness) < 0.006)?.gauge ?? null;

/** Starting tables. A fresh copy each time, so editing one never changes the next. */
export const defaultShop = () => ({
  materials: [
    { id: 'steel', name: 'Mild steel', density: 7850, gauge: 'steel' },
    { id: 'galvanised', name: 'Galvanised steel', density: 7850, gauge: 'galvanised' },
    { id: 'ss304', name: 'Stainless 304', density: 7930, gauge: 'stainless' },
    { id: 'ss316', name: 'Stainless 316', density: 8000, gauge: 'stainless' },
    { id: 'aluminium', name: 'Aluminium', density: 2700, gauge: 'aluminium' },
    { id: 'copper', name: 'Copper', density: 8960, gauge: '' },
    { id: 'brass', name: 'Brass', density: 8500, gauge: '' },
    { id: 'titanium', name: 'Titanium', density: 4510, gauge: '' },
  ],
  sheets: [
    { id: 's1', name: '2000 × 1000 mm', length: 2000, width: 1000 },
    { id: 's2', name: '2500 × 1250 mm', length: 2500, width: 1250 },
    { id: 's3', name: '3000 × 1500 mm', length: 3000, width: 1500 },
    { id: 's4', name: '8 × 4 ft', length: 2438.4, width: 1219.2 },
    { id: 's5', name: '10 × 4 ft', length: 3048, width: 1219.2 },
    { id: 's6', name: '10 × 5 ft', length: 3048, width: 1524 },
  ],
  /** The shop's usual sizes in mm, as `joints.seam.lap = { size: 25 }`. Empty until the shop enters one. */
  joints: {},
  /** Starting thickness of ducts by size and pressure. Empty: standards differ, so the shop enters its own. */
  ducts: [],
});

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const positive = (v, max) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max;

/**
 * Check shop tables from storage or a backup. Rows that cannot be read are
 * left out and named; a table that is missing gets its starting values.
 * @param {any} raw
 * @returns {{shop:{materials:object[], sheets:object[], joints:Record<string, any>, ducts:object[]}, problems:string[]}}
 */
export function cleanShop(raw) {
  const shop = defaultShop();
  const problems = [];
  if (!isObject(raw)) return { shop, problems };
  const table = (key, word, read) => {
    if (!Array.isArray(raw[key])) return;
    const ids = new Set();
    shop[key] = raw[key].flatMap((r) => {
      const name = isObject(r) && typeof r.name === 'string' ? r.name.trim().slice(0, 60) : '';
      const row = name && /^[\w-]{1,40}$/.test(r.id) && !ids.has(r.id) ? read(r) : null;
      if (!row) { problems.push(`${word} ${name || '(no name)'} could not be read and was left out`); return []; }
      ids.add(r.id);
      return [{ id: r.id, name, ...row }];
    });
  };
  table('materials', 'Metal', (r) => (positive(r.density, 30000)
    ? { density: r.density, gauge: Object.hasOwn(GAUGES, r.gauge) ? r.gauge : '' } : null));
  table('sheets', 'Sheet', (r) => (positive(r.length, 1e5) && positive(r.width, 1e5)
    ? { length: Math.max(r.length, r.width), width: Math.min(r.length, r.width) } : null));
  if (Array.isArray(raw.ducts)) {
    const ids = new Set();
    shop.ducts = raw.ducts.flatMap((r, i) => {
      const ok = isObject(r) && /^[\w-]{1,40}$/.test(r.id) && !ids.has(r.id) && ['round', 'rect'].includes(r.shape)
        && positive(r.size, 1e5) && positive(r.thickness, 200) && Number.isFinite(r.pressure) && r.pressure !== 0 && Math.abs(r.pressure) <= 1e6;
      if (!ok) { problems.push(`Duct thickness row ${i + 1} could not be read and was left out`); return []; }
      ids.add(r.id);
      return [{ id: r.id, shape: r.shape, material: typeof r.material === 'string' ? r.material.trim().slice(0, 60) : '', size: r.size, pressure: r.pressure, thickness: r.thickness }];
    });
  }
  if (isObject(raw.joints)) {
    for (const family of ['seam', 'joint', 'corner', 'end']) {
      if (!isObject(raw.joints[family])) continue;
      for (const [type, v] of Object.entries(raw.joints[family])) {
        if (!/^[a-z]{1,30}$/.test(type)) continue;
        if (!isObject(v) || !positive(v.size, 1000) || (v.size2 !== undefined && !positive(v.size2, 1000))) {
          problems.push(`The usual size of joint ${type} could not be read and was left out`);
          continue;
        }
        (shop.joints[family] ||= {})[type] = v.size2 === undefined ? { size: v.size } : { size: v.size, size2: v.size2 };
      }
    }
  }
  return { shop, problems };
}

/** Sheets a blank fits on, turned either way, smallest first. `margin` is kept clear on every edge. */
export function sheetsThatFit(sheets, bounds, margin = 0) {
  const long = Math.max(bounds.w, bounds.h) + 2 * margin, short = Math.min(bounds.w, bounds.h) + 2 * margin;
  return sheets.filter((s) => long <= s.length && short <= s.width).sort((a, b) => a.length * a.width - b.length * b.width);
}

/**
 * The shop's starting thickness for a duct, or null when no row covers it. This
 * is a suggestion to show with the row it came from, never a value to apply unasked.
 *
 * A row covers ducts up to its size and up to its pressure in Pa. Suction is
 * negative and only a suction row covers it, because standards treat it
 * separately. A row for the metal's own name comes before one for any metal, then the
 * smallest size, then the lowest pressure.
 *
 * @param {any[]} rows `shop.ducts`
 * @param {{shape:'round'|'rect', size:number, pressure:number, material?:string}} duct `size` is the diameter or the longer side in mm
 * @returns {any|null} the row, with its `thickness` in mm
 */
export function ductThickness(rows, { shape, size, pressure, material = '' }) {
  if (!(size > 0) || !Number.isFinite(pressure)) return null;
  const covers = (r) => r.shape === shape && size <= r.size && (!r.material || r.material === material)
    && Math.abs(pressure) <= Math.abs(r.pressure) && pressure * r.pressure >= 0;
  return rows.filter(covers).sort((a, b) => Number(!a.material) - Number(!b.material) || a.size - b.size
    || Math.abs(a.pressure) - Math.abs(b.pressure) || b.thickness - a.thickness)[0] || null;
}
