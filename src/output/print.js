/**
 * Full-size paper templates. Each part is spread over as many sheets as it
 * needs. Every sheet carries a 100 mm check line across and up, a map of where
 * it belongs, and the part tag. Neighbouring sheets share a strip in which both
 * print the same join line and crosses, so they can be laid over each other.
 *
 * @module output/print
 */

import { PDF, MAX_PAGE_MM, fitText, wrapText, textWidth } from '../export/pdf.js';
import { flattenRing, ringBounds } from './flat.js';
import { roomiest } from './cut.js';
import { tr } from './tr.js';

/** Portrait sizes in mm. A roll has a width only. */
export const PAPERS = [
  { id: 'a4', name: 'A4', w: 210, h: 297 },
  { id: 'a3', name: 'A3', w: 297, h: 420 },
  { id: 'a2', name: 'A2', w: 420, h: 594 },
  { id: 'a1', name: 'A1', w: 594, h: 841 },
  { id: 'a0', name: 'A0', w: 841, h: 1189 },
  { id: 'letter', name: 'Letter', w: 215.9, h: 279.4 },
  { id: 'tabloid', name: 'Tabloid (11 × 17 in)', w: 279.4, h: 431.8 },
  { id: 'roll', name: 'Roll', roll: true },
];

export function defaultPrintOptions() {
  return {
    paper: 'a4',
    rollWidth: 610,        // mm
    margin: 10,            // mm the printer cannot reach
    overlap: 15,           // mm shared by neighbouring sheets
    folds: true,
    points: true,
    scaleX: 1, scaleY: 1,  // printer correction
  };
}

const HEAD = 24;           // strip above the drawing: tag, map, check line
const SIDE = 9;            // strip left of it: upright check line
const PAD = 4;             // paper kept clear around the part
export const CHECK = 100;  // mm

/** New correction after measuring the check line on a print made with the old one. */
export function correct(scale, measured) {
  const m = Number(measured);
  if (!(m >= 90 && m <= 110)) throw new Error('The check line should measure close to 100 mm. Between 90 and 110 can be corrected; outside that, look for a "fit to page" setting in the print window.');
  return (scale * CHECK) / m;
}

const inside = (p, ring) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
};
/** Does segment a–b pass through the window? (Liang–Barsky) */
function touches(a, b, r) {
  let t0 = 0, t1 = 1;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  for (const [p, q] of [[-dx, a[0] - r.x], [dx, r.x + r.w - a[0]], [-dy, a[1] - r.y], [dy, r.y + r.h - a[1]]]) {
    if (p === 0) { if (q < 0) return false; } else {
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    }
  }
  return t0 <= t1;
}

/** Windows of one part on one page size. x, y, w, h are in mm on the part. */
export function planTiles(part, page, o) {
  const ring = flattenRing(part.outline, 0.05);
  const b = ringBounds(part.outline);
  const W = (page.w - 2 * o.margin - SIDE) / o.scaleX, H = (page.h - 2 * o.margin - HEAD) / o.scaleY;
  if (W <= o.overlap * 2 || H <= o.overlap * 2) throw new Error('The paper is too small for these margins and overlap.');
  const count = (size, win) => Math.max(1, Math.ceil((size + 2 * PAD - o.overlap) / (win - o.overlap) - 1e-9));
  const nx = count(b.w, W), ny = count(b.h, H);
  // Centre the part, so the waste is shared by the outer sheets.
  const spanX = nx * (W - o.overlap) + o.overlap, spanY = ny * (H - o.overlap) + o.overlap;
  const x0 = b.minx - (spanX - b.w) / 2, y1 = b.maxy + (spanY - b.h) / 2;
  const tiles = [];
  for (let r = 0; r < ny; r++) {
    for (let c = 0; c < nx; c++) {
      const t = { r, c, x: x0 + c * (W - o.overlap), y: y1 - H - r * (H - o.overlap), w: W, h: H };
      t.used = ring.some((p, i) => touches(p, ring[(i + 1) % ring.length], t)) || inside([t.x + W / 2, t.y + H / 2], ring);
      tiles.push(t);
    }
  }
  return {
    page, nx, ny, tiles, W, H,
    joinsX: Array.from({ length: nx - 1 }, (_, i) => x0 + (i + 1) * (W - o.overlap) + o.overlap / 2),
    joinsY: Array.from({ length: ny - 1 }, (_, i) => y1 - (i + 1) * (H - o.overlap) - o.overlap / 2),
    sheets: tiles.filter((t) => t.used).length,
  };
}

