/**
 * True-shape nesting on stock sheets.
 *
 * Each part, grown by half the gap, is laid on a fine grid as runs of covered
 * cells, column by column. A part is slid from the left end of the sheet and,
 * in each column position, jumped upward past whatever it hits until it is
 * clear. Parts whose cells do not meet are at least the gap apart, because
 * every cell the grown shape reaches into counts as covered.
 *
 * @module output/nest
 */

import { flattenRing, mirrorPart, ringBounds } from './flat.js';
import { Drawing } from '../draw/drawing.js';
import { cutPart, plainName, writeCut } from './cut.js';

export function defaultNestOptions() {
  return {
    length: 2500, width: 1250,   // stock sheet, mm
    margin: 10,                  // clear strip round the sheet
    gap: 5,                      // between parts
    grain: false,                // keep every part in line with the sheet (brushed or patterned metal)
    maxSheets: 200,
    tries: 24,                   // different orders to compare
  };
}

const rot = (p, c, s) => [p[0] * c - p[1] * s, p[0] * s + p[1] * c, ...p.slice(2)];

/** Convex hull, anticlockwise. */
function hull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const h = [];
    for (const q of list) {
      while (h.length > 1 && (h.at(-1)[0] - h.at(-2)[0]) * (q[1] - h.at(-2)[1]) - (h.at(-1)[1] - h.at(-2)[1]) * (q[0] - h.at(-2)[0]) <= 0) h.pop();
      h.push(q);
    }
    return h.slice(0, -1);
  };
  return [...half(p), ...half(p.reverse())];
}

/**
 * Smallest rectangle the part can be cut from, longer side first.
 * @returns {{l:number, w:number, angle:number}} turn the part by `angle` radians to lie along the length
 */
export function blankOf(part) {
  const h = hull(flattenRing(part.outline, 0.05));
  let best = null;
  h.forEach((a, i) => {
    const b = h[(i + 1) % h.length];
    const t = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    const r = ringBounds(h.map((p) => rot(p, Math.cos(t), Math.sin(t))));
    if (!best || r.w * r.h < best.l * best.w - 1e-6) {
      best = r.w >= r.h ? { l: r.w, w: r.h, angle: t } : { l: r.h, w: r.w, angle: t + Math.PI / 2 };
    }
  });
  return best;
}

/** Does the edge p–q come nearer than `reach` to the inside of a cell? Just touching does not count. */
function reaches(p, q, x, y, cell, reach) {
  const e = 1e-6, x0 = x + e, y0 = y + e, x1 = x + cell - e, y1 = y + cell - e;
  // Through the cell? (Liang–Barsky)
  let t0 = 0, t1 = 1;
  const dx = q[0] - p[0], dy = q[1] - p[1];
  for (const [a, b] of [[-dx, p[0] - x0], [dx, x1 - p[0]], [-dy, p[1] - y0], [dy, y1 - p[1]]]) {
    if (a === 0) { if (b < 0) { t0 = 2; break; } } else if (a < 0) t0 = Math.max(t0, b / a); else t1 = Math.min(t1, b / a);
  }
  if (t0 <= t1) return true;
  if (reach <= 0) return false;
  const r2 = reach * reach;
  for (const v of [p, q]) {
    const ex = Math.max(x0 - v[0], 0, v[0] - x1), ey = Math.max(y0 - v[1], 0, v[1] - y1);
    if (ex * ex + ey * ey < r2) return true;
  }
  const L2 = dx * dx + dy * dy || 1;
  for (const [cx, cy] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
    const t = Math.max(0, Math.min(1, ((cx - p[0]) * dx + (cy - p[1]) * dy) / L2));
    const ex = cx - p[0] - t * dx, ey = cy - p[1] - t * dy;
    if (ex * ex + ey * ey < r2) return true;
  }
  return false;
}

/**
 * Grid size for these parts: fine enough for the sheet, and chosen so that the
 * blanks measure close to whole cells. Rectangles then pack without loss.
 */
function gridSize(parts, gap, W, H) {
  const most = Math.min(8, Math.max(1, Math.sqrt((W * H) / 200000)));
  const sides = parts.flatMap((p) => { const b = blankOf(p); return [[b.l + gap, p.qty], [b.w + gap, p.qty]]; });
  // Try sizes that divide one of the sides exactly.
  const sizes = [most];
  for (const d of new Set(sides.map(([v]) => Number(v.toFixed(3))))) {
    for (let k = Math.ceil(d / most); k <= (2 * d) / most && sizes.length < 3000; k++) sizes.push(d / k);
  }
  let best = null;
  for (const cell of sizes) {
    const waste = sides.reduce((s, [d, n]) => s + n * (Math.ceil(d / cell - 1e-6) * cell - d), 0);
    if (!best || waste < best.waste - 1e-9) best = { cell, waste };
  }
  return best.cell;
}

