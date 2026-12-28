/**
 * Report data of the two original shapes, as raw values.
 * @module parts/reports
 */

import { trueLengthTable, girthTable, bendTable, maxDevError, patternCoordinates } from '../core/tables.js';
import { describeShape, sizeRefName } from '../core/profiles.js';
import { pieceSchedule, ordinateTable, jointTable, miterDevError } from '../core/miter.js';

const len = (label, dp) => ({ label, kind: 'length', dp });
const ang = (label, dp) => ({ label, kind: 'angle', dp });
const txt = (label) => ({ label, kind: 'text' });

export function transitionReport(model, dev) {
  const m = model.metrics;
  const girth = (title, side) => ({
    title,
    columns: [txt('From'), txt('To'), txt('Side'), len('Chord'), len('X'), len('Y'), len('Z')],
    rows: girthTable(model, side).map((r) => [r.from, r.to, r.region, r.chord, r.x, r.y, r.z]),
  });
  return {
    cards: [
      { label: 'Bottom girth', value: m.baseGirth, kind: 'length' },
      { label: 'Top girth', value: m.topGirth, kind: 'length' },
      { label: 'Bottom free area', value: m.baseArea * 1e6, kind: 'area' },
      { label: 'Top free area', value: m.topArea * 1e6, kind: 'area' },
      { label: 'Volume', value: m.volume * 1e9, kind: 'volume' },
      { label: 'Steepest side', value: m.maxSlopeDeg, kind: 'angle', hint: 'From vertical' },
      { label: 'Pattern accuracy', value: maxDevError(dev.pieces), kind: 'length', dp: 3, hint: 'Largest error of any developed edge' },
    ],
    sections: [
      {
        title: 'True lengths, bottom to top',
        columns: [txt('Station'), txt('Line'), len('Length'), len('Next diagonal'), txt('Diagonal runs')],
        rows: trueLengthTable(model).map((r) => [r.station, `${r.from}–${r.to}`, r.ray, r.diagonal, r.diagonalFrom]),
      },
      girth('Bottom opening', 'base'), girth('Top opening', 'top'),
      {
        title: 'Fold lines', hint: 'Direction with the inside face up',
        columns: [txt('Line'), len('Length'), ang('Bend', 2), txt('Direction')],
        rows: bendTable(model).map((r) => [`${r.from}–${r.to}`, r.length, r.angle, r.direction]),
      },
      ...patternCoordinates(dev).map((p) => ({
        title: `Pattern coordinates, ${p.name}`, hint: 'Net pattern without joint allowances, from its lower left corner',
        columns: [{ label: 'Point', kind: 'count' }, len('X', 2), len('Y', 2)],
        rows: p.points.map((q) => [q.n, q.x, q.y]),
      })),
    ],
  };
}

export function miterReport(model, dev) {
  const m = model.metrics;
  return {
    cards: [
      { label: 'Cut angle', value: m.alphaDeg, kind: 'angle', dp: 3, accent: true },
      m.centreToFace === null
        ? { label: 'Centre to centre', value: m.centreToCentre, kind: 'length' }
        : { label: 'Centre to face', value: m.centreToFace, kind: 'length' },
      { label: 'Girth', value: m.girth, kind: 'length' },
      { label: 'Pipe length needed', value: m.pipeLength, kind: 'length', hint: 'Every other piece turned round. Add one saw cut per joint' },
      { label: 'Weld per joint', value: m.jointWeld, kind: 'length', hint: `${m.joints} joint${m.joints === 1 ? '' : 's'}` },
      { label: 'Pattern accuracy', value: miterDevError(dev), kind: 'length', dp: 3, hint: 'Largest error of any developed line' },
    ],
    sections: [
      {
        title: 'Pieces from the inlet',
        columns: [{ label: 'Piece', kind: 'count' }, txt('Type'), ang('From', 2), ang('To', 2), len('Centre line'), len('Heel'), len('Throat')],
        rows: pieceSchedule(model).map((r) => [r.n, r.type, r.from, r.to, r.centre, r.heel, r.throat]),
      },
      {
        title: 'Ordinates', hint: 'Line numbers are the ones on the pattern',
        columns: [{ label: 'Line', kind: 'count' }, txt('At'), len('Girth from seam'), len('End piece'), len('Middle piece'), len('Cut from tangent line')],
        rows: ordinateTable(model).map((r) => [r.n, r.where, r.s, r.end, r.middle, r.offset]),
      },
      {
        title: 'Joint centres', hint: 'In the plane of the bend, from the inlet',
        columns: [{ label: 'Joint', kind: 'count' }, ang('Angle', 3), len('X'), len('Z')],
        rows: jointTable(model).map((r) => [r.n, r.angle, r.x, r.z]),
      },
    ],
  };
}

/** Lines printed under a pattern: what it is, how it sits and what it takes. */
export function transitionNotes(model, dev, fmt) {
  const p = model.params;
  const { len } = fmt;
  const size = (s) => describeShape(s, '', (v) => len(v, 1).replace(/\.0$/, '')).toUpperCase();
  const place = p.offsetX || p.offsetY ? `OFFSET X ${len(p.offsetX)} Y ${len(p.offsetY)}` : 'CENTRED';
  const tilt = p.tiltAngle ? `   TOP SLOPES ${p.tiltAngle}° TOWARD ${p.tiltAzimuth}°` : '';
  return [
    `TRANSITION - ${size(p.base)}  TO  ${size(p.top)}  (${sizeRefName(p.sizeRef).toUpperCase()} SIZES)`,
    ...(p.collar1 > 0 || p.collar2 > 0 ? [`STRAIGHT COLLARS: BOTTOM ${len(p.collar1 || 0)}   TOP ${len(p.collar2 || 0)}   THE HEIGHT IS WITHOUT THEM`] : []),
    `HEIGHT ${len(p.height)}   ${place}${tilt}   SEAM AT ${dev.seam.stationName}   ROUND ENDS ${p.roundEnds === 'chord' ? 'IN STRAIGHT FACETS' : 'AT TRUE GIRTH'}, N=${p.divisions}`,
  ];
}

export function miterNotes(model, dev, fmt) {
  const { m, metrics: mt } = model;
  const { len } = fmt;
  const size = m.section === 'circle' ? `ROUND ${len(m.d)}` : `RECT ${len(m.w)} x ${len(m.h)}${m.r ? ` R${len(m.r)}` : ''}`;
  return [
    `MITER BEND - ${size} (${sizeRefName(m.sizeRef).toUpperCase()} SIZES)   R ${len(m.radius)}   ${m.angle}° IN ${m.pieces} PIECES   CUT ANGLE ${mt.alphaDeg.toFixed(3)}°`,
    `${mt.centreToFace === null ? `CENTRE TO CENTRE ${len(mt.centreToCentre)}` : `CENTRE TO FACE ${len(mt.centreToFace)}`}   SEAM AT ${dev.seam.stationName.toUpperCase()}   STAGGER SEAMS ON ADJACENT PIECES`,
    m.surface === 'outside' ? 'WRAP-AROUND TEMPLATE FOR THE OUTSIDE OF EXISTING PIPE - NOT A PLATE BLANK' : 'PATTERN IS ON THE MID-THICKNESS SURFACE, FOR ROLLING FROM PLATE',
  ];
}
