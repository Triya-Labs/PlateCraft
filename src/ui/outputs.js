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

import { evaluatePart } from '../parts/evaluate.js';
import { CUT_METHODS, defaultCutOptions, cutFiles, plainNames, gapFor } from '../output/cut.js';
import { PAPERS, CHECK, defaultPrintOptions, templatePDF, bestPlan, correct } from '../output/print.js';
import { nestAsync, defaultNestOptions, nestedFiles, place } from '../output/nest.js';
import {
  plateBOM, bomCSV, bomPDF, costOf, costGaps, defaultRates, sheetLine, templateLine, tooBigLine, formatArea, formatBlank, formatThickness, formatMoney,
} from '../output/bom.js';
import { KEEP, addOffcut, afterCutting, cleanOffcuts } from '../output/offcuts.js';
import { cleanShop } from '../core/shop.js';
import { openStore } from '../store/jobs.js';
import { flattenRing } from '../output/flat.js';
import { entryUnit, formatLength, formatWeight, isImperial } from '../core/units.js';
import { RULE, flatLine, measureCSV, measureParts, measurePDF, unmeasuredLine } from '../output/measure.js';
import { markoutPDF, planFor } from '../output/markout.js';
import { LABEL_SHEETS, labelsPDF, partURL } from '../output/labels.js';
import { setTextPainter } from '../export/pdf.js';
import { textPainter } from './textPainter.js';
import { morph } from './morph.js';
import { downloadBlob, fileStem } from '../export/download.js';
import { toZip } from '../export/zip.js';

const STORE = 'oet.duct.outputs';
setTextPainter(textPainter());

/** Flat parts of the whole list, with part marks and quantities worked in. */
export function collect(parts, title = '') {
  const flats = [], plans = [], params = [], done = [];
  let stem = title || 'job';
  parts.forEach((part, i) => {
    const r = evaluatePart(part.params);
    const mark = part.name || `P${i + 1}`;
    const fatal = r.issues.find((w) => w.level === 'error');
    if (fatal) throw new Error(`${mark}: ${fatal.text}`);
    if (parts.length === 1 && !title) stem = part.name || fileStem(r.model);
    done.push({ mark, name: r.def.name(r.params), qty: part.qty || 1, result: r });
    for (const f of r.flats) {
      flats.push({ ...f, tag: r.flats.length > 1 && f.tag ? `${mark}-${f.tag}` : mark, qty: f.qty * (part.qty || 1), extra: r.params.allowance || 0 });
      params.push(r.params);
      plans.push(() => planFor(r, f));       // worked out only when asked for
    }
  });
  return { flats, plans, params, parts: done, stem: stem.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}_.-]+/gu, '_').replace(/^[_.]+|[_.]+$/g, '') || 'job' };
}