/** The way round that needs fewest sheets. */
export function bestPlan(part, opts = {}) {
  const o = { ...defaultPrintOptions(), ...opts };
  const paper = PAPERS.find((p) => p.id === o.paper) || PAPERS[0];
  if (paper.roll) {
    const w = Number(o.rollWidth);
    if (!(w >= 200 && w <= 2000)) throw new Error('Enter a roll width between 200 and 2000 mm.');
    const b = ringBounds(part.outline);
    // Along the roll the page is as long as the part, up to what a PDF can hold.
    const page = (across) => ({ w, h: Math.min(MAX_PAGE_MM, Math.max(CHECK * o.scaleY + HEAD + 2 * o.margin + 10, (across + 2 * PAD) * o.scaleY + HEAD + 2 * o.margin)) });
    const plans = [{ turn: false, ...planTiles(part, page(b.h), o) }, { turn: true, ...planTiles(turned(part), page(b.w), o) }];
    const metres = (p) => p.sheets * p.page.h;
    return metres(plans[1]) < metres(plans[0]) - 1e-6 ? plans[1] : plans[0];
  }
  const a = planTiles(part, { w: paper.w, h: paper.h }, o), l = planTiles(part, { w: paper.h, h: paper.w }, o);
  return { turn: false, ...(l.sheets < a.sheets ? l : a) };
}

/** The part turned a quarter, for the long way along a roll. */
export function turned(part) {
  const t = (p) => [-p[1], p[0], ...p.slice(2)];
  const line = (l) => ({ ...l, a: t(l.a), b: t(l.b) });
  return {
    ...part, outline: part.outline.map(t), holes: part.holes.map((h) => h.map(t)),
    folds: part.folds.map(line), marks: part.marks.map(line),
    points: part.points.map((q) => ({ ...q, p: t(q.p) })), notes: (part.notes || []).map((q) => ({ ...q, p: t(q.p) })),
  };
}

const row = (r) => (r < 26 ? '' : String.fromCharCode(64 + Math.floor(r / 26))) + String.fromCharCode(65 + (r % 26));
export const sheetName = (t) => `${row(t.r)}${t.c + 1}`;

/**
 * @param {Record<string, any>[]} parts
 * @param {Record<string, any>} opts see {@link defaultPrintOptions}
 * @param {{title?:string, footer?:string}} [about]
 * @returns {{pdf:PDF, plans:object[], sheets:number}}
 */
export function templatePDF(parts, opts = {}, about = {}) {
  const o = { ...defaultPrintOptions(), ...opts };
  for (const k of ['margin', 'overlap']) o[k] = Math.max(0, Number(o[k]) || 0);
  if (!parts.length) throw new Error('There is no pattern to print. Check the sizes.');
  const bad = parts.find((p) => p.problem);
  if (bad) throw new Error(`${bad.tag}: ${bad.problem}`);
  const pdf = new PDF(about.title || tr('Full-size template'));
  const plans = parts.map((part) => bestPlan(part, o));
  const sheets = plans.reduce((s, p) => s + p.sheets, 0);
  if (sheets > 400) throw new Error(`This needs ${sheets} sheets. Choose a larger paper size.`);
  plans.forEach((plan, i) => {
    const part = plan.turn ? turned(parts[i]) : parts[i];
    if (plan.sheets > 1) overview(pdf, part, plan, o, about);
    for (const t of plan.tiles) if (t.used) sheet(pdf, part, plan, t, o, about);
  });
  return { pdf, plans, sheets };
}

const partLine = (p) => tr(`${p.name}   Quantity ${p.qty}${p.hand === 'pair' ? ' (half to the other hand: turn the template over)' : ''}`
  + `   ${p.thickness ? `Thickness ${p.thickness} mm   ` : ''}${p.face === 'inside' ? 'Inside' : 'Outside'} face up`);

