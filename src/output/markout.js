/**
 * The marking-out sheet: for each blank a numbered picture, the moves to make
 * on the metal in order, the same points as distances from one corner, and the
 * folds. A person with a tape, a square and trammels needs nothing else.
 *
 * The moves are the ones the app shows step by step (core/marking.js), so the
 * phone and the paper agree. Shapes without such a plan are marked by distances.
 *
 * @module output/markout
 */

import { PDF, fitText, sizeToFit, wrapText } from '../export/pdf.js';
import { bulgeArc } from '../core/flat.js';
import { edgeGrowth } from '../core/joints.js';
import { formatter } from '../core/units.js';
import { flattenRing, ringBounds } from './flat.js';
import { tr } from './tr.js';

const near = (a, b, tol = 1e-3) => Math.abs(a[0] - b[0]) < tol && Math.abs(a[1] - b[1]) < tol;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * The step-by-step plan that belongs to a flat part, if its shape has one.
 * @param {Record<string, any>} result evaluatePart()
 * @param {Record<string, any>} flat one of result.flats
 */
export function planFor(result, flat) {
  if (!result.def?.plan) return null;
  let best = null;
  for (const piece of result.dev.pieces) {
    if (!piece.ok) continue;
    const plan = result.def.plan(result.model, piece);
    const pts = Object.values(plan.points);
    // A straight foot is drawn as one baseline, and the points along it are not listed.
    const onLine = (p) => plan.steps.some((st) => st.lines.some(([i, j]) => {
      const a = plan.points[i].p, b = plan.points[j].p;
      return Math.abs(dist(a, p) + dist(p, b) - dist(a, b)) < 1e-6;
    }));
    // Two pieces can share a shape, so the numbers decide between them.
    let same = 0;
    let listed = 0;
    const fits = flat.points.length > 0 && flat.points.every((r) => {
      const hits = pts.filter((q) => near(q.p, r.p));
      if (!hits.length) return onLine(r.p);
      listed += 1;
      if (hits.some((q) => q.label !== '' && String(r.label).replace(/ end$/, '') === String(q.label))) same += 1;
      return true;
    }) && listed > 0;
    if (fits && (!best || same > best.same)) best = { plan, same };
  }
  return best && best.plan;
}

/**
 * Points of a part measured from the lower left corner of its blank, in the
 * order they are numbered, then the corners of the cut line (c) and fold ends (f) that carry no number.
 * @returns {{label:string, x:number, y:number, p:number[]}[]}
 */
export function coordinates(flat) {
  const b = ringBounds(flat.outline);
  const at = (label, p) => ({ label, x: p[0] - b.minx, y: p[1] - b.miny, p: [p[0], p[1]] });
  const rows = flat.points.map((q) => at(String(q.label), q.p));
  // A smooth curve has dozens of vertices between its numbered points; only real corners need a mark.
  let n = 0;
  flat.outline.forEach((p, i) => {
    if (flat.points.some((q) => near(q.p, p, 0.01))) return;
    const a = flat.outline.at(i - 1), c = flat.outline[(i + 1) % flat.outline.length];
    const arc = a[2] || p[2];
    const turn = Math.abs(Math.atan2((p[0] - a[0]) * (c[1] - p[1]) - (p[1] - a[1]) * (c[0] - p[0]), (p[0] - a[0]) * (c[0] - p[0]) + (p[1] - a[1]) * (c[1] - p[1])));
    if (arc || turn > 0.12 || !flat.points.length) rows.push(at(`c${++n}`, p));
  });
  let k = 0;
  for (const line of flat.folds) {
    for (const p of [line.a, line.b]) if (!rows.some((r) => near(r.p, p, 0.5))) rows.push(at(`f${++k}`, p));
  }
  return rows;
}

/** True arcs of the cut line and holes: radius and centre, for compasses. */
function arcsOf(flat, rows, b) {
  const name = (p) => rows.find((r) => near(r.p, p, 0.01))?.label || '';
  const out = [];
  for (const [ring, hole] of [[flat.outline, false], ...flat.holes.map((h) => [h, true])]) {
    if (hole && ring.length === 2 && ring.every((p) => Math.abs(Math.abs(p[2] || 0) - 1) < 1e-9)) {
      out.push({ what: 'Hole', r: dist(ring[0], ring[1]) / 2, x: (ring[0][0] + ring[1][0]) / 2 - b.minx, y: (ring[0][1] + ring[1][1]) / 2 - b.miny });
      continue;
    }
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length], a = p[2] && bulgeArc(p, q, p[2]);
      if (a) out.push({ what: hole ? 'Hole edge' : `Curve ${name(p)} to ${name(q)}`, r: a.r, x: a.centre[0] - b.minx, y: a.centre[1] - b.miny });
    });
  }
  return out;
}