function load() {
  const base = {
    cut: { ...defaultCutOptions(), format: 'dxf', separate: false },
    print: defaultPrintOptions(),
    labels: { sheet: 'a4', each: true, skip: 0 },
    bom: { stock: {}, grain: false, margin: defaultNestOptions().margin, reuse: true, keep: KEEP, rates: defaultRates() },
  };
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
/** A length box in the person's unit. The value kept is always mm. */
const len = (key, label, mm, unit, hint = '') => {
  const u = entryUnit(unit), show = (v) => (v === null || v === undefined || v === '' ? '' : String(Number((v / u.mm).toFixed(u.mm === 1 ? 2 : 4))));
  return num(key, `${label} (${u.label})`, show(mm), show(hint)).replace('type="number"', `type="number" data-mm="${u.mm}"`);
};
const tick = (key, label, on) => `<label class="out-check"><input data-key="${key}" type="checkbox"${on ? ' checked' : ''}><span>${label}</span></label>`;

/** Can this device hand a PDF to another app? */
function canShare(name = 'a.pdf') {
  try { return !!navigator.canShare?.({ files: [new File(['x'], name, { type: 'application/pdf' })] }); } catch { return false; }
}
async function sharePDF(bytes, name) {
  try {
    await navigator.share({ files: [new File([bytes], name, { type: 'application/pdf' })] });
    return `Shared ${name}`;
  } catch (err) {
    if (err.name === 'AbortError') return 'Sharing was cancelled.';
    throw new Error('This device would not share the file. Download it instead.', { cause: err });
  }
}
const pdfButtons = (act, label) => `<div class="out-row"><button class="out-go" data-act="${act}">${label}</button>`
  + `${canShare() ? `<button class="out-go out-second" data-act="${act}-share">Share PDF</button>` : ''}</div>`;

/**
 * @param {HTMLElement} el
 * @param {() => {params:object, qty:number, name:string, sheet?:number[]}[]} getParts `sheet` is a stock size to start from, [length, width] in mm
 * @param {{length?:string, weight?:string, den?:number, title?:string, footer?:string, store?:object}} [about] display units, job name, line printed on every sheet, store already open
 */
export function mountOutputs(el, getParts, about = {}) {
  const unit = about.length || 'mm';
  const o = load();
  el.innerHTML = '<div class="out"><section class="out-card" data-sec="cut"></section><section class="out-card" data-sec="print"></section><section class="out-card" data-sec="mark"></section><section class="out-card" data-sec="bom"></section><section class="out-card" data-sec="measure"></section><section class="out-card" data-sec="labels"></section></div>';
  const cut = el.querySelector('[data-sec="cut"]');

  const draw = () => {
    const c = o.cut;
    const manual = CUT_METHODS.find((m) => m.id === c.method)?.manual;
    let gap = '';
    try { gap = gapFor({ ...c, gap: null }, collect(getParts(), about.title).flats); } catch { /* shown on download */ }
    morph(cut, `<h2>Cut files</h2>
      <div class="out-grid">
        ${pick('method', 'Cutting method', CUT_METHODS.map((m) => [m.id, m.name]), c.method)}
        ${pick('format', 'File type', [['dxf', 'DXF'], ['svg', 'SVG']], c.format)}
        ${pick('unit', 'File unit', [['mm', 'Millimetres'], ['in', 'Inches']], c.unit)}
        ${len('gap', 'Gap between parts', c.gap, unit, gap)}
        ${pick('folds', 'Fold marks', [['none', 'Leave out'], ['ticks', 'Short marks at each end'], ['lines', 'Full lines']], c.folds)}
        ${manual ? len('kerf', 'Torch kerf to add', c.kerf || '', unit, 0) : ''}
      </div>
      ${tick('tags', 'Part tag as text', c.tags)}
      ${tick('marks', 'Layout lines that are not folded', c.marks)}
      ${tick('copies', 'Repeat each part by its quantity', c.copies)}
      ${tick('separate', 'One file for each part, in a ZIP', c.separate)}
      <p class="out-hint">${manual && c.kerf > 0
    ? `The cut line will move out by ${c.kerf / 2} mm. The file name and layer say so.`
    : 'Outlines are true size. Set the kerf and lead-ins in your cutting software.'}</p>
      <button class="out-go" data-act="cut">Download cut file${c.separate ? 's' : ''}</button>
      <p class="out-msg" role="status"></p>`);
  };
  draw();

  cut.addEventListener('change', (e) => {
    const { key } = e.target.dataset;
    if (!key) return;
    o.cut[key] = valueOf(e.target);
    save(o);
    draw();
  });
  cut.addEventListener('click', (e) => {
    if (!e.target.closest('[data-act="cut"]')) return;
    run(cut, () => {
      const { flats, stem } = collect(getParts(), about.title);
      const files = cutFiles(flats, o.cut, { format: o.cut.format, separate: o.cut.separate, stem });
      if (files.length > 1) downloadBlob(toZip(files), `${stem}-cut-files.zip`, 'application/zip');
      else downloadBlob(files[0].text, files[0].name, o.cut.format === 'svg' ? 'image/svg+xml' : 'application/dxf');
      return files.length > 1 ? `${files.length} files saved in one ZIP.` : `Saved ${files[0].name}`;
    });
  });

  mountPrint(el.querySelector('[data-sec="print"]'), o, getParts, about);
  const mark = el.querySelector('[data-sec="mark"]');
  mark.innerHTML = `<h2>Marking-out sheet</h2>
    <p class="out-hint">Numbered steps, distances from one corner, folds and check measurements for marking by hand.</p>
    ${pdfButtons('mark', 'Download PDF')}<p class="out-msg" role="status"></p>`;
  mark.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    run(mark, () => {
      const { flats, plans, params, stem } = collect(getParts(), about.title);
      const bytes = markoutPDF(flats.map((flat, i) => ({ flat, plan: plans[i](), joints: params[i].joints })), {
        title: about.title || stem, units: { length: unit, weight: about.weight || 'kg', den: about.den || 16 }, footer: about.footer, date: new Date().toLocaleDateString(),
      }).toBytes();
      const name = `${stem}-marking-out.pdf`;
      if (act === 'mark-share') return sharePDF(bytes, name);
      downloadBlob(bytes, name, 'application/pdf');
      return `Saved ${name}`;
    });
  });
  mountMeasure(el.querySelector('[data-sec="measure"]'), getParts, about);
  mountLabels(el.querySelector('[data-sec="labels"]'), o, getParts, about);
  const redo = mountBOM(el.querySelector('[data-sec="bom"]'), o, getParts, about);
  cut.addEventListener('change', redo);   // the gap is shared
}

