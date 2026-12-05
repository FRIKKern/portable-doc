// SPDX-License-Identifier: Apache-2.0
// Standalone pages (render --standalone, the LSP preview, the MCP render tool, report pages) mark where a #link
// landed: the :target heading or block, and the block after a targeted heading, get a left border and a 2 s
// background fade from the theme's --pd-mark; reduced motion keeps the border only; headings stop below a sticky
// header. CSS only, screen only, and doc text stays text.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PALETTES, TEXT_PAIRS, themeCss } from '../cli/page-theme.js';
import { PAGE_PRINT_STYLE, TARGET_STYLE, standalonePage } from '../cli/shared.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, '..', 'cli', 'bin', 'portable-doc.mjs');
const render = (doc) => spawnSync(process.execPath, [bin, 'render', '--format', 'html', '--standalone'], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });

// The declarations of the rule whose selector list is `selector`, anywhere in `css`.
const ruleOf = (css, selector) => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `a rule for ${selector}`);
  return css.slice(at + selector.length + 2, css.indexOf('}', at));
};
const TARGETED = '.bp-paper-surface :target, .bp-paper-surface :is(h1, h2, h3, h4, h5, h6):target + *';

test('the page CSS gives :target headings and blocks, and the block after a targeted heading, the fade and a left border', () => {
  const rule = ruleOf(TARGET_STYLE, `  ${TARGETED}`);
  assert.match(rule, /border-inline-start: 3px solid var\(--pd-accent, currentColor\);/);
  assert.match(rule, /animation: pd-target-fade 2s ease-out;/);
  const frames = TARGET_STYLE.match(/@keyframes pd-target-fade \{ from \{ ([^}]*) \} to \{ ([^}]*) \} \}/);
  assert.ok(frames, 'the fade is a keyframes rule');
  assert.match(frames[1], /^background-color: var\(--pd-mark, color-mix\(in srgb, CanvasText 12%, Canvas\)\);$/, 'it starts on the theme property');
  assert.equal(frames[2], 'background-color: transparent;', 'and fades back to the page');
});

test('prefers-reduced-motion removes the animation and keeps the border', () => {
  const reduced = TARGET_STYLE.match(/@media \(prefers-reduced-motion: reduce\) \{ (.*) \}$/m)?.[1] ?? '';
  assert.equal(reduced, `${TARGETED} { animation: none; }`);
  assert.doesNotMatch(reduced, /border/, 'the border stays');
});

test('headings and targets get scroll-margin-top so a sticky header does not hide them', () => {
  assert.match(ruleOf(TARGET_STYLE, '  .bp-paper-surface :is(h1, h2, h3, h4, h5, h6), .bp-paper-surface :target'), /^ scroll-margin-top: 4rem; $/);
});

test('the highlight is screen only: print shows nothing extra', () => {
  const screen = TARGET_STYLE.replace(/@keyframes[^\n]*$/, '');
  assert.match(screen, /^@media screen \{\n[\s\S]*\n\}\n$/, 'every rule sits in @media screen');
  assert.doesNotMatch(TARGET_STYLE, /@media print/);
  assert.doesNotMatch(PAGE_PRINT_STYLE, /target/);
});

test('--pd-mark passes the contrast check with the ink and the accent in every theme, and each theme sheet sets it', () => {
  for (const pair of [['ink', 'mark'], ['accent', 'mark']]) assert.ok(TEXT_PAIRS.some(([fg, bg]) => fg === pair[0] && bg === pair[1]), `${pair} is a checked pair`);
  for (const [name, palette] of Object.entries(PALETTES)) {
    assert.match(palette.mark, /^#[0-9a-f]{6}$/, name);
    assert.ok(themeCss(name === 'print' ? 'print' : name).includes(`--pd-mark: ${palette.mark};`), `${name} sets --pd-mark`);
  }
  assert.ok(themeCss('auto').includes(`--pd-mark: ${PALETTES.dark.mark};`), 'auto has the dark mark for dark readers');
});

test('every standalone page carries the style once, before the theme sheet, and no script is added', () => {
  const page = standalonePage({ title: 'Harbour', css: '', body: '<p>x</p>', theme: themeCss('auto') });
  assert.equal(page.split(`<style>\n${TARGET_STYLE}\n</style>\n`).length, 2, 'the style is on the page once');
  assert.ok(page.indexOf(TARGET_STYLE) < page.indexOf(themeCss('auto')), 'the theme sheet and a team sheet still come last');
  assert.equal(page.match(/<script>/g)?.length, 1, 'only the theme script');
  assert.doesNotMatch(TARGET_STYLE, /<|script|url\(/i, 'nothing in the style loads or runs');
});

test('{ } < > in doc text stay text: the title is escaped and the style holds no doc text', () => {
  const evil = 'Setup {color:red} </style><script>alert(1)</script>';
  const page = standalonePage({ title: evil, css: '', body: '<p>x</p>' });
  assert.ok(page.includes('<title>Setup {color:red} &#60;/style&#62;&#60;script&#62;alert(1)&#60;/script&#62;</title>'));
  assert.equal(page.match(/<script>/g)?.length, 1);
});

test('render --standalone: a heading holding { } < > is text on the page, its anchor is a :target, and the page has the style', () => {
  const r = render({ title: 'Harbour', blocks: [{ type: 'heading', level: 2, text: 'Setup {a} <b>' }, { type: 'paragraph', text: 'Moor at the {inner} berth <now>.' }] });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(`<style>\n${TARGET_STYLE}\n</style>`), 'the page holds the target style');
  const main = r.stdout.slice(r.stdout.indexOf('<main>'));
  assert.match(main, /<h2 id="[^"]+">Setup \{a\} &lt;b&gt;<\/h2>/, 'the heading has an id and its text stays text');
  assert.ok(main.includes('Moor at the {inner} berth &lt;now&gt;.'));
  assert.doesNotMatch(main, /<b>|<now>/);
  assert.equal(r.stdout.match(/<script>/g)?.length, 1, 'no script beside the theme script');
});
