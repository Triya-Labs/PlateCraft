/**
 * A part as a link. Links made by version 1.1 and earlier read the same way.
 * @module ui/link
 */

import { cleanParams } from '../core/params.js';

export const partLink = (params) => `${location.origin}${location.pathname}#j=${btoa(unescape(encodeURIComponent(JSON.stringify(params))))}`;

/** The part in a `#j=` fragment, or null. */
export function readLink(hash) {
  const m = /[#&]j=([^&]+)/.exec(hash || '');
  if (!m) return null;
  try { return cleanParams(JSON.parse(decodeURIComponent(escape(atob(m[1]))))); } catch { return null; }
}