/** Folds that the brake makes, with the points each runs between. */
export function foldRows(flat, rows) {
  const name = (p) => {
    let best = null;
    for (const r of rows) { const d = dist(r.p, p); if (!best || d < best.d) best = { d, label: r.label }; }
    return best && best.d < 1 ? best.label : '';
  };
  return flat.folds.map((f, i) => {
    const a = name(f.a), b = name(f.b);
    return { n: i + 1, where: a && b ? `${tr(a)} – ${tr(b)}` : tr(`Fold ${i + 1}`), length: dist(f.a, f.b), angle: f.angle, dir: f.dir };
  });
}

/**
 * How far the cut line runs from the line the steps draw, edge by edge.
 * @param {Record<string, any>} flat
 * @param {Record<string, any>[]} rows coordinates()
 * @param {Record<string, any>} [joints] the part's joints
 * @returns {{where:string, d:number}[]} d in mm, negative when the edge is cut back
 */
export function allowanceRows(flat, rows, joints) {
  const label = (i) => rows.find((r) => near(r.p, flat.outline[i], 0.01))?.label || '';
  return (flat.edges || []).map((e) => {
    const { d, type } = edgeGrowth(e.id, joints);
    const a = label(e.from), b = label(e.to);
    return { where: `${tr(e.name || e.id)}${a && b && a !== b ? ` (${tr(a)} – ${tr(b)})` : ''}${d > 0 ? `, ${tr(type.name).toLowerCase()}` : ''}`, d };
  }).filter((x) => x.d);
}

const W = 210, H = 297, M = 14;

/**
 * @param {{flat:Record<string, any>, plan:Record<string, any>|null, joints?:Record<string, any>}[]} items
 * @param {{title?:string, units?:object, footer?:string, date?:string}} [about]
 */
export function markoutPDF(items, about = {}) {
  if (!items.length) throw new Error('There is no pattern to mark out. Check the sizes.');
  const bad = items.find((i) => i.flat.problem);
  if (bad) throw new Error(`${bad.flat.tag}: ${bad.flat.problem}`);
  const f = formatter(about.units);
  const pdf = new PDF(tr(`Marking-out sheet: ${about.title || 'Job'}`));
  for (const item of items) part(pdf, item, f, about);
  return pdf;
}

