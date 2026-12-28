/**
 * The marking-out plan of every piece of an evaluated part, as the person has
 * asked for it: on the chosen face, and with the joint allowances added last.
 *
 * Plans are worked out on the net pattern, because its numbered points are the
 * ones on the pattern sheet and in the report.
 *
 * @module parts/markPlans
 */

import { edgeGrowth } from '../core/joints.js';
import { stiffenMarks } from '../core/stiffen.js';

/** Turn a piece and its plan over, so that the other face is up. */
function turned(piece, plan) {
  const flip = (p) => [-p[0], ...p.slice(1, 2)];
  const ring = piece.outline.map((p) => (p[2] ? [...flip(p), -p[2]] : flip(p)));
  const b = piece.bounds;
  return {
    piece: { ...piece, outline: ring, bounds: { ...b, minx: -b.maxx, maxx: -b.minx } },
    plan: {
      ...plan,
      points: Object.fromEntries(Object.entries(plan.points).map(([k, v]) => [k, { ...v, p: flip(v.p) }])),
      folds: plan.folds.map((f) => ({ ...f, p: flip(f.p), q: flip(f.q), reverse: !f.reverse })),
      steps: plan.steps.map((s) => (s.folds ? { ...s, down: s.count - s.down, text: foldText(s.count, s.count - s.down, plan.folds.some((f) => f.flat)) } : fromLeft(s, b.maxx - b.minx))),
    },
  };
}

/** Lengths given from the left end are from the other end once the sheet is turned. */
const fromLeft = (step, width) => ({
  ...step,
  lengths: step.lengths.map(([label, v]) => (/from left/i.test(label) ? [label, width - v] : [label, v])),
});

/** A tape has no minus sign: say which side of the end or edge instead. */
const plainLengths = (step) => ({
  ...step,
  lengths: step.lengths.map(([label, v]) => {
    if (v > -0.05) return [label, Math.max(0, v)];
    return [label.replace(/from left end/i, 'left of the end').replace(/\bup\b/i, 'below the edge'), -v];
  }),
});

function foldText(count, down, flat) {
  const way = down === count ? 'Fold down along the highlighted lines'
    : `Fold up along the highlighted lines${down ? ', and down where marked' : ''}`;
  return `${way}${flat ? '. Leave the dotted ones flat' : ''}`;
}

/** The step that adds the allowances, or null when no edge grows or shrinks. */
function jointStep(flats, joints) {
  const seen = new Map();
  for (const f of flats) for (const e of f.edges) {
    const { d } = edgeGrowth(e.id, joints);
    if (d) seen.set(`${e.name}|${d}`, [e.name, d]);
  }
  const all = [...seen.values()];
  if (!all.length) return null;
  const grow = all.filter(([, d]) => d > 0), cut = all.filter(([, d]) => d < 0);
  return {
    text: [grow.length && 'Add the allowances outside the lines', cut.length && `${grow.length ? 'cut back' : 'Cut back'} the weld gaps inside them`].filter(Boolean).join(', and '),
    lengths: all.map(([name, d]) => [d < 0 ? `${name}, cut back` : name, Math.abs(d)]),
    add: [], lines: [], edges: true,
  };
}

const STIFFEN_TEXT = { cross: 'Mark the cross-break lines, corner to corner of each panel', bead: 'Mark the bead lines across each panel', stiffener: 'Mark where the stiffeners go across each panel' };

/** Adds the stiffening lines, from both ends of each, to a plan. `net` is the piece without its joints. */
function withStiffening(plan, net, settings, halved) {
  const lines = net && settings ? stiffenMarks(net, settings, halved) : [];
  if (!lines.length) return plan;
  const points = { ...plan.points }, b = net.bounds;
  const steps = lines.map((m, i) => {
    points[`k${i}a`] = { p: m.a, label: '', name: '' };
    points[`k${i}b`] = { p: m.b, label: '', name: '' };
    return {
      text: `${STIFFEN_TEXT[m.kind]}: line ${i + 1} of ${lines.length}`,
      lengths: [['From left end', m.a[0] - b.minx], ['Up', m.a[1] - b.miny], ['Other end, from left end', m.b[0] - b.minx], ['Other end, up', m.b[1] - b.miny]],
      add: [`k${i}a`, `k${i}b`], lines: [[`k${i}a`, `k${i}b`]],
    };
  });
  const at = plan.steps.findIndex((s) => s.folds);
  const all = [...plan.steps];
  all.splice(at < 0 ? all.length : at, 0, ...steps);
  return { ...plan, points, steps: all };
}

/**
 * @param {Record<string, any>} result evaluatePart()
 * @returns {{piece:Record<string, any>, plan:Record<string, any>, name:string, face:string}[]}
 */
export function markPlans(result) {
  const { def, model, dev, flats, params } = result;
  const nets = def.flats ? def.flats(model, dev) : dev.pieces;
  const flatWalls = def.stiffen?.(params);
  return dev.pieces.map((net, i) => {
    let piece = net, plan = withStiffening(def.plan(model, net), nets[i], flatWalls && params.stiffen, flatWalls === 'halved');
    const native = net.face || (/outside/i.test(def.side) ? 'outside' : 'inside');
    const face = params.faceUp || native;
    if (face !== native) ({ piece, plan } = turned(piece, plan));
    let own = flats.filter((f) => f.piece === i);
    if (!own.length) own = flats.filter((f) => f.name === net.name);
    const extra = jointStep(own, params.joints);
    if (extra) {
      const at = plan.steps.findIndex((s) => s.folds);
      const steps = [...plan.steps];
      steps.splice(at < 0 ? steps.length : at, 0, extra);
      plan = { ...plan, steps };
    }
    plan = { ...plan, steps: plan.steps.map(plainLengths) };
    return { piece, plan, name: def.pieceName(net, i), face };
  });
}
