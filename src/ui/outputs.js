/**
 * Shop outputs: the option forms and download buttons for everything that
 * leaves the app for the shop floor. The logic is in src/output/.
 *
 * `mountOutputs(el, getParts)` fills any element. `getParts()` returns the
 * parts as `[{ params, qty, name }]` and is called again on every download, so
 * the files always match what is on screen.
 *
 * @module ui/outputs
 */

import { buildModel } from '../core/model.js';
import { developModel } from '../core/develop.js';
import { buildMiter, developMiter } from '../core/miter.js';
import { flatParts } from '../output/flat.js';
import { CUT_METHODS, defaultCutOptions, cutFiles, gapFor } from '../output/cut.js';
import { downloadBlob, fileStem } from '../export/download.js';
import { toZip } from '../export/zip.js';

const STORE = 'oet.duct.outputs';

/** Flat parts of the whole list, with quantities multiplied out. */
export function collect(parts) {
  const flats = [];
  let stem = 'job';
  parts.forEach((part, i) => {
    const miter = part.params.mode === 'miter';
    const model = miter ? buildMiter(part.params) : buildModel(part.params);
    const fatal = model.warnings.find((w) => w.level === 'error');
    if (fatal) throw new Error(`${part.name || `Part ${i + 1}`}: ${fatal.text}`);
    const dev = miter ? developMiter(model) : developModel(model);
    if (parts.length === 1) stem = part.name || fileStem(model);
    for (const f of flatParts(model, dev, { tag: part.name || `P${i + 1}` })) flats.push({ ...f, qty: f.qty * (part.qty || 1) });
  });
  return { flats, stem: stem.replace(/[^\w.-]+/g, '_') };
}

function load() {
  const base = { cut: { ...defaultCutOptions(), format: 'dxf', separate: false } };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    for (const k of Object.keys(base)) Object.assign(base[k], saved?.[k]);
  } catch { /* first visit or private mode */ }
  return base;
}
const save = (o) => { try { localStorage.setItem(STORE, JSON.stringify(o)); } catch { /* ignore */ } };

const opt = (list, cur) => list.map(([v, t]) => `<option value="${v}"${String(v) === String(cur) ? ' selected' : ''}>${t}</option>`).join('');
const pick = (key, label, list, cur) => `<label class="out-field"><span>${label}</span><select data-key="${key}">${opt(list, cur)}</select></label>`;
const num = (key, label, cur, hint = '') => `<label class="out-field"><span>${label}</span><input data-key="${key}" type="number" inputmode="decimal" min="0" step="any" value="${cur ?? ''}" placeholder="${hint}"></label>`;
const tick = (key, label, on) => `<label class="out-check"><input data-key="${key}" type="checkbox"${on ? ' checked' : ''}><span>${label}</span></label>`;

export function mountOutputs(el, getParts) {
  const o = load();
  el.innerHTML = '<div class="out"><section class="out-card" data-sec="cut"></section></div>';
  const cut = el.querySelector('[data-sec="cut"]');

  const draw = () => {
    const c = o.cut;
    const manual = CUT_METHODS.find((m) => m.id === c.method)?.manual;
    let gap = '';
    try { gap = gapFor({ ...c, gap: null }, collect(getParts()).flats); } catch { /* shown on download */ }
    cut.innerHTML = `<h3>Cut files</h3>
      <div class="out-grid">
        ${pick('method', 'Cutting method', CUT_METHODS.map((m) => [m.id, m.name]), c.method)}
        ${pick('format', 'File type', [['dxf', 'DXF'], ['svg', 'SVG']], c.format)}
        ${pick('unit', 'File unit', [['mm', 'Millimetres'], ['in', 'Inches']], c.unit)}
        ${num('gap', 'Gap between parts (mm)', c.gap, String(gap))}
        ${pick('folds', 'Fold marks', [['none', 'Leave out'], ['ticks', 'Short marks at each end'], ['lines', 'Full lines']], c.folds)}
        ${manual ? num('kerf', 'Torch kerf to add (mm)', c.kerf || '', '0') : ''}
      </div>
      ${tick('tags', 'Part tag as text', c.tags)}
      ${tick('marks', 'Layout lines that are not folded', c.marks)}
      ${tick('copies', 'Repeat each part by its quantity', c.copies)}
      ${tick('separate', 'One file for each part, in a ZIP', c.separate)}
      <p class="out-hint">${manual && c.kerf > 0
    ? `The cut line will move out by ${c.kerf / 2} mm. The file name and layer say so.`
    : 'Outlines are true size. Set the kerf and lead-ins in your cutting software.'}</p>
      <button class="out-go" data-act="cut">Download cut file${c.separate ? 's' : ''}</button>
      <p class="out-msg" role="status"></p>`;
  };
  draw();

  cut.addEventListener('change', (e) => {
    const { key } = e.target.dataset;
    if (!key) return;
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'number' ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value;
    o.cut[key] = v;
    save(o);
    draw();
    cut.querySelector(`[data-key="${key}"]`)?.focus();
  });
  cut.addEventListener('click', (e) => {
    if (!e.target.closest('[data-act="cut"]')) return;
    run(cut, () => {
      const { flats, stem } = collect(getParts());
      const files = cutFiles(flats, o.cut, { format: o.cut.format, separate: o.cut.separate, stem });
      if (files.length > 1) downloadBlob(toZip(files), `${stem}-cut-files.zip`, 'application/zip');
      else downloadBlob(files[0].text, files[0].name, o.cut.format === 'svg' ? 'image/svg+xml' : 'application/dxf');
      return files.length > 1 ? `${files.length} files saved in one ZIP.` : `Saved ${files[0].name}`;
    });
  });
}

/** Run a download and say what happened next to its button. */
function run(card, fn) {
  const msg = card.querySelector('.out-msg');
  try {
    msg.textContent = fn();
    msg.classList.remove('bad');
  } catch (err) {
    msg.textContent = err.message;
    msg.classList.add('bad');
  }
}
