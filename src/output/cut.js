/**
 * Clean cut files: closed outlines at true size and nothing else, unless fold
 * marks or part tags are asked for. Each kind of line has its own layer.
 *
 * Kerf is left to the cutting software. A hand torch has none, so an outward
 * offset can be asked for; the file then says so in its name, in its first
 * line and in its layer name, so nobody corrects twice.
 *
 * @module output/cut
 */

import { Drawing } from '../draw/drawing.js';
import { toDXF } from '../export/dxf.js';
import { bulgeArc } from '../core/flat.js';
import { flattenRing, ringBounds, windRing, cleanRing, offsetRing, mirrorPart } from './flat.js';

/** Starting gap between parts for each method (mm). Always editable. */
export const CUT_METHODS = [
  { id: 'laser', name: 'Laser', gap: 5 },
  { id: 'plasma', name: 'CNC plasma', gap: 10 },
  { id: 'waterjet', name: 'Waterjet', gap: 5 },
  { id: 'oxyfuel', name: 'Oxy-fuel (gas)', gap: 15 },
  { id: 'router', name: 'Router or milling', gap: 15 },
  { id: 'hand', name: 'Hand torch or grinder', gap: 15, manual: true },
];

export const FOLD_MARKS = ['none', 'ticks', 'lines'];

export function defaultCutOptions() {
  return {
    method: 'laser',
    unit: 'mm',        // 'mm' | 'in'
    folds: 'none',     // 'none' | 'ticks' (short marks at each end) | 'lines'
    marks: false,      // layout lines that are not folded
    tags: false,       // part tag as text
    copies: false,     // repeat each part by its quantity
    gap: null,         // mm between parts; null takes the method's
    kerf: 0,           // mm; hand cutting only, the outline grows by half of it
  };
}

const TICK = 12;       // mm

/** Never closer than the plate is thick: heat and pierce marks spread. */
export function gapFor(opts, parts) {
  if (opts.gap !== null && opts.gap !== '' && Number(opts.gap) >= 0) return Number(opts.gap);
  const m = CUT_METHODS.find((x) => x.id === opts.method) || CUT_METHODS[0];
  return Math.max(m.gap, ...parts.map((p) => p.thickness));
}

const kerfOf = (o) => (CUT_METHODS.find((m) => m.id === o.method)?.manual ? Math.max(0, Number(o.kerf) || 0) : 0);

/** One part as cut geometry, in its own coordinates. Throws when it must not be cut. */
export function cutPart(part, opts = {}) {
  const o = { ...defaultCutOptions(), ...opts };
  if (part.problem) throw new Error(`${part.tag}: ${part.problem}`);
  const grow = kerfOf(o) / 2;
  const ring = (r, ccw) => {
    const c = cleanRing(windRing(r, ccw));
    if (!grow) return c;
    const g = offsetRing(c, grow);
    if (!g) throw new Error(`${part.tag}: the shape has corners too tight for a ${kerfOf(o)} mm kerf. Enter a smaller kerf.`);
    return g;
  };
  const dw = new Drawing(part.tag);
  // Holes first: once the outline is cut the part can move.
  for (const h of part.holes) dw.poly(ring(h, false), 'CUT', true);
  dw.poly(ring(part.outline, true), 'CUT', true);
  if (o.folds !== 'none') {
    for (const f of part.folds) {
      const L = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]);
      if (o.folds === 'lines' || L <= TICK * 2) { dw.line(f.a, f.b, 'BEND'); continue; }
      const u = [((f.b[0] - f.a[0]) / L) * TICK, ((f.b[1] - f.a[1]) / L) * TICK];
      dw.line(f.a, [f.a[0] + u[0], f.a[1] + u[1]], 'BEND');
      dw.line([f.b[0] - u[0], f.b[1] - u[1]], f.b, 'BEND');
    }
  }
  if (o.marks) for (const m of part.marks) dw.line(m.a, m.b, 'MARK');
  if (o.tags) {
    const spot = roomiest(part);
    const text = `${part.tag}${part.qty > 1 && !o.copies ? ` x${part.qty}` : ''}`;
    const h = Math.min(25, spot.room * 0.5, (spot.width * 0.8) / (text.length * 0.7));
    if (h >= 2) dw.text([spot.p[0], spot.p[1] - h / 2], text, h, { layer: 'TEXT' });
  }
  return dw;
}

