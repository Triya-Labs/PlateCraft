/**
 * Shop tables: the metals, stock sheets and usual joint sizes offered on the
 * other screens. Changing them never changes a part that is already saved.
 *
 * @module ui/shopScreen
 */

import { GAUGE_SYSTEMS, defaultShop } from '../core/shop.js';
import { JOINT_TYPES } from '../core/joints.js';
import { readLength, readNumber, entryUnit } from '../core/units.js';
import { $, esc, icon, toast } from './dom.js';
import { saved, len } from './store.js';
import { shopTables, saveShop } from './shop.js';

const FAMILIES = [['seam', 'Seams'], ['joint', 'Joints between pieces'], ['corner', 'Welded corners'], ['end', 'Open ends']];

const text = (path, value, label, o = {}) => `<label class="cell ${o.wide ? 'wide' : ''}"><span>${label}</span><input data-shop="${path}" value="${esc(value)}" ${o.number ? 'inputmode="decimal"' : ''} autocomplete="off" maxlength="60"></label>`;
const drop = (table, i, name) => `<button class="more" data-do="shop.remove" data-value="${table}.${i}" aria-label="Remove ${esc(name)}">Remove</button>`;

export function render(main) {
  const { materials, sheets, joints } = shopTables();
  const unit = entryUnit(saved.length).label;
  main.innerHTML = `<div class="page"><header class="bar plain"><a class="icon" href="#settings" aria-label="Back to settings">${icon('back')}</a><h1>Shop tables</h1></header>
  <div class="wrap narrow shoptables">
    <p class="note">What your shop uses. Parts you have already saved keep the metal and sizes they have.</p>
    <h2>Metals</h2>
    ${materials.map((m, i) => `<div class="tablerow">${text(`materials.${i}.name`, m.name, 'Name', { wide: true })}${text(`materials.${i}.density`, m.density, 'Density, kg/m³', { number: true })}
      <label class="cell"><span>Gauge table</span><select data-shop="materials.${i}.gauge"><option value="">None</option>${GAUGE_SYSTEMS.map((g) => `<option value="${g.id}" ${g.id === m.gauge ? 'selected' : ''}>${g.name}</option>`).join('')}</select></label>${drop('materials', i, m.name)}</div>`).join('')}
    <button class="btn" data-do="shop.add" data-value="materials">Add a metal</button>
    <h2>Sheets in stock</h2>
    ${sheets.map((s, i) => `<div class="tablerow">${text(`sheets.${i}.length`, len(s.length, 1), `Length, ${unit}`, { number: true })}${text(`sheets.${i}.width`, len(s.width, 1), `Width, ${unit}`, { number: true })}${drop('sheets', i, s.name)}</div>`).join('')}
    <button class="btn" data-do="shop.add" data-value="sheets">Add a sheet</button>
    <h2>Usual joint sizes</h2>
    <p class="note">Filled in for you when you choose that joint. Leave a box empty to be asked each time.</p>
    ${FAMILIES.map(([family, name]) => `<h3>${name}</h3>${JOINT_TYPES[family].filter((t) => t.size).map((t) => {
    const now = joints[family]?.[t.id] || {};
    const box = (k) => text(`joints.${family}.${t.id}.${k}`, now[k] ? len(now[k], 1) : '', `${t[k]}, ${unit}`, { number: true });
    return `<div class="tablerow"><b>${t.name}</b>${box('size')}${t.size2 ? box('size2') : ''}</div>`;
  }).join('')}`).join('')}
    <h2>Start again</h2><button class="btn" data-do="shop.reset">Put back the starting tables</button>
  </div></div>`;
  main.querySelectorAll('[data-shop]').forEach((el) => el.addEventListener('change', () => edit(el)));
}

const redraw = () => { const y = $('.page').scrollTop; render($('#main')); $('.page').scrollTop = y; };

/** Save the tables, and offer the way back. */
async function store(next, said, undo) {
  await saveShop(next);
  redraw();
  if (said) toast(said, undo && { name: 'Undo', run: () => store(undo) });
}

function edit(el) {
  const shop = structuredClone(shopTables());
  const path = el.dataset.shop.split('.'), typed = el.value.trim();
  const refuse = (why) => { toast(why); redraw(); };
  if (path[0] === 'joints') {
    const [, family, type, key] = path;
    const entry = { ...shop.joints[family]?.[type] };
    if (!typed || typed === '0') delete entry[key];
    else {
      const { mm, problem } = readLength(typed, saved.length);
      if (problem || mm <= 0 || mm > 1000) { refuse(problem || 'Type a size above 0'); return; }
      entry[key] = mm;
    }
    // A joint with two sizes is only usual once both are known.
    (shop.joints[family] ||= {})[type] = entry;
    if (!entry.size) delete shop.joints[family][type];
  } else {
    const [table, i, key] = path;
    const row = shop[table][i];
    if (key === 'name') {
      if (!typed) { refuse('A metal needs a name'); return; }
      if (shop.materials.some((m, n) => n !== Number(i) && m.name.toLowerCase() === typed.toLowerCase())) { refuse(`${typed} is already in the list`); return; }
      row.name = typed;
    } else if (key === 'gauge') row.gauge = el.value;
    else if (key === 'density') {
      const { value, problem } = readNumber(typed);
      if (problem || value <= 0 || value > 30000) { refuse(problem || 'Density must be above 0, in kg/m³'); return; }
      row.density = value;
    } else {
      const { mm, problem } = readLength(typed, saved.length);
      if (problem || mm < 100 || mm > 1e5) { refuse(problem || 'That is too small or too large for a sheet'); return; }
      row[key] = mm;
      if (row.width > row.length) [row.length, row.width] = [row.width, row.length];
      row.name = `${len(row.length, 1)} × ${len(row.width, 1)} ${saved.length === 'mm' ? 'mm' : ''}`.trim();
    }
  }
  store(shop);
}

export const actions = {
  add(table) {
    const shop = structuredClone(shopTables());
    const id = `own${Date.now().toString(36)}`;
    let n = 1;
    while (shop.materials.some((m) => m.name === `New metal ${n}`)) n++;
    shop[table].push(table === 'materials' ? { id, name: `New metal ${n}`, density: 7850, gauge: '' } : { id, name: '2500 × 1250 mm', length: 2500, width: 1250 });
    store(shop).then(() => $(`[data-shop^="${table}.${shop[table].length - 1}."]`)?.focus());
  },
  remove(path) {
    const [table, i] = path.split('.');
    const before = shopTables(), shop = structuredClone(before);
    if (shop[table].length === 1) { toast('Keep at least one in the list'); return; }
    const [gone] = shop[table].splice(Number(i), 1);
    store(shop, `${gone.name} removed`, before);
  },
  reset() { store(defaultShop(), 'The starting tables are back', shopTables()); },
};