/** Runs of covered cells per column, for a part turned by `angle`. */
function footprint(part, angle, gap, cell) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const turn = (r) => flattenRing(r, 0.05).map((p) => rot(p, c, s));
  const outer = turn(part.outline);
  // Exact extents, arcs included, so nothing pokes past the edge of the sheet.
  const b = ringBounds(part.outline.map((p) => rot(p, c, s)));
  const rings = [outer, ...part.holes.map(turn)].map((r) => r.map((p) => [p[0] - b.minx + gap / 2, p[1] - b.miny + gap / 2]));
  const nx = Math.ceil((b.w + gap) / cell - 1e-6), ny = Math.ceil((b.h + gap) / cell - 1e-6);
  const grid = new Uint8Array(nx * ny);
  // Cells whose centre is on the metal
  for (let i = 0; i < nx; i++) {
    const x = (i + 0.5) * cell, ys = [];
    for (const r of rings) {
      for (let k = 0; k < r.length; k++) {
        const p = r[k], q = r[(k + 1) % r.length];
        if ((p[0] > x) !== (q[0] > x)) ys.push(p[1] + ((x - p[0]) / (q[0] - p[0])) * (q[1] - p[1]));
      }
    }
    ys.sort((u, v) => u - v);
    for (let k = 0; k + 1 < ys.length; k += 2) {
      for (let j = Math.max(0, Math.ceil(ys[k] / cell - 0.5)); j < ny && (j + 0.5) * cell <= ys[k + 1]; j++) grid[i * ny + j] = 1;
    }
  }
  // Cells the grown edge reaches into
  const reach = Math.max(gap / 2, 0);
  for (const r of rings) {
    for (let k = 0; k < r.length; k++) {
      const p = r[k], q = r[(k + 1) % r.length];
      const dx = q[0] - p[0], dy = q[1] - p[1];
      const i0 = Math.max(0, Math.floor((Math.min(p[0], q[0]) - reach) / cell)), i1 = Math.min(nx - 1, Math.floor((Math.max(p[0], q[0]) + reach) / cell));
      for (let i = i0; i <= i1; i++) {
        // Only the stretch of the edge near this column matters.
        let lo = Math.min(p[1], q[1]), hi = Math.max(p[1], q[1]);
        if (Math.abs(dx) > 1e-9) {
          const y1 = p[1] + ((i * cell - reach - p[0]) / dx) * dy, y2 = p[1] + (((i + 1) * cell + reach - p[0]) / dx) * dy;
          lo = Math.max(lo, Math.min(y1, y2)); hi = Math.min(hi, Math.max(y1, y2));
        }
        for (let j = Math.max(0, Math.floor((lo - reach) / cell)); j < ny && j * cell <= hi + reach; j++) {
          if (!grid[i * ny + j] && reaches(p, q, i * cell, j * cell, cell, reach)) grid[i * ny + j] = 1;
        }
      }
    }
  }
  const cols = [];
  for (let i = 0; i < nx; i++) {
    const runs = [];
    for (let j = 0; j < ny; j++) {
      if (!grid[i * ny + j]) continue;
      const from = j;
      while (j < ny && grid[i * ny + j]) j++;
      runs.push(from, j);                 // covers [from, j)
    }
    cols.push(runs);
  }
  return { cols, w: b.w, h: b.h, minx: b.minx, miny: b.miny, angle };
}

/** Lowest clear position in grid column `px`, or -1. */
function drop(sheet, fp, px, maxY) {
  let py = 0;
  for (let i = 0, clear = 0; clear < fp.cols.length;) {
    const occ = sheet.cols[px + i], runs = fp.cols[i];
    let moved = false;
    for (let a = 0; occ && a < runs.length; a += 2) {
      for (let k = 0; k < occ.length; k += 2) {
        if (occ[k] >= runs[a + 1] + py) break;
        if (occ[k + 1] > runs[a] + py) { py = occ[k + 1] - runs[a]; moved = true; }
      }
    }
    if (py > maxY) return -1;
    clear = moved ? 1 : clear + 1;
    if (moved) { clear = 0; continue; }   // look at this column again from the new height
    i = (i + 1) % fp.cols.length;
  }
  return py;
}

function occupy(sheet, fp, px, py) {
  fp.cols.forEach((runs, i) => {
    const list = [];
    const all = [...(sheet.cols[px + i] || [])];
    for (let a = 0; a < runs.length; a += 2) all.push(runs[a] + py, runs[a + 1] + py);
    const pairs = [];
    for (let a = 0; a < all.length; a += 2) pairs.push([all[a], all[a + 1]]);
    pairs.sort((u, v) => u[0] - v[0]);
    for (const [s, e] of pairs) { if (list.length && s <= list.at(-1)) list[list.length - 1] = Math.max(list.at(-1), e); else list.push(s, e); }
    sheet.cols[px + i] = list;
  });
}

