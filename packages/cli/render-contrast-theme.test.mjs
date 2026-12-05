// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --theme contrast: black on white at 7:1 for readers with low vision, links
// underlined, callouts and code bordered rather than tinted; auto turns to it under prefers-contrast: more, and
// both let the system colours through under forced-colors: active.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CONTRAST_MIN, PALETTES, TEXT_PAIRS, THEMES, themeCss } from './page-theme.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, 'render', ...args], { cwd: root, input, encoding: 'utf8' });

const DOC = JSON.stringify({ title: 'Harbour notes', blocks: [{ type: 'paragraph', text: 'The tide turns at noon.' }] });
const styles = (page) => [...page.matchAll(/<style>\n([\s\S]*?)\n<\/style>/g)].map((m) => m[1]);

// WCAG 2 relative luminance and contrast ratio of two #rrggbb colours.
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// The block a media query opens, up to its matching brace.
const block = (css, query) => {
  const start = css.indexOf(`@media ${query} {`);
  assert.ok(start >= 0, `no @media ${query}`);
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    if (css[i] === '}' && (depth -= 1) === 0) return css.slice(start, i + 1);
  }
  throw new Error(`@media ${query} is not closed`);
};

test('every text and background pair in both contrast sets meets 7:1', () => {
  assert.equal(CONTRAST_MIN, 7);
  for (const name of ['contrast', 'contrast-dark']) {
    const palette = PALETTES[name];
    assert.deepEqual(Object.keys(palette).sort(), Object.keys(PALETTES.light).sort(), `${name} sets every property`);
    for (const [fg, bg] of TEXT_PAIRS) {
      assert.match(palette[fg], /^#[0-9a-f]{6}$/, `${name} ${fg}`);
      assert.match(palette[bg], /^#[0-9a-f]{6}$/, `${name} ${bg}`);
      const ratio = contrast(palette[fg], palette[bg]);
      assert.ok(ratio >= CONTRAST_MIN, `${name}: ${fg} ${palette[fg]} on ${bg} ${palette[bg]} is ${ratio.toFixed(2)}:1`);
    }
  }
});

test('--theme contrast writes the contrast properties, links underlined, callouts and code bordered not tinted', () => {
  assert.ok(THEMES.includes('contrast'));
  const css = themeCss('contrast');
  for (const [key, value] of Object.entries(PALETTES.contrast)) assert.ok(css.includes(`--pd-${key}: ${value};`), `--pd-${key}`);
  for (const tone of ['info', 'success', 'warning', 'danger', 'neutral']) assert.equal(PALETTES.contrast[`${tone}-bg`], PALETTES.contrast.bg, `${tone} callouts are not tinted`);
  const rules = css.slice(css.indexOf('body {'));
  assert.doesNotMatch(rules, /#[0-9a-f]{3,8}\b/i, 'the rules read only the properties');
  assert.match(rules, /\.bp-paper-surface a, nav a, \.pd-contents a \{ text-decoration: underline;/);
  assert.match(rules, /\.bp-paper-surface \.bp-callout, \.bp-paper-surface pre, [^{]*\{ background: var\(--pd-bg\); border: 2px solid var\(--pd-ink\); \}/);
  assert.match(rules, /:focus-visible \{ outline: 3px solid var\(--pd-ink\);/);
  assert.doesNotMatch(css, /prefers-color-scheme/, 'contrast is forced, not switched by the light or dark setting');
});

test('auto turns to the contrast sets under prefers-contrast: more, after the dark set', () => {
  const css = themeCss('auto');
  const dark = css.indexOf('@media (prefers-color-scheme: dark)');
  const more = block(css, '(prefers-contrast: more)');
  assert.ok(css.indexOf(more) > dark, 'the contrast set wins over the dark one');
  for (const [key, value] of Object.entries(PALETTES.contrast)) assert.ok(more.includes(`--pd-${key}: ${value};`), `--pd-${key}`);
  const moreDark = block(css, '(prefers-contrast: more) and (prefers-color-scheme: dark)');
  for (const [key, value] of Object.entries(PALETTES['contrast-dark'])) assert.ok(moreDark.includes(`--pd-${key}: ${value};`), `dark --pd-${key}`);
  const rules = block(css.slice(css.indexOf('body {')), '(prefers-contrast: more)');
  assert.match(rules, /text-decoration: underline;/);
  assert.match(rules, /border: 2px solid var\(--pd-ink\);/);
  for (const theme of ['light', 'dark', 'print']) assert.doesNotMatch(themeCss(theme), /prefers-contrast|forced-colors/, `${theme} is unchanged`);
});

test('under forced-colors: active, auto and contrast use the system colours and drop background images', () => {
  for (const theme of ['auto', 'contrast']) {
    const forced = block(themeCss(theme), '(forced-colors: active)');
    assert.doesNotMatch(forced, /#[0-9a-f]{3,8}\b/i, `${theme}: no colour of its own`);
    for (const [key, keyword] of [['bg', 'Canvas'], ['ink', 'CanvasText'], ['accent', 'LinkText'], ['code-bg', 'Canvas'], ['info-bg', 'Canvas'], ['info-fg', 'CanvasText']]) {
      assert.ok(forced.includes(`--pd-${key}: ${keyword};`), `${theme}: --pd-${key}: ${keyword}`);
    }
    assert.match(forced, /\*, \*::before, \*::after \{ background-image: none !important; \}/);
    assert.match(forced, /text-decoration: underline;/);
  }
});

test('render --standalone --theme contrast puts the contrast sheet last in the page; a wrong name lists contrast', () => {
  const r = run(['--format', 'html', '--standalone', '--theme', 'contrast'], DOC);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(styles(r.stdout).at(-1), themeCss('contrast'));
  const bad = run(['--format', 'html', '--standalone', '--theme', 'loud'], DOC);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--theme must be contrast, light, dark, auto or print, not "loud"/);
  assert.equal(bad.stdout, '');
});
