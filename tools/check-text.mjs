/**
 * Lists the English text that has no line in src/i18n/text.js yet, and fails
 * if there is any. This looks at every shape, choice, report, marking step and
 * warning. The browser run does the same for the text on the screens.
 *
 * Run with: npm run check:text [-- language]
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_PRESETS, SHAPE_PRESETS, presetParams } from '../src/core/presets.js';
import { evaluatePart } from '../src/parts/evaluate.js';
import { markPlans } from '../src/parts/markPlans.js';
import { CATALOGUE, FAMILIES } from '../src/parts/catalogue.js';
import { JOINT_TYPES } from '../src/core/joints.js';
import { reportOf, formatReport } from '../src/core/report.js';
import { setPath } from '../src/parts/fields.js';
import { LENGTH_UNITS, WEIGHT_UNITS } from '../src/core/units.js';
import { defaultShop, GAUGE_SYSTEMS } from '../src/core/shop.js';
import { LIMITS, limitWarnings } from '../src/core/limits.js';
import { t, missing, leftover, setLanguage } from '../src/i18n/index.js';

await setLanguage(process.argv[2] || 'es', { keep: false });

const add = (...all) => all.flat(9).forEach((s) => { if (typeof s === 'string') t(s); });

FAMILIES.forEach((f) => add(f.name));
CATALOGUE.forEach((c) => add(c.name));
[...LENGTH_UNITS, ...WEIGHT_UNITS].forEach((u) => add(u.name));
defaultShop().materials.forEach((m) => add(m.name));
GAUGE_SYSTEMS.forEach((g) => add(g.name));
Object.values(JOINT_TYPES).flat().forEach((j) => add(j.name, j.size, j.size2));

for (const { id, name, note } of LIMITS) {
  add(name, note);
  for (const v of [0.01, 99]) limitWarnings({ [id]: v }, { [id]: { on: true, value: 9 } }).forEach((w) => add(w.text));
}

const UNITS = { length: 'mm', weight: 'kg' };
function part(params) {
  const r = evaluatePart(params);
  const { def } = r;
  add(def.name(params), def.side, def.viewsName, def.tabs.map(([, n]) => n), (def.edges?.(params) || []).map((e) => e.name));
  for (const ui of [{ perCorner: {} }, { perCorner: { base: true, top: true } }]) {
    for (const [tab] of def.tabs) {
      for (const f of def.fields(params, tab, ui)) add(f.label, f.where, f.text, f.zero, f.options?.map((o) => o[1]), f.items?.map((i) => i[0]));
    }
  }
  r.issues.forEach((w) => add(w.text));
  if (!r.ok) return;
  add(def.facts(r.model).map(([k]) => k));
  for (const m of markPlans(r)) add(m.name, m.plan.steps.map((s) => [s.text, s.lengths.map(([k]) => k)]));
  const { cards, sections } = formatReport(reportOf(r), UNITS);
  cards.forEach((c) => add(c.label, c.hint, /[a-z]{4}/i.test(c.text) ? c.text : ''));
  sections.forEach((s) => { add(s.title, s.hint, s.columns.map((c) => c.label)); s.rows.slice(0, 40).flat().forEach((v) => { if (/[a-z]{4}/i.test(v)) add(v); }); });
}

for (const { id } of [...ALL_PRESETS, ...SHAPE_PRESETS]) {
  const params = presetParams(id);
  const { def } = evaluatePart(params);
  part(params);
  // Each choice, one at a time.
  for (const [tab] of def.tabs) {
    for (const f of def.fields(params, tab, { perCorner: {} })) {
      for (const [v] of f.type === 'choice' || f.type === 'list' ? f.options : []) {
        const p = structuredClone(params);
        try { if (f.apply) f.apply(p, v); else setPath(p, f.key, v); part(p); } catch { /* not a combination the app can reach */ }
      }
    }
  }
}

// Kept before the search below, which fills gaps with made-up words.
const words = [...leftover];

// Warnings appear only for unusual sizes, so read them from the source.
const src = join(dirname(fileURLToPath(import.meta.url)), '../src');
const files = ['core', 'core/shapes', 'core/flat', 'parts', 'store', 'output'].flatMap((d) => readdirSync(join(src, d)).filter((f) => f.endsWith('.js') && f !== 'presets.js').map((f) => join(src, d, f)));
for (const file of files) {
  for (const m of readFileSync(file, 'utf8').matchAll(/(?:text: |err\(|warn\(|info\(|Error\(|fail\(|problem(?:: | = |\()|return |[?:] )(`(?:[^`\\]|\\.)*`|'(?:[^'\\\n]|\\.)*')/g)) {
    let n = 0;
    const s = m[1].slice(1, -1).replace(/\\(['`])/g, '$1').replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, () => `{${String.fromCharCode(97 + n++)}}`);
    if (!/^[A-Z][a-z]* .* /.test(s) || /^(SELECT|M )/.test(s) || s.includes('${') || s.startsWith('The {a} {b}. Your limit')) continue; // limits were checked above
    // What fills a gap is unknown here, so a number or a word will do.
    const before = new Set(missing);
    const tries = ['7', '7 mm', 'A', 'base', 'front', 'middle', ' with a smooth curve', ''].map((x) => s.replace(/\{[a-z]\}/g, x));
    tries.push(s.replace('{a}', '7').replace(/\{[a-z]\}/g, 'front'));
    const passes = tries.some((x) => { const n0 = missing.size; add(x); return missing.size === n0; });
    if (passes) for (const m2 of missing) if (!before.has(m2)) missing.delete(m2);
    if (!passes) { for (const m2 of missing) if (!before.has(m2)) missing.delete(m2); missing.add(s); }
  }
}

const left = [...missing, ...words].sort();
console.log(left.join('\n'));
console.error(`${left.length} without a translation`);
process.exitCode = left.length ? 1 : 0;