/** The widest clear spot across the part, for its tag. */
export function roomiest(part) {
  const rings = [part.outline, ...part.holes].map((r) => flattenRing(r));
  const b = ringBounds(part.outline);
  let best = { p: [b.minx + b.w / 2, b.miny + b.h / 2], room: 0, width: 0 };
  const across = (y) => {
    const xs = [];
    for (const r of rings) {
      for (let i = 0; i < r.length; i++) {
        const p = r[i], q = r[(i + 1) % r.length];
        if ((p[1] > y) !== (q[1] > y)) xs.push(p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0]));
      }
    }
    return xs.sort((x, z) => x - z);
  };
  const N = 24, step = b.h / N;
  for (let k = 1; k < N; k++) {
    const y = b.miny + step * k;
    const xs = across(y);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const width = xs[i + 1] - xs[i];
      const room = Math.min(width, b.h * Math.min(k, N - k) / N * 2);
      if (Math.min(width, room * 4) > Math.min(best.width, best.room * 4)) best = { p: [(xs[i] + xs[i + 1]) / 2, y], room, width };
    }
  }
  return best;
}

/** Every part laid out in rows with the method's gap between them. */
export function cutLayout(parts, opts = {}) {
  const o = { ...defaultCutOptions(), ...opts };
  const gap = gapFor(o, parts);
  const items = [];
  for (const part of parts) {
    const add = (p, times) => {
      if (times < 1) return;
      const dw = cutPart(p, o);
      const rings = dw.prims.filter((q) => q.layer === 'CUT').map((q) => ringBounds(q.pts));
      const b = rings.reduce((a, c) => (c.w * c.h > a.w * a.h ? c : a));
      for (let i = 0; i < times; i++) items.push({ dw, b });
    };
    const other = o.copies && part.hand === 'pair' ? Math.floor(part.qty / 2) : 0;
    add(part, o.copies ? part.qty - other : 1);
    add(mirrorPart(part), other);
  }
  const total = items.reduce((s, it) => s + (it.b.w + gap) * (it.b.h + gap), 0);
  const limit = Math.max(...items.map((it) => it.b.w), Math.sqrt(total) * 1.4);
  const sheet = new Drawing('cut');
  let x = 0, y = 0, rowH = 0;
  for (const { dw, b } of items) {
    if (x > 0 && x + b.w > limit) { x = 0; y += rowH + gap; rowH = 0; }
    sheet.merge(dw, x - b.minx, y - b.miny);
    x += b.w + gap;
    rowH = Math.max(rowH, b.h);
  }
  return sheet;
}

/** What the file must say about itself. */
function describe(o) {
  const kerf = kerfOf(o);
  return {
    kerf,
    note: kerf
      ? `CUT LINE MOVED OUT ${(kerf / 2).toFixed(2)} mm FOR A ${kerf} mm KERF - DO NOT CORRECT FOR KERF AGAIN`
      : 'TRUE SIZE - SET KERF IN THE CUTTING SOFTWARE',
    layers: kerf ? { CUT: 'CUT_KERF_ADDED' } : {},
    suffix: `${kerf ? `-kerf${String(kerf).replace('.', 'p')}mm-added` : ''}-${o.unit}`,
  };
}

/** A cut drawing as a DXF or SVG file. */
export function writeCut(dw, format, opts = {}) {
  const o = { ...defaultCutOptions(), ...opts };
  const d = describe(o);
  if (format === 'svg') return cutSVG(dw, o, d);
  return toDXF(dw, { unit: /** @type {'mm'|'in'} */ (o.unit), note: d.note, layerNames: d.layers, onlyUsedLayers: true });
}

const COLOURS = { CUT: '#ff0000', BEND: '#0000ff', MARK: '#00a000', TEXT: '#000000' };