/**
 * Lay parts of one material and thickness on the offcuts given, smallest first,
 * and the rest on stock sheets. Yields progress as it goes; see {@link nest}
 * and {@link nestAsync}.
 *
 * In the result `sheets` lists the offcuts used, then the stock sheets, each
 * with its own size. `count` and `use` are for the stock sheets alone.
 */
export function* nestSteps(parts, opts = {}) {
  const { offcuts = [], ...rest } = opts;
  let left = parts.map((p) => ({ ...p, others: p.hand === 'pair' ? Math.floor(p.qty / 2) : 0 }));
  const filled = [];
  for (const c of offcuts.slice().sort((a, b) => a.length * a.width - b.length * b.width)) {
    if (!left.length) break;
    const o = { ...defaultNestOptions(), ...rest };
    if (c.length <= 2 * o.margin || c.width <= 2 * o.margin) continue;
    const { sheets } = yield* layOut(left, { ...rest, length: c.length, width: c.width, tries: 4, only: true });
    if (!sheets.length) continue;
    filled.push({ ...sheets[0], offcut: c.id });
    for (const p of sheets[0].placed) { left[p.from].qty -= 1; if (p.flipped) left[p.from].others -= 1; }
    left = left.filter((p) => p.qty > 0);
  }
  const main = yield* layOut(left, rest);
  return { ...main, sheets: [...filled, ...main.sheets] };
}

/** One size of sheet. With `only`, one sheet is filled as full as it goes and the rest is left. */
function* layOut(parts, opts) {
  const o = { ...defaultNestOptions(), ...opts };
  const W = o.length - 2 * o.margin, H = o.width - 2 * o.margin;
  if (!(W > 0 && H > 0)) throw new Error('Enter the size of the stock sheet.');
  const cell = gridSize(parts, o.gap, W, H);
  const items = [], tooBig = [];
  for (const [from, part] of parts.entries()) {
    if (part.problem) throw new Error(`${part.tag}: ${part.problem}`);
    const blank = blankOf(part);
    const make = (p, flipped) => {
      // Turned over, the flattest lie is the mirror angle.
      const lie = o.grain ? 0 : flipped ? -blank.angle : blank.angle;
      const turns = o.grain ? [0, Math.PI] : [0, Math.PI / 2, Math.PI, -Math.PI / 2].flatMap((t) => (Math.abs(Math.sin(2 * lie)) < 1e-6 ? [t] : [t + lie, t]));
      const seen = new Set();
      return turns.map((t) => footprint(p, t, o.gap, cell))
        .filter((f) => f.w <= W + 1e-6 && f.h <= H + 1e-6)
        .filter((f) => { const k = `${f.w.toFixed(2)} ${f.h.toFixed(2)} ${f.cols.map((r) => r.join()).join(';')}`; return !seen.has(k) && seen.add(k); });
    };
    const other = part.others;
    const add = (p, flipped, count) => {
      if (!count) return;
      const prints = make(p, flipped);
      if (!prints.length) { if (!tooBig.some((x) => x.part === part)) tooBig.push({ part, blank }); return; }
      const kind = { part: p, tag: part.tag, source: from, flipped, prints, from: {} };
      for (let i = 0; i < count; i++) items.push(kind);
    };
    add(part, false, part.qty - other);
    if (other) add(mirrorPart(part), true, other);
  }
  // No single order is best for every job, so try a few and keep the best nest.
  const size = (k) => ringBounds(k.part.outline);
  const orders = [
    (k) => k.part.area,
    (k) => Math.max(size(k).w, size(k).h),
    (k) => Math.min(...k.prints.map((f) => f.h)),
    (k) => size(k).w * size(k).h,
  ];
  const tries = items.length > 1 ? Math.max(1, Math.min(o.tries, Math.ceil(4000 / items.length))) : 1;
  let best = null, done = 0;
  const random = seeded(items.length);
  for (let t = 0; t < tries; t++) {
    let order;
    if (t < orders.length) {
      const score = new Map(items.map((k) => [k, orders[t](k)]));
      order = items.slice().sort((x, y) => score.get(y) - score.get(x));
    } else {
      // Later tries shuffle the best order a little.
      order = best.order.slice();
      for (let n = 0; n < 1 + order.length / 10; n++) {
        const i = Math.floor(random() * order.length), j = Math.floor(random() * order.length);
        [order[i], order[j]] = [order[j], order[i]];
      }
    }
    for (const k of items) k.from = {};
    const sheets = [];
    for (const kind of order) {
      layOne(sheets, kind, W, H, cell, o);
      yield { done: ++done, total: tries * items.length };
    }
    const length = sheets.length ? lengthOf(sheets.at(-1)) : 0;
    const area = o.only ? areaOf(sheets[0]) : 0;
    if (!best || area > best.area + 1e-6 || (area > best.area - 1e-6 && ( sheets.length < best.sheets.length || (sheets.length === best.sheets.length && length < best.length - 1e-6)))) best = { sheets, length, order, area };
    if (!items.length) break;
  }

  const area = items.reduce((t, k) => t + k.part.area, 0);
  return {
    options: o, tooBig, count: best.sheets.length, area,
    sheets: best.sheets.map((s) => ({ placed: s.placed, used: lengthOf(s), area: areaOf(s), length: o.length, width: o.width })),
    use: best.sheets.length ? area / (best.sheets.length * o.length * o.width) : 0,
  };
}

