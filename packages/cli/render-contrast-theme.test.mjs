// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --theme contrast: black and white at 7:1 or more, links underlined,
// callouts and code bordered not tinted; auto and contrast take it under prefers-contrast: more and the
// system colours under forced-colors: active.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CONTRAST_MIN, PALETTES, TEXT_PAIRS, themeCss } from './page-theme.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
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
// The body of the first `@media <when> {` block, by brace counting.
const media = (css, when) => {
  const start = css.indexOf(`@media ${when} {`);
  if (start < 0) return null;
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return css.slice(css.indexOf('{', start) + 1, i);
  }
  return null;
};

test('every text and background pair in the contrast sets meets 7:1', () => {
  assert.equal(CONTRAST_MIN, 7);
  for (const name of ['contrast', 'contrast-dark']) {
    const palette = PALETTES[name];
    assert.deepEqual(Object.keys(palette).sort(), Object.keys(PALETTES.light).sort(), `${name} sets every property`);
    for (const [fg, bg] of TEXT_PAIRS) {
      const ratio = contrast(palette[fg], palette[bg]);
      assert.ok(ratio >= 7, `${name}: ${fg} ${palette[fg]} on ${bg} ${palette[bg]} is ${ratio.toFixed(2)}:1`);
    }
    for (const tone of ['info', 'success', 'warning', 'danger', 'neutral']) assert.equal(palette[`${tone}-bg`], palette.bg, `${name}: ${tone} callouts are not tinted`);
  }
});

test('--theme contrast writes the contrast properties, underlines links, borders callouts and code, and thickens focus outlines', () => {
  const css = themeCss('contrast');
  for (const [k, v] of Object.entries(PALETTES.contrast)) assert.ok(css.includes(`  --pd-${k}: ${v};`), k);
  assert.ok(media(css, '(prefers-color-scheme: dark)').includes(`--pd-bg: ${PALETTES['contrast-dark'].bg};`), 'white on black under a dark setting');
  assert.ok(!css.includes(`--pd-ink-soft: ${PALETTES.light['ink-soft']};`), 'no soft grey');
  assert.match(css, /\.bp-paper-surface a, nav a, \.pd-contents a \{ text-decoration: underline;/);
  assert.match(css, /\.bp-paper-surface \.bp-callout, \.bp-paper-surface pre, \.bp-paper-surface \.bp-codeblock \{ background: var\(--pd-bg\); border: 2px solid var\(--pd-ink\); \}/);
  assert.match(css, /:focus-visible \{ outline: 3px solid/);
});

test('auto and contrast take the contrast set under prefers-contrast: more and system colours under forced-colors: active', () => {
  const auto = themeCss('auto');
  const more = media(auto, '(prefers-contrast: more)');
  assert.ok(more.includes(`--pd-ink: ${PALETTES.contrast.ink};`) && more.includes(`--pd-accent: ${PALETTES.contrast.accent};`));
  assert.ok(media(auto, '(prefers-contrast: more) and (prefers-color-scheme: dark)').includes(`--pd-bg: ${PALETTES['contrast-dark'].bg};`));
  assert.match(auto, /@media \(prefers-contrast: more\) \{\n {2}\.bp-paper-surface a, nav a, \.pd-contents a \{ text-decoration: underline;/, 'links underlined when the reader asks');
  for (const theme of ['auto', 'contrast']) {
    const forced = media(themeCss(theme), '(forced-colors: active)');
    assert.ok(forced, `${theme}: a forced-colors block`);
    for (const decl of ['--pd-bg: Canvas;', '--pd-ink: CanvasText;', '--pd-accent: LinkText;', '--pd-code-bg: Canvas;', '--pd-info-bg: Canvas;', 'background-image: none']) assert.ok(forced.includes(decl), `${theme}: ${decl}`);
    assert.doesNotMatch(forced, /#[0-9a-f]{3,8}\b/i, `${theme}: no colour of its own under forced colours`);
  }
  for (const theme of ['light', 'dark']) assert.doesNotMatch(themeCss(theme), /prefers-contrast|forced-colors/, `${theme} forces its own set`);
});

test('render --standalone --theme contrast puts the contrast sheet in the page; --theme sepia names contrast', () => {
  const r = spawnSync(process.execPath, [bin, 'render', '--format', 'html', '--standalone', '--theme', 'contrast'], { cwd: root, input: DOC, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const sheets = [...r.stdout.matchAll(/<style>\n([\s\S]*?)\n<\/style>/g)].map((m) => m[1]);
  assert.equal(sheets.at(-1), themeCss('contrast'));
  const bad = spawnSync(process.execPath, [bin, 'render', '--format', 'html', '--standalone', '--theme', 'sepia'], { cwd: root, input: DOC, encoding: 'utf8' });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--theme must be light, dark, auto, print or contrast, not "sepia"/);
});
