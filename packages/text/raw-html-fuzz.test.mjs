// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import MarkdownIt from 'markdown-it';
import { parseFragment } from 'parse5';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { seeded } from './import-work-cases.mjs';
import { fromMarkdown } from './index.js';

const browserMarkdown = new MarkdownIt({ html: true });
const rawTags = [
  { opens: ['<script>', '<script type=x>', '<script>/*'], closes: ['</script>', '</SCRIPT>', '</script >', '</script >'] },
  { opens: ['<style>', '<STYLE>', '<style>`'], closes: ['</style>', '</STYLE>', '</style >'] },
  { opens: ['<!--'], closes: ['-->'] },
];

// The #3098 baseline records missing markers by exact input. A recovered word
// changes this list, just as a newly lost word does.
const pinnedLosses = [
  // #3099: outer comment title and an image wrapping a raw-only label.
  ['[[<script>]</script>]("<!--)w3x-->', ['w3x']],
  ['![[<script>![<style>]</style>](x)]()w7x', ['w7x']],
  // #3100: label-internal close, closed-later forms, and nested raw-only labels.
  ['[[<STYLE>][</style>]()w4x](/<style>)<script></style>', ['w4x']],
  ['[![[<script>/*][</script>]()]()](<script>)w3x</script>', ['w3x']],
  ['[<script>*</SCRIPT>w3x[<style>]</style>](*)</script>', ['w3x']],
  ['[![[<script>][</script>]()]()](<script>)w7x', ['w7x']],
];

// Losses from the generated seed on the original #3098 head.
const expectedLosses = new Map([
  ...pinnedLosses,
  ['w0x [![**w1x**](/image.png) [w2x] <style>`[w3x</style> w4x](#tail) w5x', ['w4x', 'w5x']],
  ['w0x [![**w1x**](/image.png) `w2x` <style>[w3x</STYLE> w4x](/u) w5x', ['w4x', 'w5x']],
  ['w0x [![[<script type=x>][</SCRIPT>]()](/image.png)w2x](<script>) w5x', ['w5x']],
  ['w0x [![[<script type=x>][</SCRIPT>]()](/image.png)w2x](x "<script>")w5x', ['w5x']],
  ['w0x [![[<script type=x>][</script >]()](/image.png)w2x](<style>)</script >w5x', ['w5x']],
  ['w0x [![[<script>][</script\xa0>]()](/image.png)w2x](<style>) w5x', ['w5x']],
  ['w0x [![[<style>`][</style>]()](/image.png)w2x](<style>) w5x', ['w5x']],
  ['w0x [![w1x](/image.png) [w2x] <style>`[w3x</style> w4x](/u) w5x', ['w4x', 'w5x']],
  ['w0x [<STYLE>[w3x</style > w2x ![**w1x**](/image.png)](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<STYLE>[w3x</style> ![**w1x**](/image.png) [w2x]](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script type=x>[w3x</SCRIPT> ![**w1x**](/image.png) `w2x`](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script type=x>[w3x</SCRIPT> ![`w1x`](/image.png) [w2x]](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script type=x>[w3x</SCRIPT> ![w1x](/image.png) `w2x`](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>[w3x</SCRIPT> ![**w1x**](/image.png) [w2x]](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>[w3x</SCRIPT> ![**w1x**](/image.png) `w2x`](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>[w3x</SCRIPT> ![w1x](/image.png) [w2x]](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<script>[w3x</script > ![`w1x`](/image.png) `w2x`](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<style>[w3x</STYLE> w2x ![w1x](/image.png)](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<style>[w3x</style > ![w1x](/image.png) [w2x]](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<style>[w3x</style > ![w1x](/image.png) `w2x`](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<style>[w3x</style > [w2x] ![w1x](/image.png)](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<style>[w3x</style> w2x ![w1x](/image.png)](#tail) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<style>`[w3x</STYLE> ![w1x](/image.png) [w2x]](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<style>`[w3x</STYLE> [w2x] ![**w1x**](/image.png)](x) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [<style>`[w3x</STYLE> w2x ![**w1x**](/image.png)](/u) w5x', ['w1x', 'w2x', 'w5x']],
  ['w0x [[w2x] ![**w1x**](/image.png) <STYLE>[w3x</style> w4x](/u) w5x', ['w4x', 'w5x']],
  ['w0x [[w2x] ![**w1x**](/image.png) <script type=x>[w3x</script> w4x](#tail) w5x', ['w4x', 'w5x']],
  ['w0x [[w2x] ![`w1x`](/image.png) <script>[w3x</script > w4x](#tail) w5x', ['w4x', 'w5x']],
  ['w0x [w2x ![**w1x**](/image.png) <STYLE>[w3x</style > w4x](#tail) w5x', ['w4x', 'w5x']],
  ['w0x [w2x ![`w1x`](/image.png) <style>[w3x</style> w4x](x) w5x', ['w4x', 'w5x']],
  ['w0x [w2x ![`w1x`](/image.png) <style>`[w3x</style > w4x](/u) w5x', ['w4x', 'w5x']],
  ['w0x [w2x ![w1x](/image.png) <script type=x>[w3x</script > w4x](/u) w5x', ['w4x', 'w5x']],
  ['w0x [w2x ![w1x](/image.png) <script>[w3x</script > w4x](x) w5x', ['w4x', 'w5x']],
]);

