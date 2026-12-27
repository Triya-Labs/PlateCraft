/**
 * Turns a developed piece into the moves a person makes on the sheet with a
 * tape and trammels: one new point at a time, each struck from two points that
 * are already there. The same points are also given as distances from the lower
 * left corner, for marking with a square or on a grid.
 *
 * Point numbers are the ones on the pattern sheet and in the report.
 *
 * @module core/marking
 */

import { dist2 } from './vec.js';
import { pieceInteriorLines } from './develop.js';
import { ringNodes } from './tables.js';
import { bulgeArc } from './flat.js';

/**
 * @typedef {object} Step
 * @property {string} text      what to do
 * @property {[string, number][]} lengths   named lengths in mm
 * @property {(string|number)[]} add        points this step puts on the sheet
 * @property {[string|number, string|number][]} [arcs]  centre → point struck from it
 * @property {[string|number, string|number][]} lines   lines that now exist
 * @property {boolean} [folds]  show the fold lines
 * @property {number} [count]   how many folds there are
 * @property {number} [down]    how many of them go down
 */

/**
 * Plan for one piece of a transition, by triangulation.
 * @returns {{points:object, steps:Step[], folds:object[], byArcs:boolean}}
 */
export function planTriangulated(model, piece) {
  const points = {};
  label(model, piece, 'base', points);
  label(model, piece, 'top', points);

  const { dev, baseIdx, topIdx } = piece;
  const [b0, t0, bN, tN] = [baseIdx[0], topIdx[0], baseIdx.at(-1), topIdx.at(-1)];
  const L = (a, b) => dist2(dev[a], dev[b]);
  const name = (i) => points[i].name;

  /** @type {Step[]} */
  const steps = [{
    text: `Draw the seam line, ${name(b0)} to ${name(t0)}`,
    lengths: [['Length', L(b0, t0)]], add: [b0, t0], lines: [[b0, t0]],
  }];
  const known = new Set([b0, t0]);
  for (const t of piece.tris) {
    const next = t.v.find((i) => !known.has(i));
    if (next === undefined) continue;
    known.add(next);
    const [a, b] = t.v.filter((i) => i !== next);
    steps.push({
      text: `Swing both. They cross at point ${name(next)}`,
      lengths: [[`From ${name(a)}`, L(a, next)], [`From ${name(b)}`, L(b, next)]],
      add: [next], arcs: [[a, next], [b, next]], lines: [[a, next], [b, next]],
    });
  }
  steps.push({
    text: 'Check with a tape before you cut',
    lengths: [[`${name(b0)} to ${name(bN)}`, L(b0, bN)], [`${name(t0)} to ${name(tN)}`, L(t0, tN)]],
    add: [], arcs: [[b0, bN], [t0, tN]], lines: [],
  });

  const folds = pieceInteriorLines(piece);
  const bent = folds.filter((f) => !f.flat);
  if (bent.length) {
    const down = bent.filter((f) => f.reverse).length;
    steps.push({
      text: `Fold up along the highlighted lines${down ? ', and down where marked' : ''}. Leave the dotted ones flat`,
      lengths: [], add: [], lines: [], folds: true, count: bent.length, down,
    });
  }
  return { points, steps, folds, byArcs: true };
}

function label(model, piece, side, points) {
  const { nodes, indexOf } = ringNodes(model, side);
  const [weld, off, ids] = side === 'base'
    ? [model.weldBase, 0, piece.baseIdx] : [model.weldTop, model.M, piece.topIdx];
  ids.forEach((id, s) => {
    if (points[id]) return;
    const short = nodes[indexOf.get(off + weld[piece.ringAt[s]])].label;
    // A one-piece pattern ends where it began, so the last number repeats the first.
    const closing = s > 0 && short === points[ids[0]].label;
    points[id] = { p: piece.dev[id], label: short, name: closing ? `${short} (far end)` : short, up: side === 'top' };
  });
}

