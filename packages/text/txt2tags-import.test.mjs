// SPDX-License-Identifier: Apache-2.0
// fromTxt2tags: a txt2tags source reads as a doc, its addresses pass safeUrl and safeImageUrl, the words of
// the source stay words, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/txt2tags.js';
import { fromTxt2tags } from './txt2tags-import.js';

const t = (value) => ({ type: 'text', value });
const link = (href, words) => ({ type: 'link', href, children: [t(words)] });
const items = (list) => list.items.map((i) => (Array.isArray(i) ? i : i.content));
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const SOURCE = `Field guide
A. Walker
2026-12-05
%!target: html
%!options: --toc
% a comment left out

= Set up =[setup]
++ Gear ++

**Bold //and italic// done** and [the site https://example.com/b], https://example.com/a.

__under__ --gone-- \`\`a **b**\`\` [map.png]

- one
  - two
  + three
- four
-

+ first
+ second

: Tent
a place to sleep
: Pegs
hold it down

|| Name | Count |
| beans | [four #setup] |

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
`;

test('a txt2tags source reads as a header, headings with anchors, marks, links, an image, lists, a table, code, raw words, a quote and a divider', () => {
  const { doc, notices } = fromTxt2tags(SOURCE);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.meta, { author: 'A. Walker', date: '2026-12-05' });
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'heading', 'paragraph', 'paragraph', 'image', 'list', 'list', 'list', 'table', 'code', 'code', 'paragraph', 'blockquote', 'divider']);
  const [h1, h2, para, marks, image, list, numbered, terms, table, code, line, raw, quote] = doc.blocks;
  assert.deepEqual([h1, h2], [{ type: 'heading', level: 1, content: [t('Set up')], id: 'setup' }, { type: 'heading', level: 2, content: [t('Gear')] }]);
  assert.deepEqual(para.content, [
    { type: 'strong', children: [t('Bold '), { type: 'em', children: [t('and italic')] }, t(' done')] },
    t(' and '),
    link('https://example.com/b', 'the site'),
    t(', '),
    link('https://example.com/a', 'https://example.com/a'),
    t('.'),
  ]);
  assert.deepEqual(marks.content, [{ type: 'underline', children: [t('under')] }, t(' '), { type: 'strikethrough', children: [t('gone')] }, t(' '), { type: 'code', value: 'a **b**' }]);
  assert.deepEqual(image, { type: 'image', src: 'map.png' });
  assert.equal(list.ordered, false);
  assert.deepEqual(items(list), [[t('one')], [t('four')]]);
  assert.deepEqual(list.items[0].children.map((l) => [l.ordered, items(l)]), [[false, [[t('two')]]], [true, [[t('three')]]]]);
  assert.deepEqual([numbered.ordered, items(numbered)], [true, [[t('first')], [t('second')]]]);
  assert.deepEqual(terms.items, [[{ type: 'strong', children: [t('Tent')] }, t(': a place to sleep')], [{ type: 'strong', children: [t('Pegs')] }, t(': hold it down')]]);
  assert.deepEqual(table, { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('beans')], [link('#setup', 'four')]]] });
  assert.deepEqual([code, line], [{ type: 'code', value: 'print("{x}")' }, { type: 'code', value: 'one line' }]);
  assert.deepEqual(raw, { type: 'paragraph', content: [t('<b>raw</b>')] });
  assert.deepEqual(quote, { type: 'blockquote', content: [t('A quote that runs on.')] });
  assert.equal(/target|toc|comment/.test(JSON.stringify(doc)), false, 'settings and comments are left out');
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.count]), [['txt2tags_raw_kept', 'txt2tags', 1]]);
});

test('an empty first line means no header; an unsafe address or an image out of the folder stays words', () => {
  const { doc } = fromTxt2tags('\n[bad javascript:alert(1)] [up ../secret.html] [../x.png] [/etc/x.png]\n');
  assert.equal(doc.title, undefined);
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(strings(doc.blocks).join(''), 'bad up ../x.png /etc/x.png');
});

test('{ } < > in the source stay text, as written', () => {
  const { doc } = fromTxt2tags('<b>{x}</b>\n<i>\n\n= <i>{h}</i> =\n\nA { brace } and <script>alert(1)</script> and **<i>**.\n\n| {y} | <z> |\n');
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, '<b>{x}</b>');
  assert.deepEqual(doc.meta, { author: '<i>' });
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
    ['60,000 nested list indents', `\n${' '.repeat(60_000)}- top\n${Array.from({ length: 60_000 }, (_, i) => `${' '.repeat(i % 100)}- word`).join('\n')}`, { budget: 2_000_000 }, 'word'],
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
  for (const unit of ['**a ', '//a ', '__a ', '--a ', '``a ', '[a ', '[', '[a]', 'www.', 'http:// ', '= ', '= a', '| ', '- ', '\t', '```\n', '"""\n', ' ']) {
    const { doc } = underBudget(1000, () => fromTxt2tags(`\n${unit.repeat(Math.ceil(300_000 / unit.length))}`));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '=', '= =', '==', '+', '-', ':', '|', '||', '```', '"""', '[]', '[ ]', '**', '****', '%', '%!', '\t', 'http://', 'www.', '[x.png]', 'a\nb\nc\n-\n-\n-']) {
    assert.equal(validate(fromTxt2tags(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
