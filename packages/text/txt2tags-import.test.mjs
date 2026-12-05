// SPDX-License-Identifier: Apache-2.0
// fromTxt2tags: a txt2tags source reads as a doc with its header as title and meta, its addresses pass safeUrl
// and safeImageUrl, its words stay words, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/txt2tags.js';
import { fromTxt2tags } from './txt2tags-import.js';

const t = (value) => ({ type: 'text', value });
const strong = (value) => ({ type: 'strong', children: [t(value)] });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const SOURCE = `Field guide
Ada Lovelace
2026-12-05
%!target: html
% a comment

= Set up =[setup]
++ Camp ++

**Bold //and italic//** __under__ --gone-- \`\`mo **no**\`\` and [the map https://example.com/a], [mail ada@example.com], [up #setup] and https://example.com/b.
[images/map.png]

- one
  + first
  +
  - after
- two

: Tent
  a shelter

|| Name | Count |
| beans | 4 |

\`\`\`
print("{x}")
\`\`\`
\`\`\` one line
"""
<b>raw</b>
"""
\tLeave no trace
\tbehind you.
--------------------
`;

test('a txt2tags source reads as a header, headings with labels, marks, links, an image, nested lists, a definition, a table, code, raw words, a quote and a divider', () => {
  const { doc, notices } = fromTxt2tags(SOURCE);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.meta, { author: 'Ada Lovelace', date: '2026-12-05' });
  assert.equal(JSON.stringify(doc).includes('comment') || JSON.stringify(doc).includes('target'), false, '% lines are left out');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'heading', 'paragraph', 'image', 'list', 'list', 'table', 'code', 'code', 'paragraph', 'blockquote', 'divider']);
  const [h1, h2, para, image, list, defs, table, code, line, raw, quote] = doc.blocks;
  assert.deepEqual(h1, { type: 'heading', level: 1, content: [t('Set up')], id: 'setup' });
  assert.deepEqual(h2, { type: 'heading', level: 2, content: [t('Camp')] });
  assert.deepEqual(para.content, [
    { type: 'strong', children: [t('Bold '), { type: 'em', children: [t('and italic')] }] },
    t(' '),
    { type: 'underline', children: [t('under')] },
    t(' '),
    { type: 'strikethrough', children: [t('gone')] },
    t(' '),
    { type: 'code', value: 'mo **no**' },
    t(' and '),
    { type: 'link', href: 'https://example.com/a', children: [t('the map')] },
    t(', '),
    { type: 'link', href: 'mailto:ada@example.com', children: [t('mail')] },
    t(', '),
    { type: 'link', href: '#setup', children: [t('up')] },
    t(' and '),
    { type: 'link', href: 'https://example.com/b', children: [t('https://example.com/b')] },
    t('.'),
  ]);
  assert.deepEqual(image, { type: 'image', src: 'images/map.png' });
  assert.deepEqual(list, {
    type: 'list',
    ordered: false,
    items: [{ content: [t('one')], children: [{ type: 'list', ordered: true, items: [[t('first')]] }, { type: 'list', ordered: false, items: [[t('after')]] }] }, [t('two')]],
  });
  assert.deepEqual(defs, { type: 'list', ordered: false, items: [[strong('Tent'), t(': a shelter')]] });
  assert.deepEqual(table, { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('beans')], [t('4')]]] });
  assert.deepEqual([code, line], [{ type: 'code', value: 'print("{x}")' }, { type: 'code', value: 'one line' }]);
  assert.deepEqual(raw, { type: 'paragraph', content: [t('<b>raw</b>')] });
  assert.deepEqual(notices.map((n) => [n.code, n.kind, n.path]), [['markup_kept_as_text', 'raw area', '/blocks/9']]);
  assert.deepEqual(quote, { type: 'blockquote', content: [t('Leave no trace behind you.')] });
});

test('an unsafe address, or a file or image out of the folder, is kept as words; an empty first line means no header', () => {
  const { doc } = fromTxt2tags('\nNot a title\n\n[bad javascript:alert(1)] [up ../secret.html] [root /etc/passwd] [../x.png] [/etc/x.png]\n');
  assert.equal(doc.title, undefined);
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(strings(doc.blocks[1].content).join(''), 'bad up root ../x.png /etc/x.png');
});

test('{ } < > in the source stay text, as written', () => {
  const { doc } = fromTxt2tags('<b>{x}</b>\n\n== <i>{h}</i> ==\n\nA { brace } and <script>alert(1)</script> and **<i>**.\n\n| <x> | {y} |\n');
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, '<b>{x}</b>');
  assert.deepEqual(doc.blocks[0].content, [t('<i>{h}</i>')]);
  assert.deepEqual(doc.blocks[1].content, [t('A { brace } and <script>alert(1)</script> and '), strong('<i>'), t('.')]);
  assert.deepEqual(doc.blocks[2].rows, [[[t('<x>')], [t('{y}')]]]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list']);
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
  for (const unit of ['**a ', '//a ', '__a ', '--a ', '``a ', '[', '[a ', '[a b] ', 'http:// ', '| a ', '|| ', '= ', '+ ', '- ', '- a\n ', ': a\n', '\ta\n', '```\n', '"""\n', '%%%\n']) {
    const { doc } = underBudget(1000, () => fromTxt2tags(`\n${unit.repeat(Math.ceil(300_000 / unit.length))}`));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '=', '= =', '====== x ======', '-', '+', ':', '|', '||', '```', '"""', "'''", '%%%', '[]', '[ ]', '[a]', '**', '``', '\t', '\n\n= a =[x]\n= b =[x]', '%%date']) {
    assert.equal(validate(fromTxt2tags(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
