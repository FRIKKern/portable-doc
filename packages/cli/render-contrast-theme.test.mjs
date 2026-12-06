// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --theme contrast: black and white at 7:1 for readers with low vision, links
// underlined, callouts and code bordered not tinted; auto turns to it under prefers-contrast: more, and both let
// the system's colours through under forced-colors: active.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PALETTES, TEXT_PAIRS, THEMES, themeCss } from './page-theme.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const DOC = JSON.stringify({ title: 'Harbour notes', blocks: [{ type: 'paragraph', text: 'The tide turns at noon.' }] });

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
  assert.ok(start >= 0, `${query} block`);
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return css.slice(start, i + 1);
  }
  assert.fail(`${query} block is not closed`);
};

test('contrast is a theme, and every text and background pair in it meets 7:1', () => {
  assert.ok(THEMES.includes('contrast'));
  const palette = PALETTES.contrast;
  for (const [fg, bg] of TEXT_PAIRS) {
    assert.match(palette[fg], /^#[0-9a-f]{6}$/, fg);
    assert.match(palette[bg], /^#[0-9a-f]{6}$/, bg);
    const ratio = contrast(palette[fg], palette[bg]);
    assert.ok(ratio >= 7, `${fg} ${palette[fg]} on ${bg} ${palette[bg]} is ${ratio.toFixed(2)}:1`);
  }
  assert.ok(TEXT_PAIRS.length >= 15, 'the pairs are there to check');
});

test('callouts and code are not tinted: their backgrounds are the page\'s own', () => {
  const palette = PALETTES.contrast;
  for (const tone of ['info', 'success', 'warning', 'danger', 'neutral']) assert.equal(palette[`${tone}-bg`], palette.bg, tone);
  assert.equal(palette['code-bg'], palette.bg);
});

test('--theme contrast writes the contrast properties, underlined links, bordered callouts and code, thick focus', () => {
  const css = themeCss('contrast');
  for (const [name, value] of Object.entries(PALETTES.contrast)) assert.ok(css.includes(`--pd-${name}: ${value};`), name);
  assert.match(css, /color-scheme: light;/);
  assert.match(css, /\.bp-paper-surface a, nav a, \.pd-contents a \{ text-decoration: underline;/);
  assert.match(css, /\.bp-paper-surface \.bp-callout \{ background: var\(--pd-bg\); border: 2px solid currentColor; \}/);
  assert.match(css, /\.bp-paper-surface pre, \.bp-paper-surface \.bp-codeblock \{ border: 2px solid var\(--pd-rule\); \}/);
  assert.match(css, /:focus-visible \{ outline: 3px solid/);
  assert.doesNotMatch(css, /prefers-color-scheme/, 'contrast does not turn dark');
});

test('forced-colors lets the system colours through and drops background images, in contrast and auto', () => {
  for (const theme of ['contrast', 'auto']) {
    const forced = block(themeCss(theme), '(forced-colors: active)');
    for (const name of ['bg', 'ink', 'accent', 'code-bg', 'info-bg', 'info-fg']) assert.match(forced, new RegExp(`--pd-${name}: (Canvas|CanvasText|LinkText);`), `${theme}: ${name}`);
    assert.match(forced, /--pd-bg: Canvas;/);
    assert.match(forced, /--pd-ink: CanvasText;/);
    assert.match(forced, /--pd-accent: LinkText;/);
    assert.match(forced, /background-image: none !important;/);
    assert.match(forced, /text-decoration: underline;/);
    assert.doesNotMatch(forced, /#[0-9a-f]{3,8}\b/i, `${theme}: no colour of its own under forced colours`);
  }
});

test('auto turns to the contrast set and rules under prefers-contrast: more, after the dark set', () => {
  const css = themeCss('auto');
  const dark = css.indexOf('@media (prefers-color-scheme: dark)');
  const more = css.indexOf('@media (prefers-contrast: more)');
  assert.ok(dark > 0 && more > dark, 'the contrast set comes last, so it wins over dark');
  const props = block(css, '(prefers-contrast: more)');
  for (const [name, value] of Object.entries(PALETTES.contrast)) assert.ok(props.includes(`--pd-${name}: ${value};`), name);
  const rules = block(css.slice(more + 1), '(prefers-contrast: more)');
  assert.match(rules, /text-decoration: underline;/);
  assert.match(rules, /\.bp-callout \{ background: var\(--pd-bg\); border: 2px solid currentColor; \}/);
  for (const theme of ['light', 'dark', 'print']) assert.doesNotMatch(themeCss(theme), /prefers-contrast|forced-colors/, theme);
});

test('render --standalone --theme contrast puts the contrast sheet in the page', () => {
  const r = spawnSync(process.execPath, [bin, 'render', '--format', 'html', '--standalone', '--theme', 'contrast'], { input: DOC, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(`<style>\n${themeCss('contrast')}\n</style>`), 'the contrast sheet is on the page');
});
