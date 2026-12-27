/**
 * The offcut register: usable leftovers of cut sheets, kept on the device and
 * offered to the next job in the same metal and thickness. A leftover is always
 * the full-width strip past the last part, which is what a shop keeps.
 *
 * @module output/offcuts
 */

/**
 * @typedef {Record<string, any>} Offcut `{ id, key, material, thickness, length, width }` in mm; `key` as groupKey() gives it
 */

export const KEEP = 300; // shortest strip worth keeping, mm

/** A register from storage or a backup. Entries that make no sense are dropped. */
export function cleanOffcuts(raw) {
  const size = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e5;
  const seen = new Set();
  return (Array.isArray(raw) ? raw : []).filter((o) => o && typeof o.key === 'string' && /^R\d{1,6}$/.test(o.id)
    && size(o.length) && size(o.width) && size(o.thickness) && !seen.has(o.id) && seen.add(o.id))
    .map((o) => ({ id: o.id, key: o.key.slice(0, 220), material: String(o.material ?? '').slice(0, 200), thickness: o.thickness, length: o.length, width: o.width }));
}

/** Add one, long side first, with the next free number. */
export function addOffcut(list, { key, material, thickness, length, width }) {
  if (!(length > 0 && width > 0)) throw new Error('Enter the length and width of the offcut.');
  const id = `R${Math.max(0, ...list.map((o) => Number(o.id.slice(1)))) + 1}`;
  return [...list, { id, key, material, thickness, length: Math.max(length, width), width: Math.min(length, width) }];
}

/**
 * The register after a nested job is cut: the offcuts it used go, and strips
 * of at least `keep` mm come in.
 * @returns {{list:Offcut[], used:string[], added:string[]}}
 */
export function afterCutting(list, groups, nests, keep = KEEP) {
  const used = groups.flatMap((g) => (nests[g.key]?.sheets || []).filter((s) => s.offcut).map((s) => s.offcut));
  const added = [];
  // Numbers of used offcuts are not given out again: they may still be chalked on the metal.
  let next = list;
  for (const g of groups) {
    for (const s of nests[g.key]?.sheets || []) {
      const strip = Math.floor(s.length - s.used - nests[g.key].options.gap + 1e-6);
      if (strip < Math.max(1, keep)) continue;
      next = addOffcut(next, { key: g.key, material: g.material, thickness: g.thickness, length: strip, width: s.width });
      added.push(next.at(-1).id);
    }
  }
  return { list: next.filter((o) => !used.includes(o.id)), used, added };
}
