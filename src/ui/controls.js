/**
 * The input panel: shape field templates, reading/writing the parameter object
 * and keeping shape-specific fields visible only when they apply.
 *
 * @module ui/controls
 */

import { STATION_NAMES, STATION_LABELS } from '../core/profiles.js';
import { NPS_OD, defaultMiterParams } from '../core/miter.js';

const KINDS = [
  ['rect', 'Rectangle / square'],
  ['circle', 'Round'],
  ['obround', 'Flat oval'],
  ['ellipse', 'Ellipse'],
];

/** Markup for one opening's fields. `p` is 'base' or 'top'. */
export function shapeFieldsHTML(p) {
  const t = p === 'base' ? 'Base' : 'Top';
  return `
  <div class="row">
    <div class="fld"><label for="${p}Kind">${t} shape</label>
      <select id="${p}Kind">${KINDS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
    </div>
  </div>
  <div class="row" data-for="rect obround">
    <div class="fld"><label for="${p}X">Width X (mm)</label><input id="${p}X" type="number" value="1200" min="1"></div>
    <div class="fld"><label for="${p}Y">Depth Y (mm)</label><input id="${p}Y" type="number" value="1000" min="1"></div>
  </div>
  <div class="row" data-for="circle">
    <div class="fld"><label for="${p}D">Diameter Ø D (mm)</label><input id="${p}D" type="number" value="800" min="1"></div>
  </div>
  <div class="row" data-for="ellipse">
    <div class="fld"><label for="${p}DX">Major ØX (mm)</label><input id="${p}DX" type="number" value="900" min="1"></div>
    <div class="fld"><label for="${p}DY">Minor ØY (mm)</label><input id="${p}DY" type="number" value="500" min="1"></div>
  </div>
  <div data-for="rect">
    <div class="row">
      <div class="fld"><label for="${p}R">Corner radius R (mm)</label><input id="${p}R" type="number" value="0" min="0"></div>
    </div>
    <label class="checkline"><input id="${p}RPer" type="checkbox"> Different radius per corner</label>
    <div class="row" data-per="1" hidden>
      <div class="fld"><label for="${p}R0">R · NE</label><input id="${p}R0" type="number" value="0" min="0"></div>
      <div class="fld"><label for="${p}R1">R · NW</label><input id="${p}R1" type="number" value="0" min="0"></div>
    </div>
    <div class="row" data-per="1" hidden>
      <div class="fld"><label for="${p}R2">R · SW</label><input id="${p}R2" type="number" value="0" min="0"></div>
      <div class="fld"><label for="${p}R3">R · SE</label><input id="${p}R3" type="number" value="0" min="0"></div>
    </div>
  </div>`;
}

const $ = (id) => document.getElementById(id);
/** A blank or unreadable field is 0, which validation reports. Never substitute a plausible size. */
const num = (id, dflt = 0) => {
  const el = $(id);
  const v = el ? parseFloat(el.value) : NaN;
  return Number.isFinite(v) ? v : dflt;
};

/** Fill the seam station dropdown. */
export function fillStations(sel) {
  sel.innerHTML = STATION_NAMES
    .map((n, i) => `<option value="${i}">${n} — ${STATION_LABELS[n]}</option>`)
    .join('');
}

/** Show only the fields that belong to the selected shape. */
export function syncShapeVisibility(p) {
  const kind = $(`${p}Kind`).value;
  const host = $(`${p}Fields`);
  host.querySelectorAll('[data-for]').forEach((el) => {
    el.hidden = !el.dataset.for.split(' ').includes(kind);
  });
  const per = $(`${p}RPer`).checked;
  host.querySelectorAll('[data-per]').forEach((el) => { el.hidden = !per || kind !== 'rect'; });
  const uni = $(`${p}R`).closest('.row');
  if (uni) uni.hidden = per || kind !== 'rect';
}

/** Read one opening's spec from the panel. */
export function readShape(p) {
  const kind = $(`${p}Kind`).value;
  switch (kind) {
    case 'circle': return { kind, d: num(`${p}D`) };
    case 'obround': return { kind, x: num(`${p}X`), y: num(`${p}Y`) };
    case 'ellipse': return { kind, dx: num(`${p}DX`), dy: num(`${p}DY`) };
    default: {
      const per = $(`${p}RPer`).checked;
      const radius = per
        ? [num(`${p}R0`), num(`${p}R1`), num(`${p}R2`), num(`${p}R3`)]
        : [num(`${p}R`), num(`${p}R`), num(`${p}R`), num(`${p}R`)];
      return { kind: 'rect', x: num(`${p}X`), y: num(`${p}Y`), radius };
    }
  }
}

/** Push a spec into the panel. */
export function writeShape(p, spec) {
  const s = spec || {};
  $(`${p}Kind`).value = s.kind || 'rect';
  if (s.kind === 'circle') $(`${p}D`).value = s.d;
  else if (s.kind === 'ellipse') { $(`${p}DX`).value = s.dx; $(`${p}DY`).value = s.dy; }
  else { $(`${p}X`).value = s.x; $(`${p}Y`).value = s.y; }
  const r = Array.isArray(s.radius) ? s.radius : [s.radius || 0, s.radius || 0, s.radius || 0, s.radius || 0];
  const uniform = r.every((v) => Math.abs((v || 0) - (r[0] || 0)) < 1e-9);
  $(`${p}RPer`).checked = !uniform;
  $(`${p}R`).value = r[0] || 0;
  [0, 1, 2, 3].forEach((i) => { $(`${p}R${i}`).value = r[i] || 0; });
  syncShapeVisibility(p);
}

