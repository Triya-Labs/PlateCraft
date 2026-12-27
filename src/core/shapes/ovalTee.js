/**
 * Flat-oval or round branch on a flat-oval main: the branch pattern and the hole.
 *
 * The main lies along x. Its size `h` is measured in the direction the branch
 * leaves and `w` across it, so the branch comes off a flat side when `w` is the larger
 * and off a rounded side when it is not. The branch sits on the outside of the
 * main and the hole matches its bore.
 *
 * @module core/shapes/ovalTee
 */

import { ovalOf, ovalAt, ovalRing, ovalDepth, unrollOval } from '../flat/section.js';
import { halfTurn } from '../flat/rolled.js';
import { peak } from '../flat/pipecut.js';
import { rectPath } from '../flat/path.js';
import { Mesh } from '../flat/mesh.js';
import { readNumbers, metalChecks, failed, shapeModel, toMean, rad, err, info } from './common.js';

export const OVAL_TEE = {
  w: 700, h: 300, along: 400, across: 200, sizeRef: 'id', angle: 90, offset: 0, reach: 350, seam: 'heel', divisions: 16,
  hole: 'plate', mainLength: 900, position: 450,
};

/** Height of an oval's upper side above its centre line, `y` across it. */
export const crownAt = (o, y) => o.fv + Math.sqrt(Math.max(0, o.r ** 2 - Math.max(0, Math.abs(y) - o.fu) ** 2));

export function buildOvalTee(params) {
  const p = params.ovalTee, plate = p?.hole === 'plate';
  const { v, warnings } = readNumbers(p, 'ovalTee', {
    w: ['Main size across the branch', 0, 1e5], h: ['Main size along the branch', 0, 1e5],
    along: ['Branch size along the main', 0, 1e5], across: ['Branch size across the main', 0, 1e5],
    angle: ['Branch angle', 30, 150], offset: ['Shift off centre', -1e5, 1e5], reach: ['Branch length', 0, 1e5], divisions: ['Marking lines', 4, 96],
    ...(plate ? { mainLength: ['Main length', 0, 1e5], position: ['Branch position', 0, 1e5] } : {}),
  });
  warnings.push(...metalChecks(params));
  const stop = () => shapeModel('ovalTee', params, { warnings });
  if (failed(warnings)) return stop();

  const t = Number(params.thickness) || 0, s = toMean(v.sizeRef, t), e = v.offset, beta = rad(v.angle);
  const main = ovalOf(v.w + s, v.h + s), pipe = ovalOf(v.along + s, v.across + s);
  if (main.r * 2 <= t) { warnings.push(err('The sheet is too thick for the main.', v.w < v.h ? 'ovalTee.w' : 'ovalTee.h')); return stop(); }
  if (pipe.r * 2 <= t) { warnings.push(err('The sheet is too thick for the branch.', v.along < v.across ? 'ovalTee.along' : 'ovalTee.across')); return stop(); }
  const outer = ovalOf(main.a + t, main.b + t), bore = ovalOf(pipe.a - t, pipe.b - t);
  if (Math.abs(e) + bore.b / 2 > outer.a / 2 + 1e-9) {
    warnings.push(err(e ? 'The branch runs off the side of the main. Reduce the shift or the branch size.' : 'The branch is wider than the main.', e ? 'ovalTee.offset' : 'ovalTee.across'));
    return stop();
  }

  // Distance along the branch, from the centre line of the main to its outside.
  const reachTo = (u, y) => (crownAt(outer, y) + u * Math.cos(beta)) / Math.sin(beta);
  /** Cut square through the wall, so each line stops at the first point of the wall that touches. */
  const cut = (q) => {
    const f = (d) => reachTo(q.u + d * q.nu, e + q.v + d * q.nv);
    // Only the part of the wall above the main can touch it.
    const room = (Math.sign(q.nv) * (outer.a / 2) - (e + q.v)) / (q.nv || 1);
    const hi = Math.abs(q.nv) > 1e-12 ? Math.min(t / 2, room) : t / 2;
    return hi <= -t / 2 || t < 1e-12 ? f(-t / 2) : f(peak(f, -t / 2, hi));
  };
  const lines = ovalRing(pipe, 0, 720).map(cut);
  const longestCut = Math.max(...lines), shortestCut = Math.min(...lines);
  if (v.reach <= longestCut) { warnings.push(err(`The branch is too short: it must be more than ${longestCut.toFixed(1)} mm, measured from the centre of the main.`, 'ovalTee.reach')); return stop(); }

  const seam = { crotch: 0, side: pipe.girth / 4, heel: pipe.girth / 2 }[v.seam] ?? pipe.girth / 2;
  const raws = [{
    ...halfTurn(unrollOval(pipe, { from: seam, divisions: v.divisions, lo: cut, hi: () => v.reach, edgeLo: 'joint1', edgeHi: 'end2' })),
    name: 'Branch', edgeNames: { joint1: 'Cut to the main', end2: 'Free end of the branch' },
  }];

  // The hole: the bore where it meets the outside of the main, on the mid-thickness girth.
  const girthAt = (y) => { const c = Math.max(0, Math.abs(y) - outer.fu); return Math.sign(y) * (Math.min(Math.abs(y), outer.fu) + main.r * Math.asin(Math.min(1, c / outer.r))); };
  const edge = ovalRing(bore, 0, 720).map((q) => {
    const y = e + q.v, l = reachTo(q.u, y);
    return { x: l * Math.cos(beta) + q.u * Math.sin(beta), y, s: girthAt(y) };
  });
  const xs = edge.map((q) => q.x), ys = edge.map((q) => q.s);
  const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  const half = main.girth / 2, rim = 0.15 * Math.max(box.x1 - box.x0, box.y1 - box.y0);
  let [x0, x1, y0, y1] = [box.x0 - rim, box.x1 + rim, Math.max(-half, Math.min(box.y0, 0) - rim), Math.min(half, Math.max(box.y1, 0) + rim)];
  if (plate) {
    [x0, x1, y0, y1] = [-v.position, v.mainLength - v.position, -half, half];
    if (box.x0 <= x0 || box.x1 >= x1) { warnings.push(err('The hole runs past the end of the main. Move the branch or lengthen the main.', 'ovalTee.position')); return stop(); }
  } else { x0 = Math.min(x0, -rim); x1 = Math.max(x1, rim); }
  raws.push({
    contour: rectPath(x1 - x0, y1 - y0, x0, y0), edges: plate ? ['seam1', 'end1', 'seam2', 'end1'] : ['free', 'free', 'free', 'free'],
    holes: [edge.map((q) => [q.x, q.s, 0])], face: 'outside', row: 1, name: plate ? 'Main' : 'Hole template', template: !plate, edgeNames: { end1: 'Ends of the main' },
    marks: [
      { a: [x0, 0], b: [x1, 0], label: 'CENTRE OF THE BRANCH SIDE', kind: 'centre' }, { a: [0, y0], b: [0, y1], label: 'BRANCH CENTRE', kind: 'centre' },
      // Where the flat sides end and rolling starts.
      ...[main.fu, main.fu + main.r * (Math.PI / 2), main.fu + main.r * (Math.PI / 2) + 2 * main.fv, half - main.fu]
        .flatMap((g) => [g, -g]).filter((g) => g > y0 + 1e-6 && g < y1 - 1e-6).filter((g, i, l) => Math.abs(g) > 1e-6 && l.findIndex((x) => Math.abs(x - g) < 1e-6) === i)
        .map((g) => ({ a: [x0, g], b: [x1, g], label: '', kind: 'layout' })),
    ],
  });

  // Main metal left standing inside the bore, lower down the square-cut hole.
  const dress = Math.max(0, ...edge.map((q) => {
    const c = Math.max(0, Math.abs(q.y) - outer.fu) * Math.sign(q.y), up = Math.sqrt(Math.max(0, outer.r ** 2 - c * c));
    const y = q.y - (c / outer.r) * t, z = crownAt(outer, q.y) - (up / outer.r) * t;
    return ovalDepth(bore, q.x * Math.sin(beta) - z * Math.cos(beta), y - e);
  }));
  if (dress > 1) warnings.push(info(`The hole is cut square, so up to ${dress.toFixed(1)} mm of the main stands inside the branch bore. Grind it back after fitting.`));

  const { mesh, top } = preview({ main, pipe, bore, beta, e, cut, reach: v.reach, seam, ends: plate ? [x0, x1] : [x0 - main.a, x1 + main.a] });
  return shapeModel('ovalTee', params, {
    raws, mesh, warnings, base: [], top,
    data: { main, pipe, girth: main.girth, branchGirth: pipe.girth, longest: v.reach - shortestCut, shortest: v.reach - longestCut, holeAlong: box.x1 - box.x0, holeRound: box.y1 - box.y0, dress, crown: outer.b / 2 },
  });
}