// Vary raw-element boundaries, suffixes and bracket placement independently,
// with an ambiguous raw-only label like the review generator's in some cases.
function generate(next) {
  const pick = (choices) => choices[next(choices.length)];
  const { opens, closes } = pick(rawTags);
  const open = pick(opens);
  const close = pick(closes);
  const altMark = pick(['', '**', '`']);
  const image = `![${altMark}w1x${altMark}](/image.png)`;
  const nested = pick([`[w2x] ${image}`, `${image} [w2x]`, `w2x ${image}`, `${image} \`w2x\``]);
  const address = pick(['/u', 'x', '#tail']);
  const suffixTag = pick(['<script>', '<style>', '<!--']);
  const title = pick([`"${suffixTag}"`, `'${suffixTag}'`, `(${suffixTag})`]);
  const position = next(16);

  let label = nested;
  let destination = address;
  let tail = ' ';
  if (position === 0) {
    const rawOnly = `[${open}][${close}]()`;
    label = pick([rawOnly, `![${rawOnly}](/image.png)`, `[${rawOnly}]`]) + 'w2x';
    destination = pick([suffixTag, `/${suffixTag}`, `${address} ${title}`]);
    tail = pick(['', ' ', close]);
  } else if (position < 7) {
    const body = pick(['[', ']', '[x]', '[ ]', '/* ` */', '{}', 'x', '']);
    const raw = `${open}${body}w3x${close}`;
    label = pick([`${raw} ${nested}`, `${nested} ${raw} w4x`, `[${raw}] ${nested}`]);
  } else if (position < 12) {
    const tag = pick(['<script>', '<STYLE>', '<!--', '</style>']);
    destination = pick([tag, `/${tag}`]);
  } else {
    destination = `${address} ${title}`;
  }
  return `w0x [${label}](${destination})${tail}w5x`;
}

function browserText(node) {
  if (node.nodeName === '#text') return node.value;
  if (node.tagName === 'script' || node.tagName === 'style') return '';
  // Count an image's fallback text. Link titles, URLs and comments contribute
  // no text. parse5 applies HTML tokenization to raw text and malformed tags.
  if (node.tagName === 'img') return node.attrs.find((attr) => attr.name === 'alt')?.value ?? '';
  return (node.childNodes ?? []).map(browserText).join('');
}

function importedText(nodes) {
  return nodes.map((node) => {
    if (node.type === 'text' || node.type === 'code') return node.value;
    if (node.type === 'image') return node.alt;
    return importedText(node.content ?? node.children ?? []);
  }).join('');
}

const words = (text) => text.match(/w[0-9]+x/g) ?? [];
const visibleWords = (source) => words(browserText(parseFragment(browserMarkdown.render(source))));

test('the raw HTML oracle counts visible text and image alt words', () => {
  const source = 'w0x [![w1x](/w2x)](/u "w3x") <script>w4x</script> <style>w5x</style> <!-- w6x --> w7x';
  assert.deepEqual(visibleWords(source), ['w0x', 'w1x', 'w7x']);
});

test('nested raw HTML labels keep browser-visible words against the fixed-seed baseline', () => {
  const losses = underBudget(1500, () => {
    const next = seeded(61803398);
    const sources = Array.from({ length: 2048 }, () => generate(next));
    const missingByInput = new Map();
    for (const source of sources.concat(pinnedLosses.map(([input]) => input))) {
      const visible = visibleWords(source);
      if (source.startsWith('w0x ')) assert.equal(visible[0], 'w0x', source);
      const imported = new Set(words(importedText(fromMarkdown(source))));
      const missing = visible.filter((word) => !imported.has(word)).sort();
      if (missing.length) missingByInput.set(source, missing);
    }
    return missingByInput;
  });
  assert.deepEqual(losses, expectedLosses);
});
