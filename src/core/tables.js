/**
 * Turns a model + its development into the tables the shop actually works
 * from: true lengths, chord girths, element sides, bend angles and pattern
 * coordinates. Kept free of DOM so it can be unit-tested and reused by any
 * exporter.
 *
 * @module core/tables
 */

import { dist3, dist2 } from './vec.js';
import { bendEdges, FLAT_FOLD_DEG } from './model.js';
import { pieceInteriorLines } from './develop.js';

/** Display names for the distinct nodes of one ring. */
export function ringNodes(model, side) {
  const M = model.M;
  const weld = side === 'base' ? model.weldBase : model.weldTop;
  const off = side === 'base' ? 0 : M;
  const seen = new Map();
  const nodes = [];
  for (let i = 0; i < M; i++) {
    const id = off + weld[i];
    if (seen.has(id)) continue;
    seen.set(id, nodes.length);
    nodes.push({
      id, ring: i,
      label: side === 'base' ? String(nodes.length + 1) : `${nodes.length + 1}'`,
      region: model.regions[i].name,
      p: model.verts[id],
    });
  }
  return { nodes, indexOf: seen };
}

/** Summary cards shown above the tables. */
export function summaryCards(model, dev) {
  const m = model.metrics;
  const p = model.params;
  const err = dev ? maxDevError(dev.pieces) : 0;
  return [
    { k: 'Surface area', v: m.areaM2.toFixed(4), u: 'm²', hint: 'Neutral (mid-thickness) surface' },
    { k: `Weight @ ${p.thickness} mm`, v: m.weight.toFixed(2), u: 'kg', accent: true, hint: `${m.unitWeight.toFixed(2)} kg/m² · ${p.allowance}% allowance` },
    { k: 'Enclosed volume', v: m.volume.toFixed(4), u: 'm³', hint: 'Faceted solid between the two openings' },
    { k: 'Base free area', v: m.baseArea.toFixed(4), u: 'm²', hint: `Inside the sheet · mid-thickness girth ${m.baseGirth.toFixed(1)} mm` },
    { k: 'Top free area', v: m.topArea.toFixed(4), u: 'm²', hint: `Inside the sheet · mid-thickness girth ${m.topGirth.toFixed(1)} mm` },
    { k: 'Facet shortfall', v: Math.max(1e-9, m.baseFacetLoss, m.topFacetLoss).toFixed(2), u: '%', accent: Math.max(m.baseFacetLoss, m.topFacetLoss) > 1.5, hint: `Pattern girth vs true perimeter at N = ${p.divisions}` },
    { k: 'Elements', v: String(m.triangleCount), u: 'triangles', hint: `${m.bendCount} real fold lines · max ${m.maxBend.toFixed(1)}°` },
    { k: 'Max side taper', v: m.maxSlopeDeg.toFixed(1), u: '° from vertical', hint: 'Steepest element; keep under ~30° for low pressure drop' },
    { k: 'Pattern accuracy', v: err < 1e-6 ? '±0.000' : `±${err.toFixed(4)}`, u: 'mm', hint: 'Largest difference between a developed edge and its true length' },
    blankCard(dev),
  ];
}

/** Sheet size the biggest blank needs — what you check against stock width. */
function blankCard(dev) {
  const pieces = dev?.pieces || [];
  if (!pieces.length) return { k: 'Largest blank', v: '—', u: '', hint: 'No developable pattern' };
  const biggest = pieces.reduce((a, p) => (p.bounds.w * p.bounds.h > a.bounds.w * a.bounds.h ? p : a));
  return {
    k: 'Largest blank',
    v: `${biggest.bounds.w.toFixed(0)} × ${biggest.bounds.h.toFixed(0)}`,
    u: 'mm',
    hint: `${pieces.length} piece(s); check against your stock width`,
  };
}

export function maxDevError(pieces) {
  let max = 0;
  for (const piece of pieces) {
    for (const t of piece.tris) {
      const [a, b, c] = t.v;
      for (const [u, v] of [[a, b], [b, c], [c, a]]) {
        const p = piece.netDev?.[u], q = piece.netDev?.[v];
        if (!p || !q) continue;
        max = Math.max(max, Math.abs(dist2(p, q) - dist3(piece.lverts[u], piece.lverts[v])));
      }
    }
  }
  return max;
}

/** Chord table around one opening. */
export function girthTable(model, side) {
  const { nodes } = ringNodes(model, side);
  const rows = [];
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i], b = nodes[(i + 1) % nodes.length];
    rows.push({
      from: a.label, to: b.label, region: a.region,
      chord: dist3(a.p, b.p),
      x: a.p[0], y: a.p[1], z: a.p[2],
    });
  }
  return rows;
}

/**
 * The true-length table: every base station to the top station it is joined to,
 * plus the diagonal of the quad that follows it (null where that region is a
 * single triangle, which has no diagonal). These two columns are what you
 * step off with dividers when laying the pattern out by hand.
 */
