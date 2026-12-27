/**
 * Every kind of part the app can make. A definition gives the app all it
 * needs: inputs, dimension lines, how to build and develop the shape, and its
 * ready-made examples. Adding a kind here is enough for it to work in the part,
 * marking, output and report screens. See docs/parts.md.
 *
 * @module parts/index
 */

import { transition } from './transition.js';
import { miter } from './miter.js';
import { cylinder } from './cylinder.js';
import { cone } from './cone.js';
import { branch } from './branch.js';
import { duct } from './duct.js';
import { elbow, squareElbow } from './elbow.js';
import { offset } from './offset.js';
import { hopper } from './hopper.js';
import { stack } from './stack.js';
import { ovalElbow } from './ovalElbow.js';
import { ovalTee } from './ovalTee.js';
import { ypiece } from './ypiece.js';
import { courses, taperBend, dome, cladding, flight } from './revolve.js';
import { reducingElbow, rectY, polyRound, plate } from './walls.js';
import { tap, coneTap, pipeCone, node } from './taps.js';
import { profile } from './profile.js';
import { tray } from './tray.js';

/** @type {Record<string, any>[]} */
export const PARTS = [transition, miter, cylinder, cone, branch, duct, elbow, squareElbow, offset, hopper, profile, tray,
  tap, ypiece, coneTap, pipeCone, node, reducingElbow, rectY, polyRound, courses, taperBend, dome, cladding, flight, plate,
  stack, ovalElbow, ovalTee];

const BY_ID = new Map(PARTS.map((d) => [d.id, d]));

/** Definition with this id, or undefined. */
export const findKind = (id) => BY_ID.get(id);

/**
 * Definition for a parameter set that has been checked. Old jobs without a mode are transitions.
 * @returns {Record<string, any>}
 */
export const kindOf = (params) => BY_ID.get(params.mode) || transition;