/** @param {PDF} pdf @param {Record<string, any>} item @param {any} f @param {Record<string, any>} about */
function part(pdf, { flat, plan, joints }, f, about) {
  let pg, y, count = 0;
  const page = () => {
    pg = pdf.addPage(W, H);
    count += 1;
    y = H - M - 5;
    pg.text(M, y, fitText(tr(`Mark out ${flat.tag}${count > 1 ? ', continued' : ''}`), 6, W - 2 * M - 34, true), 6, { bold: true });
    pg.text(W - M, y, about.date || '', 3.2, { align: 'end' });
    if (about.footer) pg.text(M, 7, fitText(tr(about.footer), 2.2, W - 2 * M), 2.2, { color: '#606060' });
    y -= 6;
  };
  const room = (h) => { if (y - h < M) page(); };
  const title = (s) => { room(18); y -= 3; pg.text(M, y, fitText(tr(s), 4.4, W - 2 * M, true), 4.4, { bold: true }); y -= 6.5; };
  page();
  const b = ringBounds(flat.outline);
  const half = flat.hand === 'pair' ? ', half of them turned over' : '';
  pg.text(M, y, fitText(tr(`${flat.name}   Quantity ${flat.qty}${half}   Thickness ${f.lenText(flat.thickness, 2)}   Blank ${f.lenText(b.w)} × ${f.lenText(b.h)}`), 3.4, W - 2 * M), 3.4);
  y -= 5;
  pg.text(M, y, tr(`Mark on the ${flat.face} face. All lengths are true size.`), 3.4);
  y -= 4;
  for (const s of flat.advice || []) for (const l of wrapText(tr(s), 3.4, W - 2 * M)) { y -= 0.8; pg.text(M, y, l, 3.4); y -= 4; }
  const rows = coordinates(flat);
  const joint = flat.marks.some((m) => m.kind === 'joint');
  y = picture(pg, flat, rows, b, y);
  if (joint) { for (const l of wrapText(tr('Solid line: cut. Dash and dot: the joint line, where the part meets its neighbour. Points on the joint line are numbered; c points are on the cut line.'), 2.8, W - 2 * M)) { pg.text(M, y, l, 2.8); y -= 3.8; } y -= 1.2; }

  const steps = plan ? plan.steps.filter((s) => !s.folds) : [];
  if (steps.length) {
    title(plan.byArcs ? 'Step by step, with tape and trammels' : 'Step by step, with tape and square');
    const net = ringBounds(flat.netOutline || flat.outline), dx = net.minx - b.minx, dy = net.miny - b.miny;
    const first = plan.byArcs ? steps[0].add.map((id) => rows.find((q) => near(q.p, plan.points[id].p))) : [];
    const start = first.length === 2 && first.every(Boolean)
      ? `Measured from the lower left corner of the blank, the first line runs from ${first.map((q) => `${q.label} (${f.lenText(q.x)} along, ${f.lenText(q.y)} up)`).join(' to ')}.`
      : !plan.byArcs && (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05)
        ? `Start the baseline ${f.lenText(Math.abs(dx))} ${dx < 0 ? 'outside' : 'in from'} the left edge of the blank and ${f.lenText(Math.abs(dy))} ${dy < 0 ? 'below' : 'up from'} its lower edge.` : '';
    for (const l of start ? wrapText(tr(start), 3.4, W - 2 * M) : []) { pg.text(M, y, l, 3.4); y -= 4.8; }
    if (start) y -= 1.5;
    const right = W - M - 42 * Math.max(2, ...steps.map((s) => s.lengths.length));
    steps.forEach((s, i) => {
      const lines = wrapText(tr(s.text), 3.6, right - M - 17);
      const h = Math.max(1, lines.length) * 4.6 + 2;
      room(h);
      pg.rect(M, y - 0.7, 3.4, 3.4, { width: 0.2 });
      pg.text(M + 11, y, String(i + 1), 3.6, { bold: true, align: 'end' });
      lines.forEach((l, k) => pg.text(M + 14, y - k * 4.6, l, 3.6));
      s.lengths.forEach(([k, v], j) => {
        const x = right + j * 42;
        const name = tr(k), fs = sizeToFit(name, 3, 23);
        pg.text(x, y, fitText(name, fs, 23 + 1e-6), fs, { color: '#505050' });
        pg.text(x + 39, y, f.len(v), 3.9, { bold: true, align: 'end' });
      });
      y -= h;
      pg.line([M, y + 4.3], [W - M, y + 4.3], { width: 0.08, color: '#a0a0a0' });
    });
  }

  const extra = steps.length ? allowanceRows(flat, rows, joints) : [];
  if (extra.length) {
    title('Then draw the cut line, this far from the line you marked');
    for (const e of extra) {
      room(5);
      pg.text(M, y, fitText(e.where, 3.4, 110), 3.4);
      pg.text(M + 150, y, tr(`${f.lenText(Math.abs(e.d))} ${e.d > 0 ? 'outside' : 'inside'}`), 3.4, { bold: true, align: 'end' });
      y -= 4.8;
    }
  }

  // Steps with a square already give these distances; only corners they leave out are listed.
  const table = steps.length && !plan.byArcs ? rows.filter((r) => /^[cf]\d/.test(r.label)) : rows;
  if (table.length) {
    title(!steps.length ? 'Measure every point from the lower left corner' : plan.byArcs ? 'The same points, measured from the lower left corner' : 'Corners of the cut line, from the lower left corner');
    if (!steps.length) {
      for (const s of ['Draw a straight line along the bottom and square up a second line from its left end.',
        'For each point, measure along the bottom line, square up, and measure up. Join the points in order round the edge.']) {
        for (const l of wrapText(tr(s), 3.4, W - 2 * M)) { pg.text(M, y, l, 3.4); y -= 4.6; }
      }
      y -= 1.5;
    }
    const cols = 3, cw = (W - 2 * M) / cols;
    const headRow = () => {
      for (let c = 0; c < cols; c++) {
        const x = M + c * cw;
        pg.text(x, y, tr('Point'), 3, { bold: true }); pg.text(x + 34, y, tr('Along'), 3, { bold: true, align: 'end' }); pg.text(x + 54, y, tr('Up'), 3, { bold: true, align: 'end' });
      }
      y -= 5;
    };
    headRow();
    for (let i = 0; i < table.length;) {
      if (y - 5 < M) { page(); y -= 3; headRow(); }
      // Fill down the page, column by column.
      const lines = Math.min(Math.ceil((table.length - i) / cols), Math.max(1, Math.floor((y - M) / 4.8)));
      const block = table.slice(i, i + lines * cols);
      block.forEach((r, k) => {
        const x = M + Math.floor(k / lines) * cw, yy = y - (k % lines) * 4.8;
        pg.text(x, yy, tr(r.label), 3.4, { bold: true });
        pg.text(x + 34, yy, f.len(r.x), 3.4, { align: 'end' });
        pg.text(x + 54, yy, f.len(r.y), 3.4, { align: 'end' });
      });
      i += block.length;
      y -= lines * 4.8;
    }
  }

  const arcs = arcsOf(flat, rows, b);
  if (arcs.length) {
    title('Curves, with compasses');
    for (const a of arcs) {
      room(5);
      pg.text(M, y, fitText(tr(a.what), 3.4, 58), 3.4);
      pg.text(M + 62, y, tr(`radius ${f.lenText(a.r)}, centre ${f.lenText(a.x)} along and ${f.lenText(a.y)} up`), 3.4);
      y -= 4.8;
    }
  }

  const folds = foldRows(flat, rows);
  if (folds.length) {
    title(`Folds: length, angle${folds.some((r) => r.dir === 'down') ? ' and direction. Up is toward you as marked' : ' and direction. All fold toward you as marked'}`);
    for (let i = 0; i < folds.length; i += 2) {
      room(5);
      folds.slice(i, i + 2).forEach((r, k) => {
        const x = M + (k * (W - 2 * M)) / 2;
        pg.text(x, y, r.where, 3.4, { bold: true });
        pg.text(x + 46, y, f.len(r.length), 3.4, { align: 'end' });
        pg.text(x + 62, y, r.angle === null || r.angle === undefined ? '' : `${r.angle.toFixed(1)}°`, 3.4, { align: 'end' });
        pg.text(x + 66, y, tr(r.dir), 3.4);
      });
      y -= 4.8;
    }
  }

  // The longest measure across the part catches a square that was not square.
  let far = null;
  rows.forEach((p, i) => rows.slice(0, i).forEach((q) => { const d = dist(p.p, q.p); if (!far || d > far.d + 1e-6) far = { d, a: q.label, b: p.label }; }));
  if (far) {
    title('Check before you cut');
    pg.text(M, y, tr(`${far.a} to ${far.b} must measure ${f.lenText(far.d)}. Overall ${f.lenText(b.w)} across and ${f.lenText(b.h)} up.`), 3.6);
    y -= 5;
  }
}

