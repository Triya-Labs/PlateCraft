/**
 * Renders the calculation report: summary cards, warnings and the shop tables.
 * @module ui/report
 */

import {
  summaryCards, girthTable, trueLengthTable, elementTable, bendTable, patternCoordinates,
} from '../core/tables.js';
import { describeShape, sizeRefName } from '../core/profiles.js';

const nf = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

export function renderReport(host, model, dev) {
  const p = model.params;
  const parts = [];

  for (const w of model.warnings) {
    parts.push(`<div class="notice ${w.level === 'error' ? 'error' : w.level === 'warn' ? 'warn' : 'info'}">${esc(w.text)}</div>`);
  }
  const overlapping = dev.pieces.filter((x) => x.selfOverlap);
  if (overlapping.length) {
    parts.push(`<div class="notice warn">${overlapping.length} pattern piece(s) self-overlap when flattened. Move the seam, add pieces, or reduce the offset/tilt.</div>`);
  }
  if (!dev.ok) parts.push('<div class="notice error">One or more pieces could not be developed — the geometry is beyond what a single triangulated strip can flatten.</div>');

  parts.push(`<div class="cards">${summaryCards(model, dev).map(card).join('')}</div>`);

  parts.push(`<div class="notice info"><span><strong>${esc(describeShape(p.base))}</strong> → <strong>${esc(describeShape(p.top))}</strong>
    · ${sizeRefName(p.sizeRef)} sizes · height ${p.height} mm · offset ${p.offsetX}/${p.offsetY} mm · incline ${p.tiltAngle}° @ ${p.tiltAzimuth}°
    · N = ${p.divisions} · ${dev.pieces.length} piece(s), seam at ${dev.seam.stationName}
    · top of piece ${nf(model.metrics.minHeight)}–${nf(model.metrics.maxHeight)} mm above base</span></div>`);

  parts.push(sect('True lengths — base station to top station'));
  parts.push(table(
    ['Station', 'Line', 'Ray base→top (mm)', 'Quad diagonal (mm)', 'Diagonal run'],
    trueLengthTable(model).map((r) => [r.station, `${r.from}–${r.to}`, nf(r.ray), nf(r.diagonal), r.diagonalFrom]),
  ));

  parts.push(sect('Base opening — chord girth'));
  parts.push(table(
    ['From', 'To', 'Region', 'Chord (mm)', 'X', 'Y', 'Z'],
    girthTable(model, 'base').map((r) => [r.from, r.to, r.region, nf(r.chord), nf(r.x), nf(r.y), nf(r.z)]),
  ));

  parts.push(sect('Top opening — chord girth'));
  parts.push(table(
    ['From', 'To', 'Region', 'Chord (mm)', 'X', 'Y', 'Z'],
    girthTable(model, 'top').map((r) => [r.from, r.to, r.region, nf(r.chord), nf(r.x), nf(r.y), nf(r.z)]),
  ));

  parts.push(sect('Elements — every triangle, true side lengths'));
  parts.push(table(
    ['Piece', '#', 'Side 1', 'Side 2', 'Side 3', 'Area (m²)'],
    elementTable(model, dev).map((r) => [r.piece, r.n, nf(r.s1), nf(r.s2), nf(r.s3), nf(r.area / 1e6, 4)]),
  ));

  const bends = bendTable(model);
  if (bends.length) {
    parts.push(sect('Fold lines — brake angles'));
    parts.push(table(
      ['Line', 'Length (mm)', 'Bend angle (°)', 'Direction, inside face up'],
      bends.map((r) => [`${r.from}–${r.to}`, nf(r.length), nf(r.angle, 2), r.direction]),
    ));
  }

  for (const piece of patternCoordinates(dev)) {
    parts.push(sect(`Pattern coordinates — ${piece.name}`));
    parts.push(`<div class="hint" style="margin:-4px 0 8px">Cut outline, origin at the lower-left of the piece. Sheet needed: ${nf(piece.bounds.w)} × ${nf(piece.bounds.h)} mm.</div>`);
    parts.push(table(['Point', 'X (mm)', 'Y (mm)'], piece.points.map((q) => [q.n, nf(q.x, 2), nf(q.y, 2)])));
  }

  parts.push(method());
  host.innerHTML = parts.join('');
}

const card = (c) => `<div class="card${c.accent ? ' accent' : ''}">
  <div class="k">${esc(c.k)}</div>
  <div class="v">${esc(c.v)}<small>${esc(c.u)}</small></div>
  ${c.hint ? `<div class="h">${esc(c.hint)}</div>` : ''}</div>`;

const sect = (t) => `<h2 class="sect">${esc(t)}</h2>`;

function table(head, rows) {
  const th = head.map((h) => `<th>${esc(h)}</th>`).join('');
  const tb = rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('');
  return `<div class="tablewrap"><table><thead><tr>${th}</tr></thead><tbody>${tb}</tbody></table></div>`;
}

function method() {
  return `<details class="method"><summary>Method &amp; assumptions</summary><div class="body">
  <p><strong>One engine, every geometry.</strong> Both openings are sampled into the same station ring —
  four corner arcs and four straight sides — using <code>N/4</code> facets per corner. A square corner collapses its
  arc onto one point (giving the classic gore fan) and a circle collapses its straight sides to zero length
  (giving the flat triangles). Because both rings share the same indexing, one triangulation routine covers
  rectangular, radiused, round, flat-oval and elliptical ends in any combination.</p>
  <p><strong>Development.</strong> The surface is one edge-connected strip of triangles. Each triangle is laid on the
  sheet by intersecting two arcs struck from the previously placed edge — radii equal to the true 3D side
  lengths — so every developed edge is a true length by construction. The <em>pattern accuracy</em> figure above is
  the largest measured difference between a developed edge and its 3D length; it is the app's own check on itself.</p>
  <p><strong>Areas and weight.</strong> Area is the sum of the 3D triangle areas (<code>½|u×v|</code>) on the neutral
  (mid-thickness) surface. Weight is <code>ρ·t·A·(1+allowance)</code>. For a concentric rectangular transition this agrees
  exactly with the closed form <code>A=(X1+X2)·√(H²+((Y1−Y2)/2)²)+(Y1+Y2)·√(H²+((X1−X2)/2)²)</code>.</p>
  <p><strong>Round ends</strong> are cut to the true arc length by default, so a rolled end mates its pipe at any N: the facet
  points sit slightly outside the nominal size so that the chords add up to the full girth. With straight facets instead, the points sit
  exactly on the size and <strong>facet shortfall</strong> is the chord girth against the true perimeter. At N=8 a round end
  is really an octagon (about 2.6 % short); at N=16 it is 0.6 %, at N=24 about 0.3 %. Use 16 or more where the
  round end has to mate a rolled pipe or a spigot.</p>
  <p><strong>Geometry conventions.</strong> The base opening lies in the plane z = 0, centred on the origin. H is the
  vertical rise to the centre of the top opening; dtX/dtY shift it in plan; A tilts its plane about the horizontal
  axis perpendicular to the azimuth direction, and the top opening keeps its true size in that tilted plane.
  Sizes may be given inside, mid-thickness or outside; the pattern is always developed at mid-thickness, so inside sizes gain one
  thickness overall and outside sizes lose one.</p>
  <p><strong>Output.</strong> DXF is R12 in millimetres with <code>$INSUNITS = 4</code>, layered CUT / BEND / DIM / TEXT /
  NOTE, plotted 1:1. Dimensions are written as real geometry rather than DIMENSION entities so they survive any
  import path. Nothing leaves the browser — the app is offline-first and stores no data.</p>
  </div></details>`;
}