export function trueLengthTable(model) {
  const rows = [];
  const M = model.M;
  const seen = new Set();
  const nodeB = ringNodes(model, 'base'), nodeT = ringNodes(model, 'top');
  for (let i = 0; i < M; i++) {
    const b = model.weldBase[i], t = M + model.weldTop[i];
    const key = `${b}_${t}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // A square corner repeats one station over its whole arc: step past the
    // empty quads to the one that really follows.
    let j = i;
    while (j < i + M && model.quads[j % M].a0 === model.quads[j % M].a1 && model.quads[j % M].b0 === model.quads[j % M].b1) j++;
    const q = model.quads[j % M];
    const real = q.a0 !== q.a1 && q.b0 !== q.b1;
    rows.push({
      from: nodeB.nodes[nodeB.indexOf.get(b)].label,
      to: nodeT.nodes[nodeT.indexOf.get(t)].label,
      station: model.regions[i].name,
      base: b, top: t,
      ray: dist3(model.verts[b], model.verts[t]),
      diagonal: real ? q.diagonalLength : null,
      diagonalFrom: !real ? '—' : q.forward ? 'base→top+1' : 'base+1→top',
    });
  }
  return rows;
}

/** Every non-degenerate element with its three true side lengths. */
export function elementTable(model, dev) {
  const rows = [];
  for (const piece of dev.pieces) {
    piece.tris.forEach((t, i) => {
      const [a, b, c] = t.v.map((v) => piece.lverts[v]);
      rows.push({
        piece: piece.index + 1,
        n: i + 1,
        s1: dist3(a, b), s2: dist3(b, c), s3: dist3(c, a),
        area: t.area,
      });
    });
  }
  return rows;
}

/**
 * Fold lines with the angle the brake has to put in, and which way it goes with
 * the pattern lying as drawn (inside face up).
 */
export function bendTable(model) {
  const nodeB = ringNodes(model, 'base'), nodeT = ringNodes(model, 'top');
  const label = (id) => (id < model.M ? nodeB.nodes[nodeB.indexOf.get(id)].label : nodeT.nodes[nodeT.indexOf.get(id)].label);
  return bendEdges(model)
    .filter((e) => e.angle > 0.05)
    .sort((a, b) => b.angle - a.angle)
    .map((e) => ({
      a: e.a, b: e.b,
      from: label(e.a), to: label(e.b),
      direction: e.angle <= FLAT_FOLD_DEG ? 'flat' : e.reverse ? 'down' : 'up',
      length: dist3(model.verts[e.a], model.verts[e.b]),
      angle: e.angle,
    }));
}

/** Cut-outline coordinates for each piece from its lower-left corner, ready for manual layout or CNC. */
export function patternCoordinates(dev) {
  return dev.pieces.map((piece) => ({
    name: piece.name,
    bounds: piece.bounds,
    points: piece.outline.slice(0, -1).map((p, i) => ({ n: i + 1, x: p[0] - piece.bounds.minx, y: p[1] - piece.bounds.miny })),
    interior: pieceInteriorLines(piece).map((l) => ({ from: l.a, to: l.b, length: l.length })),
  }));
}

/** Everything as one plain object — used by the JSON/CSV exports. */
export function fullReport(model, dev) {
  return {
    generated: new Date().toISOString(),
    params: model.params,
    metrics: model.metrics,
    warnings: model.warnings,
    summary: summaryCards(model, dev),
    baseGirth: girthTable(model, 'base'),
    topGirth: girthTable(model, 'top'),
    trueLengths: trueLengthTable(model),
    elements: elementTable(model, dev),
    bends: bendTable(model),
    pattern: patternCoordinates(dev),
  };
}

/** CSV of the main tables, for the estimator's spreadsheet. */
export function toCSV(model, dev) {
  const L = [];
  const row = (...c) => L.push(c.map((v) => (typeof v === 'number' ? v.toFixed(3) : `"${String(v).replace(/"/g, '""')}"`)).join(','));
  row('PlateCraft duct transition - report');
  row('Generated', new Date().toISOString());
  L.push('');
  row('Summary'); row('Quantity', 'Value', 'Unit');
  for (const c of summaryCards(model, dev)) row(c.k, c.v, c.u);
  L.push('');
  row('True lengths'); row('Station', 'Base point', 'Top point', 'Ray (base->top)', 'Quad diagonal');
  for (const r of trueLengthTable(model)) row(r.station, r.from, r.to, r.ray, r.diagonal ?? '');
  L.push('');
  row('Base girth'); row('From', 'To', 'Chord', 'X', 'Y', 'Z');
  for (const r of girthTable(model, 'base')) row(r.from, r.to, r.chord, r.x, r.y, r.z);
  L.push('');
  row('Top girth'); row('From', 'To', 'Chord', 'X', 'Y', 'Z');
  for (const r of girthTable(model, 'top')) row(r.from, r.to, r.chord, r.x, r.y, r.z);
  L.push('');
  row('Fold lines'); row('From', 'To', 'Length', 'Angle (deg)', 'Direction (inside face up)');
  for (const r of bendTable(model)) row(r.from, r.to, r.length, r.angle, r.direction);
  L.push('');
  row('Elements'); row('Piece', '#', 'Side 1', 'Side 2', 'Side 3', 'Area mm2');
  for (const r of elementTable(model, dev)) row(r.piece, r.n, r.s1, r.s2, r.s3, r.area);
  L.push('');
  row('Pattern coordinates (mm)');
  for (const p of patternCoordinates(dev)) {
    row(p.name); row('Point', 'X', 'Y');
    for (const q of p.points) row(q.n, q.x, q.y);
    L.push('');
  }
  return L.join('\r\n');
}
