/**
 * The vocabulary a part definition uses to describe its inputs. The part
 * screen draws whatever it is given, so a new shape needs no new screen.
 *
 * Keys are paths into the parameter object, such as `base.x`.
 *
 * @module parts/fields
 */

/** A number typed on the keypad. */
export const size = (key, label, o = {}) => ({ type: 'number', key, label, min: 1, max: 1e5, unit: 'length', ...o });
export const angle = (key, label, o = {}) => size(key, label, { unit: 'angle', min: -360, max: 360, ...o });
/** A choice shown as buttons. `columns` wraps them. */
export const choice = (key, options, o = {}) => ({ type: 'choice', key, options, ...o });
/** A long list, shown as the phone's own picker. */
export const list = (key, label, options, o = {}) => ({ type: 'list', key, label, options, ...o });
export const heading = (text) => ({ type: 'heading', text });
/** Buttons that change several values at once. */
export const actions = (items) => ({ type: 'actions', items });

export const getPath = (obj, key) => key.split('.').reduce((a, k) => a?.[k], obj);
export function setPath(obj, key, value) {
  const path = key.split('.');
  const last = path.pop();
  path.reduce((a, k) => (a[k] ??= {}), obj)[last] = value;
}

/** Metal tab, the same for every part. */
export const metalFields = (p, common) => {
  const known = [7850, 7930, 2700].includes(p.density);
  return [
    heading('Metal'),
    choice('density', [[7850, 'Mild steel, GI'], [7930, 'Stainless'], [2700, 'Aluminium']]),
    choice('thickness', common.map((t) => [t, String(t)])),
    size('thickness', 'Thickness', { min: 0, max: 200, unit: 'mm' }),
    size('density', known ? 'Density' : 'Density, other metal', { min: 0, max: 30000, unit: 'kg/m³' }),
    size('bend.radius', 'Inside bend radius (0 = thickness)', { min: 0, max: 1000, unit: 'mm' }),
    size('bend.k', 'K-factor', { min: 0.01, max: 1, unit: '' }),
    size('allowance', 'Seam allowance', { min: 0, max: 100, unit: '%' }),
    heading('Sheet you have'),
    { type: 'sheet' },
  ];
};

export const SIZE_REF = [['id', 'Inside'], ['mean', 'Mid-metal'], ['od', 'Outside']];
