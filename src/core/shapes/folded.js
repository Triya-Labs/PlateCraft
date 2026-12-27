/**
 * Parts folded on a press brake: bent profiles of any section, and trays, boxes
 * and lids with folded walls.
 *
 * A section is a chain of straight legs joined by bends. The sheet is laid out
 * along the neutral line: each straight keeps its length and each bend uses
 * angle × (r + K·t). The inside face is up on every pattern.
 *
 * @module core/shapes/folded
 */

import { bendOf, bendAllowance, bendDeduction, insideSetback, midSetback, outsideSetback } from '../bend.js';
import { polylineSelfIntersects } from '../develop.js';
import { Mesh } from '../flat/mesh.js';
import { readNumbers, metalChecks, failed, shapeModel, rad, err, warn, info } from './common.js';

const SQUARE = Math.PI / 2;
const mm = (v) => String(+v.toFixed(1));

/** Shortest flange most brakes can hold, measured outside: a common rule of thumb, not a limit of the metal. */
const shortFlange = ({ t, r }) => 4 * t + r;

/* ----------------------------------------------------------------- profile */

export const PROFILE = {
  form: 'u', legs: [50, 100, 50], turns: [90, 90], length: 1000, sizeRef: 'od', hem1: 0, hem2: 0, hemGap: 0, hemSide: 'up',
};

/** Usual sections. Turns are how far the sheet bends from flat; up is positive. */
export const FORMS = {
  l: { legs: [50, 50], turns: [90] },
  u: { legs: [50, 100, 50], turns: [90, 90] },
  z: { legs: [50, 100, 50], turns: [90, -90] },
  c: { legs: [20, 60, 150, 60, 20], turns: [90, 90, 90, 90] },
  hat: { legs: [30, 50, 80, 50, 30], turns: [90, -90, -90, 90] },
};
export const MAX_LEGS = 12;

/**
 * Lay a chain of legs out flat.
 * @param {{size:number, ref:string}[]} legs lengths to the sharp corner of the faces named by `ref`
 * @param {{angle:number, up:boolean, r:number, hem?:boolean}[]} bends between them, angles in radians
 * @returns {{straights:number[], bends:Record<string, any>[], width:number}}
 */
export function layChain(legs, bends, { t, k }) {
  const back = (b, ref) => {
    if (b.hem) return b.r + t; // a hem is always measured over its fold
    return { id: insideSetback(b.angle, b.r), mean: midSetback(b.angle, b.r, t) }[ref] ?? outsideSetback(b.angle, b.r, t);
  };
  const straights = legs.map((leg, i) => leg.size - (i ? back(bends[i - 1], leg.ref) : 0) - (i < bends.length ? back(bends[i], leg.ref) : 0));
  let x = 0;
  const out = bends.map((b, i) => {
    const from = x + straights[i], allowance = bendAllowance(b.angle, b.r, t, k);
    x = from + allowance;
    return { ...b, from, to: x, at: from + allowance / 2, allowance };
  });
  return { straights, bends: out, width: x + straights.at(-1) };
}

/** The folded section at mid-thickness, starting level at the origin. `offset` moves to the upper (+) or lower (−) face. */
function trace(chain, t, offset = 0, from = 0, to = chain.straights.length - 1) {
  const pts = [], corners = [];
  let p = [0, 0], a = 0;
  const put = () => pts.push([p[0] - Math.sin(a) * offset, p[1] + Math.cos(a) * offset]);
  for (let i = from; i <= to; i++) {
    put();
    p = [p[0] + Math.cos(a) * chain.straights[i], p[1] + Math.sin(a) * chain.straights[i]];
    put();
    if (i === to) break;
    const b = chain.bends[i], s = b.up ? 1 : -1, R = b.r + t / 2;
    const c = [p[0] - Math.sin(a) * R * s, p[1] + Math.cos(a) * R * s];
    const steps = Math.max(4, Math.ceil(b.angle / 0.2));
    const a0 = a;
    for (let j = 1; j <= steps; j++) {
      a = a0 + (s * b.angle * j) / steps;
      p = [c[0] + Math.sin(a) * R * s, c[1] - Math.cos(a) * R * s];
      if (j * 2 === steps || (steps % 2 && j * 2 === steps + 1)) corners.push(pts.length);
      if (j < steps) put();
    }
  }
  return { pts, corners };
}