/* ------------------------------------------------------------- miter bend */

/** Fill the pipe-size dropdown (custom first, then NPS with its OD). */
export function fillNps(sel) {
  sel.innerHTML = '<option value="">Custom</option>'
    + NPS_OD.map(([n, od]) => `<option value="${od}">NPS ${n} (${od})</option>`).join('');
}

/** Which product the panel is set to. */
export const readMode = () => ($('modeMiter')?.checked ? 'miter' : 'transition');

/** Show the transition or the miter fieldsets, and the miter fields for the chosen section. */
export function syncMode() {
  const mode = readMode();
  document.querySelectorAll('[data-mode]').forEach((el) => { el.hidden = el.dataset.mode !== mode; });
  syncMiterVisibility();
}

export function syncMiterVisibility() {
  const sec = $('mSection')?.value || 'circle';
  document.querySelectorAll('[data-msec]').forEach((el) => { el.hidden = el.dataset.msec !== sec; });
  const seam = $('mSeam');
  if (seam && sec !== 'rect' && seam.value === 'corner') seam.value = 'side';
  // Keep the NPS picker honest when D is typed by hand.
  const nps = $('mNps'), d = num('mD');
  if (nps) {
    const hit = [...nps.options].find((o) => o.value && Math.abs(parseFloat(o.value) - d) < 0.05);
    nps.value = hit ? hit.value : '';
  }
}

export function readMiter() {
  const pieces = document.querySelector('input[name="mPieces"]:checked');
  return {
    section: $('mSection').value,
    sizeRef: $('mSizeRef').value,
    d: num('mD'), w: num('mW'), h: num('mH'), r: num('mR'),
    rectSplit: $('mRectSplit').value,
    radius: num('mRadius'),
    angle: num('mAngle'),
    pieces: pieces ? parseInt(pieces.value, 10) : 5,
    tangent: num('mTangent'),
    divisions: parseInt($('mDivisions').value, 10) || 16,
    seam: $('mSeam').value,
    surface: $('mSurface').value,
  };
}

export function writeMiter(spec) {
  const m = { ...defaultMiterParams(), ...(spec || {}) };
  const set = (id, v) => { const el = $(id); if (el) el.value = v; };
  set('mSection', m.section); set('mSizeRef', m.sizeRef);
  set('mD', m.d); set('mW', m.w); set('mH', m.h); set('mR', m.r);
  set('mRectSplit', m.rectSplit); set('mRadius', m.radius); set('mAngle', m.angle);
  set('mTangent', m.tangent); set('mDivisions', String(m.divisions));
  set('mSeam', m.seam); set('mSurface', m.surface);
  document.querySelectorAll('input[name="mPieces"]').forEach((el) => { el.checked = Number(el.value) === Number(m.pieces); });
  syncMiterVisibility();
}

/** Read the whole parameter set from the panel. */
export function readParams() {
  return {
    mode: readMode(),
    miter: readMiter(),
    base: readShape('base'),
    top: readShape('top'),
    topRotation: num('topRotation'),
    sizeRef: $('sizeRef').value,
    height: num('height'),
    offsetX: num('offsetX'),
    offsetY: num('offsetY'),
    tiltAngle: num('tiltAngle'),
    tiltAzimuth: num('tiltAzimuth'),
    divisions: parseInt($('divisions').value, 10) || 16,
    pieces: parseInt($('pieces').value, 10) || 1,
    seamStation: parseInt($('seamStation').value, 10) || 0,
    diagonal: $('diagonal').value,
    roundEnds: $('roundEnds').value,
    thickness: num('thickness'),
    density: num('density'),
    allowance: num('allowance'),
  };
}

/** Push a parameter set into the panel. */
export function writeParams(p) {
  $('modeMiter').checked = p.mode === 'miter';
  $('modeTransition').checked = p.mode !== 'miter';
  writeMiter(p.miter);
  syncMode();
  writeShape('base', p.base);
  writeShape('top', p.top);
  const set = (id, v) => { const el = $(id); if (el) el.value = v; };
  set('topRotation', p.topRotation ?? 0);
  set('sizeRef', p.sizeRef ?? 'mean');
  set('height', p.height);
  set('offsetX', p.offsetX ?? 0);
  set('offsetY', p.offsetY ?? 0);
  set('tiltAngle', p.tiltAngle ?? 0);
  set('tiltAzimuth', p.tiltAzimuth ?? 0);
  set('divisions', String(p.divisions ?? 16));
  set('pieces', String(p.pieces ?? 1));
  set('seamStation', String(p.seamStation ?? 0));
  set('diagonal', p.diagonal ?? 'auto');
  set('roundEnds', p.roundEnds ?? 'arc');
  set('thickness', p.thickness ?? 0.8);
  set('density', p.density ?? 7850);
  set('allowance', p.allowance ?? 0);
}