/** SVG at true size: outlines only, no background, no fill, one group per layer. */
function cutSVG(dw, o, d) {
  const k = o.unit === 'in' ? 1 / 25.4 : 1;
  const n = (v) => String(Number((v * k).toFixed(o.unit === 'in' ? 5 : 4)));
  const bs = dw.prims.filter((p) => p.t === 'poly').map((p) => ringBounds(p.pts));
  const minx = Math.min(...bs.map((b) => b.minx)), maxx = Math.max(...bs.map((b) => b.maxx));
  const miny = Math.min(...bs.map((b) => b.miny)), maxy = Math.max(...bs.map((b) => b.maxy));
  const P = (p) => `${n(p[0] - minx)} ${n(maxy - p[1])}`;
  const path = (p) => {
    if (p.t === 'line') return `<path d="M${P(p.a)}L${P(p.b)}"/>`;
    let s = `M${P(p.pts[0])}`;
    p.pts.forEach((a, i) => {
      const b = p.pts[(i + 1) % p.pts.length];
      if (a[2]) {
        const { r, sweep } = bulgeArc(a, b, a[2]);
        s += `A${n(r)} ${n(r)} 0 ${Math.abs(sweep) > Math.PI ? 1 : 0} ${sweep > 0 ? 0 : 1} ${P(b)}`;
      } else if (i < p.pts.length - 1) s += `L${P(b)}`;
    });
    return `<path d="${s}Z"/>`;
  };
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const groups = Object.keys(COLOURS).map((layer) => {
    const ps = dw.prims.filter((p) => p.layer === layer);
    if (!ps.length) return '';
    const body = ps.map((p) => (p.t === 'text'
      ? `<text x="${n(p.p[0] - minx)}" y="${n(maxy - p.p[1])}" font-size="${n(p.h * 1.4)}" text-anchor="middle" font-family="sans-serif" fill="${COLOURS.TEXT}" stroke="none">${esc(p.s)}</text>`
      : path(p))).join('');
    return `<g id="${d.layers[layer] || layer}" stroke="${COLOURS[layer]}">${body}</g>`;
  }).join('');
  const w = maxx - minx, h = maxy - miny;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(w)}${o.unit}" height="${n(h)}${o.unit}" viewBox="0 0 ${n(w)} ${n(h)}" `
    + `fill="none" stroke-width="${n(0.1)}"><desc>${esc(d.note)}</desc>${groups}</svg>`;
}

/** Plain letters and digits only: machine controls often refuse any others. */
export const plainName = (s) => String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '_').replace(/^[_-]+|[_-]+$/g, '');

/** A plain name for each tag or material. One that loses letters, or repeats, gets its place in the list. */
export function plainNames(tags) {
  const used = new Set();
  return tags.map((tag, i) => {
    const base = plainName(tag), lost = Array.from(String(tag).normalize('NFC')).some((c) => c.codePointAt(0) > 0x24f);
    let name = base && !lost ? base : `${base || 'part'}_${i + 1}`;
    // Windows treats A and a as the same file.
    for (let n = i + 1; used.has(name.toLowerCase()); n++) name = `${base || 'part'}_${n}`;
    used.add(name.toLowerCase());
    return name;
  });
}

/**
 * The files to hand over.
 * @param {Record<string, any>[]} parts
 * @param {Record<string, any>} opts see {@link defaultCutOptions}
 * @param {{format:'dxf'|'svg', separate:boolean, stem:string}} out
 * @returns {{name:string, text:string}[]}
 */
export function cutFiles(parts, opts, out) {
  const o = { ...defaultCutOptions(), ...opts };
  if (!parts.length) throw new Error('There is no pattern to cut. Check the sizes.');
  const { suffix } = describe(o);
  if (!out.separate) {
    return [{ name: `${plainName(out.stem) || 'job'}-cut${suffix}.${out.format}`, text: writeCut(cutLayout(parts, o), out.format, o) }];
  }
  const names = plainNames(parts.map((p) => p.tag));
  return parts.map((part, i) => ({
    name: `${names[i]}-t${String(part.thickness).replace('.', 'p')}mm-qty${part.qty}${suffix}.${out.format}`,
    text: writeCut(cutLayout([part], { ...o, copies: false }), out.format, o),
  }));
}
