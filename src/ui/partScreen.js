/**
 * The part: a drawing that stays in view, its sizes, and a keypad for typing
 * them. Everything shown comes from the part's definition in src/parts.
 *
 * @module ui/partScreen
 */

import { readLength, readNumber, isImperial } from '../core/units.js';
import { setPath } from '../parts/fields.js';
import { SHEET_FIELDS, tabsOf, fieldsOf, valueOf, textOf } from './partFields.js';
import { Viewport2D } from './viewport2d.js';
import { drawPart, drawFlat, prepare, bindGestures } from './canvas.js';
import { $, esc, pressed, icon } from './dom.js';
import {
  saved, view, geometry, cautions, allFit, largestBlank, splitToFit, resetViews,
  checkpoint, changed, travel, save, len, weight, fieldUnit, showField,
} from './store.js';
import { openEntry } from './jobs.js';
import { addOrShow } from './jobScreen.js';
import { LENGTH_UNITS } from '../core/units.js';

let plan = null; // plan or section view, built when first opened

export function render(main) {
  const unit = LENGTH_UNITS.find((u) => u.id === saved.length);
  main.innerHTML = `<div class="part">
    <header class="bar"><a class="icon" href="#shapes" aria-label="Back to shapes">${icon('back')}</a><h1 id="partName"></h1>
      <button class="icon" id="undo" data-do="part.undo" aria-label="Undo">${icon('undo')}</button>
      <button class="icon" id="redo" data-do="part.redo" aria-label="Redo">${icon('redo')}</button>
      <a class="icon" id="unit" href="#settings" aria-label="${unit.short}, ${unit.name}. Change units">${unit.short}</a></header>
    <div class="stage" id="stage"><canvas id="drawing" role="img" aria-label="Drawing of the part"></canvas><div id="plan" hidden></div>
      <div id="tags"></div><p class="problem" id="problem" role="alert" hidden></p>
      <div class="views" role="group" aria-label="View">${[['3d', '3D'], ['flat', 'Flat'], ...(geometry().kind.views ? [['plan', geometry().kind.viewsName]] : [])]
    .map(([v, n]) => `<button data-do="part.view" data-value="${v}">${n}</button>`).join('')}</div>
      <button class="fit" data-do="part.fit">Fit</button></div>
    <div class="stage stage2" id="stage2"><canvas id="flat" role="img" aria-label="Flat pattern"></canvas></div>
    <div class="facts" id="facts"></div>
    <div class="controls" id="controls"></div></div>`;
  plan = null;
  bindGestures($('#stage'), ({ dx, dy, zoom, two }) => {
    if (stage() === 'plan') return; // the plan view handles its own
    const v = stage() === '3d' ? view.camera : view.flat;
    zoomBy(v, zoom);
    if (stage() === '3d' && !two) {
      v.az -= dx * 0.5;
      v.el = Math.max(-85, Math.min(89, v.el + dy * 0.4));
    } else { v.x += dx; v.y += dy; }
    paint();
  });
  bindGestures($('#stage2'), ({ dx, dy, zoom }) => { zoomBy(view.flat, zoom); view.flat.x += dx; view.flat.y += dy; paint(); });
  controls();
  refresh();
}

const zoomBy = (v, k) => { v.zoom = Math.min(20, Math.max(0.4, v.zoom * k)); };

/** On a wide screen the flat pattern has its own place, so the main view never needs to show it. */
const beside = () => $('#stage2').clientWidth > 0;
const stage = () => ((view.stage === 'flat' && beside()) || (view.stage === 'plan' && !geometry().kind.views) ? '3d' : view.stage);

/* ------------------------------------------------------- drawing and facts */