function sheet(pdf, part, plan, t, o, about) {
  const { w, h } = plan.page;
  const pg = pdf.addPage(w, h);
  const left = o.margin + SIDE, bottom = o.margin;
  const winW = plan.W * o.scaleX, winH = plan.H * o.scaleY;
  const X = (p) => [left + (p[0] - t.x) * o.scaleX, bottom + (p[1] - t.y) * o.scaleY];

  pg.clip(left, bottom, winW, winH, () => {
    for (const x of plan.joinsX) join(pg, X, [x, t.y - 5], [x, t.y + t.h + 5], plan.joinsY[0] ?? t.y);
    for (const y of plan.joinsY) join(pg, X, [t.x - 5, y], [t.x + t.w + 5, y], plan.joinsX[0] ?? t.x);
    for (const m of part.marks) pg.line(X(m.a), X(m.b), { width: 0.15, color: '#606060', dash: m.kind === 'joint' ? [6, 1.5, 1.5, 1.5] : [1.5, 1.5] });
    if (o.folds) {
      for (const f of part.folds) {
        pg.line(X(f.a), X(f.b), { width: 0.25, dash: [5, 2] });
        if (f.dir === 'down') {
          const m = X([(f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2]);
          pg.text(m[0] + 1, m[1] + 1, tr('fold down'), 2.8);
        }
      }
    }
    for (const r of [part.outline, ...part.holes]) pg.poly(flattenRing(r, 0.02).map(X), { width: 0.35, closed: true });
    if (o.points) {
      for (const q of part.points) {
        const p = X(q.p);
        pg.line([p[0] - 1.2, p[1]], [p[0] + 1.2, p[1]], { width: 0.2 });
        pg.line([p[0], p[1] - 1.2], [p[0], p[1] + 1.2], { width: 0.2 });
        pg.text(p[0] + 1.2, p[1] + 1.2, tr(q.label), 3.2);
      }
    }
    for (const q of part.notes || []) { const p = X(q.p); pg.text(p[0] + 1.2, p[1] - 4, tr(q.text), 3.2); }
    const spot = roomiest(part), c = X(spot.p);
    const size = Math.min(14, spot.room * 0.4, spot.width / (part.tag.length + 1));
    if (size > 2) pg.text(c[0], c[1] - size / 3, part.tag, size, { bold: true, align: 'middle', color: '#808080' });
  });

  // Head: name on the left, check line under it, map on the right.
  const top = h - o.margin;
  const cw = Math.min(6, 60 / plan.nx, 60 / plan.nx), ch = Math.min(5, 14 / plan.ny);
  const mapW = plan.nx * cw, mapX = w - o.margin - mapW;
  const name = tr(plan.sheets > 1 ? `Sheet ${sheetName(t)}` : 'One sheet');
  const nameW = textWidth(name, 5, true);
  const textW = mapX - 4 - nameW - 4 - o.margin;
  pg.text(mapX - 4, top - 5, name, 5, { bold: true, align: 'end' });
  pg.text(o.margin, top - 5, fitText(part.tag, 5, textW, true), 5, { bold: true });
  pg.text(o.margin, top - 9.5, fitText(partLine(part), 2.8, mapX - 4 - o.margin), 2.8);
  if (plan.sheets > 1) {
    for (const q of plan.tiles) {
      pg.rect(mapX + q.c * cw, top - (q.r + 1) * ch, cw, ch, { width: 0.1, fill: q === t ? '#000000' : q.used ? '#ffffff' : '#c8c8c8' });
    }
  }
  const y = top - 17;
  const cx = left, cx2 = cx + CHECK * o.scaleX;
  checkLine(pg, [cx, y], [cx2, y]);
  const corrected = o.scaleX !== 1 || o.scaleY !== 1;
  const say = `This line must measure ${CHECK} mm. If not, do not use the template.${corrected ? ` Printer correction in use: ${o.scaleX.toFixed(4)} across, ${o.scaleY.toFixed(4)} up.` : ' Print at 100%, not "fit to page".'}`;
  wrapText(tr(say), 2.8, Math.max(40, w - o.margin - cx2 - 3)).slice(0, 3).forEach((s, i) => pg.text(cx2 + 3, y + 1.2 - i * 3.4, s, 2.8));
  const vx = o.margin + 3;
  checkLine(pg, [vx, bottom + 2], [vx, bottom + 2 + CHECK * o.scaleY]);
  pg.text(vx + 3.6, bottom + 4 + CHECK * o.scaleY, `${CHECK} mm`, 2.8, { rot: 90 });
  if (about.footer) pg.text(vx + 3.6, bottom + 20 + CHECK * o.scaleY, fitText(tr(about.footer), 2, winH - CHECK * o.scaleY - 22), 2, { rot: 90, color: '#606060' });
}

/** The line both neighbours print, with a cross every 50 mm to line up on. */
function join(pg, X, a, b, from) {
  const style = { width: 0.15, color: '#909090', dash: [1, 2] };
  pg.line(X(a), X(b), style);
  const up = a[0] === b[0], k = up ? 1 : 0;
  for (let v = from + Math.ceil((a[k] - from) / 50) * 50; v <= b[k]; v += 50) {
    const c = X(up ? [a[0], v] : [v, a[1]]);
    pg.line([c[0] - 3, c[1]], [c[0] + 3, c[1]], { width: 0.2 });
    pg.line([c[0], c[1] - 3], [c[0], c[1] + 3], { width: 0.2 });
  }
}

function checkLine(pg, a, b) {
  pg.line(a, b, { width: 0.3 });
  const up = a[0] === b[0];
  for (const p of [a, b]) pg.line([p[0] - (up ? 2 : 0), p[1] - (up ? 0 : 2)], [p[0] + (up ? 2 : 0), p[1] + (up ? 0 : 2)], { width: 0.3 });
}

/** First sheet of a tiled part: the part, its sheets, and how to join them. */
function overview(pdf, part, plan, o, about) {
  const { w } = plan.page, h = Math.min(plan.page.h, w * 1.42);
  const pg = pdf.addPage(w, h);
  const m = o.margin, ww = w - 2 * m;
  let y = h - m - 6;
  pg.text(m, y, fitText(part.tag, 6, ww, true), 6, { bold: true });
  y -= 6;
  pg.text(m, y, fitText(partLine(part), 3.2, ww), 3.2);
  y -= 7;
  const steps = [
    `Print all ${plan.sheets} sheets at 100% ("actual size"), not "fit to page".`,
    'Measure the 100 mm check lines across and up on a sheet. If they are not 100 mm, type what you measured into the app and print again.',
    'Lay neighbouring sheets over each other so the dotted join lines and their crosses match, then tape them.',
    'Check the overall size below before you mark the metal.',
  ];
  steps.forEach((s, i) => {
    wrapText(tr(s), 3.4, ww - 6).forEach((line, k) => { if (!k) pg.text(m, y, `${i + 1}.`, 3.4); pg.text(m + 6, y, line, 3.4); y -= 4.6; });
  });
  for (const s of part.advice || []) for (const l of wrapText(tr(s), 3.4, ww)) { pg.text(m, y, l, 3.4); y -= 4.6; }
  const b = ringBounds(part.outline);
  y -= 1;
  pg.text(m, y, tr(`Overall size: ${b.w.toFixed(1)} mm across, ${b.h.toFixed(1)} mm up`), 4, { bold: true });
  y -= 5;
  const first = plan.tiles[0], last = plan.tiles.at(-1);
  const box = { x: first.x, y: last.y, w: last.x + last.w - first.x, h: first.y + first.h - last.y };
  const k = Math.min(ww / box.w, (y - m - 4) / box.h);
  const X = (p) => [m + (ww - box.w * k) / 2 + (p[0] - box.x) * k, y - (box.y + box.h - p[1]) * k];
  const edgeX = [box.x, ...plan.joinsX, box.x + box.w], edgeY = [box.y + box.h, ...plan.joinsY, box.y];
  for (const t of plan.tiles) {
    const a = X([edgeX[t.c], edgeY[t.r + 1]]), c = X([edgeX[t.c + 1], edgeY[t.r]]);
    pg.rect(a[0], a[1], c[0] - a[0], c[1] - a[1], { width: 0.1, color: '#909090', ...(t.used ? {} : { fill: '#e4e4e4' }) });
  }
  for (const r of [part.outline, ...part.holes]) pg.poly(flattenRing(r).map(X), { width: 0.4, closed: true });
  for (const t of plan.tiles) {
    if (!t.used) continue;
    const a = X([edgeX[t.c], edgeY[t.r + 1]]), c = X([edgeX[t.c + 1], edgeY[t.r]]);
    pg.text((a[0] + c[0]) / 2, (a[1] + c[1]) / 2 - 1.5, sheetName(t), Math.min(6, (c[0] - a[0]) / 3), { align: 'middle', color: '#606060' });
  }
  if (about.footer) pg.text(m, m - 3 > 2 ? m - 3 : m, fitText(tr(about.footer), 2, ww), 2, { color: '#606060' });
}
