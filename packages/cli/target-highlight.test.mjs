// SPDX-License-Identifier: Apache-2.0
// Standalone pages mark the section a link pointed to: the :target heading or block, and the block after it, get a
// background that fades over about 2 s and a left rule; reduced motion drops the fade; headings keep clear of a
// sticky header; screen only; CSS only, no script; colours from contrast-checked theme properties.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PALETTES, TEXT_PAIRS, THEMES, themeCss } from './page-theme.js';
import { standalonePage, standalonePolicy } from './shared.js';
import { TARGET_STYLE } from './target-highlight.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');

// The body of the CSS block that follows `head` (one level of nested braces), or ''.
const blockAfter = (css, head) => {
  const at = css.indexOf(head);
  if (at < 0) return '';
  let depth = 0;
  for (let i = css.indexOf('{', at); i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}' && --depth === 0) return css.slice(css.indexOf('{', at) + 1, i);
  }
  return '';
};

test('the page CSS marks :target headings and blocks, and the block after, with a 2 s fade and a left rule', () => {
  const rule = TARGET_STYLE.match(/main :target, main :target \+ p \{([^}]*)\}/)?.[1] ?? '';
  assert.match(rule, /border-left: 3px solid var\(--pd-accent, CanvasText\);/, 'a left rule in the theme accent');
  assert.match(rule, /animation: pd-target-fade 2s /, 'a fade of about 2 s');
  const frames = blockAfter(TARGET_STYLE, '@keyframes pd-target-fade');
  assert.match(frames, /from \{ background-color: var\(--pd-target-bg, [^;]+\); \}/, 'the fade starts on the theme property');
  assert.match(frames, /to \{ background-color: transparent; \}/, 'and ends with no background, the rule staying');
});

test('prefers-reduced-motion removes the animation and keeps the rule', () => {
  const reduced = blockAfter(TARGET_STYLE, '(prefers-reduced-motion: reduce)');
  assert.match(reduced, /main :target, main :target \+ p \{ animation: none; \}/);
  assert.doesNotMatch(reduced, /border-left/, 'the rule is not taken away');
});

test('headings and targets have scroll-margin-top so a sticky header does not hide them', () => {
  assert.match(TARGET_STYLE, /main :is\(h1, h2, h3, h4, h5, h6\), main :target \{ scroll-margin-top: 4rem; \}/);
});

test('screen only: print shows nothing extra', () => {
  assert.doesNotMatch(TARGET_STYLE, /@media print/);
  for (const media of TARGET_STYLE.matchAll(/@media ([^{]+)\{/g)) assert.match(media[1], /^screen\b/, `${media[1]} is screen only`);
  assert.ok(TARGET_STYLE.startsWith('@media screen {'), 'every rule sits in a screen block');
});

test('the colours come from theme properties whose text pairs pass 4.5:1 in every theme', () => {
  const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  assert.doesNotMatch(TARGET_STYLE, /#[0-9a-f]{3,8}\b/i, 'no colour of its own');
  const pairs = TEXT_PAIRS.filter(([, bg]) => bg === 'target-bg').map(([fg]) => fg);
  assert.deepEqual(pairs.sort(), ['accent', 'ink', 'ink-soft'], 'text and links on the fade are checked pairs');
  for (const [name, palette] of Object.entries(PALETTES)) {
    for (const fg of pairs) {
      const ratio = contrast(palette[fg], palette['target-bg']);
      assert.ok(ratio >= 4.5, `${name}: ${fg} on target-bg is ${ratio.toFixed(2)}:1`);
    }
  }
  for (const theme of THEMES) assert.match(themeCss(theme), /--pd-target-bg: #[0-9a-f]{6};/, `${theme} sets --pd-target-bg`);
});

test('every standalone page carries the style once and no script is added', () => {
  const page = standalonePage({ title: 'Setup { } < >', css: '', body: '<p>x</p>' });
  assert.equal(page.split(TARGET_STYLE).length, 2, 'the style is on the page once');
  assert.ok(page.includes(`<meta http-equiv="Content-Security-Policy" content="${standalonePolicy}">`), 'the policy is unchanged');
  assert.equal(page.match(/<script\b/g).length, 1, 'only the theme script');
  assert.doesNotMatch(TARGET_STYLE, /<script|javascript:/i);
  assert.match(page, /<title>Setup \{ \} (?:&lt;|&#60;) (?:&gt;|&#62;)<\/title>/, '{ } < > in the title stay text');
});

test('render --standalone: { } < > in a heading stay text, and the page has the target style', () => {
  const doc = { title: 'Harbour', blocks: [{ type: 'heading', level: 2, text: 'Setup { } <b>x</b>' }, { type: 'paragraph', text: 'Moor at { } <i>noon</i>.' }] };
  const r = spawnSync(process.execPath, [bin, 'render', '-', '--format', 'html', '--standalone', '--heading-ids'], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(TARGET_STYLE), 'the page holds the target style');
  const main = r.stdout.slice(r.stdout.indexOf('<main>'));
  assert.match(main, /<h2[^>]*\bid="[^"]+"[^>]*>[\s\S]*?Setup \{ \} (?:&lt;|&#60;)b(?:&gt;|&#62;)x(?:&lt;|&#60;)\/b(?:&gt;|&#62;)[\s\S]*?<\/h2>/, 'the heading is linkable and its text escaped');
  assert.match(main, /Moor at \{ \} (?:&lt;|&#60;)i(?:&gt;|&#62;)noon(?:&lt;|&#60;)\/i(?:&gt;|&#62;)\./);
  assert.doesNotMatch(main, /<b>x<\/b>|<i>noon<\/i>/);
});