function refresh() {
  const g = geometry();
  const p = saved.params;
  $('#partName').textContent = g.kind.name(p);
  $('#undo').disabled = !view.undo.length;
  $('#redo').disabled = !view.redo.length;
  document.querySelectorAll('.views button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === stage())));
  $('#problem').hidden = !g.error;
  $('#problem').textContent = g.error;
  $('#facts').innerHTML = g.error ? '' : facts(g);
  paint();
}

const fact = (name, value) => `<div class="num"><small>${name}</small>${value}</div>`;

function facts(g) {
  const n = g.totals.pieces, big = largestBlank(g.flats), ok = allFit(g.flats);
  const out = [
    fact(n > 1 ? `Biggest of ${n} blanks` : 'Blank', `${len(big.w)} × ${len(big.h)}`),
    fact('Weight', weight(g.totals.weight)),
    ...g.kind.facts(g.model).map(([k, v]) => fact(k, v)),
  ];
  if (ok) out.push(fact('Your sheet', 'Fits'));
  else {
    const split = splitToFit(saved.params);
    out.push(`<div class="fix"><span>Too big for your ${saved.sheet.map((x) => len(x)).join(' × ')} sheet</span>${split ? `<button data-do="part.split" data-value="${split}">Make in ${split} pieces</button>` : ''}</div>`);
  }
  const check = cautions(g);
  if (check.length) out.push(`<div class="fix"><span>${esc(check[0])}${check.length > 1 ? ` And ${check.length - 1} more.` : ''}</span><a href="#report">Report</a></div>`);
  return out.join('');
}

export function paint() {
  const canvas = $('#drawing');
  if (!canvas) return;
  const g = geometry();
  const tags = $('#tags');
  tags.innerHTML = '';
  $('#plan').hidden = stage() !== 'plan' || !!g.error;
  const flat = { v: view.flat, length: (x) => len(x, 1) };
  if (beside()) { if (g.error) prepare($('#flat')); else drawFlat($('#flat'), g, flat); }
  if (g.error) { prepare(canvas); return; }
  if (stage() === 'plan') {
    prepare(canvas);
    const drawing = g.kind.views(g.model);
    if (!plan) { plan = new Viewport2D($('#plan')); plan.setDrawing(drawing, { refit: true }); } else plan.setDrawing(drawing);
    return;
  }
  if (stage() === 'flat') { drawFlat(canvas, g, flat); return; }
  const dims = g.kind.dims(g.model);
  const at = drawPart(canvas, g, { camera: view.camera, dims, selected: view.pad?.field.key, pad: [30, 44, 62, 44] });
  tags.innerHTML = placeTags(dims, at, canvas.clientWidth, canvas.clientHeight).map((t) => `<button class="tag num" style="left:${t.x}px;top:${t.y}px"
    data-do="part.edit" data-value="${t.key}" ${pressed(view.pad?.field.key === t.key)} aria-label="${esc(t.label)}, ${esc(t.text)}. Change"><span>${esc(t.text)}</span></button>`).join('');
}

/** Keep the size labels on screen and off each other, so each can be tapped. */
function placeTags(dims, at, w, h) {
  const fields = allFields();
  const placed = [];
  for (const d of dims) {
    const f = fields.find((x) => x.key === d.key);
    if (!f) continue;
    const text = `${d.sign || ''}${textOf(f, saved.params)}`;
    const half = text.length * 4.4 + 10;
    const x = Math.min(w - half - 4, Math.max(half + 4, at[d.key][0]));
    let y = Math.min(h - 74, Math.max(18, at[d.key][1]));
    for (let i = 0; i < 8; i++) {
      const hit = placed.find((o) => Math.abs(o.x - x) < o.half + half && Math.abs(o.y - y) < 32);
      if (!hit) break;
      y = hit.y + (y >= hit.y ? 33 : -33);
      if (y < 18) y = hit.y + 33;
    }
    placed.push({ key: d.key, label: f.label, text, x, y, half });
  }
  return placed;
}

/* ---------------------------------------------------------------- controls */

function allFields() {
  const { kind } = geometry();
  const own = tabsOf(kind).flatMap(([tab]) => fieldsOf(kind, saved.params, tab, view).filter((f) => f.type === 'number').map((f) => ({ ...f, tab })));
  return [...own, ...SHEET_FIELDS.map((f) => ({ ...f, tab: 'metal' }))];
}

const holder = (f) => (f.onSheet ? saved : saved.params);
const same = (a, b) => String(a) === String(b);

function buttons(items, columns) {
  return `<div class="segment"${columns ? ` style="grid-auto-flow:row;grid-template-columns:repeat(${columns},1fr)"` : ''}>${items.join('')}</div>`;
}

function fieldHTML(f, i) {
  const p = saved.params;
  switch (f.type) {
    case 'number': return `<button class="field" data-do="part.edit" data-value="${f.key}"><small>${f.label}</small><b class="num">${esc(textOf(f, holder(f)))}</b></button>`;
    case 'note': return `<p class="note">${esc(f.text)}</p>`;
    case 'heading': return `<h2>${f.text}</h2>`;
    case 'choice': return buttons(f.options.map(([v, n]) => `<button data-do="part.choose" data-field="${i}" data-value="${esc(v)}" ${pressed(same(valueOf(f, p), v))}>${n}</button>`), f.columns);
    case 'actions': return buttons(f.items.map(([n], j) => `<button data-do="part.act" data-field="${i}" data-value="${j}">${n}</button>`));
    case 'list': {
      const now = valueOf(f, p), known = f.options.some(([v]) => same(v, now));
      return `<label class="field wide"><small>${f.label}</small><select data-field="${i}">${f.options
        .map(([v, n]) => `<option value="${esc(v)}" ${same(v, now) || (v === '' && !known) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
    }
    case 'sheet': return buttons(f.options.map((s) => `<button data-do="part.sheet" data-value="${s}" ${pressed(same(s, saved.sheet))}>${s.map((x) => len(x)).join(' × ')}</button>`), 2)
      + `<div class="fieldrow">${SHEET_FIELDS.map((x) => fieldHTML(x)).join('')}</div>`;
    default: return '';
  }
}

function controls() {
  const host = $('#controls');
  const { kind } = geometry();
  if (view.pad) { host.innerHTML = keypadHTML(); showPad(); return; }
  const tabs = tabsOf(kind);
  if (!tabs.some(([t]) => t === view.tab)) view.tab = tabs[0][0];
  const focus = document.activeElement?.closest?.('#controls [data-do]');
  const again = focus && `[data-do="${focus.dataset.do}"][data-value="${CSS.escape(focus.dataset.value || '')}"]${focus.dataset.field ? `[data-field="${focus.dataset.field}"]` : ''}`;
  const fields = fieldsOf(kind, saved.params, view.tab, view);
  let html = '', open = false;
  fields.forEach((f, i) => {
    const boxed = f.type === 'number' || f.type === 'list';
    if (boxed !== open) html += boxed ? '<div class="fieldrow">' : '</div>';
    open = boxed;
    html += fieldHTML(f, i);
  });
  if (open) html += '</div>';
  const top = $('.fields')?.scrollTop || 0;
  host.innerHTML = `<div class="tabs" role="group" aria-label="Part settings">${tabs.map(([t, n]) => `<button data-do="part.tab" data-value="${t}" ${pressed(view.tab === t)}>${n}</button>`).join('')}</div>
    <div class="fields">${html}</div>
    <div class="finish"><a class="btn go" href="#mark">Mark out</a><a class="btn" href="#output">Print or cut</a><button class="btn" id="addToJob" data-do="part.job">${openEntry() ? `<span><span>Job</span> <span translate="no">${esc(openEntry().mark)}</span></span>` : 'Add to job'}</button></div>`;
  $('.fields').scrollTop = top;
  $('.fields').addEventListener('change', (e) => {
    if (e.target.tagName === 'SELECT') choose(fields[e.target.dataset.field], e.target.value);
  });
  if (again) $(again, host)?.focus({ preventScroll: true });
}

const fieldAt = (i) => fieldsOf(geometry().kind, saved.params, view.tab, view)[i];

function update(fn) {
  checkpoint();
  fn(saved.params);
  if (view.undo.at(-1) === JSON.stringify(saved.params)) view.undo.pop();
  else changed();
  controls();
  refresh();
}

function choose(f, raw) {
  const value = f.options.map(([v]) => v).find((v) => same(v, raw));
  update((p) => (f.apply ? f.apply(p, value) : setPath(p, f.key, value)));
  const next = f.then?.(value);
  if (next) openPad(next);
}

/* ------------------------------------------------------------------ keypad */

const FRACTIONS = [['1/16', 1 / 16], ['1/8', 1 / 8], ['1/4', 1 / 4], ['1/2', 1 / 2]];

/** Millimetres (or the field's own unit) from what is on the keypad, or NaN. */
function reading(field, text) {
  if (field.unit === 'length' || field.unit === 'thick') return readLength(text, field.unit === 'thick' && !isImperial(saved.length) ? 'mm' : saved.length).mm ?? NaN;
  return readNumber(text).value ?? NaN;
}

/** A size as it stands on the keypad: inches in sixteenths read as a fraction. */
function onPad(field, value) {
  const n = value / fieldUnit(field).mm;
  const parts = Math.round(Math.abs(n) * 16);
  if (field.unit !== 'length' || saved.length === 'dec' || !isImperial(saved.length) || parts % 16 === 0 || Math.abs(Math.abs(n) * 16 - parts) > 1e-3) return String(+n.toFixed(4));
  const cut = [2, 4, 8, 16].find((d) => (parts * d) % 16 === 0);
  const whole = Math.floor(parts / 16);
  return `${n < 0 ? '-' : ''}${whole ? `${whole} ` : ''}${((parts % 16) * cut) / 16}/${cut}`;
}

function keypadHTML() {
  const { field } = view.pad;
  const { step } = fieldUnit(field);
  const keys = ['7', '8', '9', `+${step}`, '4', '5', '6', `−${step}`, '1', '2', '3', field.min < 0 ? '±' : '⌫', '.', '0'];
  const fractions = field.unit === 'length' && isImperial(saved.length) && saved.length !== 'dec';
  return `<div class="keypad"><div class="reading"><span>${field.label}${field.where ? `, ${field.where}` : ''}</span><b class="num" id="reading" aria-live="polite"></b></div>
    <p class="padnote" id="padNote" role="alert"></p>
    <div class="keys num">${fractions ? FRACTIONS.map(([n, v]) => `<button class="step" data-do="part.key" data-value="+f${v}" aria-label="Add ${n} inch">+${n}</button>`).join('') : ''}${keys.map((k) => `<button data-do="part.key" data-value="${k}" ${/^[+−]./.test(k) ? 'class="step"' : ''} ${k === '⌫' ? 'aria-label="Delete"' : k === '±' ? 'aria-label="Plus or minus"' : ''}>${k}</button>`).join('')}
      <button class="next" data-do="part.next">Next</button><button class="done" data-do="part.done">Done</button></div></div>`;
}

function showPad(note = '') {
  $('#reading').innerHTML = `${esc(view.pad.text || '0')}<i>${esc(fieldUnit(view.pad.field).label)}</i>`;
  $('#padNote').textContent = note;
}

function openPad(key) {
  const field = allFields().find((f) => f.key === key);
  if (!field) return;
  if (!view.pad) checkpoint();
  view.tab = field.tab;
  view.pad = { field, text: onPad(field, valueOf(field, holder(field))), fresh: true };
  controls();
  refresh();
}

function press(k) {
  const pad = view.pad;
  if (!pad) return;
  const { field } = pad;
  const unit = fieldUnit(field);
  if (/^[+−]./.test(k)) {
    // A fraction goes on what has been typed: 23, then +1/2 and +1/8, is 23 5/8.
    const by = k.startsWith('+f') ? Number(k.slice(2)) : (k[0] === '+' ? 1 : -1) * unit.step;
    const moved = (reading(field, pad.text) || 0) + by * unit.mm;
    pad.text = onPad(field, Math.min(field.max, Math.max(field.min, moved)));
    pad.fresh = true;
  } else if (k === '±') {
    pad.text = pad.text.startsWith('-') ? pad.text.slice(1) : `-${pad.text}`;
  } else if (k === '⌫') {
    pad.text = pad.fresh ? '' : pad.text.slice(0, -1);
    pad.fresh = false;
  } else {
    if (pad.fresh) pad.text = '';
    pad.fresh = false;
    if (k === '.' && pad.text.includes('.')) return;
    if (pad.text.replace(/\D/g, '').length < 7 && pad.text.length < 14) pad.text += k;
  }
  const value = reading(field, pad.text);
  const bound = (v) => showField(field, v);
  const note = !Number.isFinite(value) ? 'Type a size. The drawing keeps the last one until you do.'
    : value < field.min ? `The smallest allowed is ${bound(field.min)}. The drawing keeps the last size.`
      : value > field.max ? `The largest allowed is ${bound(field.max)}. The drawing keeps the last size.` : '';
  if (!note) {
    if (field.set) field.set(saved.params, value); else setPath(holder(field), field.key, value);
    field.also?.(saved.params);
    changed();
    refresh();
  }
  showPad(note);
}

function closePad() {
  if (!view.pad) return;
  const { key } = view.pad.field;
  view.pad = null;
  if (view.undo.at(-1) === JSON.stringify(saved.params)) view.undo.pop();
  controls();
  refresh();
  $(`#controls [data-value="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

export function onKey(e) {
  if (view.pad) {
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === '.' || e.key === ',') press('.');
    // A keyboard can also give the unit, or a fraction: 30 cm, 2 3/8", 4' 6.
    else if (/^[ /'"a-z]$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest?.('.keys button') && !(view.pad.fresh && e.key === ' ') && ['length', 'thick'].includes(view.pad.field.unit)) { view.pad.fresh = false; press(e.key.toLowerCase()); }
    else if (e.key === '-') { if (view.pad.field.min < 0) press('±'); } else if (e.key === 'Backspace') press('⌫');
    else if (e.key === 'Escape' || (e.key === 'Enter' && !e.target.closest('.next, a'))) closePad();
    else return;
    e.preventDefault();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); move(e.shiftKey); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const stage = { 1: '3d', 2: 'flat', 3: 'plan' }[e.key];
  if (stage) actions.view(stage);
  if (e.key.toLowerCase() === 'f') actions.fit();
}

function move(forward) {
  if (forward) travel('redo', 'undo'); else travel('undo', 'redo');
  view.pad = null;
  controls();
  refresh();
}

/** Leaving the screen closes the keypad without losing the size typed. */
export function leave() {
  if (view.pad && view.undo.at(-1) === JSON.stringify(saved.params)) view.undo.pop();
  view.pad = null;
}

export const actions = {
  job() { addOrShow(); if ($('#addToJob')) controls(); },
  undo: () => move(false),
  redo: () => move(true),
  view(v) { view.stage = v; refresh(); },
  fit() { resetViews(); if (view.stage === 'plan') plan?.fit(); paint(); },
  tab(t) { view.tab = t; controls(); $('.fields').scrollTop = 0; },
  edit: openPad,
  key: press,
  next() {
    const mine = allFields().filter((f) => f.tab === view.pad.field.tab);
    openPad(mine[(mine.findIndex((f) => f.key === view.pad.field.key) + 1) % mine.length].key);
  },
  done: closePad,
  choose: (v, el) => choose(fieldAt(el.dataset.field), v),
  act(v, el) { const [, fn] = fieldAt(el.dataset.field).items[v]; update((p) => fn(p, view)); },
  sheet(v) { saved.sheet = v.split(',').map(Number); save(); controls(); refresh(); },
  split(n) { update((p) => { p.pieces = Number(n); }); actions.view('flat'); },
};
