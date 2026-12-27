/**
 * Where the app comes from and where problems go: the openengtools.com homepage, the
 * repository and a pre-filled GitHub issue that carries the exact job, so a
 * report can be reproduced with one click.
 *
 * These are plain links the user follows — nothing is fetched from them.
 *
 * @module ui/about
 */

import { kindOf } from '../parts/index.js';

export const APP_VERSION = '2.0.0';
export const HOME_URL = 'https://openengtools.com';
export const REPO_URL = 'https://github.com/Triya-Labs/PlateCraft';

/** Shown in the app and on everything it makes. */
export const ACCURACY = 'PlateCraft works out patterns from the sizes you enter. Check the key sizes, and make a trial piece before cutting a batch. You are responsible for the finished part.';

/** GitHub refuses very long URLs; keep the pre-filled issue well under its limit. */
const MAX_URL = 7000;

/**
 * Link to a new GitHub issue, pre-filled with the app version, the current
 * job (as a shareable link) and the browser.
 * @param {{mode?:string, jobUrl?:string, userAgent?:string}} ctx
 */
export function issueUrl(ctx = {}) {
  const product = kindOf({ mode: ctx.mode }).title;
  const lines = [
    '**What happened?**',
    '',
    '',
    '**What did you expect?**',
    '',
    '',
    '---',
    `- App version: ${APP_VERSION}`,
    `- Product: ${product}`,
    `- Browser: ${ctx.userAgent || 'unknown'}`,
  ];
  const job = ctx.jobUrl || '';
  const base = `${REPO_URL}/issues/new?labels=bug&title=${encodeURIComponent(`[${product}] `)}&body=`;
  const withJob = [...lines, `- Job (opens the exact inputs): ${job}`].join('\n');
  if (job && (base + encodeURIComponent(withJob)).length <= MAX_URL) return base + encodeURIComponent(withJob);
  return base + encodeURIComponent([...lines, '- Job: please attach the saved job (.json) — too long to link'].join('\n'));
}
