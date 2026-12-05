// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --theme contrast: black on white at 7:1 or more for readers with low vision,
// links underlined, code and callouts bordered rather than tinted, thick focus outlines; auto turns to it under
// prefers-contrast: more, and forced-colors: active lets the system's colours through.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PALETTES, TEXT_PAIRS, themeCss } from './page-theme.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const DOC = JSON.stringify({ title: 'Harbour notes', blocks: [{ type: 'paragraph', text: 'The tide turns at noon.' }, { type: 'callout', tone: 'warning', title: 'Rocks', content: [{ type: 'text', value: 'Mind the rocks.' }] }] });

// WCAG 2 relative luminance and contrast ratio of two #rrggbb colours.
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
// The body of the first `@media <query> {` block in css, by brace counting.
const mediaBlock = (css, query) => {
  const start = css.indexOf(`@media ${query} {`);
  if (start < 0) return null;
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return css.slice(start, i + 1);
  }
  return null;
};

test('every text and background pair in the contrast set meets 7:1', () => {
  assert.ok(TEXT_PAIRS.length > 10);
  for (const [fg, bg] of TEXT_PAIRS) {
    const [a, b] = [PALETTES.contrast[fg], PALETTES.contrast[bg]];
    assert.match(a, /^#[0-9a-f]{6}$/, fg);
    assert.match(b, /^#[0-9a-f]{6}$/, bg);
    const ratio = contrast(a, b);
    assert.ok(ratio >= 7, `${fg} ${a} on ${bg} ${b} is ${ratio.toFixed(2)}:1`);
  }
});

test('--theme contrast writes the contrast properties, underlined links, bordered code and callouts, thick focus', () => {
  const css = themeCss('contrast');
  for (const [name, value] of Object.entries(PALETTES.contrast)) assert.ok(css.includes(`--pd-${name}: ${value};`), name);
  assert.doesNotMatch(css, /prefers-color-scheme/);
  assert.match(css, /\.bp-paper-surface a, nav a, \.pd-contents a \{ text-decoration: underline;/);
  assert.match(css, /\.bp-paper-surface pre, \.bp-paper-surface \.bp-codeblock, \.bp-paper-surface \.bp-callout \{ border: 2px solid var\(--pd-rule\); background: var\(--pd-bg\);/);
  assert.match(css, /:focus-visible[^{]*\{ outline: 3px solid var\(--pd-ink\);/);
  // Callouts are bordered, not tinted: every tone's background is the page's.
  for (const tone of ['info', 'success', 'warning', 'danger', 'neutral']) assert.equal(PALETTES.contrast[`${tone}-bg`], PALETTES.contrast.bg, tone);
});

test('auto turns to the contrast set under prefers-contrast: more, after the dark set', () => {
  const css = themeCss('auto');
  const block = mediaBlock(css, '(prefers-contrast: more)');
  assert.ok(block, 'a prefers-contrast block');
  assert.ok(css.indexOf('@media (prefers-contrast: more)') > css.indexOf('@media (prefers-color-scheme: dark)'), 'it wins over dark');
  assert.ok(block.includes(`--pd-ink: ${PALETTES.contrast.ink};`) && block.includes(`--pd-accent: ${PALETTES.contrast.accent};`));
  assert.match(css, /@media \(prefers-contrast: more\) \{\n {2}\.bp-paper-surface a, nav a, \.pd-contents a \{ text-decoration: underline;/);
  for (const theme of ['light', 'dark', 'print']) assert.doesNotMatch(themeCss(theme), /prefers-contrast|forced-colors/, theme);
});

test('forced-colors: active uses system colour keywords and drops background images, in auto and contrast', () => {
  for (const theme of ['auto', 'contrast']) {
    const block = mediaBlock(themeCss(theme), '(forced-colors: active)');
    assert.ok(block, `${theme}: a forced-colors block`);
    for (const [name, keyword] of [['bg', 'Canvas'], ['ink', 'CanvasText'], ['accent', 'LinkText'], ['code-bg', 'Canvas'], ['warning-bg', 'Canvas'], ['warning-fg', 'CanvasText']]) {
      assert.ok(block.includes(`--pd-${name}: ${keyword};`), `${theme}: ${name}`);
    }
    assert.doesNotMatch(block, /#[0-9a-f]{3,8}\b/i, `${theme}: no fixed colour under forced colours`);
    assert.match(block, /\* \{ background-image: none !important; \}/);
    assert.match(block, /text-decoration: underline;/);
  }
});

test('render --standalone --theme contrast puts the contrast sheet in the page', () => {
  const r = spawnSync(process.execPath, [bin, 'render', '--format', 'html', '--standalone', '--theme', 'contrast'], { input: DOC, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(themeCss('contrast')));
  assert.match(r.stdout, /class="bp-callout bp-callout--/);
});