/** The blank with its point names, scaled to the page. Returns the new y. */
function picture(pg, flat, rows, b, y) {
  const w = W - 2 * M - 16, k = Math.min(w / b.w, 88 / b.h);
  const h = b.h * k, x0 = (W - b.w * k) / 2, y0 = y - 6 - h;
  const X = (p) => [x0 + (p[0] - b.minx) * k, y0 + (p[1] - b.miny) * k];
  for (const m of flat.marks) pg.line(X(m.a), X(m.b), { width: 0.15, color: '#606060', dash: m.kind === 'joint' ? [4, 1, 1, 1] : [1, 1.2] });
  for (const q of flat.folds) pg.line(X(q.a), X(q.b), { width: 0.2, dash: [3, 1.5] });
  for (const r of [flat.outline, ...flat.holes]) pg.poly(flattenRing(r, 0.1).map(X), { width: 0.4, closed: true });
  const c = [(b.minx + b.maxx) / 2, (b.miny + b.maxy) / 2];
  const put = [];
  for (const r of rows) {
    const p = X(r.p);
    pg.poly([[p[0] - 0.5, p[1]], [p[0], p[1] + 0.5], [p[0] + 0.5, p[1]], [p[0], p[1] - 0.5]], { width: 0, fill: '#000000', closed: true });
    // Name above or below, away from the middle; skipped where names would pile up.
    const at = [p[0], p[1] + (r.p[1] >= c[1] ? 1.4 : -3.6)];
    const clear = put.every((q) => Math.abs(q[0] - at[0]) > 1.5 + r.label.length * 1.1 || Math.abs(q[1] - at[1]) > 2.8);
    if (clear) { pg.text(at[0], at[1], tr(r.label), 2.8, { align: 'middle' }); put.push(at); }
  }
  return y0 - 9;
}