/** The same shuffles every time, so a job always gives the same nest. */
function seeded(n) {
  let s = (n * 2654435761 + 1) >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

const areaOf = (sheet) => (sheet ? sheet.placed.reduce((t, p) => t + p.part.area, 0) : 0);
const lengthOf = (sheet) => Math.max(...sheet.placed.map((p) => p.end));

/** Put one part on the first sheet that has room, as far left as it goes. */
function layOne(sheets, kind, W, H, cell, o) {
  for (let s = 0; ; s++) {
    if (s === sheets.length) {
      if (o.only && (s > 0 || !kind.prints.length)) return;
      if (sheets.length >= o.maxSheets) throw new Error(`This needs more than ${o.maxSheets} sheets. Check the quantities and the sheet size.`);
      sheets.push({ cols: [], placed: [] });
    }
    const sheet = sheets[s];
    let best = null;
    kind.prints.forEach((fp, r) => {
      const last = Math.floor((W - fp.w) / cell + 1e-9), maxY = Math.floor((H - fp.h) / cell + 1e-9);
      const key = `${s} ${r}`;
      // Sheets only fill up, so columns that had no room for this shape still have none.
      for (let px = kind.from[key] || 0; px <= last; px++) {
        const end = px * cell + fp.w;
        if (best && end > best.end + 1e-9) break;
        const py = drop(sheet, fp, px, maxY);
        if (py < 0) { if (px === (kind.from[key] || 0)) kind.from[key] = px + 1; continue; }
        if (!best || end < best.end - 1e-9 || py < best.py) best = { fp, px, py, end };
        break;
      }
      if (last < 0) kind.from[key] = Infinity;
    });
    if (!best) continue;
    const { fp, px, py, end } = best;
    occupy(sheet, fp, px, py);
    sheet.placed.push({
      tag: kind.tag, from: kind.source, part: kind.part, flipped: kind.flipped, angle: fp.angle, end: end + o.margin,
      dx: o.margin + px * cell - fp.minx, dy: o.margin + py * cell - fp.miny,
    });
    return;
  }
}

/** Whole nest in one go. */
export function nest(parts, opts) {
  const it = nestSteps(parts, opts);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}

/**
 * Nest without freezing the screen.
 * @param {Record<string, any>[]} parts
 * @param {Record<string, any>} opts
 * @param {(progress: any) => void} [onProgress]
 */
export async function nestAsync(parts, opts, onProgress = () => {}) {
  const it = nestSteps(parts, opts);
  let t = performance.now();
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
    if (performance.now() - t > 40) {
      onProgress(r.value);
      await new Promise((ok) => { setTimeout(ok, 0); });
      t = performance.now();
    }
  }
}

/** A placed part in sheet coordinates. */
export function place(p) {
  const c = Math.cos(p.angle), s = Math.sin(p.angle);
  const at = (q) => { const r = rot(q, c, s); return [r[0] + p.dx, r[1] + p.dy, ...r.slice(2)]; };
  const line = (l) => ({ ...l, a: at(l.a), b: at(l.b) });
  const { part } = p;
  return { ...part, outline: part.outline.map(at), holes: part.holes.map((h) => h.map(at)), folds: part.folds.map(line), marks: part.marks.map(line), points: [] };
}

/** One cut file per nested sheet, parts where they lie, measured from the sheet's lower left corner. */
export function nestedFiles(result, opts, out) {
  const mm = (v) => String(Math.round(v * 10) / 10).replace('.', 'p');
  const reused = result.sheets.length - result.count;
  return result.sheets.map((s, i) => {
    const dw = new Drawing('nest');
    for (const p of s.placed) dw.merge(cutPart({ ...place(p), qty: 1 }, opts));
    return {
      name: `${plainName(out.stem) || 'job'}-${s.offcut ? `offcut${s.offcut}` : `sheet${i + 1 - reused}of${result.count}`}-${mm(s.length)}x${mm(s.width)}mm-${opts.unit === 'in' ? 'in' : 'mm'}.${out.format}`,
      text: writeCut(dw, out.format, opts),
    };
  });
}