/** Plan for one piece of a miter bend: a baseline and numbered ordinates. */
export function planOrdinates(model, piece) {
  const b = piece.bounds;
  const flatFoot = piece.marks.every((m) => Math.abs(m.lo - piece.marks[0].lo) < 0.01);
  const points = {
    s: { p: [b.minx, b.miny], label: '', name: '' },
    e: { p: [b.maxx, b.miny], label: '', name: '' },
  };
  /** @type {Step[]} */
  const steps = [{
    text: 'Draw the baseline and square up both ends',
    lengths: [['Length', b.w], ['Height', b.h]], add: ['s', 'e'], lines: [['s', 'e']],
  }];
  piece.marks.forEach((m, i) => {
    if (!flatFoot) points[`l${i}`] = { p: [m.x, m.lo], label: '', name: '' };
    points[`h${i}`] = { p: [m.x, m.hi], label: String(m.n), name: String(m.n), up: true };
    /** @type {[string, number][]} */
    const up = flatFoot
      ? [['Up', m.hi - b.miny]]
      : [['Low mark', m.lo - b.miny], ['High mark', m.hi - b.miny]];
    /** @type {any[]} */
    const joins = i ? [[`h${i - 1}`, `h${i}`], ...(flatFoot ? [] : [[`l${i - 1}`, `l${i}`]])] : [];
    steps.push({
      text: `Line ${m.n}${m.fold ? ', a fold line' : ''}${flatFoot ? '' : ': mark both ends'}`,
      lengths: [['From left end', m.x - b.minx], ...up],
      add: flatFoot ? [`h${i}`] : [`l${i}`, `h${i}`], lines: joins,
    });
  });
  const curved = model.sec.kind === 'circle' || model.sec.r > 0;
  steps.push({
    text: `Join the marks${curved ? ' with a smooth curve' : ' with straight lines'}, then check the baseline with a tape`,
    lengths: [['Should read', b.w]], add: [], lines: [],
  });
  return { points, steps, folds: [], byArcs: false };
}

/**
 * Outline points worth marking by hand. A cut curve is hundreds of short
 * straights on the pattern, so it is thinned; its ends always stay.
 */
function markable(flat) {
  const all = flat.outline;
  if (all.length <= 60) return all;
  const ends = new Set(flat.edges.map((e) => e.from)), every = Math.ceil(all.length / 48);
  let since = 0;
  return all.filter((p, i) => {
    const keep = ends.has(i) || p[2] || all[(i - 1 + all.length) % all.length][2] || since + 1 >= every;
    since = keep ? 0 : since + 1;
    return keep;
  });
}

/** Centre and radius of a hole made only of arcs about one centre. */
function roundHole(hole) {
  const arcs = hole.map((p, i) => bulgeArc(p, hole[(i + 1) % hole.length], p[2]));
  const [a] = arcs;
  if (!a || arcs.some((x) => !x || Math.abs(x.r - a.r) > 1e-3 || dist2(x.centre, a.centre) > 1e-3)) return null;
  return { centre: a.centre, r: a.r };
}

/**
 * Plan for any flat part: numbered lines from a baseline where it has them,
 * otherwise its corners by square and tape, then its arcs, holes and folds.
 */
