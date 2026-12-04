// SPDX-License-Identifier: Apache-2.0
// fromTypst reads a Typst paper or report (typst-import.js) without running it: a report's blocks, code kept
// as words with a notice per kind, what toTypst writes of every shared case read back with its words, and
// hostile inputs cut by the work meter in well under a second.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { importText } from '../cli/commands/import.js';
import { fromTypst, toPlainText, toTypst } from './index.js';

const t = (value) => ({ type: 'text', value });
const REPORT = [
  '#set document(title: "Field Report", author: ("Ada", "Lin"))',
  '',
  '= Introduction <intro>',
  '',
  'Some *strong*, _emph_ and `raw` words, #link("https://example.com")[a link] and \\#4.',
  'A claim.#footnote[The source.]',
  '',
  '== Method <method>',
  '',
  '- ☒ pack',
  '  - ☐ water',
  '',
  '/ Term: The meaning',
  '',
  '#table(',
  '  columns: 2,',
  '  table.header([Name], [Value]),',
  '  [a], [*1*],',
  ')',
  '',
  '```py',
  'print("hi")',
  '```',
  '',
  'Inline $x^2$ maths.',
  '',
  '$ sum_(i=1)^n i $',
  '',
  '#figure(image("img/plot.png"), caption: [A plot])',
  '',
].join('\n');

test('a report reads to its title, author, headings with labels, marks, lists, tables, code, maths, figure and footnote', () => {
  const { doc, notices } = fromTypst(REPORT);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc, {
    title: 'Field Report',
    meta: { author: ['Ada', 'Lin'] },
    blocks: [
      { type: 'heading', level: 1, id: 'intro', content: [t('Introduction')] },
      {
        type: 'paragraph',
        content: [
          t('Some '), { type: 'strong', children: [t('strong')] }, t(', '), { type: 'em', children: [t('emph')] }, t(' and '), { type: 'code', value: 'raw' },
          t(' words, '), { type: 'link', href: 'https://example.com', children: [t('a link')] }, t(' and #4. A claim.[1]'),
        ],
      },
      { type: 'heading', level: 2, id: 'method', content: [t('Method')] },
      {
        type: 'list', ordered: false, task: true,
        items: [{ content: [t('pack')], checked: true, children: [{ type: 'list', ordered: false, task: true, items: [{ content: [t('water')], checked: false }] }] }],
      },
      { type: 'table', rows: [[[t('Term')], [t('The meaning')]]] },
      { type: 'table', head: [[t('Name')], [t('Value')]], rows: [[[t('a')], [{ type: 'strong', children: [t('1')] }]]] },
      { type: 'code', value: 'print("hi")', lang: 'py' },
      { type: 'paragraph', content: [t('Inline '), { type: 'code', value: 'x^2' }, t(' maths.')] },
      { type: 'equation', tex: 'sum_(i=1)^n i', display: true },
      { type: 'figure', child: { type: 'image', src: 'img/plot.png', alt: 'A plot' }, caption: 'A plot' },
      { type: 'footnote', notes: [{ text: 'The source.' }] },
    ],
  });
  assert.deepEqual(notices.map((n) => n.code), ['typst_math_kept']);
  assert.equal(importText('paper.typ', REPORT).doc.title, 'Field Report');
});

test('#include, #import, #eval and #let are never run: their content words stay, one notice per kind; an outside image is left out', () => {
  const { doc, notices } = fromTypst('#include "x.typ"\n#import "lib.typ": a\n#eval("1 + 1")\n#let note = [Kept words]\n#let more = [More]\n\n#image("/etc/x.png")\n');
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('Kept words')] }, { type: 'paragraph', content: [t('More')] }]);
  assert.deepEqual(notices.map((n) => n.kind ?? n.code), ['include', 'import', 'eval', 'let', 'typst_image_dropped']);
  // The reader reads no file and fetches nothing: it imports no Node module and calls no fetch.
  const source = fs.readFileSync(new URL('typst-import.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from 'node:|\bfetch\(|\bimport\(|\brequire\(/);
});

const words = (s) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
test('what toTypst writes of every shared case imports back valid, with every word it wrote', async () => {
  const lost = [];
  for (const { name, blocks } of await fixtureCases()) {
    const typst = toTypst({ blocks });
    const { doc } = fromTypst(typst);
    assert.ok(validate(doc).ok, name);
    // The words toTypst wrote: its maths is Typst's, so only the plain words both hold are held to it.
    const written = words(typst);
    const got = words(`${toPlainText(doc.blocks)} ${doc.title ?? ''}`);
    for (const w of words(toPlainText(blocks))) if (written.has(w) && !got.has(w)) lost.push(`${name}: ${w}`);
  }
  assert.deepEqual(lost, []);
});

test('60,000 nested content blocks, an unclosed ``` of 1 MB and a #table of 10 million cells end with the budget notice, each under 1 s', () => {
  const hostile = {
    nested: `${'#['.repeat(60_000)}x${']'.repeat(60_000)}`,
    fence: `\`\`\`py\n${'x = 1 + 2 # a line of code\n'.repeat(40_000)}`,
    table: '#table(columns: 10000000, [a], [b])',
  };
  for (const [name, text] of Object.entries(hostile)) {
    for (const limits of [undefined, { budget: 1_000_000 }]) {
      const { doc, notices } = underBudget(1000, () => fromTypst(text, limits));
      assert.ok(validate(doc).ok, name);
      if (limits || name !== 'fence') assert.equal(notices.at(-1).code, 'import_work_spent', name);
    }
  }
  // Under the default budget the 1 MB of code is read whole, as code.
  assert.equal(fromTypst(hostile.fence).doc.blocks[0].type, 'code');
});
