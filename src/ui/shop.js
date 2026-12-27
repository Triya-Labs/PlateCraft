/**
 * The shop's own tables, as the screens use them.
 * @module ui/shop
 */

import { cleanShop, defaultShop } from '../core/shop.js';
import { jobStore } from './jobs.js';

let shop = defaultShop();

export const shopTables = () => shop;

export async function loadShop() {
  try { shop = cleanShop(await jobStore().setting('shop')).shop; } catch { /* storage refused: starting tables */ }
}

export async function saveShop(next) {
  shop = next;
  await jobStore().setSetting('shop', next);
}

/** The metal a part is made of. Parts from before metals had names go by density. */
export const metalOf = (params) => shop.materials.find((m) => m.name === params.material)
  || (params.material ? null : shop.materials.find((m) => m.density === params.density)) || null;
