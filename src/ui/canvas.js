/**
 * Canvas drawing for the screen: the 3D part, the flat pattern and the marking
 * step. Plain 2D canvas, which needs no WebGL.
 *
 * @module ui/canvas
 */

import { dot, cross, sub, norm3 } from '../core/vec.js';
import { ringToPoints } from '../core/flat.js';
import { currentTheme } from './theme.js';
import { fillFaces, seen } from './solid.js';
import { t } from '../i18n/index.js';

const COLOURS = {
  light: { outside: [214, 214, 208], inside: [140, 140, 134], edge: '#111111', soft: 'rgba(0,0,0,.22)', line: '#111111', faint: '#5d5d58', ghost: '#5d5d5855', hot: '#d2340a', sheet: '#ecece7' },
  blue: { outside: [226, 232, 242], inside: [120, 138, 178], edge: '#1a2f73', soft: 'rgba(26,47,115,.28)', line: '#ffffff', faint: '#b9c8f5', ghost: '#b9c8f555', hot: '#ff7a52', sheet: 'rgba(255,255,255,.13)' },
  dark: { outside: [196, 199, 192], inside: [96, 99, 94], edge: '#1b1c1b', soft: 'rgba(0,0,0,.3)', line: '#f4f4ef', faint: '#adaea7', ghost: '#adaea755', hot: '#ff8364', sheet: '#30322f' },
};
const colours = () => COLOURS[currentTheme()] || COLOURS.light;
const FONT = '"Barlow Semi Condensed", Barlow, system-ui, sans-serif';
const DASH = [7, 6];

/** Size the canvas to its box and clear it. */
export function prepare(canvas) {
  const box = canvas.getBoundingClientRect();
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(box.width * ratio)), h = Math.max(1, Math.round(box.height * ratio));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const c = canvas.getContext('2d');
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  c.clearRect(0, 0, box.width, box.height);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  return { c, w: box.width, h: box.height };
}

function stroke(c, a, b, colour, width, dash = []) {
  c.strokeStyle = colour;
  c.lineWidth = width;
  c.setLineDash(dash);
  c.beginPath();
  c.moveTo(a[0], a[1]);
  c.lineTo(b[0], b[1]);
  c.stroke();
  c.setLineDash([]);
}

function trace(c, pts) {
  c.beginPath();
  pts.forEach((q, i) => (i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1])));
  c.closePath();
}

/** Maps 2D points (y up) into a box, then applies the user's zoom and pan. */
function fit(pts, w, h, [top, right, bottom, left], v) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const s = Math.max(1e-6, Math.min((w - left - right) / (x1 - x0 || 1), (h - top - bottom) / (y1 - y0 || 1))) * v.zoom;
  const cx = left + (w - left - right) / 2 + v.x, cy = top + (h - top - bottom) / 2 + v.y;
  return ([x, y]) => [cx + (x - (x0 + x1) / 2) * s, cy - (y - (y0 + y1) / 2) * s];
}

const STILL = { zoom: 1, x: 0, y: 0 };
/** Where the faces are filled before they go on the page. */
let layer = null;
const edgeKey = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);

/** Which mesh edges to draw: rims, seams and the lines between stations. */
function edgeKinds(model, dev) {
  if (model.edgeKinds) return model.edgeKinds;
  const kinds = new Map();
  if (!model.quads) return kinds;
  const seams = new Set(dev?.seam?.cuts || []);
  for (const q of model.quads) {
    if (q.a0 !== q.a1) kinds.set(edgeKey(q.a0, q.a1), 'ring');
    if (q.b0 !== q.b1) kinds.set(edgeKey(q.b0, q.b1), 'ring');
  }
  for (const q of model.quads) {
    const k = edgeKey(q.a0, q.b0);
    if (seams.has(q.index)) kinds.set(k, 'seam');
    else if (!kinds.has(k)) kinds.set(k, 'wire');
  }
  return kinds;
}

/**
 * Draw the part in 3D.
 * @param {object} o camera, dims (from the part definition), selected key, padding
 * @returns {Object<string, number[]>} where each dimension's label goes
 */