function mountPrint(card, o, getParts, about) {
  const unit = about.length || 'mm';
  const draw = () => {
    const c = o.print;
    let need;
    try {
      const n = collect(getParts(), about.title).flats.reduce((s, f) => s + bestPlan(f, c).sheets, 0);
      need = `${n} sheet${n === 1 ? '' : 's'} at this size.`;
    } catch (err) { need = err.message; }
    const fixed = c.scaleX !== 1 || c.scaleY !== 1;
    morph(card, `<h2>Full-size paper template</h2>
      <div class="out-grid">
        ${pick('paper', 'Paper', PAPERS.map((p) => [p.id, p.name]), c.paper)}
        ${c.paper === 'roll' ? len('rollWidth', 'Roll width', c.rollWidth, unit) : ''}
        ${len('margin', 'Printer margin', c.margin, unit)}
        ${len('overlap', 'Overlap between sheets', c.overlap, unit)}
      </div>
      ${tick('folds', 'Fold lines', c.folds)}
      ${tick('points', 'Point numbers', c.points)}
      <p class="out-hint">${need} Print at 100% or "actual size", never "fit to page".</p>
      ${pdfButtons('print', 'Download PDF')}
      <p class="out-msg" role="status"></p>
      <details class="out-more"${fixed ? ' open' : ''}><summary>The check line is not 100 mm</summary>
        <p class="out-hint">Measure the check lines on your print and enter what you read. The next PDF makes up the difference for this printer.</p>
        <div class="out-grid">
          ${num('mx', 'Line across measures (mm)', '', String(CHECK))}
          ${num('my', 'Line up measures (mm)', '', String(CHECK))}
        </div>
        <div class="out-row"><button class="out-go out-second" data-act="correct">Correct the next print</button>
        ${fixed ? '<button class="out-go out-second" data-act="reset">Remove the correction</button>' : ''}</div>
        <p class="out-hint" data-role="fix">${fixed ? `In use: ${c.scaleX.toFixed(4)} across, ${c.scaleY.toFixed(4)} up.` : 'No correction in use.'}</p>
      </details>`);
  };
  draw();
  card.addEventListener('change', (e) => {
    const { key } = e.target.dataset;
    if (!key || key === 'mx' || key === 'my') return;
    o.print[key] = valueOf(e.target) ?? defaultPrintOptions()[key];
    save(o);
    draw();
  });
  card.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'print' || act === 'print-share') {
      run(card, () => {
        const { flats, stem } = collect(getParts(), about.title);
        const { pdf, sheets } = templatePDF(flats, o.print, { title: `${stem} full-size template`, footer: about.footer });
        const name = `${stem}-full-size-${o.print.paper}.pdf`;
        if (act === 'print-share') return sharePDF(pdf.toBytes(), name);
        downloadBlob(pdf.toBytes(), name, 'application/pdf');
        return `Saved ${name}, ${sheets} sheet${sheets === 1 ? '' : 's'}.`;
      });
    } else if (act === 'correct') {
      run(card, () => {
        const read = (k) => card.querySelector(`[data-key="${k}"]`).value;
        if (!read('mx') && !read('my')) throw new Error('Enter what a check line measures.');
        const x = correct(o.print.scaleX, read('mx') || CHECK), y = correct(o.print.scaleY, read('my') || CHECK);
        o.print.scaleX = x; o.print.scaleY = y;
        save(o);
        draw();
        return 'The next PDF will be corrected. Print one sheet and measure it again.';
      });
    } else if (act === 'reset') {
      o.print.scaleX = 1; o.print.scaleY = 1;
      save(o);
      draw();
    }
  });
}