export function buildProfile(params) {
  const raw = params.profile || {};
  const { v, warnings } = readNumbers(raw, 'profile', {
    length: ['Length', 0, 1e5], hem1: ['First hem', -0, 1e4], hem2: ['Last hem', -0, 1e4], hemGap: ['Hem gap', -0, 1e3],
  });
  warnings.push(...metalChecks(params, true));
  const legs = (raw.legs || []).map(Number), turns = (raw.turns || []).map(Number);
  if (legs.length < 2 || legs.length > MAX_LEGS || turns.length !== legs.length - 1) warnings.push(err(`A profile needs 2 to ${MAX_LEGS} sides, with one bend between each two.`));
  legs.forEach((x, i) => { if (!(x > 0) || raw.legs[i] === '') warnings.push(err(`Side ${i + 1} must be more than zero.`, `profile.legs.${i}`)); });
  turns.forEach((x, i) => {
    if (!(Math.abs(x) >= 1 && Math.abs(x) <= 165) || raw.turns[i] === '') warnings.push(err(`Bend ${i + 1} must turn between 1° and 165°, up or down.`, `profile.turns.${i}`));
  });
  if (failed(warnings)) return shapeModel('profile', params, { warnings });

  const bend = bendOf(params), { t, r, k } = bend;
  const hemUp = v.hemSide !== 'down', first = v.hem1 > 0 ? 1 : 0;
  const hem = { angle: Math.PI, up: hemUp, r: v.hemGap / 2, hem: true };
  const chain = layChain([
    ...(first ? [{ size: v.hem1, ref: 'od' }] : []),
    ...legs.map((size) => ({ size, ref: v.sizeRef })),
    ...(v.hem2 > 0 ? [{ size: v.hem2, ref: 'od' }] : []),
  ], [
    ...(first ? [hem] : []),
    ...turns.map((d) => ({ angle: rad(Math.abs(d)), up: d > 0, r })),
    ...(v.hem2 > 0 ? [hem] : []),
  ], bend);

  chain.straights.forEach((s, i) => {
    if (s >= -1e-9) return;
    const side = i - first;
    const hemmed = side < 0 || side >= legs.length;
    const field = side < 0 ? 'profile.hem1' : hemmed ? 'profile.hem2' : `profile.legs.${side}`;
    warnings.push(err(`${hemmed ? 'The hem' : `Side ${side + 1}`} is ${mm(-s)} mm too short for the bends on it. Make it longer or use a smaller bend radius.`, field));
  });
  if (failed(warnings)) return shapeModel('profile', params, { warnings });

  // The folded section must not run through itself. Hems lie against their own side and are left out.
  const last = first + legs.length - 1;
  const up = trace(chain, t, t / 2, first, last).pts, low = trace(chain, t, -t / 2, first, last).pts;
  const around = [...up, ...low.reverse(), up[0]].filter((p, i, a) => !i || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 1e-6);
  if (t > 0 && polylineSelfIntersects(around)) warnings.push(err('The folded section runs into itself. Shorten a side or change a bend.'));
  const outside = (i) => chain.straights[i] + (i > 0 ? outsideSetback(Math.min(chain.bends[i - 1].angle, SQUARE), r, t) : 0) + (i < chain.bends.length ? outsideSetback(Math.min(chain.bends[i].angle, SQUARE), r, t) : 0);
  const thin = legs.map((_, i) => i).filter((i) => outside(i + first) < shortFlange(bend) - 1e-9);
  if (thin.length) warnings.push(warn(`Side ${thin.map((i) => i + 1).join(' and ')} may be too short for the brake to hold. A common least size here is ${mm(shortFlange(bend))} mm outside.`, `profile.legs.${thin[0]}`));

  const L = v.length, W = chain.width;
  const raws = [{
    name: 'Profile', contour: [[0, 0], [W, 0], [W, L], [0, L]], edges: ['free', 'free', 'free', 'free'],
    folds: chain.bends.map((b) => ({ a: [b.at, 0], b: [b.at, L], angle: b.angle, dir: b.up ? 'up' : 'down', radius: b.r, allowance: b.allowance })),
  }];
  const { pts, corners } = trace(chain, t);
  const box = [up, low].flat();
  const span = (j) => Math.max(...box.map((p) => p[j])) - Math.min(...box.map((p) => p[j]));
  const mesh = new Mesh().grid([pts.map(([x, z]) => [x, 0, z]), pts.map(([x, z]) => [x, L, z])], { wires: corners });
  const list = chain.bends.map((b) => ({ ...b, deduction: b.hem ? 2 * (b.r + t) - b.allowance : bendDeduction(b.angle, b.r, t, k, 'od') }));
  return shapeModel('profile', params, { raws, mesh, warnings, data: { chain, bends: list, width: W, length: L, across: span(0), high: span(1), section: pts } });
}

