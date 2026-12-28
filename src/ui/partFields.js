/**
 * The inputs of the part screen: those of the part's own definition, with the
 * metal and joint inputs that are the same for every part.
 *
 * @module ui/partFields
 */

import { size, choice, list, heading, setPath, getPath } from '../parts/fields.js';
import { JOINT_TYPES } from '../core/joints.js';
import { STIFFEN, STIFFEN_TYPES } from '../core/stiffen.js';
import { gaugeList } from '../core/shop.js';
import { isImperial } from '../core/units.js';
import { saved, showField, geometry } from './store.js';
import { shopTables, metalOf } from './shop.js';

export const SHEET_FIELDS = [
  size('sheet.0', 'Sheet length', { min: 100, onSheet: true }),
  size('sheet.1', 'Sheet width', { min: 100, onSheet: true }),
];

/** The definition's tabs, and one for joints where the part has edges to join. */
export function tabsOf(kind) {
  if (!kind.edges) return kind.tabs;
  return [...kind.tabs.filter(([t]) => t !== 'metal'), ['joints', 'Joints'], ...kind.tabs.filter(([t]) => t === 'metal')];
}

export function fieldsOf(kind, params, tab, view) {
  if (tab === 'joints' && kind.edges) return jointFields(kind, params);
  const fields = kind.fields(params, tab, view);
  return tab === 'metal' ? metal(params, fields) : fields;
}

/* ------------------------------------------------------------------- metal */

function metal(params, fields) {
  const now = metalOf(params);
  const { materials } = shopTables();
  const names = materials.map((m) => [m.name, m.name]);
  if (!now) names.unshift(['', params.material || 'Other metal']);
  const thickness = { unit: 'thick', min: 0.05, max: 200 };
  const stock = fields.find((f) => f.type === 'choice' && f.key === 'thickness');
  const gauges = now?.gauge ? gaugeList(now.gauge) : [];
  return [
    list('material', 'Metal', names, {
      value: now?.name || '',
      apply(p, name) {
        const m = materials.find((x) => x.name === name);
        if (m) Object.assign(p, { material: m.name, density: m.density });
      },
    }),
    size('thickness', 'Thickness', thickness),
    ...(gauges.length ? [list('thickness', 'Gauge', [['', 'Not a gauge size'], ...gauges.map((g) => [g.thickness, g.label])], {
      value: gauges.find((g) => Math.abs(g.thickness - params.thickness) < 0.006)?.thickness ?? '',
      apply(p, t) { if (t !== '') p.thickness = t; },
    })] : []),
    ...(stock && !isImperial(saved.length) ? [stock] : []),
    size('density', 'Density', { min: 0, max: 30000, unit: 'kg/m³', also: (p) => { p.material = ''; } }),
    size('allowance', 'Extra weight for waste', { min: 0, max: 100, unit: '%' }),
    heading('Sheet you have'),
    { type: 'sheet', options: shopTables().sheets.map((s) => [s.length, s.width]) },
  ];
}

/* ------------------------------------------------------------------ joints */

const FACES = [['inside', 'Inside'], ['outside', 'Outside']];

function jointFields(kind, params) {
  const { flats } = geometry(params);
  const out = kind.edges(params).flatMap(({ id, name }) => {
    const family = JOINT_TYPES[id] ? id : 'end';
    const types = JOINT_TYPES[family], key = `joints.${id}`, now = getPath(params, key);
    const type = types.find((t) => t.id === now?.type) || types[0];
    return [
      list(`${key}.type`, name, types.map((t) => [t.id, t.name]), {
        value: type.id,
        apply(p, v) {
          if (v === 'none') { if (p.joints) delete p.joints[id]; return; }
          const usual = shopTables().joints[family]?.[v] || {};
          setPath(p, key, { type: v, size: usual.size || 0, size2: usual.size2 || 0 });
        },
        // The app never guesses an allowance, so ask for it straight away.
        then: (v) => (v === 'none' || shopTables().joints[family]?.[v] ? '' : `${key}.size`),
      }),
      ...(type.size ? [size(`${key}.size`, type.size, { min: 0, max: 1000, where: name })] : []),
      ...(type.size2 ? [size(`${key}.size2`, type.size2, { min: 0, max: 1000, where: name })] : []),
    ];
  });
  if (flats.some((f) => f.bent) || kind.fields(params, 'metal', {}).some((f) => f.key === 'bend.radius')) {
    out.push(
      heading('Bends'),
      size('bend.radius', 'Inside radius', { unit: 'thick', min: 0, max: 1000, zero: 'Same as metal' }),
      size('bend.k', 'K-factor', { min: 0.01, max: 1, unit: '' }),
    );
  }
  if (kind.stiffen?.(params)) {
    const type = params.stiffen?.type || 'none';
    out.push(
      heading('Stiffen flat panels'),
      choice('stiffen.type', STIFFEN_TYPES, {
        value: type, columns: 2,
        apply(p, v) { if (v === 'none') delete p.stiffen; else p.stiffen = { ...STIFFEN, ...p.stiffen, type: v }; },
      }),
      ...(type === 'none' ? [] : [size('stiffen.min', 'Only panels wider than', { min: 0 })]),
      ...(type === 'bead' || type === 'stiffener' ? [size('stiffen.spacing', 'No further apart than', { min: 1 })] : []),
    );
  }
  if (flats.length) out.push(heading('Face up as you mark and cut'), choice('faceUp', FACES, { value: flats[0].face }));
  return out;
}

/** What a field shows now: some work it out instead of reading one input. */
export const valueOf = (f, holder) => ('value' in f ? f.value : getPath(holder, f.key) ?? 0);
export const textOf = (f, holder) => { const v = valueOf(f, holder); return f.zero && !v ? f.zero : showField(f, v); };
