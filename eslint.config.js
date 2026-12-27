import js from '@eslint/js';
import globals from 'globals';

// Rules that catch mistakes only. Layout and style are left alone.
export default [
  { ignores: ['dist/', 'legacy/', 'help/search.js', 'tests/e2e/out/'] },
  js.configs.recommended,
  {
    rules: {
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-var': 'error',
      'prefer-const': 'error',
    },
  },
  { files: ['src/**/*.js', 'help/help.js'], languageOptions: { globals: globals.browser } },
  // The calculation code has to run anywhere, so it may not reach for the page.
  {
    files: ['src/core/**/*.js'],
    languageOptions: { globals: Object.fromEntries(Object.keys(globals.browser).map((k) => [k, 'off'])) },
  },
  { files: ['sw.js'], languageOptions: { globals: globals.serviceworker } },
  { files: ['tests/**/*.{js,mjs}', 'tools/**/*.mjs', 'eslint.config.js'], languageOptions: { globals: globals.node } },
  // Callbacks passed to page.evaluate() run in the browser.
  { files: ['tests/e2e/**/*.mjs', 'tools/make-*.mjs', 'tools/help/shots.mjs'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
];