/* -------------------------------------------------------------------- tray */

export const TRAY = {
  use: 'tray', w: 400, l: 600, h: 80, sizeRef: 'od', clearance: 1, lip: 0, lipSide: 'in', relief: 'round', tab: 0,
};

/** One quarter of the blank, from the rim of the wall at +x round to the rim of the wall at +y. */
function trayCorner({ xb, yb, sx, sy, bend, lip, lipSide, relief, tab }) {
  const { r, t } = bend, slit = Math.max(1, t);
  // The end of a wall, as [distance along the wall, distance from the middle of the tray], root to rim.
  const wall = (e, s, root, id, tabbed) => {
    const u = e - (r + t);
    // With square relief the wall already starts back at the tab's bend.
    const out = tabbed && relief === 'square' ? [] : [[e, root, id]];
    if (tabbed) {
      const tip = u + bend.BA + tab - (r + t);
      const top = lip ? s.t3 - slit : s.t3;
      if (out.length) out.push([e, s.t2, 'free']);
      out.push([u, s.t2, 'free'], [u, s.t2 + slit, 'free'], [tip, s.t2 + slit, 'free'], [tip, top, 'free']);
      if (lip) out.push([u, top, 'free'], [u, s.t3, 'free'], [e, s.t3, id]);
    } else out.push([e, s.t3, id]);
    if (lip) {
      const flat = lip - (r + t);
      if (lipSide === 'in') out.push([e - r, s.t4, id], [e - r - flat, s.t4 + flat, id]);
      else out.push([e, s.t4, 'free'], [e + r + t, s.t4, id], [e + r + t + flat, s.t4 + flat, id]);
    }
    return out;
  };
  const cx = (sx.t1 + sx.t2) / 2, cy = (sy.t1 + sy.t2) / 2, R = bend.BA / Math.SQRT2;
  let rootA = xb, rootB = yb, between = [], bulge = 0;
  if (relief === 'square') {
    rootA = sx.t2; rootB = sy.t2;
    between = [[sx.t2, sy.t1], [sx.t1, sy.t1], [sx.t1, sy.t2]];
  } else if (relief === 'round') {
    rootA = cx + Math.sqrt(R * R - (yb - cy) ** 2);
    rootB = cy + Math.sqrt(R * R - (xb - cx) ** 2);
    let sweep = Math.atan2(rootB - cy, xb - cx) - Math.atan2(yb - cy, rootA - cx);
    while (sweep >= 0) sweep -= 2 * Math.PI;
    bulge = Math.tan(sweep / 4);
  }
  const A = wall(yb, sx, rootA, tab > 0 ? 'free' : 'seam1', false), B = wall(xb, sy, rootB, tab > 0 ? 'free' : 'seam2', tab > 0);
  // Each point carries the edge id of the segment that leaves it.
  const pts = [];
  for (let i = A.length - 1; i >= 0; i--) pts.push({ p: [A[i][1], A[i][0]], id: i ? A[i - 1][2] : 'free' });
  if (relief === 'none') pts.pop(); // both walls start at the same point
  else {
    if (bulge) pts.at(-1).p.push(bulge);
    for (const p of between) pts.push({ p, id: 'free' });
  }
  B.forEach((q, i) => pts.push({ p: [q[0], q[1]], id: i < B.length - 1 ? q[2] : 'free' }));
  return { pts, foldEnd: { none: [yb, xb], square: [sy.t1, sx.t1], round: [cy - R, cx - R] }[relief] };
}

