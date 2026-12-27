/**
 * Line drawings for the help, as SVG that follows the page's colours.
 * Shapes that show a real part are computed, not sketched.
 */

import { miterExample } from './values.mjs';

const n = (v) => +v.toFixed(1);
const line = (x1, y1, x2, y2, c = 'ln') => `<path class="${c}" d="M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}"/>`;
const text = (x, y, s, a = 'middle', c = '') => `<text x="${n(x)}" y="${n(y)}" text-anchor="${a}"${c ? ` class="${c}"` : ''}>${s}</text>`;
const circle = (x, y, r, c = 'ln') => `<circle class="${c}" cx="${n(x)}" cy="${n(y)}" r="${n(r)}"/>`;
const poly = (pts, c = 'ln') => `<path class="${c}" d="M${pts.map((p) => `${n(p[0])} ${n(p[1])}`).join('L')}Z"/>`;
/** Horizontal dimension with ticks at both ends. */
const dim = (x1, x2, y, s) => line(x1, y, x2, y, 'dm') + line(x1, y - 6, x1, y + 6, 'dm') + line(x2, y - 6, x2, y + 6, 'dm') + text((x1 + x2) / 2, y - 7, s);

function sizeref() {
  const cx = 180, cy = 104, ro = 84, ri = 60, rm = 72;
  let s = `<path class="metal" fill-rule="evenodd" d="M${cx - ro} ${cy}a${ro} ${ro} 0 1 0 ${2 * ro} 0a${ro} ${ro} 0 1 0 ${-2 * ro} 0ZM${cx - ri} ${cy}a${ri} ${ri} 0 1 0 ${2 * ri} 0a${ri} ${ri} 0 1 0 ${-2 * ri} 0Z"/>`;
  s += circle(cx, cy, rm, 'dash');
  [[ri, 226, 'Inside'], [rm, 260, 'Mid-metal'], [ro, 294, 'Outside']].forEach(([r, y, t]) => {
    s += line(cx - r, cy, cx - r, y + 6, 'thin') + line(cx + r, cy, cx + r, y + 6, 'thin') + dim(cx - r, cx + r, y, t);
  });
  return [360, 306, s];
}

function offsets() {
  // Side views: 100 wide at the bottom, 50 at the top.
  const one = (x, top, label) => poly([[x, 130], [x + 100, 130], [x + top + 50, 40], [x + top, 40]], 'metal')
    + line(x + 50, 140, x + 50, 120, 'dash') + line(x + top + 25, 50, x + top + 25, 28, 'dash') + text(x + 50, 162, label);
  return [420, 172, one(20, 25, 'Centre') + one(160, 0, 'Flat bottom') + one(300, 42, 'Shifted')];
}

function roundends() {
  const pts = Array.from({ length: 8 }, (_, i) => [280 + 74 * Math.cos((i + 0.5) * Math.PI / 4), 90 + 74 * Math.sin((i + 0.5) * Math.PI / 4)]);
  return [370, 198, circle(90, 90, 74, 'metal') + text(90, 188, 'Rolled') + circle(280, 90, 74, 'dash') + poly(pts, 'metal') + text(280, 188, 'Straight facets')];
}

function miter() {
  // Side view of the worked example: R 915, OD 610, 90°, 5 pieces.
  const R = 915, a = 305, al = (11.25 * Math.PI) / 180, k = 0.24;
  const X = (x) => 46 + x * k, Y = (z) => 316 - z * k;
  // Bend centre at (0, R); the pipe enters along +x and turns up.
  const cut = (deg, r) => { const t = (deg * Math.PI) / 180; return [X(r * Math.sin(t)), Y(R - r * Math.cos(t))]; };
  const stations = [0, 11.25, 33.75, 56.25, 78.75, 90];
  const at = (deg, off) => cut(deg, deg === 0 || deg === 90 ? R + off : (R + off) / Math.cos(al));
  let s = '';
  for (let i = 0; i < 5; i++) s += poly([at(stations[i], a), at(stations[i + 1], a), at(stations[i + 1], -a), at(stations[i], -a)], 'metal');
  s += `<path class="dash" d="M${stations.map((d) => at(d, 0).map(n).join(' ')).join('L')}"/>`;
  const c = [X(0), Y(R)], m = cut(45, R);
  s += line(...c, ...m, 'dm') + text(c[0] + 34, c[1] + 18, 'Bend radius', 'start') + circle(...c, 3, 'dot');
  const heel = cut(45, R + a), throat = cut(45, R - a);
  s += text(heel[0] + 12, heel[1] + 18, 'Heel', 'start') + text(throat[0] - 14, throat[1] + 8, 'Throat', 'end');
  s += text(X(-6), Y(-a) + 22, 'End piece', 'start');
  const mid = cut(22.5, R + a);
  s += text(mid[0] + 8, mid[1] + 20, 'Middle piece', 'start');
  return [380, 420, s, 76];
}

function miterflat() {
  const { dev } = miterExample();
  const p = dev.pieces[0], b = p.bounds, k = 640 / b.w;
  const X = (x) => 10 + (x - b.minx) * k, Y = (y) => 30 + (b.maxy - y) * k;
  let s = poly(p.outline.map((q) => [X(q[0]), Y(q[1])]), 'metal');
  for (const m of p.marks) s += line(X(m.x), Y(m.lo), X(m.x), Y(m.hi), 'thin') + text(X(m.x), Y(m.hi) - 8, m.n, 'middle', 'sm');
  s += text(X((b.minx + b.maxx) / 2), Y(b.miny) + 26, `${b.w.toFixed(0)} mm`);
  return [660, 30 + b.h * k + 36, s];
}

function bend() {
  // A 90° bend, thickness 40, inside radius 40, K 0.44.
  const t = 40, r = 40, cx = 170, cy = 90, L = 80;
  const leg = (d) => `${cx} ${cy + r + d}A${r + d} ${r + d} 0 0 0 ${cx + r + d} ${cy}`;
  let s = `<path class="metal" d="M${cx - L} ${cy + r}L${leg(0)}V20H${cx + r + t}V${cy}A${r + t} ${r + t} 0 0 1 ${cx} ${cy + r + t}H${cx - L}Z"/>`;
  s += `<path class="dash" d="M${cx - L} ${cy + r + 0.44 * t}L${leg(0.44 * t)}V20"/>`;
  s += circle(cx, cy, 3, 'dot') + line(cx, cy, cx + r * 0.7071, cy + r * 0.7071, 'dm') + text(cx - 8, cy - 4, 'Inside radius', 'end');
  s += text(cx + r + t + 12, 60, 'Keeps its length', 'start') + line(cx + r + t + 8, 55, cx + r + 0.44 * t, 55, 'dm');
  return [390, 184, s];
}

const FIGURES = { bend, sizeref, offsets, roundends, miter, miterflat };

export function figure(id, alt) {
  if (!FIGURES[id]) throw new Error(`no help figure called ${id}`);
  const [w, h, body, top = 0] = FIGURES[id]();
  return `<svg class="fig${w > 500 ? ' long' : ''}" viewBox="0 ${top} ${n(w)} ${n(h - top)}" style="--w:${n(w)}px" role="img" aria-label="${alt}">${body}</svg>`;
}
