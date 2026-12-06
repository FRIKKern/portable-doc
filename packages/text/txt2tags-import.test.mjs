// SPDX-License-Identifier: Apache-2.0
// fromTxt2tags: a txt2tags source reads as a doc, its addresses pass safeUrl and safeImageUrl, the words of
// the text stay words, raw areas stay plain text, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/txt2tags.js';
import { fromTxt2tags } from './txt2tags-import.js';

const t = (value) => ({ type: 'text', value });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const TEXT = `Field guide
Ada Example
2026-12-06
%!target: html
%!encoding: utf-8
%!target: xhtml
% a comment

= Set up =[set-up]

**bold** //italic// __under__ --strike-- \`\`mono\`\` and [the site https://example.com/b], [notes notes.html], www.example.com and https://example.com/a.
% hidden
Same paragraph.
[map.png]

== Numbered ==
+ Steps +

- one
  - two
  + three
- four
-

: water
a clear drink
: bread

|| Name | Count |
| beans | 4 |

\`\`\`
a <b> {c}
\`\`\`

\`\`\` one line

"""
<div>raw</div>
"""

\tGo **slowly**.
\tOn.

--------------------
`;

test('a txt2tags source reads as meta, headings with ids, marks, links, an image, nested lists, a definition list, a table, code, a raw area, a quote and a divider', () => {
  const { doc, notices } = fromTxt2tags(TEXT);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.meta, { author: 'Ada Example', date: '2026-12-06' });
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'image', 'heading', 'heading', 'list', 'list', 'table', 'code', 'code', 'paragraph', 'blockquote', 'divider']);
  const [heading, para, image, h2, numbered, list, terms, table, code, one, raw, quote] = doc.blocks;
  assert.deepEqual(heading, { type: 'heading', level: 1, content: [t('Set up')], id: 'set-up' });
  assert.deepEqual(para.content, [
    { type: 'strong', children: [t('bold')] },
    t(' '),
    { type: 'em', children: [t('italic')] },
    t(' '),
    { type: 'underline', children: [t('under')] },
    t(' '),
    { type: 'strikethrough', children: [t('strike')] },
    t(' '),
    { type: 'code', value: 'mono' },
    t(' and '),
    { type: 'link', href: 'https://example.com/b', children: [t('the site')] },
    t(', '),
    { type: 'link', href: './notes.html', children: [t('notes')] },
    t(', '),
    { type: 'link', href: 'https://www.example.com', children: [t('www.example.com')] },
    t(' and '),
    { type: 'link', href: 'https://example.com/a', children: [t('https://example.com/a')] },
    t('. Same paragraph.'),
  ], 'a comment line inside a paragraph is left out');
  assert.deepEqual(image, { type: 'image', src: 'map.png' });
  assert.deepEqual([h2.level, numbered.level, numbered.content], [2, 1, [t('Steps')]]);
  assert.equal(list.ordered, false);
  assert.deepEqual(list.items.map((i) => (Array.isArray(i) ? i : i.content)), [[t('one')], [t('four')]]);
  assert.deepEqual(list.items[0].children.map((l) => [l.ordered, l.items]), [[false, [[t('two')]]], [true, [[t('three')]]]]);
  assert.deepEqual(terms.items, [
    [{ type: 'strong', children: [t('water')] }, t(': a clear drink')],
    [{ type: 'strong', children: [t('bread')] }],
  ], 'the empty item closed the list before');
  assert.deepEqual(table, { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('beans')], [t('4')]]] });
  assert.deepEqual(code, { type: 'code', value: 'a <b> {c}' });
  assert.deepEqual(one, { type: 'code', value: 'one line' });
  assert.deepEqual(raw, { type: 'paragraph', content: [t('<div>raw</div>')] });
  assert.deepEqual(quote, { type: 'blockquote', content: [t('Go '), { type: 'strong', children: [t('slowly')] }, t('. On.')] });
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.kind, n.count]), [
    ['txt2tags_setting_dropped', 'txt2tags', '%!target', 2],
    ['txt2tags_setting_dropped', 'txt2tags', '%!encoding', 1],
    ['markup_kept_as_text', 'txt2tags', '"""', 1],
  ]);
});

test('an empty first line means no header; the text starts at once', () => {
  const { doc } = fromTxt2tags('\n= Only =\n\nWords.\n');
  assert.equal(doc.title, undefined);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph']);
});

test('an unsafe address, or a file or image out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromTxt2tags('\n[bad javascript:alert(1)] [up ../secret.pdf] [../x.png] [/etc/x.png] [data data:text/html,x]\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(strings(doc.blocks[0]).join(''), 'bad up [../x.png] [/etc/x.png] data');
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = fromTxt2tags('<b>{x}</b>\n\n\n= A <script>{y}</script> =\n\nA { brace } and <i>a < b > c</i> and **<u>**.\n\n| {z} | <w> |\n');
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, '<b>{x}</b>');
  assert.deepEqual(doc.blocks[0].content, [t('A <script>{y}</script>')]);
  assert.deepEqual(doc.blocks[1].content, [t('A { brace } and <i>a < b > c</i> and '), { type: 'strong', children: [t('<u>')] }, t('.')]);
  assert.deepEqual(doc.blocks[2].rows, [[[t('{z}')], [t('<w>')]]]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list']);
  assert.deepEqual(format.ends, ['t2t']);
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested list indents', `\n${' '.repeat(60_000)}- top\n${Array.from({ length: 60_000 }, (_, i) => `${' '.repeat(1 + (i % 100))}- word`).join('\n')}`, { budget: 2_000_000 }, 'word'],
    ['100,000 unclosed ** runs', `\n${'**word '.repeat(50_000)}\n\n${'**word\n\n'.repeat(50_000)}`, { budget: 500_000 }, 'word'],
    ['an unclosed ``` area of 1 MB', `\n\`\`\`\n${'some code here\n'.repeat(70_000)}`, { budget: 500_000 }, 'some code here'],
  ];
  for (const [what, input, limits, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromTxt2tags(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc).join(' ').includes(word), what);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ['**a ', '//a ', '__a ', '--a ', '``a ', '""a ', '[a ', '[a b ', 'a.', 'http:// ', '= a ', '| a ', ' - **a\n', '"""\n', '*']) {
    const { doc } = underBudget(1000, () => fromTxt2tags(`\n${unit.repeat(Math.ceil(300_000 / unit.length))}`));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '=', '= =', '====== x ======', '+', '- ', '-', ':', '|', '||', '| a |', '```', '``` ', '"""', "'''", '%%%', '%!', '[', '[]', '[ ]', '**', '\t', '\t-', 'http://', '--------------------']) {
    assert.equal(validate(fromTxt2tags(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
    assert.equal(validate(fromTxt2tags(`\n${s ?? ''}\n`).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
