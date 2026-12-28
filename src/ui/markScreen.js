/**
 * Marking out: one move at a time, in numbers that can be read from the bench.
 * @module ui/markScreen
 */

import { markPlans } from '../parts/markPlans.js';
import { $, esc, icon, go, toast } from './dom.js';
import { drawMarking } from './canvas.js';
import { saved, geometry, save, len } from './store.js';

let current = null; // {piece, plan} for the screen as drawn
let lock = null;

export function render(main) {
  const g = geometry();
  if (g.error) { toast(g.error); go('part'); return; }
  const mk = saved.marking;
  const count = g.dev.pieces.length;
  mk.piece = Math.min(mk.piece, count - 1);
  const { piece, plan, name, face } = markPlans(g)[mk.piece];
  mk.step = Math.min(mk.step, plan.steps.length - 1);
  current = { piece, plan };

  const n = plan.steps.length, last = mk.step === n - 1;
  const { text, lengths } = wording(plan, piece);
  const make = piece.qty > 1 ? `, make ${piece.qty}` : '';
  main.innerHTML = `<div class="mark">
    <header class="bar"><a class="icon" href="#part" aria-label="Close marking out">${icon('close')}</a>
      <h1>Step ${mk.step + 1} of ${n}</h1>
      ${plan.byArcs ? `<button class="icon" id="method" data-do="mark.method">${mk.xy ? 'Use arcs' : 'Use X-Y'}</button>` : ''}</header>
    <div class="stage"><canvas id="marking" role="img" aria-label="${esc(text)}"></canvas>
      ${count > 1 || piece.qty > 1 ? `<button class="piece" id="piece" data-do="mark.piece" ${count > 1 ? '' : 'disabled'}>${esc(name)}${count > 1 ? ` (${mk.piece + 1} of ${count})` : ''}${make}</button>` : ''}</div>
    <div class="say"><div class="progress"><i style="width:${((mk.step + 1) / n) * 100}%"></i></div>
      <h2 aria-live="polite">${esc(text)}</h2>
      ${mk.step === 0 ? `<p class="note">Mark on the ${face} face.</p>` : ''}
      <div class="lengths" data-count="${lengths.length}">${lengths.map(([k, v]) => `<div><small>${esc(k)}</small><b class="num">${esc(v)}</b></div>`).join('')}</div>
      <div class="pager"><button class="btn" id="back" data-do="mark.step" data-value="-1" ${mk.step ? '' : 'disabled'}>Previous</button>
        ${!last ? '<button class="btn go" id="next" data-do="mark.step" data-value="1">Next</button>'
    : mk.piece < count - 1 ? '<button class="btn go" id="nextPiece" data-do="mark.piece">Next piece</button>'
      : '<a class="btn go" id="finish" href="#part">Finish</a>'}</div></div></div>`;
  paint();
  save();
  stayAwake();
}

/** In X-Y mode the same points are given from the lower left corner. */
function wording(plan, piece) {
  const step = plan.steps[saved.marking.step];
  const { minx, miny } = piece.bounds;
  const from = (i) => { const [x, y] = plan.points[i].p; return [len(x - minx, 1), len(y - miny, 1)]; };
  const plain = { text: step.text, lengths: step.lengths.map(([k, v]) => [k, len(v, 1)]) };
  if (!saved.marking.xy || !plan.byArcs || !step.add.length) return plain;
  if (step.add.length === 1) {
    const [x, y] = from(step.add[0]);
    return { text: `Mark point ${plan.points[step.add[0]].name}`, lengths: [['From left', x], ['Up', y]] };
  }
  const names = step.add.map((i) => plan.points[i].name);
  return {
    text: `Mark points ${names.join(' and ')}, measured from the bottom left corner`,
    lengths: step.add.flatMap((i) => { const [x, y] = from(i); return [[`${plan.points[i].name} from left`, x], [`${plan.points[i].name} up`, y]]; }),
  };
}

export function paint() {
  const canvas = $('#marking');
  if (canvas && current) drawMarking(canvas, current.piece, current.plan, saved.marking.step, saved.marking.xy && current.plan.byArcs);
}

/** Hands are busy and dirty here, so keep the screen on where the browser allows it. */
async function stayAwake() {
  if (lock || !navigator.wakeLock || document.visibilityState !== 'visible') return;
  try {
    lock = await navigator.wakeLock.request('screen');
    lock.addEventListener('release', () => { lock = null; });
  } catch { lock = null; }
}

export function leave() { lock?.release().catch(() => {}); lock = null; }

export function onKey(e) {
  if (e.key === 'ArrowRight') $('#next')?.click();
  if (e.key === 'ArrowLeft') $('#back')?.click();
}

const redraw = (focus) => { render($('#main')); $(focus)?.focus({ preventScroll: true }); };

export const actions = {
  step(d) { saved.marking.step += Number(d); redraw(Number(d) > 0 ? '#next, #nextPiece, #finish' : '#back:enabled, #next'); },
  method() { saved.marking.xy = !saved.marking.xy; redraw('#method'); },
  piece() {
    saved.marking.piece = (saved.marking.piece + 1) % geometry().dev.pieces.length;
    saved.marking.step = 0;
    redraw('#next');
  },
};
