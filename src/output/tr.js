/**
 * Text on printed sheets in the language of the app. Parts of a line set apart
 * by wide gaps are looked up one by one. Tags, titles and other text the person
 * typed must not come through here on their own.
 *
 * @module output/tr
 */

import { t } from '../i18n/index.js';

/** @param {string} s @returns {string} */
export const tr = (s) => String(s ?? '').split(/( {3,})/).map((x) => t(x)).join('');
