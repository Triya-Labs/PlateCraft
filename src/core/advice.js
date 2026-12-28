/**
 * What the flat pattern leaves for the shop to allow for. Shown on the part and
 * repeated on its sheets, because none of it can be seen in the pattern itself.
 *
 * @module core/advice
 */

import { edgeFamily, edgeGrowth } from './joints.js';
import { bendOf } from './bend.js';

const STRIPS = {
  level: 'warn', text: 'Strips for laps, locks and flanges are added at the width you entered. Where one folds, allow for the metal its bend uses.', print: true,
};

/** Seams that lie flat when lapped have no fold in them. */
const folds = (id, type, corners) => (/^(grooved|pittsburgh|flange)$/.test(type?.id) || (corners && edgeFamily(id).family === 'seam' && /^(lap|each)$/.test(type?.id)));

/**
 * @param {Record<string, any>[]} flats blanks before joints are added, with their named edges
 * @param {Record<string, any>} params
 * @param {{corners?:boolean|'sloped', len?:(v:number)=>string}} [o] `corners`: the seams run down corners, where two plates meet at an angle, 'sloped' if never a square one
 * @returns {{level:string, text:string, print?:boolean}[]} `print` marks those the sheets repeat
 */
export function allowanceAdvice(flats, params, { corners = false, len = (v) => `${+v.toFixed(1)} mm` } = {}) {
  const out = [], ids = [...new Set(flats.flatMap((f) => (f.edges || []).map((e) => e.id)))];
  const grown = ids.map((id) => ({ id, ...edgeGrowth(id, params.joints) }));
  if (grown.some(({ id, d, type }) => d > 0 && folds(id, type, corners))) out.push(STRIPS);
  // Each plate is cut back half the gap along its own face, so the two inside corners end up on a diagonal.
  const gap = 2 * Math.max(0, ...grown.filter(({ id, d }) => d < 0 && ((corners === true && edgeFamily(id).family === 'seam') || id === 'corner')).map(({ d }) => -d));
  if (gap > 0) out.push({ level: 'warn', text: `Held to the inside size, a weld gap of ${len(gap)} at a square corner opens to about ${len(gap * Math.SQRT1_2)}.`, print: true });
  if (flats.some((f) => f.bent)) out.push({ level: 'info', text: `Bends are worked out with K ${+bendOf(params).k.toFixed(3)}. Confirm it with a test bend in your own metal.` });
  return out;
}