export function drawPart(canvas, { model: built, dev }, o = {}) {
  const model = built.shown || built;
  const { camera = { az: -58, el: 26, ...STILL }, dims = [], selected = '', pad = [10, 12, 10, 12] } = o;
  const { c, w, h } = prepare(canvas);
  const P = colours();
  const az = (camera.az * Math.PI) / 180, el = (camera.el * Math.PI) / 180;
  const right = [-Math.sin(az), Math.cos(az), 0];
  const up = [-Math.sin(el) * Math.cos(az), -Math.sin(el) * Math.sin(az), Math.cos(el)];
  const toEye = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
  const flat = (q) => [dot(q, right), dot(q, up)];

  const pts = model.verts.map(flat);
  for (const d of dims) pts.push(flat(d.a), flat(d.b));
  const place = fit(pts, w, h, pad, camera);
  const light = [0, 1, 2].map((i) => -0.35 * right[i] + 0.65 * up[i] + 0.67 * toEye[i]);
  const kinds = edgeKinds(model, dev);
  const fine = w < 220 ? 0.7 : 1;
  const style = { seam: [P.hot, 3], ring: [P.edge, 1.8], wire: [P.soft, 1] };

  // Pixels twice as fine as the screen's on a coarse screen, so that slanting outlines stay smooth.
  const ratio = Math.max(2, canvas.width / w);
  const width = Math.round(w * ratio), height = Math.round(h * ratio);
  const put = (q) => { const [x, y] = place(flat(q)); return [x * ratio, y * ratio, dot(q, toEye)]; };
  const at = model.verts.map(put);
  const faces = [];
  for (const { v, degenerate } of model.tris) {
    if (degenerate) continue;
    const [p, q, r] = v.map((n) => model.verts[n]);
    const normal = norm3(cross(sub(q, p), sub(r, p)));
    const lit = dot(normal, light), outside = dot(normal, toEye) > 0;
    if (model.solid && !outside) continue; // a closed solid hides its far faces
    const k = 0.62 + 0.38 * Math.max(0, outside ? lit : -lit * 0.6);
    faces.push({ p: v.map((n) => at[n]), rgb: (outside ? P.outside : P.inside).map((x) => Math.round(x * k)) });
  }
  if (!layer) layer = document.createElement('canvas');
  if (layer.width !== width || layer.height !== height) { layer.width = width; layer.height = height; }
  const ink = layer.getContext('2d');
  const image = ink.createImageData(width, height);
  const near = fillFaces(faces, image);
  ink.putImageData(image, 0, 0);
  c.drawImage(layer, 0, 0, w, h);

  let reach = 0;
  for (const q of model.verts) for (const x of q) reach = Math.max(reach, Math.abs(x));
  const drawn = new Set();
  const lines = { wire: [], ring: [], seam: [] };
  for (const { v, degenerate } of model.tris) {
    if (degenerate) continue;
    for (const [m, n] of [[v[0], v[1]], [v[1], v[2]], [v[2], v[0]]]) {
      const key = edgeKey(m, n), kind = kinds.get(key);
      if (!lines[kind] || drawn.has(key)) continue;
      drawn.add(key);
      lines[kind].push(...seen(at[m], at[n], near, width, height, reach * 0.004));
    }
  }
  for (const [kind, list] of Object.entries(lines)) {
    const [colour, thick] = style[kind];
    c.strokeStyle = colour;
    c.lineWidth = thick * fine;
    c.beginPath();
    for (const [a, b] of list) { c.moveTo(a[0] / ratio, a[1] / ratio); c.lineTo(b[0] / ratio, b[1] / ratio); }
    c.stroke();
  }

  const labels = {};
  for (const d of dims) {
    const a = place(flat(d.a)), b = place(flat(d.b)), on = d.key === selected;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const tick = [(-(b[1] - a[1]) / L) * 6, ((b[0] - a[0]) / L) * 6];
    const colour = on ? P.hot : P.line, width = on ? 4 : 1.3;
    stroke(c, a, b, colour, width);
    for (const q of [a, b]) stroke(c, [q[0] - tick[0], q[1] - tick[1]], [q[0] + tick[0], q[1] + tick[1]], colour, width);
    labels[d.key] = d.at ? place(flat(d.at)) : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  }
  return labels;
}

const CAPTION = 58; // room under each blank for its name and size
const MARGIN = { top: 18, side: 24, bottom: 60, gap: 34 };

/**
 * Lay the flat parts out in rows, all at one scale, using the number of columns
 * that shows them largest. Captions keep their size, so they get fixed room.
 * @returns {{scale:number, at:number[][]}} centre of each part on the canvas
 */
