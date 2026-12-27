/**
 * Part definition: a bent profile of any section, such as an angle or channel.
 * @module parts/profile
 */

import { buildProfile, PROFILE, FORMS, MAX_LEGS } from '../core/shapes/folded.js';
import { deg } from '../core/shapes/common.js';
import { size, angle, choice, heading, actions, SIZE_REF } from './fields.js';
import { flatPart, metalTab, card, table } from './shared.js';

const NAMES = { l: 'Angle', u: 'Channel', z: 'Z section', c: 'Lipped channel', hat: 'Hat section', custom: 'Bent profile' };
const custom = (q) => { q.profile.form = 'custom'; };
const form = (id) => ({ form: id, ...JSON.parse(JSON.stringify(FORMS[id])) });

export const profile = {
  ...flatPart,
  id: 'profile',
  title: 'Bent profile',
  family: 'folded',
  keywords: ['angle', 'channel', 'bracket', 'flashing', 'z purlin', 'hat', 'trim', 'capping', 'folded', 'press brake', 'gutter'],
  defaults: PROFILE,
  choices: { form: ['l', 'u', 'z', 'c', 'hat', 'custom'], sizeRef: ['id', 'mean', 'od'], hemSide: ['up', 'down'] },
  required: ['legs', 'turns', 'length'],
  presets: [
    { id: 'profile-angle', title: 'Angle', own: form('l'), thickness: 3 },
    { id: 'profile-channel', title: 'Channel', own: form('u'), thickness: 3 },
    { id: 'profile-z', title: 'Z section', own: form('z'), thickness: 2 },
    { id: 'profile-lipped', title: 'Lipped channel', own: form('c'), thickness: 2 },
    { id: 'profile-hat', title: 'Hat section', own: form('hat'), thickness: 1.5 },
    { id: 'profile-hem', title: 'Edge trim with hems', own: { form: 'custom', legs: [40, 60], turns: [100], hem1: 12, hem2: 12, length: 2000 }, thickness: 0.8 },
  ],
  tabs: [['size', 'Sizes'], ['hem', 'Hems'], ['metal', 'Metal']],
  camera: { az: -35, el: 28 },
  name: ({ profile: p }) => NAMES[p.form] || NAMES.custom,

  fields(p, tab) {
    const q = p.profile;
    if (tab === 'size') {
      return [
        heading('Section'),
        choice('profile.form', Object.entries(NAMES).map(([id, n]) => [id, n.replace(' section', '')]), {
          columns: 3, apply: (x, v) => { if (v === 'custom') custom(x); else Object.assign(x.profile, form(v)); },
        }),
        ...q.legs.flatMap((_, i) => [
          size(`profile.legs.${i}`, `Side ${i + 1}`),
          ...(i < q.turns.length ? [angle(`profile.turns.${i}`, `Bend ${i + 1}, up or − down`, { min: -165, max: 165 })] : []),
        ]),
        actions([
          ...(q.legs.length < MAX_LEGS ? [['Add a side', (x) => { x.profile.legs.push(50); x.profile.turns.push(90); custom(x); }]] : []),
          ...(q.legs.length > 2 ? [['Remove the last side', (x) => { x.profile.legs.pop(); x.profile.turns.pop(); custom(x); }]] : []),
        ]),
        heading('Sides are measured'), choice('profile.sizeRef', SIZE_REF),
        size('profile.length', 'Length'),
      ];
    }
    if (tab === 'hem') {
      return [
        heading('Hems, measured over the fold. 0 for none'),
        size('profile.hem1', 'On side 1', { min: 0 }), size('profile.hem2', `On side ${q.legs.length}`, { min: 0 }),
        size('profile.hemGap', 'Gap inside the hem, 0 if closed', { min: 0, max: 1000 }),
        heading('Hems fold'), choice('profile.hemSide', [['up', 'Up'], ['down', 'Down']]),
      ];
    }
    return metalTab(p, [1, 1.5, 2, 3, 5], true);
  },

  dims({ params: { profile: p }, data }) {
    if (!data.section) return [];
    const out = [];
    const hem = p.hem1 > 0 ? 1 : 0;
    // The two ends of each straight, from the section trace: straights are the long steps between bends.
    let at = 0;
    data.chain.straights.forEach((s, i) => {
      const a = data.section[at], b = data.section[at + 1];
      const next = data.chain.bends[i];
      if (i >= hem && i - hem < p.legs.length) out.push({ key: `profile.legs.${i - hem}`, a: [a[0], 0, a[1]], b: [b[0], 0, b[1]] });
      at += next ? 1 + Math.max(4, Math.ceil(next.angle / 0.2)) : 0;
    });
    const [x, z] = data.section[0];
    out.push({ key: 'profile.length', a: [x, 0, z], b: [x, p.length, z], sign: 'L ' });
    return out;
  },
  build: buildProfile,
  edges: () => [],
  facts: (m) => (m.data.width ? [['Bends', String(m.data.bends.length)]] : []),

  reportData({ data: d }) {
    return {
      cards: [
        card('Flat width', d.width, 'length', { dp: 2, accent: true }), card('Length', d.length),
        card('Overall across', d.across, 'length', { hint: 'Folded, with side 1 lying level' }), card('Overall high', d.high),
      ],
      sections: [
        table('Bends', [['Bend', 'count'], ['Bend line from left edge', 'length', 2], ['Turn', 'angle', 1], ['Direction', 'text'], ['Inside radius', 'length', 2], ['Metal used', 'length', 2], ['Taken off outside sizes', 'length', 2]],
          d.bends.map((b, i) => [i + 1, b.at, deg(b.angle), b.up ? 'Up' : 'Down', b.r, b.allowance, b.deduction]),
          'The bend line is the middle of the bend. Up is toward you as the pattern is drawn.'),
      ],
    };
  },
};
