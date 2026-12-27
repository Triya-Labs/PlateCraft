/**
 * Report for a miter bend: summary cards, warnings, the piece schedule, the
 * ordinate table the fitter marks out from, joint set-out and the pattern
 * outlines.
 * @module ui/miterReport
 */

import {
  miterCards, pieceSchedule, ordinateTable, jointTable,
} from '../core/miter.js';

const nf = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

export function renderMiterReport(host, model, dev) {
  const { m, metrics: mt, sec } = model;
  const parts = [];
  for (const w of model.warnings) {
    parts.push(`<div class="notice ${w.level === 'error' ? 'error' : w.level === 'warn' ? 'warn' : 'info'}">${esc(w.text)}</div>`);
  }
  if (!dev.pieces.length) {
    host.innerHTML = parts.join('') || '<div class="notice error">No pattern — check the inputs.</div>';
    return;
  }

  parts.push(`<div class="cards">${miterCards(model, dev).map(card).join('')}</div>`);

  const size = m.section === 'circle'
    ? `Round, ${refName(m.sizeRef)} Ø${m.d} mm`
    : `Rectangular ${m.w} × ${m.h}${m.r ? ` R${m.r}` : ''} mm (${refName(m.sizeRef)})`;
  parts.push(`<div class="notice info"><span><strong>${esc(size)}</strong> · R ${m.radius} mm (R/${m.section === 'circle' ? 'D' : 'W'} = ${nf(mt.rOverD, 2)})
    · θ ${m.angle}° in ${m.pieces} pieces · cut angle α = θ/(2(n−1)) = ${nf(mt.alphaDeg, 3)}°
    · pattern on the ${m.surface === 'outside' ? 'outside surface (wrap-around template)' : 'neutral surface (plate rolling)'}, girth ${nf(mt.girth)} mm
    · smooth-bend arc ${nf(mt.arcLength)} mm vs miter centreline ${nf(mt.centreTotal - 2 * model.Lt)} mm</span></div>`);

  parts.push(sect('Piece schedule — from the inlet'));
  parts.push(table(
    ['Piece', 'Type', 'From (°)', 'To (°)', 'Centreline (mm)', 'Heel (mm)', 'Throat (mm)'],
    pieceSchedule(model).map((r) => [r.n, r.type, nf(r.from, 2), nf(r.to, 2), nf(r.centre), nf(r.heel), nf(r.throat)]),
  ));

  const ord = ordinateTable(model);
  parts.push(sect(`Ordinates — ${ord.length - 1} division lines round the section`));
  parts.push(`<div class="hint" style="margin:-4px 0 8px">Line numbers match the pattern and the section view. Step the girth positions round the pipe from the seam,
    then mark each generator length from the square end (end piece) or the cut offset either side of the tangent line (middle piece).</div>`);
  parts.push(table(
    ['Line', 'At', sec.kind === 'circle' ? 'Angle from seam (°)' : '', 'Girth from seam (mm)', 'End piece (mm)', 'Middle piece (mm)', 'Cut offset from TL (mm)'],
    ord.map((r) => [r.n, r.where, r.angle === null ? '' : nf(r.angle, 1), nf(r.s), nf(r.end), r.middle === null ? '—' : nf(r.middle), nf(r.offset)]),
  ));

  const joints = jointTable(model);
  if (joints.length) {
    parts.push(sect('Joint centres — set-out in the plane of the bend'));
    parts.push(`<div class="hint" style="margin:-4px 0 8px">Origin at the inlet tangent point, X along the inlet, Z toward the bend centre. Every joint plane passes through the centre (0, ${nf(model.R)}).</div>`);
    parts.push(table(['Joint', 'Angle (°)', 'X (mm)', 'Z (mm)'], joints.map((r) => [r.n, nf(r.angle, 3), nf(r.x), nf(r.z)])));
  }

  parts.push(sect('Patterns to cut'));
  parts.push(table(
    ['Pattern', 'Qty', 'Blank width (mm)', 'Blank length (mm)', 'Area each (m²)'],
    dev.pieces.map((p) => [p.name, p.qty, nf(p.bounds.w), nf(p.bounds.h), nf(p.area / 1e6, 4)]),
  ));

  parts.push(method());
  host.innerHTML = parts.join('');
}

const refName = (r) => ({ od: 'outside', mean: 'mean', id: 'inside' }[r] || r);

const card = (c) => `<div class="card${c.accent ? ' accent' : ''}">
  <div class="k">${esc(c.k)}</div>
  <div class="v">${esc(c.v)}<small>${esc(c.u)}</small></div>
  ${c.hint ? `<div class="h">${esc(c.hint)}</div>` : ''}</div>`;

const sect = (t) => `<h2 class="sect">${esc(t)}</h2>`;

function table(head, rows) {
  const keep = head.map((h, i) => h !== '' || rows.some((r) => r[i] !== ''));
  const th = head.filter((_, i) => keep[i]).map((h) => `<th>${esc(h)}</th>`).join('');
  const tb = rows.map((r) => `<tr>${r.filter((_, i) => keep[i]).map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('');
  return `<div class="tablewrap"><table><thead><tr>${th}</tr></thead><tbody>${tb}</tbody></table></div>`;
}

function method() {
  return `<details class="method"><summary>Method &amp; assumptions</summary><div class="body">
  <p><strong>Layout.</strong> A bend of θ in n pieces has n−1 joints, each turning the run by θ/(n−1), so every joint is cut at
  <code>α = θ/(2(n−1))</code>. The two end pieces are half pieces. All joint planes pass through the bend centre and each
  piece's axis is tangent to the radius-R arc, so the centre-to-face dimension is <code>R·tan(θ/2)</code>, as for a smooth bend.</p>
  <p><strong>Development.</strong> Each piece is a straight prism, so it unrolls exactly. A generator at girth position s,
  offset u toward the heel, has length <code>(R+u)·tan α</code> either side of the tangent line. For a round section
  <code>u = r·cos φ</code> (the sine-curve cut); for a rectangular duct u is linear along each face, so the cheeks are trapezoids and
  the heel and throat wrappers are rectangles. Heel = <code>2(R+r)tan α</code>, throat = <code>2(R−r)tan α</code> for a middle piece.</p>
  <p><strong>Surfaces.</strong> Rolling from plate: the pattern is on the neutral (mid-thickness) surface. Marking existing pipe
  with a wrap-around template: choose the outside surface. Weight always uses the neutral surface.</p>
  <p><strong>Pipe needed.</strong> Cut from one straight length, consecutive pieces nest when every other one is turned 180°,
  so the length needed is the sum of the centreline lengths plus one saw kerf per cut.</p>
  <p><strong>Code checks.</strong> The warnings are fabrication sense checks, not a code calculation. Pressure design of miters
  (e.g. ASME B31.3 §304.2.3) needs the wall thickness, design pressure and allowable stress and is outside this tool.</p>
  </div></details>`;
}