function arrange(flats, w, h) {
  const most = Math.max(1, Math.min(flats.length, Math.floor((w - 2 * MARGIN.side) / 165)));
  let best = null;
  for (let cols = 1; cols <= most; cols++) {
    const rows = Math.ceil(flats.length / cols);
    const wide = Array(cols).fill(0), tall = Array(rows).fill(0);
    flats.forEach(({ bounds: b }, i) => {
      const c = i % cols, r = Math.floor(i / cols);
      wide[c] = Math.max(wide[c], b.w);
      tall[r] = Math.max(tall[r], b.h);
    });
    const sum = (list) => list.reduce((a, x) => a + x, 0) || 1;
    const spanW = w - 2 * MARGIN.side - (cols - 1) * MARGIN.gap;
    const spanH = h - MARGIN.top - MARGIN.bottom - rows * CAPTION;
    const scale = Math.max(1e-6, Math.min(spanW / sum(wide), spanH / sum(tall)));
    if (!best || scale > best.scale * 1.02) best = { cols, wide, tall, scale, spare: spanW - scale * sum(wide), free: spanH - scale * sum(tall) };
  }
  const { cols, wide, tall, scale } = best;
  const before = (list, n) => list.slice(0, n).reduce((a, x) => a + x, 0) * scale;
  const at = flats.map((f, i) => {
    const c = i % cols, r = Math.floor(i / cols);
    return [
      MARGIN.side + before(wide, c) + (wide[c] * scale) / 2 + c * MARGIN.gap + (best.spare * (c + 0.5)) / cols,
      MARGIN.top + before(tall, r) + (tall[r] * scale) / 2 + r * CAPTION + Math.max(0, best.free) / 2,
    ];
  });
  return { scale, at };
}

function textAlong(c, a, b, text, lift) {
  let r = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const nx = Math.sin(r), ny = -Math.cos(r);
  if (Math.abs(r) > Math.PI / 2) r += Math.PI;
  c.save();
  c.translate((a[0] + b[0]) / 2 - nx * lift, (a[1] + b[1]) / 2 - ny * lift);
  c.rotate(r);
  c.fillText(text, 0, 0);
  c.restore();
}

/**
 * Draw every blank. Folds are dashed; marking lines, which must not be bent,
 * are dotted. Lengths appear once there is room for them, so zooming in shows
 * more.
 */
export function drawFlat(canvas, { flats }, { v, length }) {
  const { c, w, h } = prepare(canvas);
  if (!flats.length) return;
  const P = colours();
  const layout = arrange(flats, w, h);
  const scale = layout.scale * v.zoom;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const far = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

  flats.forEach((f, i) => {
    const b = f.bounds;
    const cx = w / 2 + v.x + (layout.at[i][0] - w / 2) * v.zoom, cy = h / 2 + v.y + (layout.at[i][1] - h / 2) * v.zoom;
    const at = (q) => [cx + (q[0] - (b.minx + b.maxx) / 2) * scale, cy - (q[1] - (b.miny + b.maxy) / 2) * scale];
    const cut = [f.outline, ...f.holes].map((r) => ringToPoints(r).map(at));
    const path = () => {
      c.beginPath();
      for (const ring of cut) { ring.forEach((q, k) => (k ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]))); c.closePath(); }
    };
    path();
    c.fillStyle = P.sheet;
    c.fill('evenodd');

    c.font = `600 14px ${FONT}`;
    c.fillStyle = P.faint;
    for (const m of f.marks) stroke(c, at(m.a), at(m.b), m.kind === 'layout' ? P.ghost : P.faint, 1, [2, 5]);
    for (const l of f.folds) {
      const a = at(l.a), b = at(l.b);
      stroke(c, a, b, P.faint, 1.2, DASH);
      if (far(a, b) > 190) textAlong(c, a, b, `${length(far(l.a, l.b))}${l.dir === 'down' ? ` ${t('down')}` : ''}`, 9);
    }

    path();
    c.strokeStyle = P.line;
    c.lineWidth = 2.4;
    c.stroke();

    c.fillStyle = P.line;
    c.font = `600 15px ${FONT}`;
    const curve = f.marks.some((m) => m.kind === 'ordinate'); // short chords of a curve are not sizes to measure
    f.outline.forEach((p, k) => {
      const q = f.outline[(k + 1) % f.outline.length];
      if (p[2] || (curve && p[0] !== q[0] && p[1] !== q[1])) return;
      const a = at(p), b = at(q);
      if (far(a, b) > 52) textAlong(c, a, b, length(far(p, q)), -11); // inside, clear of the caption
    });
    const foot = cy + (b.h * scale) / 2 + 24;
    c.font = `600 16px ${FONT}`;
    const named = flats.length > 1 || f.qty > 1;
    if (named) c.fillText(`${t(f.name)}${f.qty > 1 ? ` × ${f.qty}` : ''}`, cx, foot);
    c.fillText(`${length(b.w)} × ${length(b.h)}`, cx, foot + (named ? 17 : 0));
  });
}

