// SPDX-License-Identifier: Apache-2.0
// fromTxt2tags: a txt2tags source reads as a doc, its addresses pass safeUrl and safeImageUrl, the words
// of the source stay words, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/txt2tags.js';
import { fromTxt2tags } from './txt2tags-import.js';

const t = (value) => ({ type: 'text', value });
const link = (href, words) => ({ type: 'link', href, children: [t(words)] });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const SOURCE = `Field Guide
A. Writer
December 2, 2026
%!target: html
%!options: --toc
% a comment

= Set up =[setup]
== Gear ==
+ Numbered +

**Bold //and italic// done** and [the site https://example.com/b], [back #setup], [notes notes.html], https://example.com/a.
[map.png] and \`\`mono **x**\`\` __under__ --gone-- ""raw **x**"" www.example.org

- one
  - two
  + three
  -
- four
-

: Tent
a place to sleep
: Pegs
hold it down

|| Name | Count |
| beans | [4 pack.html] |

\`\`\`
print("{x}")
\`\`\`
\`\`\` one line

"""
<b>raw</b>
"""

\tA quote that
\truns on.

--------------------
%%%
hidden
%%%
`;

test('a txt2tags source reads as its header, headings, marks, links, an image, nested lists, definitions, a table, code, raw words, a quote and a divider', () => {
  const { doc, notices } = fromTxt2tags(SOURCE);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Field Guide');
  assert.deepEqual(doc.meta, { author: 'A. Writer', date: '2026-12-02' });
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'heading', 'heading', 'paragraph', 'image', 'paragraph', 'list', 'list', 'table', 'code', 'code', 'paragraph', 'blockquote', 'divider']);
  const [h1, h2, h3, para, image, marks, list, terms, table, code, line, raw, quote] = doc.blocks;
  assert.deepEqual([h1, h2, h3], [{ type: 'heading', level: 1, id: 'setup', content: [t('Set up')] }, { type: 'heading', level: 2, content: [t('Gear')] }, { type: 'heading', level: 1, content: [t('Numbered')] }]);
  assert.deepEqual(para.content, [
    { type: 'strong', children: [t('Bold '), { type: 'em', children: [t('and italic')] }, t(' done')] },
    t(' and '),
    link('https://example.com/b', 'the site'),
    t(', '),
    link('#setup', 'back'),
    t(', '),
    link('./notes.html', 'notes'),
    t(', '),
    link('https://example.com/a', 'https://example.com/a'),
    t('.'),
  ]);
  assert.deepEqual(image, { type: 'image', src: 'map.png' });
  assert.deepEqual(marks.content, [
    t('and '),
    { type: 'code', value: 'mono **x**' },
    t(' '),
    { type: 'underline', children: [t('under')] },
    t(' '),
    { type: 'strikethrough', children: [t('gone')] },
    t(' raw **x** '),
    link('http://www.example.org', 'www.example.org'),
  ]);
  assert.equal(list.ordered, false);
  assert.deepEqual(list.items.map((i) => (Array.isArray(i) ? i : i.content)), [[t('one')], [t('four')]]);
  assert.deepEqual(list.items[0].children.map((l) => [l.ordered, l.items]), [[false, [[t('two')]]], [true, [[t('three')]]]]);
  assert.deepEqual(terms.items, [[{ type: 'strong', children: [t('Tent')] }, t(': a place to sleep')], [{ type: 'strong', children: [t('Pegs')] }, t(': hold it down')]]);
  assert.deepEqual(table, { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('beans')], [link('./pack.html', '4')]]] });
  assert.deepEqual([code, line], [{ type: 'code', value: 'print("{x}")' }, { type: 'code', value: 'one line' }]);
  assert.deepEqual(raw.content, [t('<b>raw</b>')]);
  assert.deepEqual(quote, { type: 'blockquote', content: [t('A quote that runs on.')] });
  for (const gone of ['target', 'toc', 'a comment', 'hidden']) assert.equal(strings(doc).join(' ').includes(gone), false, gone);
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.kind, n.count, n.path]), [['markup_kept_as_text', 'txt2tags', 'raw', 1, '/blocks/11']]);
});

test('an empty first line means no header, and the body starts there', () => {
  const { doc } = fromTxt2tags('\nNot a title\n');
  assert.equal(doc.title, undefined);
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('Not a title')] }]);
});

test('an unsafe address, or a file or image out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromTxt2tags('\n[bad javascript:alert(1)] [up ../secret.pdf] [../x.png] [root /etc/passwd.png] [[../y.png] https://example.com/y]\n');
  assert.equal(validate(doc).ok, true);
  // Only the bare address left over from the out-of-folder linked image is a link.
  assert.deepEqual([...JSON.stringify(doc).matchAll(/"href":"([^"]*)"/g)].map((m) => m[1]), ['https://example.com/y']);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.deepEqual(fromTxt2tags('\n[[map.png] https://example.com/map]\n').doc.blocks, [{ type: 'paragraph', content: [link('https://example.com/map', 'map.png')] }]);
});

test('{ } < > in the source stay text, as written', () => {
  const { doc } = fromTxt2tags('<b>{x}</b>\n\n\n= <i>{h}</i> =\n\nA { brace } and <script>alert(1)</script> and **<i>**.\n\n| {y} | <z> |\n');
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, '<b>{x}</b>');
  assert.deepEqual(doc.blocks[0].content, [t('<i>{h}</i>')]);
  assert.deepEqual(doc.blocks[1].content, [t('A { brace } and <script>alert(1)</script> and '), { type: 'strong', children: [t('<i>')] }, t('.')]);
  assert.deepEqual(doc.blocks[2].rows, [[[t('{y}')], [t('<z>')]]]);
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
    ['60,000 nested list indents', `\n- top\n${Array.from({ length: 60_000 }, (_, i) => `${' '.repeat(i % 300)}- word`).join('\n')}\n${' '.repeat(60_000)}- deep`, { budget: 2_000_000 }, 'word'],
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
  for (const unit of ['**a ', '//a ', '__a ', '--a ', '``a ', '""a ', '[a ', '[[a ', '[a b', '[x.png ', '[[x.png] [', '[ [ ] ', 'http:// ', 'www.x ', '= a ', '- a\n', '| a ', '"""\n', '%%%\n']) {
    const { doc } = underBudget(1000, () => fromTxt2tags(`\n${unit.repeat(Math.ceil(300_000 / unit.length))}`));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '\n', '=', '= =', '==== a ===', '+', '-', ':', '|', '||', '| |', '```', '"""', "'''", '%%%', '[', '[]', '[ ]', '[[]]', '**', '****', 'http://', '\t', '-'.repeat(20)]) {
    assert.equal(validate(fromTxt2tags(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
    assert.equal(validate(fromTxt2tags(`\n${s}`).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
