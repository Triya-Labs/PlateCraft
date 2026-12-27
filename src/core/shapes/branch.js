/**
 * Round branch on a round pipe: the branch pattern and the hole in the main.
 *
 * Set-on: the branch sits on the outside of the main and the hole matches its
 * bore. Set-in: the branch passes into the wall and finishes at the bore of the
 * main, and the hole clears its outside plus the gap.
 *
 * @module core/shapes/branch
 */

import { unrollCylinder, halfTurn, TAU } from '../flat/rolled.js';
import { rectPath } from '../flat/path.js';
import { fitCut, reachAt, holeSections } from '../flat/pipecut.js';
import { Mesh } from '../flat/mesh.js';
import { readNumbers, metalChecks, failed, shapeModel, toMean, rad, err, warn, info } from './common.js';

export const BRANCH = {
  main: 300, mainT: 6, branch: 200, sizeRef: 'od', angle: 90, offset: 0, reach: 400, fit: 'on', gap: 1, seam: 'heel', divisions: 16,
  surface: 'neutral', hole: 'template', mainLength: 1000, position: 500,
};
const SEAM = { crotch: 0, side: Math.PI / 2, heel: Math.PI };

export function buildBranch(params) {
  const p = params.branch;
  const { v, warnings } = readNumbers(p, 'branch', {
    main: ['Main pipe diameter', 0, 1e5], mainT: ['Main pipe thickness', -0, 500], branch: ['Branch diameter', 0, 1e5],
    angle: ['Branch angle', 15, 165], offset: ['Sideways offset', -1e5, 1e5], reach: ['Branch length', 0, 1e5],
    divisions: ['Marking lines', 4, 96],
    ...(p?.fit === 'in' ? { gap: ['Fit-up gap', -0, 100] } : {}),
    ...(p?.hole === 'plate' ? { mainLength: ['Main length', 0, 1e5], position: ['Branch position', 0, 1e5] } : {}),
  });
  warnings.push(...metalChecks(params));
  const stop = () => shapeModel('branch', params, { warnings });
  if (failed(warnings)) return stop();

  const t = Number(params.thickness) || 0, T = v.mainT;
  const Rm = (v.main + toMean(v.sizeRef, T)) / 2, Ro = Rm + T / 2, Ri = Rm - T / 2;
  const rm = (v.branch + toMean(v.sizeRef, t)) / 2, ro = rm + t / 2, ri = rm - t / 2;
  const beta = rad(v.angle), e = v.offset;
  const into = v.fit === 'in';
  if (ri <= 0) warnings.push(err('The branch plate is too thick for its diameter.', 'branch.branch'));
  if (Ri <= 0) warnings.push(err('The main pipe is too thick for its diameter.', 'branch.mainT'));
  const need = into ? ro + v.gap : ri, room = into ? Ri : Ro;
  if (Math.abs(e) + need > room + 1e-9) {
    warnings.push(err(e ? 'The branch runs off the side of the main pipe. Reduce the offset or the branch size.' : `The branch is too large for the main pipe${into ? ' as a set-in branch. Use set-on instead' : ''}.`, e ? 'branch.offset' : 'branch.branch'));
  }
  if (failed(warnings)) return stop();

  const R = into ? Ri : Ro;
  const cut = (a) => fitCut(R, ri, ro, a, beta, e);
  let longestCut = -Infinity, shortestCut = Infinity;
  for (let i = 0; i < 720; i++) { const c = cut((TAU * i) / 720); longestCut = Math.max(longestCut, c); shortestCut = Math.min(shortestCut, c); }
  if (v.reach <= longestCut) {
    warnings.push(err(`The branch is too short: it must be more than ${longestCut.toFixed(1)} mm, measured from the centre of the main.`, 'branch.reach'));
    return stop();
  }
  if (Math.abs(e) + ro > Ro + 1e-9) warnings.push(warn('Part of the branch wall overhangs the side of the main pipe.'));
  if (rm > (2 / 3) * Rm) warnings.push(info('The branch is more than two-thirds of the main diameter. Duct standards limit this for a branch joined directly to the main.'));

  const rs = v.surface === 'outside' ? ro : rm;
  // Leaning back past square, the longest side is on the +x side instead.
  const side = v.angle > 90 ? { heel: 'crotch', crotch: 'heel' }[v.seam] || v.seam : v.seam;
  const seam = SEAM[side] ?? SEAM.heel;
  const pipe = unrollCylinder({ r: rs, from: seam, to: seam + TAU, divisions: v.divisions, lo: cut, hi: () => v.reach, edgeLo: 'joint1', edgeHi: 'end2' });
  const raws = [{ ...halfTurn(pipe), name: 'Branch', row: 0, template: v.surface === 'outside', weightFactor: rm / rs }];

  // Hole, laid out with the main's length along x and its girth along y.
  const Rs = v.surface === 'outside' ? Ro : Rm;
  const rh = into ? ro + v.gap : ri;
  const secs = holeSections(into ? Ri : Ro, Ro, rh, beta, e);
  const hole = [...secs.map((s) => [s.hi, Rs * s.a, 0]), ...secs.slice(1, -1).reverse().map((s) => [s.lo, Rs * s.a, 0])];
  const xs = hole.map((q) => q[0]), ys = hole.map((q) => q[1]);
  const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  const plate = v.hole === 'plate';
  const half = Math.PI * Rs, rim = 0.15 * Math.max(box.x1 - box.x0, box.y1 - box.y0);
  let x0 = box.x0 - rim, x1 = box.x1 + rim, y0 = box.y0 - rim, y1 = box.y1 + rim;
  if (plate) {
    [x0, x1, y0, y1] = [-v.position, v.mainLength - v.position, -half, half];
    if (box.x0 <= x0 || box.x1 >= x1) { warnings.push(err('The hole runs past the end of the main pipe. Move the branch or lengthen the main.', 'branch.position')); return stop(); }
  } else { x0 = Math.min(x0, -rim); x1 = Math.max(x1, rim); y0 = Math.min(y0, -rim); y1 = Math.max(y1, rim); }
  raws.push({
    contour: rectPath(x1 - x0, y1 - y0, x0, y0), edges: plate ? ['seam1', 'end1', 'seam2', 'end1'] : ['free', 'free', 'free', 'free'],
    holes: [hole], face: 'outside', row: 1, name: plate ? 'Main pipe' : 'Hole template', template: !plate || v.surface === 'outside', weightFactor: Rm / Rs, thickness: T,
    marks: [
      { a: [x0, 0], b: [x1, 0], label: 'TOP OF MAIN', kind: 'centre' },
      { a: [0, y0], b: [0, y1], label: 'BRANCH CENTRE', kind: 'centre' },
    ],
  });

  // A square-cut hole that matches the bore at the outside of the main can leave
  // metal standing inside the bore lower down.
  const inBore = ([x, y]) => {
    const a = y / Rs;
    const off = Math.hypot(Ri * Math.sin(a) - e, x * Math.sin(beta) - Ri * Math.cos(a) * Math.cos(beta));
    return ri - off;
  };
  const dress = into ? 0 : Math.max(0, ...hole.map(inBore));
  if (dress > 1) warnings.push(info(`The hole is cut square, so up to ${dress.toFixed(1)} mm of the main stands inside the branch bore. Grind it back after fitting.`));

  // Weld line along the outside of the branch wall.
  const rw = Math.abs(e) + ro <= Ro ? ro : ri;
  let weld = 0, last = null;
  for (let i = 0; i <= 720; i++) {
    const a = (TAU * i) / 720, l = reachAt(Ro, rw, a, beta, e);
    const q = [rw * Math.cos(a), rw * Math.sin(a), l];
    if (last) weld += Math.hypot(q[0] - last[0], q[1] - last[1], q[2] - last[2]);
    last = q;
  }

  const { mesh, base, top } = preview({ rm, Rm, beta, e, cut, reach: v.reach, secs, box, seam, ends: plate ? [x0, x1] : null });
  return shapeModel('branch', params, {
    raws, mesh, warnings, base, top,
    data: { beta, r: rs, Rm: Rs, hole: box, holeAlong: box.x1 - box.x0, holeRound: box.y1 - box.y0, longest: v.reach - shortestCut, shortest: v.reach - longestCut, weld, dress, cut, crown: Ro },
  });
}

