import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGUAGES, preferred, setLanguage, t, missing } from '../src/i18n/index.js';
import { ORDER, TEXT } from '../src/i18n/text.js';

const gaps = (s) => [...new Set(s.match(/\{\w+\}/g) || [])].sort().join();

test('every line has every language, with the same gaps', () => {
  assert.deepEqual(ORDER, LANGUAGES.map((l) => l.id));
  const seen = new Set();
  for (const row of TEXT) {
    assert.equal(row.length, ORDER.length, row[0]);
    assert.ok(!seen.has(row[0]), `twice: ${row[0]}`);
    seen.add(row[0]);
    row.forEach((cell, i) => {
      assert.ok(cell.trim(), `${row[0]} is empty in ${ORDER[i]}`);
      assert.equal(gaps(cell), gaps(row[0]), `${row[0]} in ${ORDER[i]}`);
    });
  }
});

test('gaps carry numbers over and translate words', async () => {
  await setLanguage('es', { keep: false });
  assert.equal(t('Settings'), 'Ajustes');
  assert.equal(t('Bend 3'), 'Pliegue 3');
  assert.equal(t('  Settings '), '  Ajustes ');
  assert.equal(t('The offset is zero. Use three or more.'), 'El desvío es cero. Use tres o más.');
  await setLanguage('en', { keep: false });
  assert.equal(t('Settings'), 'Settings');
});

test('text without a line stays in English and is reported', async () => {
  await setLanguage('ja', { keep: false });
  assert.equal(t('Nobody wrote this one'), 'Nobody wrote this one');
  assert.deepEqual([...missing], ['Nobody wrote this one']);
  assert.equal(t('1200 mm'), '1200 mm');
  assert.equal(missing.size, 1);
  await setLanguage('en', { keep: false });
});

test("starts in the browser's language when there is one for it", () => {
  assert.equal(preferred(['de-DE', 'es-MX', 'en']), 'es');
  assert.equal(preferred(['zh-CN']), 'zh');
  assert.equal(preferred(['de']), 'en');
});

test('a gap stops at the end of its sentence, and leftover English in it is reported', async () => {
  const { leftover } = await import('../src/i18n/index.js');
  await setLanguage('es', { keep: false });
  assert.equal(t('The taper is 45°. Your limit is 30°.'), 'La conicidad es de 45°. Su límite es 30°.');
  assert.equal(leftover.size, 0);
  t('End piece, sideways');
  assert.deepEqual([...leftover], ['sideways']);
  await setLanguage('en', { keep: false });
});

test('warnings about allowances are translated in every language', async () => {
  const say = ['Strips for laps, locks and flanges are added at the width you entered. Where one folds, allow for the metal its bend uses.',
    'Held to the inside size, a weld gap of 3 mm at a square corner opens to about 2.1 mm.',
    'Bevel the edges where the pieces meet. Cut square, the plates overlap by up to 3.2 mm on one face there.',
    'This surface cannot be flattened exactly. Make one as a trial before you cut the rest.'];
  for (const { id } of LANGUAGES.filter((l) => l.id !== 'en')) {
    await setLanguage(id, { keep: false });
    for (const s of say) {
      assert.ok(!/[A-Za-z]{4}/.test(id === 'es' ? '' : t(s)) && t(s) !== s, `${id}: ${t(s)}`);
      for (const n of s.match(/\d+(\.\d+)? mm/g) || []) assert.ok(t(s).includes(n), `${id}: ${n}`);
    }
  }
  await setLanguage('en', { keep: false });
});