/** The same quarter reflected, walked the other way. */
function reflect(pts, sx, sy) {
  const n = pts.length;
  return pts.map((_, i) => {
    const q = pts[n - 1 - i], lead = pts[n - 2 - i];
    const p = [q.p[0] * sx, q.p[1] * sy];
    if (lead?.p[2]) p.push(lead.p[2]); // mirrored and reversed, so its sign stays
    return { p, id: lead ? lead.id : 'free' };
  });
}

export function buildTray(params) {
  const { v, warnings } = readNumbers(params.tray, 'tray', {
    w: ['Width', 0, 1e5], l: ['Length', 0, 1e5], h: ['Depth', 0, 1e4], lip: ['Lip width', -0, 1e4], tab: ['Corner tab', -0, 1e4], clearance: ['Clearance', -0, 100],
  });
  warnings.push(...metalChecks(params, true));
  if (failed(warnings)) return shapeModel('tray', params, { warnings });
  const { t, r, k } = bendOf(params), BA = bendAllowance(SQUARE, r, t, k), sb = r + t;
  const bend = { t, r, k, BA };
  const lid = v.use === 'lid';

  // Everything is worked from the inside width and length and the overall depth.
  const less = { id: 0, mean: t, od: 2 * t }[v.sizeRef] ?? 0;
  const xb = (lid ? v.w + 2 * v.clearance : v.w - less) / 2, yb = (lid ? v.l + 2 * v.clearance : v.l - less) / 2;
  const plates = v.lip > 0 && v.lipSide === 'in' ? 2 : 1; // metal above and below the inside depth
  const H = v.h + (lid ? 1 : { id: 1, mean: 0.5, od: 0 }[v.sizeRef] ?? 0) * plates * t;
  const wallFlat = H - sb - (v.lip > 0 ? sb : 0);
  const side = (half) => {
    const t1 = half - r, t2 = t1 + BA, t3 = t2 + wallFlat;
    return { t1, t2, t3, t4: t3 + BA };
  };
  const sx = side(xb), sy = side(yb);
  const cornerRoom = v.relief === 'none' ? 0 : Math.max(0, BA / Math.SQRT2 - BA / 2);
  if (sx.t1 - cornerRoom <= 0) warnings.push(err('The width is too small for the bends on it.', 'tray.w'));
  if (sy.t1 - cornerRoom <= 0) warnings.push(err('The length is too small for the bends on it.', 'tray.l'));
  if (wallFlat < -1e-9) warnings.push(err(`The walls are ${mm(-wallFlat)} mm too low for the bends on them.`, 'tray.h'));
  if (v.lip > 0) {
    if (v.lip < sb - 1e-9) warnings.push(err(`The lip must be at least ${mm(sb)} mm to take its bend.`, 'tray.lip'));
    if (v.lipSide === 'in' && v.lip - t >= Math.min(xb, yb)) warnings.push(err('The lips meet in the middle. Make them narrower.', 'tray.lip'));
  }
  if (v.tab > 0) {
    if (v.tab < sb - 1e-9) warnings.push(err(`The corner tab must be at least ${mm(sb)} mm to take its bend.`, 'tray.tab'));
    if (wallFlat <= 3 * Math.max(1, t)) warnings.push(err('The walls are too low for corner tabs.', 'tray.tab'));
    if (xb - sb <= 0 || v.tab >= 2 * yb - 2 * t) warnings.push(err('The corner tabs do not fit inside.', 'tray.tab'));
  }
  if (failed(warnings)) return shapeModel('tray', params, { warnings });
  const relief = v.tab > 0 && v.relief === 'round' ? 'square' : v.relief;
  if (relief !== v.relief) warnings.push(info('Corner relief is cut square where there are tabs.'));
  if (H < shortFlange(bend) - 1e-9 || (v.lip > 0 && v.lip < shortFlange(bend) - 1e-9) || (v.tab > 0 && v.tab < shortFlange(bend) - 1e-9)) {
    warnings.push(warn(`A wall, lip or tab may be too short for the brake to hold. A common least size here is ${mm(shortFlange(bend))} mm outside.`));
  }
  if (v.lip > 0 && v.lipSide === 'in') warnings.push(info('Fold the lips before the walls, and check that your punch can reach inside them.'));
  if (v.relief === 'none' && t > 1.5) warnings.push(warn('Without corner relief, plate this thick can tear or bulge at the corners.', 'tray.relief'));

  const { pts, foldEnd } = trayCorner({ xb, yb, sx, sy, bend, lip: v.lip, lipSide: v.lipSide, relief, tab: v.tab });
  const contour = [...pts, ...reflect(pts, -1, 1), ...pts.map((q) => ({ ...q, p: [-q.p[0], -q.p[1], ...q.p.slice(2)] })), ...reflect(pts, 1, -1)];
  const folds = [];
  const fold = (a, b, dir = 'up') => folds.push({ a, b, angle: SQUARE, dir, radius: r, allowance: BA });
  const lipEnd = v.lipSide === 'in' ? r / 2 : 0, lipDir = v.lipSide === 'in' ? 'up' : 'down';
  for (const s of [1, -1]) {
    const x = (s * (sx.t1 + sx.t2)) / 2, y = (s * (sy.t1 + sy.t2)) / 2;
    fold([x, -foldEnd[0]], [x, foldEnd[0]]);
    fold([-foldEnd[1], y], [foldEnd[1], y]);
    if (v.lip > 0) {
      const lx = (s * (sx.t3 + sx.t4)) / 2, ly = (s * (sy.t3 + sy.t4)) / 2;
      fold([lx, lipEnd - yb], [lx, yb - lipEnd], lipDir);
      fold([lipEnd - xb, ly], [xb - lipEnd, ly], lipDir);
    }
    if (v.tab > 0) {
      const slit = Math.max(1, t), u = xb - sb + BA / 2, top = v.lip > 0 ? sy.t3 - slit : sy.t3;
      for (const q of [1, -1]) fold([q * u, s * (sy.t2 + slit)], [q * u, s * top]);
    }
  }
  const name = lid ? 'Lid' : 'Tray';
  const raws = [{ name, contour: contour.map((q) => q.p), edges: contour.map((q) => q.id), folds, edgeNames: { seam1: 'Corner, long wall', seam2: 'Corner, end wall' } }];

  // Preview at mid-thickness with sharp corners.
  const mx = xb + t / 2, my = yb + t / 2, z0 = t / 2, z1 = H - (v.lip > 0 ? t / 2 : 0);
  const ring = (x, y, z) => [[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]];
  const e = v.lip > 0 ? (v.lipSide === 'in' ? -1 : 1) * (v.lip - t / 2) : 0;
  const rings = [ring(mx, my, z0), ring(mx, my, z1), ...(v.lip > 0 ? [ring(mx + e, my + e, z1)] : [])];
  const mesh = new Mesh().tube(rings).polygon([[-mx, -my], [-mx, my], [mx, my], [mx, -my]], ([x, y]) => [x, y, z0]);
  const blank = Math.max(sx.t3, v.lip > 0 ? sx.t4 + v.lip - sb : 0), blankY = Math.max(sy.t3, v.lip > 0 ? sy.t4 + v.lip - sb : 0);
  return shapeModel('tray', params, {
    raws, mesh, warnings, base: rings[0], top: rings.at(-1),
    data: {
      lid, bend, inside: [2 * xb, 2 * yb, H - t * plates], outside: [2 * xb + 2 * t, 2 * yb + 2 * t, H], blank: [2 * blank, 2 * blankY],
      lines: { base: [sx.t1 + sx.t2, sy.t1 + sy.t2], lip: v.lip > 0 ? [sx.t3 + sx.t4, sy.t3 + sy.t4] : null }, half: [mx, my], mesh: [z0, z1],
    },
  });
}