/** The branch, and the main with its hole left open. */
function preview({ rm, Rm, beta, e, cut, reach, secs, box, seam, ends }) {
  const N = 72, mesh = new Mesh();
  const at = (a, l) => [rm * Math.cos(a) * Math.sin(beta) + l * Math.cos(beta), e + rm * Math.sin(a), l * Math.sin(beta) - rm * Math.cos(a) * Math.cos(beta)];
  const angles = Array.from({ length: N }, (_, i) => seam + (TAU * i) / N);
  const foot = angles.map((a) => at(a, cut(a))), top = angles.map((a) => at(a, reach));
  mesh.grid([foot, top], { closed: true, seams: [0], wires: [N / 4, N / 2, (3 * N) / 4] });

  const [x0, x1] = ends || [box.x0 - Rm * 1.5, box.x1 + Rm * 1.5];
  const on = (x, a) => [x, Rm * Math.sin(a), Rm * Math.cos(a)];
  const cols = secs.filter((_, i) => i % 6 === 0);
  // Two strips either side of the hole, then the rest of the pipe round the back.
  mesh.grid([cols.map((s) => on(s.lo, s.a)), cols.map((s) => on(x0, s.a))]);
  mesh.grid([cols.map((s) => on(x1, s.a)), cols.map((s) => on(s.hi, s.a))]);
  const a0 = secs[0].a, a1 = secs.at(-1).a, back = Array.from({ length: 61 }, (_, i) => a1 + ((TAU - (a1 - a0)) * i) / 60);
  mesh.grid([back.map((a) => on(x1, a)), back.map((a) => on(x0, a))]);
  return { mesh, base: [], top };
}