export function planFlat(model, flat) {
  const b = flat.bounds;
  const lines = flat.ordinates || [];
  if (lines.length) {
    const x = (v) => v - b.minx, y = (v) => v - b.miny;
    const flatFoot = lines.every((o) => y(o.lo) < 0.01);
    const points = { s: { p: [b.minx, b.miny], label: '', name: '' }, e: { p: [b.maxx, b.miny], label: '', name: '' } };
    const steps = [{ text: 'Draw the baseline and square up both ends', lengths: [['Length', b.w], ['Height', b.h]], add: ['s', 'e'], lines: [['s', 'e']] }];
    lines.forEach((o, i) => {
      if (!flatFoot) points[`l${i}`] = { p: [o.x, o.lo], label: '', name: '' };
      points[`h${i}`] = { p: [o.x, o.hi], label: String(o.n), name: String(o.n), up: true };
      steps.push({
        text: `Line ${o.n}${flatFoot ? '' : ': mark both ends'}`,
        lengths: [['From left end', x(o.x)], ...(flatFoot ? [['Up', y(o.hi)]] : [['Low mark', y(o.lo)], ['High mark', y(o.hi)]])],
        add: flatFoot ? [`h${i}`] : [`l${i}`, `h${i}`],
        lines: i ? [[`h${i - 1}`, `h${i}`], ...(flatFoot ? [] : [[`l${i - 1}`, `l${i}`]])] : [],
      });
    });
    steps.push({ text: 'Join the marks with a smooth curve, then check the baseline with a tape', lengths: [['Should read', b.w]], add: [], lines: [] });
    return { points, steps, folds: [], byArcs: false };
  }

  const points = {}, steps = [];
  const from = (p) => [['From left end', p[0] - b.minx], ['Up', p[1] - b.miny]];
  const ring = markable(flat), n = ring.length;
  ring.forEach((p, i) => {
    points[i] = { p: [p[0], p[1]], label: String(i + 1), name: String(i + 1), up: p[1] > (b.miny + b.maxy) / 2 };
    const straight = i > 0 && !ring[i - 1][2];
    steps.push({
      text: `Mark point ${i + 1}`, lengths: from(p), add: [i],
      lines: [...(straight ? [[i - 1, i]] : []), ...(i === n - 1 && !p[2] ? [[i, 0]] : [])],
    });
  });
  const done = [];
  ring.forEach((p, i) => {
    const arc = bulgeArc(p, ring[(i + 1) % n], p[2]);
    if (!arc) return;
    const hit = done.find((d) => Math.abs(d.r - arc.r) < 1e-3 && dist2(d.centre, arc.centre) < 1e-3);
    if (hit) { hit.to = (i + 1) % n; return; }
    done.push({ ...arc, from: i, to: (i + 1) % n });
  });
  const centres = [];
  done.forEach((d) => {
    let k = centres.findIndex((c) => dist2(c, d.centre) < 1e-3);
    if (k < 0) {
      k = centres.push(d.centre) - 1;
      points[`c${k}`] = { p: d.centre, label: 'C', name: `centre ${k + 1}` };
      steps.push({ text: `Mark arc centre ${k + 1}. It can lie off the plate`, lengths: from(d.centre), add: [`c${k}`], lines: [] });
    }
    steps.push({
      text: `From centre ${k + 1}, swing an arc from point ${d.from + 1} to point ${d.to + 1}`,
      lengths: [['Radius', d.r]],
      add: [], arcs: [[`c${k}`, d.from], [`c${k}`, d.to]], lines: [],
    });
  });
  flat.holes.forEach((hole, h) => {
    const round = roundHole(hole);
    if (round) {
      const id = `h${h}`;
      points[id] = { p: round.centre, label: '', name: '' };
      steps.push({
        text: `Hole ${h + 1}: mark its centre and draw the circle`,
        lengths: [...from(round.centre), ['Radius', round.r]], add: [id], lines: [], circles: [[id, round.r]],
      });
      return;
    }
    if (hole.some((p) => p[2])) {
      const id = (i) => `o${h}_${i % hole.length}`;
      hole.forEach((p, i) => {
        points[id(i)] = { p: p.slice(0, 2), label: '', name: '' };
        const straight = i > 0 && !hole[i - 1][2];
        steps.push({
          text: `Hole ${h + 1}, mark ${i + 1} of ${hole.length}`, lengths: from(p), add: [id(i)],
          lines: [...(straight ? [[id(i - 1), id(i)]] : []), ...(i === hole.length - 1 && !p[2] ? [[id(i), id(0)]] : [])],
        });
      });
      hole.forEach((p, i) => {
        const arc = bulgeArc(p, hole[(i + 1) % hole.length], p[2]);
        if (!arc) return;
        const c = `oc${h}_${i}`;
        points[c] = { p: arc.centre, label: '', name: '' };
        steps.push({
          text: `Hole ${h + 1}: mark the centre and swing an arc from mark ${i + 1} to mark ${((i + 1) % hole.length) + 1}`,
          lengths: [...from(arc.centre), ['Radius', arc.r]], add: [c], arcs: [[c, id(i)], [c, id(i + 1)]], lines: [],
        });
      });
      return;
    }
    // A curved hole has hundreds of points on the pattern: enough to draw it by hand is 24.
    const every = Math.max(1, Math.round(hole.length / 24));
    const ids = hole.map((_, i) => i).filter((i) => i % every === 0).map((i) => {
      const id = `o${h}_${i}`;
      points[id] = { p: hole[i].slice(0, 2), label: '', name: '' };
      return { id, p: hole[i] };
    });
    ids.forEach(({ id, p }, i) => steps.push({
      text: `Hole, mark ${i + 1} of ${ids.length}`, lengths: from(p), add: [id],
      lines: [...(i ? [[ids[i - 1].id, id]] : []), ...(i === ids.length - 1 ? [[id, ids[0].id]] : [])],
    }));
  });
  if (flat.folds.length) {
    const down = flat.folds.filter((f) => f.dir === 'down').length;
    steps.push({
      text: `Fold up along the highlighted lines${down ? ', and down where marked' : ''}`,
      lengths: [], add: [], lines: [], folds: true, count: flat.folds.length, down,
    });
  }
  return {
    points, steps, byArcs: false,
    folds: flat.folds.map((f) => ({ p: f.a, q: f.b, flat: false, reverse: f.dir === 'down', angle: f.angle, length: dist2(f.a, f.b) })),
  };
}
