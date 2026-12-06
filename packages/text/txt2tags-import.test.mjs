// SPDX-License-Identifier: Apache-2.0
// fromTxt2tags: a txt2tags source reads as a doc, its addresses pass safeUrl and safeImageUrl, the words of
// the text stay words, and hostile inputs end on the work meter's budget notice in under 1 s.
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
2026-12-05
%!target: html
%!encoding: utf-8
% a comment

= Set up =[set-up]

**bold** //italic// __under__ --gone-- \`\`mono\`\` ""**raw**"" and [the site https://example.com/b], [the camp camp.html], https://example.com/a.
% dropped mid-paragraph
Still the same paragraph.
[map.png]

++ Numbered ++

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
<raw>
"""

\tGo //slowly//.

%%%
hidden
%%%
--------------------
`;

test('a txt2tags source reads as a header, headings with anchors, marks, links, an image, nested lists, terms, a table, code, a raw area, a quote and a divider', () => {
  const { doc, notices } = fromTxt2tags(TEXT);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.meta, { author: 'Ada Example', date: '2026-12-05' });
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'image', 'heading', 'list', 'list', 'table', 'code', 'code', 'paragraph', 'blockquote', 'divider']);
  const [heading, para, image, numbered, list, terms, table, area, oneLine, raw, quote] = doc.blocks;
  assert.deepEqual(heading, { type: 'heading', level: 1, content: [t('Set up')], id: 'set-up' });
  assert.deepEqual(para.content, [
    { type: 'strong', children: [t('bold')] },
    t(' '),
    { type: 'em', children: [t('italic')] },
    t(' '),
    { type: 'underline', children: [t('under')] },
    t(' '),
    { type: 'strike', children: [t('gone')] },
    t(' '),
    { type: 'code', value: 'mono' },
    t(' **raw** and '),
    { type: 'link', href: 'https://example.com/b', children: [t('the site')] },
    t(', '),
    { type: 'link', href: './camp.html', children: [t('the camp')] },
    t(', '),
    { type: 'link', href: 'https://example.com/a', children: [t('https://example.com/a')] },
    t('. Still the same paragraph.'),
  ]);
  assert.deepEqual(image, { type: 'image', src: 'map.png' });
  assert.deepEqual(numbered, { type: 'heading', level: 2, content: [t('Numbered')] });
  assert.equal(list.ordered, false);
  assert.deepEqual(list.items.map((i) => (Array.isArray(i) ? i : i.content)), [[t('one')], [t('four')]]);
  assert.deepEqual(list.items[0].children.map((l) => [l.ordered, l.items]), [[false, [[t('two')]]], [true, [[t('three')]]]]);
  assert.deepEqual(terms.items, [[{ type: 'strong', children: [t('water')] }, t(': a clear drink')], [{ type: 'strong', children: [t('bread')] }]]);
  assert.deepEqual(table, { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('beans')], [t('4')]]] });
  assert.deepEqual(area, { type: 'code', value: 'a <b> {c}' });
  assert.deepEqual(oneLine, { type: 'code', value: 'one line' });
  assert.deepEqual(raw, { type: 'paragraph', content: [t('<raw>')] });
  assert.deepEqual(quote, { type: 'blockquote', content: [t('Go '), { type: 'em', children: [t('slowly')] }, t('.')] });
  assert.equal(strings(doc).join(' ').includes('hidden'), false, 'a %%% area is dropped');
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.kind, n.count]), [
    ['txt2tags_setting_dropped', 'txt2tags', '%!target', 1],
    ['txt2tags_setting_dropped', 'txt2tags', '%!encoding', 1],
    ['markup_kept_as_text', 'txt2tags', '"""', 1],
  ]);
});

test('an empty first line means no header; an empty item closes its list', () => {
  const { doc } = fromTxt2tags('\nFirst words.\n\n- a\n  - b\n  -\n- c\n-\nAfter.\n');
  assert.equal(doc.title, undefined);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['paragraph', 'list', 'paragraph']);
  assert.deepEqual(doc.blocks[1].items.map((i) => (Array.isArray(i) ? i : i.content)), [[t('a')], [t('c')]]);
  assert.deepEqual(doc.blocks[2].content, [t('After.')]);
});

test('an unsafe address, or a page or image out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromTxt2tags('\n[bad javascript:alert(1)] [up ../secret.pdf] [../x.png] [/etc/x.png] [data data:x.png]\n');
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
  assert.equal(doc.blocks[0].id, 'go');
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
  for (const unit of ['**a ', '//a ', '--a ', '``a ', '[a ', '[[a] ', '[a b] ', '"""\n', '%%%\n', 'http:// ', ': a\n', '| a ', ' - **a\n', '= a ']) {
    const { doc } = underBudget(1000, () => fromTxt2tags(`\n${unit.repeat(Math.ceil(300_000 / unit.length))}`));
    assert.equal(validate(doc).ok, true, unit);
  }
});
