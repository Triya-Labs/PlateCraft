/**
 * DXF R12 (AC1009) ASCII writer.
 *
 * R12 is chosen on purpose: every CAD, CAM, nesting and plasma/laser controller
 * still reads it without complaint, and it has no unit ambiguity once
 * $INSUNITS is set to millimetres. Dimensions are written as real geometry
 * (lines, solid arrow heads, text) rather than DIMENSION entities, so nothing
 * depends on the receiving system's dimension styles.
 *
 * @module export/dxf
 */

import { LAYER_STYLE } from '../draw/drawing.js';

/** Scale and number of decimals for the file being written. */
let out = { k: 1, dp: 4, layer: (l) => l };
const n = (v) => (Number.isFinite(v) ? v * out.k : 0).toFixed(out.dp);
/** Angles and other values that do not change with the unit. */
const raw = (v) => (Number.isFinite(v) ? v : 0).toFixed(4);

/**
 * @param {import('../draw/drawing.js').Drawing} dw
 * @param {object} [opts]
 * @param {'mm'|'in'} [opts.unit] drawing unit; the drawing itself is always in mm
 * @param {string} [opts.note] first line of the file, for whoever opens it
 * @param {Object<string,string>} [opts.layerNames] rename layers in the file
 * @param {boolean} [opts.onlyUsedLayers] declare only the layers that hold something
 * @returns {string} DXF text
 */
export function toDXF(dw, opts = {}) {
  const inch = opts.unit === 'in';
  const rename = opts.layerNames || {};
  out = { k: inch ? 1 / 25.4 : 1, dp: inch ? 6 : 4, layer: (l) => rename[l] || l };
  const ents = [];
  for (const p of dw.prims) ents.push(...entity(p));
  const b = dw.bounds();

  const L = [];
  L.push('999', sanitize(opts.note || `OET Duct Transitions - true scale flat pattern (${inch ? 'inch' : 'mm'})`));
  L.push('0', 'SECTION', '2', 'HEADER');
  L.push('9', '$ACADVER', '1', 'AC1009');
  L.push('9', '$INSUNITS', '70', inch ? '1' : '4'); // 1 = inches, 4 = millimetres
  L.push('9', '$MEASUREMENT', '70', inch ? '0' : '1');
  L.push('9', '$EXTMIN', '10', n(b.minx), '20', n(b.miny), '30', '0.0');
  L.push('9', '$EXTMAX', '10', n(b.maxx), '20', n(b.maxy), '30', '0.0');
  L.push('0', 'ENDSEC');

  L.push('0', 'SECTION', '2', 'TABLES');
  L.push('0', 'TABLE', '2', 'LTYPE', '70', '3');
  L.push('0', 'LTYPE', '2', 'CONTINUOUS', '70', '0', '3', 'Solid line', '72', '65', '73', '0', '40', '0.0');
  L.push('0', 'LTYPE', '2', 'DASHED', '70', '0', '3', '__ __ __ __', '72', '65', '73', '2', '40', '9.0', '49', '6.0', '49', '-3.0');
  L.push('0', 'LTYPE', '2', 'CENTER', '70', '0', '3', '____ _ ____', '72', '65', '73', '4', '40', '32.0', '49', '20.0', '49', '-4.0', '49', '4.0', '49', '-4.0');
  L.push('0', 'ENDTAB');

  const used = new Set(dw.prims.map((p) => p.layer || 'CUT'));
  const layers = Object.keys(LAYER_STYLE).filter((l) => !opts.onlyUsedLayers || used.has(l));
  L.push('0', 'TABLE', '2', 'LAYER', '70', String(layers.length));
  for (const name of layers) {
    const s = LAYER_STYLE[name];
    const lt = s.dash === 'dashed' ? 'DASHED' : s.dash === 'center' ? 'CENTER' : 'CONTINUOUS';
    L.push('0', 'LAYER', '2', out.layer(name), '70', '0', '62', String(s.color), '6', lt);
  }
  L.push('0', 'ENDTAB');
  L.push('0', 'TABLE', '2', 'STYLE', '70', '1');
  L.push('0', 'STYLE', '2', 'STANDARD', '70', '0', '40', '0.0', '41', '1.0', '50', '0.0', '71', '0', '42', '2.5', '3', 'txt', '4', '');
  L.push('0', 'ENDTAB');
  L.push('0', 'ENDSEC');

  L.push('0', 'SECTION', '2', 'ENTITIES', ...ents, '0', 'ENDSEC');
  L.push('0', 'EOF');
  return L.join('\r\n');
}

function entity(p) {
  const layer = out.layer(p.layer || 'CUT');
  switch (p.t) {
    case 'line':
      return ['0', 'LINE', '8', layer, '10', n(p.a[0]), '20', n(p.a[1]), '30', '0.0', '11', n(p.b[0]), '21', n(p.b[1]), '31', '0.0'];
    case 'poly': {
      const e = ['0', 'POLYLINE', '8', layer, '66', '1', '70', p.closed ? '1' : '0', '10', '0.0', '20', '0.0', '30', '0.0'];
      const pts = p.closed && samePt(p.pts[0], p.pts[p.pts.length - 1]) ? p.pts.slice(0, -1) : p.pts;
      for (const q of pts) {
        e.push('0', 'VERTEX', '8', layer, '10', n(q[0]), '20', n(q[1]), '30', '0.0');
        if (q[2]) e.push('42', q[2].toFixed(8));   // true arc to the next point
      }
      e.push('0', 'SEQEND', '8', layer);
      return e;
    }
    case 'circle':
      return ['0', 'CIRCLE', '8', layer, '10', n(p.c[0]), '20', n(p.c[1]), '30', '0.0', '40', n(p.r)];
    case 'arc':
      return ['0', 'ARC', '8', layer, '10', n(p.c[0]), '20', n(p.c[1]), '30', '0.0', '40', n(p.r), '50', raw(p.a0), '51', raw(p.a1)];
    case 'solid': {
      const q = p.pts;
      const d = [q[0], q[1], q[2], q[2]];
      return ['0', 'SOLID', '8', layer,
        '10', n(d[0][0]), '20', n(d[0][1]), '30', '0.0',
        '11', n(d[1][0]), '21', n(d[1][1]), '31', '0.0',
        '12', n(d[2][0]), '22', n(d[2][1]), '32', '0.0',
        '13', n(d[3][0]), '23', n(d[3][1]), '33', '0.0'];
    }
    case 'text': {
      const just = p.anchor === 'start' ? 0 : p.anchor === 'end' ? 2 : 1;
      const e = ['0', 'TEXT', '8', layer, '10', n(p.p[0]), '20', n(p.p[1]), '30', '0.0',
        '40', n(p.h), '1', sanitize(p.s), '50', raw(p.rot || 0), '7', 'STANDARD', '72', String(just)];
      if (just !== 0) e.push('11', n(p.p[0]), '21', n(p.p[1]), '31', '0.0');
      return e;
    }
    default: return [];
  }
}

const samePt = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9;
/** DXF R12 text is single-line ASCII; strip anything that would break a group. */
const sanitize = (s) => String(s).replace(/[\r\n]+/g, ' ').replace(/[^\x20-\x7E]/g, (c) => ({ '°': 'DEG', 'Ø': 'DIA ', '−': '-', '×': 'x', '·': '-', '—': '-', '–': '-', 'θ': 'THETA', 'α': 'ALPHA', '″': '"', '′': '\'', '²': '2', '³': '3' }[c] || '?'));
