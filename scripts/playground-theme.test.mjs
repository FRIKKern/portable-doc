// The playground's light and dark themes (scripts/playground/theme.js): both sets define the same
// properties, each text and background pair reads at 4.5:1 or better in both, the page CSS writes no
// colour of its own, and the toolbar's pick is kept, read back, and falls back to System when the store throws.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { PRINT_CSS } from './playground/print.mjs';
import { applyTheme, PAIRS, storedTheme, storeTheme, THEME_CSS, THEME_KEY, THEMES, themeOf } from './playground/theme.js';

const channel = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((at) => channel(parseInt(hex.slice(at, at + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;

test('both themes define every property, each as a hex colour', () => {
  assert.deepEqual(Object.keys(THEMES.dark).sort(), Object.keys(THEMES.light).sort());
  for (const [name, set] of Object.entries(THEMES)) for (const [key, value] of Object.entries(set)) assert.match(value, /^#[0-9a-f]{6}([0-9a-f]{2})?$/, `${name} --pg-${key}`);
});

test('each text and background pair reads at 4.5:1 or better in both themes', () => {
  for (const [name, set] of Object.entries(THEMES)) {
    for (const [text, ground] of PAIRS) {
      assert.ok(set[text] && set[ground], `${name}: --pg-${text} and --pg-${ground} are defined`);
      const ratio = contrast(set[text], set[ground]);
      assert.ok(ratio >= 4.5, `${name}: --pg-${text} on --pg-${ground} is ${ratio.toFixed(2)}:1`);
    }
  }
});

test('the playground CSS writes no colour outside the properties, and every --pg-* it reads is defined', () => {
  const page = fs.readFileSync(new URL('./playground/page.mjs', import.meta.url), 'utf8');
  const css = page.slice(page.indexOf('export const style = `'), page.indexOf('</style>`;'));
  assert.match(css, /\$\{THEME_CSS\}/, 'the page style carries the theme');
  for (const [where, text] of [['page.mjs style', css], ['print.mjs', PRINT_CSS], ['theme.js rules', THEME_CSS.replace(/--pg-[\w-]+: #[0-9a-f]+;/g, '')]]) {
    assert.doesNotMatch(text, COLOUR, `${where} writes a colour of its own`);
  }
  for (const [, name] of `${css}${THEME_CSS}`.matchAll(/var\(--pg-([\w-]+)\)/g)) assert.ok(name in THEMES.light, `--pg-${name} is defined`);
  for (const jsx of fs.readdirSync(new URL('./playground/', import.meta.url)).filter((f) => f.endsWith('.jsx'))) {
    const source = fs.readFileSync(new URL(`./playground/${jsx}`, import.meta.url), 'utf8');
    for (const [style] of source.matchAll(/style=\{\{[^}]*\}\}/g)) assert.doesNotMatch(style, COLOUR, `${jsx}: ${style}`);
  }
});

test('the dark set applies by the system setting unless Light is picked, and by a Dark pick always', () => {
  assert.match(THEME_CSS, /@media \(prefers-color-scheme: dark\) \{ :root:not\(\[data-pg-theme="light"\]\) \{[^}]*--pg-page: #101715;/);
  assert.match(THEME_CSS, /:root\[data-pg-theme="dark"\] \{[^}]*--pg-page: #101715;/);
  assert.equal(themeOf('system', true), 'dark');
  assert.equal(themeOf('system', false), 'light');
  assert.equal(themeOf('light', true), 'light');
  assert.equal(themeOf('dark', false), 'dark');
});

const memory = () => {
  const kept = new Map();
  return { kept, getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
};

test('the toolbar pick is kept and read back; System forgets it; an unknown value reads as System', () => {
  const storage = memory();
  assert.equal(storedTheme(storage), 'system');
  storeTheme(storage, 'dark');
  assert.equal(storage.kept.get(THEME_KEY), 'dark');
  assert.equal(storedTheme(storage), 'dark');
  storeTheme(storage, 'light');
  assert.equal(storedTheme(storage), 'light');
  storeTheme(storage, 'system');
  assert.equal(storage.kept.has(THEME_KEY), false);
  storage.setItem(THEME_KEY, 'sepia');
  assert.equal(storedTheme(storage), 'system');
  assert.equal(storedTheme(null), 'system');
});

test('a store that throws falls back to System and keeps nothing', () => {
  const boom = () => {
    throw new Error('blocked');
  };
  const blocked = { getItem: boom, setItem: boom, removeItem: boom };
  assert.equal(storedTheme(blocked), 'system');
  assert.doesNotThrow(() => storeTheme(blocked, 'dark'));
  assert.doesNotThrow(() => storeTheme(blocked, 'system'));
});

test('applying a theme marks the root for the playground and the preview', () => {
  const root = { dataset: {} };
  applyTheme(root, 'dark', false);
  assert.deepEqual(root.dataset, { pgTheme: 'dark', theme: 'dark' });
  applyTheme(root, 'system', false);
  assert.deepEqual(root.dataset, { theme: 'light' });
  applyTheme(root, 'system', true);
  assert.deepEqual(root.dataset, { theme: 'dark' });
  applyTheme(root, 'light', true);
  assert.deepEqual(root.dataset, { pgTheme: 'light', theme: 'light' });
});
