// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --theme contrast: black on white at 7:1 for readers with low vision, links
// underlined, callouts and code bordered, thick focus; auto takes it under prefers-contrast: more, and auto and
// contrast hand the colours to the system's under forced-colors: active.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PALETTES, SYSTEM_COLOURS, TEXT_PAIRS, themeCss } from './page-theme.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const DOC = JSON.stringify({ title: 'Harbour notes', blocks: [{ type: 'paragraph', text: 'The tide turns at noon.' }] });
const render = (args) => spawnSync(process.execPath, [bin, 'render', '-', ...args], { cwd: here, input: DOC, encoding: 'utf8' });

// WCAG 2 relative luminance and contrast ratio of two #rrggbb colours.
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// The block of an @media query: from its opening line to the closing brace at the start of a line.
const block = (css, query) => {
  const at = css.indexOf(`@media (${query}) {`);
  assert.ok(at >= 0, `no @media (${query})`);
  return css.slice(at, css.indexOf('\n}\n', at) + 2);
};

test('every text and background pair in the contrast set meets 7:1', () => {
  const palette = PALETTES.contrast;
  assert.deepEqual(Object.keys(palette), Object.keys(PALETTES.light), 'the same properties as the other sets');
  for (const [fg, bg] of TEXT_PAIRS) {
    assert.match(palette[fg], /^#[0-9a-f]{6}$/, fg);
    assert.match(palette[bg], /^#[0-9a-f]{6}$/, bg);
    const ratio = contrast(palette[fg], palette[bg]);
    assert.ok(ratio >= 7, `${fg} ${palette[fg]} on ${bg} ${palette[bg]} is ${ratio.toFixed(2)}:1`);
  }
});

test('render --standalone --theme contrast writes the contrast properties, underlined links, bordered callouts and code, thick focus', () => {
  const r = render(['--format', 'html', '--standalone', '--theme', 'contrast']);
  assert.equal(r.status, 0, r.stderr);
  const css = themeCss('contrast');
  assert.ok(r.stdout.includes(`<style>\n${css}\n</style>`), 'the contrast sheet is in the page');
  const root = css.slice(0, css.indexOf('}'));
  for (const [k, v] of Object.entries(PALETTES.contrast)) assert.ok(root.includes(`--pd-${k}: ${v};`), `--pd-${k}`);
  assert.doesNotMatch(css, /prefers-color-scheme/, 'contrast does not follow the light or dark setting');
  const rules = css.slice(css.indexOf('body {'));
  assert.match(rules, /\.bp-paper-surface a, nav a, \.pd-contents a \{ text-decoration: underline;/);
  assert.match(rules, /\.bp-paper-surface \.bp-callout, \.bp-paper-surface pre, \.bp-paper-surface \.bp-codeblock \{ border: 2px solid var\(--pd-ink\); \}/);
  assert.match(rules, /:focus-visible \{ outline: 3px solid var\(--pd-ink\);/);
  for (const tone of ['info', 'success', 'warning', 'danger', 'neutral']) assert.equal(PALETTES.contrast[`${tone}-bg`], PALETTES.contrast.bg, `${tone} callouts are not tinted`);
});

test('auto takes the contrast set and rules under prefers-contrast: more, after the dark set', () => {
  const css = themeCss('auto');
  const more = block(css, 'prefers-contrast: more');
  assert.ok(css.indexOf('@media (prefers-color-scheme: dark)') < css.indexOf(more), 'contrast wins over dark');
  assert.ok(css.indexOf(more) < css.indexOf('body {'), 'before the rules, so it sets only properties and its own rules');
  for (const [k, v] of Object.entries(PALETTES.contrast)) assert.ok(more.includes(`--pd-${k}: ${v};`), `--pd-${k}`);
  assert.match(more, /text-decoration: underline;/);
  assert.match(more, /border: 2px solid var\(--pd-ink\);/);
  for (const theme of ['light', 'dark', 'print', 'contrast']) assert.doesNotMatch(themeCss(theme), /prefers-contrast/, theme);
});

test('auto and contrast use system colours under forced-colors: active and drop background images', () => {
  for (const theme of ['auto', 'contrast']) {
    const forced = block(themeCss(theme), 'forced-colors: active');
    assert.doesNotMatch(forced, /#[0-9a-f]{3,8}\b/i, `${theme}: no colour of its own`);
    for (const [k, v] of Object.entries(SYSTEM_COLOURS)) assert.ok(forced.includes(`--pd-${k}: ${v};`), `${theme}: --pd-${k}`);
    for (const word of ['Canvas;', 'CanvasText;', 'LinkText;']) assert.ok(forced.includes(word), `${theme}: ${word}`);
    assert.equal(SYSTEM_COLOURS.accent, 'LinkText');
    assert.match(forced, /background-image: none !important;/);
    assert.match(forced, /text-decoration: underline;/);
  }
  assert.ok(themeCss('auto').indexOf('@media (forced-colors: active)') > themeCss('auto').indexOf('@media (prefers-contrast: more)'), 'forced colours win over the contrast set');
});

test('--theme names contrast among its values', () => {
  const r = render(['--format', 'html', '--standalone', '--theme', 'loud']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--theme must be light, dark, auto, print or contrast, not "loud"/);
});