/** Draw one marking-out step: what is on the sheet so far, and the move to make. */
export function drawMarking(canvas, piece, plan, index, xy) {
  const { c, w, h } = prepare(canvas);
  const P = colours();
  const step = plan.steps[index];
  const b = piece.bounds;
  // A step can strike from a point off the blank, such as the centre of an arc.
  const reach = [...step.add, ...(step.arcs || []).flat()].map((i) => plan.points[i].p);
  const place = fit([[b.minx, b.miny], [b.maxx, b.maxy], ...reach], w, h, [44, 36, 44, 36], STILL);
  const at = (i) => place(plan.points[i].p);
  const arcs = !xy && step.arcs ? step.arcs : [];

  const cut = ringToPoints(piece.outline).map(place);
  trace(c, cut);
  c.strokeStyle = step.folds || step.edges ? P.line : P.ghost;
  c.lineWidth = step.folds || step.edges ? 2.2 : 1;
  c.stroke();

  if (step.folds) {
    for (const l of plan.folds) {
      if (l.flat) stroke(c, place(l.p), place(l.q), P.faint, 1, [2, 5]);
      else stroke(c, place(l.p), place(l.q), P.hot, 3, l.reverse ? [12, 6] : []);
    }
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `700 16px ${FONT}`;
    c.fillStyle = P.line;
    for (const l of plan.folds) if (!l.flat && l.reverse) textAlong(c, place(l.p), place(l.q), t('down'), 12);
    return;
  }

  const known = new Set();
  for (const s of plan.steps.slice(0, index + 1)) {
    s.add.forEach((i) => known.add(i));
    for (const [i, j] of s.lines) stroke(c, at(i), at(j), P.line, 2.2);
    for (const [i, r] of s.circles || []) {
      const [o, q] = [at(i), place([plan.points[i].p[0] + r, plan.points[i].p[1]])];
      c.beginPath();
      c.arc(o[0], o[1], Math.abs(q[0] - o[0]), 0, 7);
      c.strokeStyle = s === step ? P.hot : P.line;
      c.lineWidth = 2.2;
      c.stroke();
    }
  }

  for (const [from, to] of arcs) {
    const a = at(from), q = at(to);
    const r = Math.hypot(q[0] - a[0], q[1] - a[1]), t = Math.atan2(q[1] - a[1], q[0] - a[0]);
    const half = Math.min(0.5, 34 / (r || 1));
    stroke(c, a, q, P.hot, 2.5, DASH);
    if (!step.add.length) continue;
    c.beginPath();
    c.arc(a[0], a[1], r, t - half, t + half);
    c.lineWidth = 3;
    c.stroke();
  }
  if (step.add.length && (xy || !plan.byArcs) && index > 0) {
    const o = place([b.minx, b.miny]);
    for (const i of step.add) {
      const q = at(i);
      stroke(c, [o[0], q[1]], q, P.hot, 2, DASH);
      stroke(c, [q[0], o[1]], q, P.hot, 2, DASH);
    }
  }

  const active = new Set([...step.add, ...arcs.flat()]);
  const order = [...known].sort((a, z) => active.has(z) - active.has(a));
  const taken = [];
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (const i of order) {
    const q = at(i), fresh = step.add.includes(i), pt = plan.points[i];
    c.fillStyle = fresh ? P.hot : P.line;
    c.beginPath();
    c.arc(q[0], q[1], fresh ? 7 : 3.5, 0, 7);
    c.fill();
    // Numbers in use always show; the rest only where they do not collide.
    if (!active.has(i) && taken.some((s) => Math.hypot(s[0] - q[0], s[1] - q[1]) < 26)) continue;
    taken.push(q);
    let dx = 0, dy = pt.up ? -19 : 20;
    if (fresh && arcs.length) { // on the side away from where its arcs come from
      const u = arcs.map(([k]) => { const g = at(k), L = Math.hypot(q[0] - g[0], q[1] - g[1]) || 1; return [(q[0] - g[0]) / L, (q[1] - g[1]) / L]; });
      const sx = u.reduce((s, x) => s + x[0], 0), sy = u.reduce((s, x) => s + x[1], 0), L = Math.hypot(sx, sy) || 1;
      dx = (sx / L) * 30;
      dy = (sy / L) * 30;
    }
    c.font = `700 ${active.has(i) ? 22 : 15}px ${FONT}`;
    c.fillText(pt.label, q[0] + dx, q[1] + dy);
  }
}

/**
 * Drag, pinch and wheel on a stage. `onMove` gets the drag in pixels, the zoom
 * factor and whether two fingers are down.
 */
export function bindGestures(el, onMove) {
  const touches = new Map();
  let spread = 0;
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button, #plan')) return; // the plan view handles its own
    el.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    spread = 0;
  });
  el.addEventListener('pointermove', (e) => {
    const was = touches.get(e.pointerId);
    if (!was) return;
    const dx = e.clientX - was[0], dy = e.clientY - was[1];
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      onMove({ dx: dx / 2, dy: dy / 2, zoom: spread ? d / spread : 1, two: true });
      spread = d;
    } else onMove({ dx, dy, zoom: 1, two: e.shiftKey });
  });
  const end = (e) => { touches.delete(e.pointerId); spread = 0; };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    onMove({ dx: 0, dy: 0, zoom: Math.exp(-e.deltaY * 0.0015), two: true });
  }, { passive: false });
}