function mountMeasure(card, getParts, about) {
  const units = { length: about.length || 'mm', weight: about.weight || 'kg', den: about.den || 16 };
  const now = () => { const { parts, stem } = collect(getParts(), about.title); return { m: measureParts(parts), stem }; };
  let line;
  try {
    const { m } = now();
    line = m.groups.length ? `<strong>${formatArea(m.billed, units.length)} to bill, ${formatArea(m.metal, units.length)} of metal used.</strong> ${unmeasuredLine(m)} ${flatLine(m)}` : 'Nothing here takes metal, so there is nothing to bill.';
  } catch (err) { line = err.message.replace(/[&<>]/g, ''); }
  card.innerHTML = `<h3>Measurement sheet</h3><p>${line}</p><p class="out-hint">${RULE}</p>
    ${pdfButtons('measure', 'Download PDF')}<div class="out-row"><button class="out-go out-second" data-act="measure-csv">Spreadsheet (CSV)</button></div><p class="out-msg" role="status"></p>`;
  card.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    run(card, () => {
      const { m, stem } = now(), name = `${stem}-measurement.${act === 'measure-csv' ? 'csv' : 'pdf'}`;
      const info = { title: about.title || stem, units, footer: about.footer, date: new Date().toLocaleDateString() };
      if (act === 'measure-csv') { downloadBlob(measureCSV(m, info), name, 'text/csv'); return `Saved ${name}`; }
      const bytes = measurePDF(m, info).toBytes();
      if (act === 'measure-share') return sharePDF(bytes, name);
      downloadBlob(bytes, name, 'application/pdf');
      return `Saved ${name}`;
    });
  });
}

function mountLabels(card, o, getParts, about) {
  const draw = () => {
    const c = o.labels, sheet = LABEL_SHEETS.find((x) => x.id === c.sheet) || LABEL_SHEETS[0];
    morph(card, `<h2>Piece labels</h2>
      <p class="out-hint">Tag, size and weight, with a code that opens the part on any phone.</p>
      <div class="out-grid">
        ${pick('sheet', 'Label sheet', LABEL_SHEETS.map((x) => [x.id, x.name]), c.sheet)}
        ${sheet.cols * sheet.rows > 1 ? num('skip', 'Labels already used on the first sheet', c.skip || '', '0') : ''}
      </div>
      ${tick('each', 'One label for every piece', c.each)}
      <p class="out-hint">Print at 100% or "actual size", never "fit to page".</p>
      ${pdfButtons('labels', 'Download PDF')}<p class="out-msg" role="status"></p>`);
  };
  draw();
  card.addEventListener('change', (e) => {
    const { key } = e.target.dataset;
    if (!key) return;
    o.labels[key] = valueOf(e.target) ?? 0;
    save(o);
    draw();
  });
  card.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    run(card, () => {
      const { flats, params, stem } = collect(getParts(), about.title);
      const base = `${location.origin}${location.pathname}`;
      const { pdf, labels, uncoded } = labelsPDF(flats.map((flat, i) => ({ flat, url: partURL(base, params[i]) })), o.labels, {
        title: about.title || stem, units: { length: about.length || 'mm', weight: about.weight || 'kg', den: about.den || 16 },
      });
      const name = `${stem}-labels.pdf`;
      if (act === 'labels-share') return sharePDF(pdf.toBytes(), name);
      downloadBlob(pdf.toBytes(), name, 'application/pdf');
      return `Saved ${name}, ${labels} label${labels === 1 ? '' : 's'}.${uncoded.length ? ` No code on ${uncoded.join(', ')}: too much detail to fit.` : ''}`;
    });
  });
}