/** The branch, and the main with its hole left open. */
function preview({ main, pipe, bore, beta, e, cut, reach, seam, ends: [x0, x1] }) {
  const mesh = new Mesh(), round = ovalRing(pipe, seam);
  const at = (q, l) => [q.u * Math.sin(beta) + l * Math.cos(beta), e + q.v, l * Math.sin(beta) - q.u * Math.cos(beta)];
  const top = round.map((q) => at(q, reach));
  mesh.grid([round.map((q) => at(q, cut(q))), top], { closed: true, seams: [0] });

  // Strips across the hole on either side of it, then the rest of the main.
  const y0 = Math.max(e - bore.b / 2, -main.a / 2), y1 = Math.min(e + bore.b / 2, main.a / 2);
  const cols = Array.from({ length: 41 }, (_, i) => {
    const y = (y0 + y1) / 2 - ((y1 - y0) / 2) * Math.cos((Math.PI * i) / 40), z = crownAt(main, y);
    const half = bore.fu + Math.sqrt(Math.max(0, bore.r ** 2 - Math.max(0, Math.abs(y - e) - bore.fv) ** 2));
    const x = (u) => ((z + u * Math.cos(beta)) / Math.sin(beta)) * Math.cos(beta) + u * Math.sin(beta);
    return { y, z, lo: x(-half), hi: x(half) };
  });
  mesh.grid([cols.map((c) => [c.lo, c.y, c.z]), cols.map((c) => [x0, c.y, c.z])]);
  mesh.grid([cols.map((c) => [x1, c.y, c.z]), cols.map((c) => [c.hi, c.y, c.z])]);
  // Round the back, from the far side of the hole to the near one.
  const back = [], N = 90, half = main.girth / 2;
  const g = (y) => { const c = Math.max(0, Math.abs(y) - main.fu); return Math.sign(y) * (Math.min(Math.abs(y), main.fu) + main.r * Math.asin(Math.min(1, c / main.r))); };
  const s0 = g(y1), s1 = 2 * half + g(y0);
  const wall = ovalWalk(main);
  for (let i = 0; i <= N; i++) back.push(wall(s0 + ((s1 - s0) * i) / N));
  mesh.grid([back.map(([y, z]) => [x1, y, z]), back.map(([y, z]) => [x0, y, z])]);
  return { mesh, top };
}

/** [y, z] a distance round the main from the middle of the branch side, toward +y. */
function ovalWalk(o) {
  const turned = ovalOf(o.b, o.a);
  return (s) => { const q = ovalAt(turned, s); return [q.v, q.u]; };
}