/** Plate BOM, sheets to order, cost and nested cut files. Returns a function that works it all out again. */
function mountBOM(card, o, getParts, about) {
  const unit = about.length || 'mm', wu = about.weight || 'kg';
  const stock = (key) => o.bom.stock[key] || o.bom.stock.last || getParts()[0]?.sheet || [defaultNestOptions().length, defaultNestOptions().width];
  let now = null, turn = 0, offcuts = [], sheets = [];
  const other = new Set();   // metals whose sheet size is being typed
  const store = Promise.resolve(about.store || openStore());
  /** Change the register as it is stored now, which another window may have changed. */
  const keepOffcuts = async (change) => {
    const s = await store;
    offcuts = change(cleanOffcuts(await s.setting('offcuts', [])));
    await s.setSetting('offcuts', offcuts);
  };
  const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const work = async () => {
    const mine = ++turn;
    now = null;
    try {
      offcuts = cleanOffcuts(await (await store).setting('offcuts', []).catch(() => []));
      sheets = cleanShop(await (await store).setting('shop').catch(() => null)).shop.sheets;
      if (mine !== turn) return;
      const { flats, stem } = collect(getParts(), about.title);
      const bom = plateBOM(flats), nests = {};
      const gap = gapFor(o.cut, flats);
      for (const g of bom.groups) {
        const [length, width] = stock(g.key);
        nests[g.key] = await nestAsync(g.parts, { length, width, gap, margin: o.bom.margin, grain: o.bom.grain, offcuts: o.bom.reuse ? offcuts.filter((c) => c.key === g.key) : [] }, (p) => {
          const m = card.querySelector('[data-role="busy"]');
          if (mine === turn && m) m.textContent = `Fitting parts on sheets: ${Math.round((p.done / p.total) * 100)}%`;
        });
        if (mine !== turn) return;
      }
      if (!bom.groups.length) { card.innerHTML = `<h3>Plate BOM and sheets</h3><p class="out-hint">${esc(templateLine(bom))}</p>`; return; }
      now = { bom, nests, stem };
      draw();
    } catch (err) {
      if (mine === turn) card.innerHTML = `<h2>Plate BOM and sheets</h2><p class="out-msg bad" role="status">${esc(err.message)}</p>`;
    }
  };

  // Rounded down: an offcut must never look bigger than it is.
  const sizeDown = (c) => { const f = (v) => formatLength(isImperial(unit) ? Math.floor((v / 25.4) * 16 + 1e-6) / 16 * 25.4 : v, unit); return `${f(c.length)} × ${f(c.width)}${isImperial(unit) ? '' : ` ${unit}`}`; };
  const picture = (s) => `<svg class="out-nest" role="img" aria-label="Parts on ${s.offcut ? `offcut ${s.offcut}` : 'the sheet'}" viewBox="0 0 ${s.length} ${s.width}">`
    + `<g transform="matrix(1 0 0 -1 0 ${s.width})">${s.placed.map((p) => {
      const q = place(p);
      const d = [q.outline, ...q.holes].map((r) => `M${flattenRing(r, 0.5).map((v) => `${v[0].toFixed(1)} ${v[1].toFixed(1)}`).join('L')}Z`).join('');
      return `<path fill-rule="evenodd" d="${d}"><title>${esc(p.tag)}</title></path>`;
    }).join('')}</g></svg>`;

  const draw = () => {
    const { bom, nests } = now, r = o.bom.rates;
    const cost = costOf(bom, nests, r);
    morph(card, `<h2>Plate BOM and sheets</h2>
      ${bom.groups.map((g, i) => {
    const n = nests[g.key], [l, w] = stock(g.key);
    const mine = other.has(g.key) ? '' : sheets.find((s) => Math.abs(s.length - l) < 0.5 && Math.abs(s.width - w) < 0.5)?.id || '';
    return `<div class="out-group" data-group="${i}">
        <h3>${esc(g.material)}, ${formatThickness(g.thickness, unit)}</h3>
        <div class="out-scroll" tabindex="0" role="group" aria-label="Table"><table><thead><tr><th>Tag</th><th>Qty</th><th>Blank</th><th>Area each</th><th>Total weight</th></tr></thead><tbody>
        ${g.rows.map((x) => `<tr><td>${esc(x.tag)}</td><td>${x.qty}</td><td>${formatBlank(x.l, x.w, unit)}</td><td>${formatArea(x.area, unit)}</td><td>${formatWeight(x.weightAll, wu, 2)}</td></tr>`).join('')}
        </tbody><tfoot><tr><td>Total</td><td>${g.qty}</td><td></td><td>${formatArea(g.area, unit)}</td><td>${formatWeight(g.weight, wu, 2)}</td></tr></tfoot></table></div>
        <div class="out-grid">${pick('sheet', 'Stock sheet', [...sheets.map((s) => [s.id, esc(s.name)]), ['', 'Other size']], mine)}
        ${mine ? '' : `${len('sheetL', 'Stock sheet length', l, unit)}${len('sheetW', 'Stock sheet width', w, unit)}`}</div>
        <p><strong>${sheetLine(n, unit)}</strong></p>
        ${tooBigLine(n, unit).map((t) => `<p class="out-msg bad">${esc(t)}</p>`).join('')}
        ${n.sheets.slice(0, 6).map(picture).join('')}
        ${n.sheets.length > 6 ? `<p class="out-hint">The PDF shows all ${n.sheets.length} sheets.</p>` : ''}
      </div>`;
  }).join('')}
      ${templateLine(bom) ? `<p>${esc(templateLine(bom))}</p>` : ''}
      ${len('margin', 'Clear edge round the sheet', o.bom.margin, unit)}
      ${tick('grain', 'Keep parts in line with the sheet (brushed or patterned metal)', o.bom.grain)}
      <details class="out-more" data-role="offcuts"><summary>Offcuts on this device: ${offcuts.length}</summary>
        ${offcuts.length ? `${tick('reuse', 'Use offcuts before new sheets', o.bom.reuse)}
        <div class="out-scroll" tabindex="0" role="group" aria-label="Table"><table><thead><tr><th>Offcut</th><th>Metal</th><th>Size</th><th></th></tr></thead><tbody>
        ${offcuts.map((c) => `<tr><td>${c.id}</td><td>${esc(c.material)}, ${formatThickness(c.thickness, unit)}</td><td>${sizeDown(c)}</td><td><button class="out-go out-second" data-act="off-remove" data-id="${c.id}" aria-label="Remove offcut ${c.id}">Remove</button></td></tr>`).join('')}
        </tbody></table></div>` : '<p class="out-hint">Add the pieces you have, or save the leftovers of this job once it is cut.</p>'}
        <div class="out-grid">
          ${pick('metal', 'Metal', bom.groups.map((g, i) => [i, `${esc(g.material)}, ${formatThickness(g.thickness, unit)}`]), 0).replace('data-key', 'data-off')}
          ${len('l', 'Length', null, unit).replace('data-key', 'data-off')}${len('w', 'Width', null, unit).replace('data-key', 'data-off')}
        </div>
        <button class="out-go out-second" data-act="off-add">Add offcut</button>
        ${len('keep', 'Shortest leftover to keep', o.bom.keep, unit)}
        ${now.before ? '<button class="out-go out-second" data-act="off-undo">Undo the offcut update</button>' : '<button class="out-go out-second" data-act="off-cut">Sheets are cut: update my offcuts</button>'}
      </details>
      <details class="out-more" data-role="cost"${cost ? ' open' : ''}><summary>Cost, from your own rates</summary>
        <div class="out-grid">
          <label class="out-field"><span>Currency</span><input data-rate="currency" value="${esc(r.currency)}" maxlength="6" placeholder="USD"></label>
          ${bom.groups.map((g, i) => num(`kg${i}`, `${esc(g.material)}, ${g.thickness} mm: price per kg`, r.perKg[g.key] ?? '').replace('data-key', 'data-rate')).join('')}
          ${pick('basis', 'Charge material by', [['sheets', 'Whole sheets'], ['net', 'Blank weight plus waste']], r.basis).replace('data-key', 'data-rate')}
          ${r.basis === 'net' ? num('waste', 'Waste (%)', r.waste).replace('data-key', 'data-rate') : ''}
          ${[['perMetre', 'Cutting, per metre'], ['hours', 'Labour hours'], ['perHour', 'Labour, per hour'], ['margin', 'Margin (%)']].map(([k, t]) => num(k, t, r[k] || '').replace('data-key', 'data-rate')).join('')}
        </div>
        ${cost ? `<p><strong>Total ${esc(formatMoney(cost.total, r.currency))}</strong></p>${costGaps(cost).map((t) => `<p class="out-msg bad">${esc(t)}</p>`).join('')}` : '<p class="out-hint">Enter a rate to see a total. Rates stay on this device.</p>'}
      </details>
      ${pdfButtons('bom', 'Download BOM (PDF)')}
      <div class="out-row"><button class="out-go out-second" data-act="csv">Spreadsheet (CSV)</button>
      <button class="out-go out-second" data-act="nest">Nested cut files (${o.cut.format.toUpperCase()})</button></div>
      <p class="out-hint" data-role="busy"></p><p class="out-msg" role="status"></p>`);
  };

  async function offcutAct(act, id) {
    const { bom, nests, before } = now;
    if (act === 'off-cut') {
      let done, old;
      await keepOffcuts((list) => {
        const gone = bom.groups.flatMap((g) => nests[g.key].sheets).filter((s) => s.offcut && !list.some((c) => c.id === s.offcut));
        if (gone.length) throw new Error(`Offcut ${gone.map((s) => s.offcut).join(', ')} is no longer on the list. Reload this page to plan the sheets again.`);
        old = list;
        done = afterCutting(list, bom.groups, nests, o.bom.keep);
        return done.list;
      });
      // The plan on screen stays as it was cut, so it cannot be recorded twice.
      if (now) { now.before = old; draw(); }
      const words = [done.used.length && `used ${done.used.join(', ')}`, done.added.length && `added ${done.added.join(', ')}`].filter(Boolean);
      return words.length ? `Offcuts updated: ${words.join(' and ')}.` : 'No leftover is long enough to keep.';
    }
    if (act === 'off-undo') await keepOffcuts(() => before);
    else if (act === 'off-remove') await keepOffcuts((list) => list.filter((c) => c.id !== id));
    else {
      const box = (k) => card.querySelector(`[data-off="${k}"]`);
      const g = bom.groups[box('metal').value];
      await keepOffcuts((list) => addOffcut(list, { key: g.key, material: g.material, thickness: g.thickness, length: valueOf(box('l')), width: valueOf(box('w')) }));
      box('l').value = ''; box('w').value = '';
    }
    await work();
    return { 'off-undo': 'The offcuts are back as they were.', 'off-remove': `Offcut ${id} removed.`, 'off-add': `Offcut ${offcuts.at(-1).id} added.` }[act];
  }

  card.innerHTML = '<h2>Plate BOM and sheets</h2><p class="out-hint" data-role="busy">Fitting parts on sheets</p>';
  work();

  card.addEventListener('change', (e) => {
    const { key, rate } = e.target.dataset;
    if (!now) return;
    const v = valueOf(e.target);
    if (rate) {
      const kg = /^kg(\d+)$/.exec(rate);
      if (kg) o.bom.rates.perKg[now.bom.groups[kg[1]].key] = v;
      else o.bom.rates[rate] = v ?? 0;
      save(o);
      draw();
      return;
    }
    if (key === 'sheet' || key === 'sheetL' || key === 'sheetW') {
      const g = now.bom.groups[e.target.closest('[data-group]').dataset.group];
      let size = stock(g.key).slice();
      if (key === 'sheet') {
        const s = sheets.find((x) => x.id === v);
        if (!s) { other.add(g.key); draw(); return; }
        other.delete(g.key);
        size = [s.length, s.width];
      } else if (v > 0) size[key === 'sheetL' ? 0 : 1] = v;
      o.bom.stock[g.key] = size;
      o.bom.stock.last = size;            // the next new material starts from here
    } else if (key) o.bom[key] = v ?? 0;
    else return;
    save(o);
    if (key === 'keep') return;
    work();
  });
  card.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act || !now) return;
    if (act.startsWith('off-')) { run(card, () => offcutAct(act, e.target.closest('[data-act]').dataset.id)); return; }
    run(card, () => {
      const { bom, nests, stem } = now;
      const cost = costOf(bom, nests, o.bom.rates);
      const info = { title: about.title || stem, currency: o.bom.rates.currency, unit, weightUnit: wu, footer: about.footer, date: new Date().toLocaleDateString() };
      if (act === 'csv') { downloadBlob(bomCSV(bom, nests, cost, info), `${stem}-plate-bom.csv`, 'text/csv'); return `Saved ${stem}-plate-bom.csv`; }
      if (act === 'nest') {
        const metals = plainNames(bom.groups.map((g) => g.material));
        const all = bom.groups.flatMap((g, i) => nestedFiles(nests[g.key], o.cut, { format: o.cut.format, stem: `${stem}-t${String(g.thickness).replace('.', 'p')}mm${bom.groups.filter((x) => x.thickness === g.thickness).length > 1 ? `-${metals[i]}` : ''}` }));
        if (!all.length) throw new Error('No part fits its sheet, so there is nothing to nest.');
        if (all.length > 1) downloadBlob(toZip(all), `${stem}-nested-sheets.zip`, 'application/zip');
        else downloadBlob(all[0].text, all[0].name, o.cut.format === 'svg' ? 'image/svg+xml' : 'application/dxf');
        return `Saved ${all.length} nested sheet${all.length === 1 ? '' : 's'}.`;
      }
      const bytes = bomPDF(bom, nests, cost, info).toBytes(), name = `${stem}-plate-bom.pdf`;
      if (act === 'bom-share') return sharePDF(bytes, name);
      downloadBlob(bytes, name, 'application/pdf');
      return `Saved ${name}`;
    });
  });
  return work;
}

const valueOf = (x) => (x.type === 'checkbox' ? x.checked : x.type === 'number' ? (x.value === '' ? null : Number(x.value) * (Number(x.dataset.mm) || 1)) : x.value);

/** Run a download and say what happened next to its button. */
async function run(card, fn) {
  const say = (text, bad) => {
    const msg = card.querySelector('.out-msg');   // found afresh: the card may have been redrawn
    msg.textContent = text;
    msg.classList.toggle('bad', bad);
  };
  try { say(await fn(), false); } catch (err) { say(err.message, true); }
}
