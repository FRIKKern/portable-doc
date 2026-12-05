// SPDX-License-Identifier: Apache-2.0
// fromTxt2tags: a txt2tags source file reads as a doc, its addresses pass safeUrl and safeImageUrl, raw and
// tagged areas stay plain text, the words of the file stay words, and hostile inputs end on the work meter's
// budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/txt2tags.js';
import { fromTxt2tags } from './txt2tags-import.js';

const t = (value) => ({ type: 'text', value });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const FILE = `Field guide
A. Walker
2026-05-01
%!target: html
%!options: --toc

= Set up =[setup]
% a note to self
++ Numbered ++

**Bold //and italic// done**, __under__ --gone-- \`\`mono\`\` and [the site https://example.com/b], [camp camp.html#map], https://example.com/a.
[map.png]

- one
  - two
  + three
-
: Term
  its words

|| Name | Count |
| beans | 4 |

\`\`\`
print("{x}")
\`\`\`
\`\`\` one line

"""
<b>raw</b>
"""

\tsaid once
\tsaid twice

--------------------
`;

test('a txt2tags file reads as its header, headings with ids, marks, links, an image, nested lists, a definition list, a table, code, a raw area, a quote and a divider', () => {
  const { doc, notices } = fromTxt2tags(FILE);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Field guide');
  assert.equal(doc.meta.author, 'A. Walker');
  assert.equal(doc.meta.date, '2026-05-01');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'heading', 'paragraph', 'image', 'list', 'list', 'table', 'code', 'code', 'paragraph', 'blockquote', 'divider']);
  const [setup, numbered, para, image, list, terms, table, code, one, raw, quote] = doc.blocks;
  assert.deepEqual(setup, { type: 'heading', level: 1, content: [t('Set up')], id: 'setup' });
  assert.deepEqual(numbered, { type: 'heading', level: 2, content: [t('Numbered')] });
  assert.deepEqual(para.content, [
    { type: 'strong', children: [t('Bold '), { type: 'em', children: [t('and italic')] }, t(' done')] },
    t(', '),
    { type: 'underline', children: [t('under')] },
    t(' '),
    { type: 'strikethrough', children: [t('gone')] },
    t(' '),
    { type: 'code', value: 'mono' },
    t(' and '),
    { type: 'link', href: 'https://example.com/b', children: [t('the site')] },
    t(', '),
    { type: 'link', href: './camp.html#map', children: [t('camp')] },
    t(', '),
    { type: 'link', href: 'https://example.com/a', children: [t('https://example.com/a')] },
    t('.'),
  ]);
  assert.deepEqual(image, { type: 'image', src: 'map.png' });
  assert.equal(list.ordered, false);
  assert.deepEqual(list.items[0].content, [t('one')]);
  assert.deepEqual(list.items[0].children.map((l) => [l.ordered, l.items]), [[false, [[t('two')]]], [true, [[t('three')]]]]);
  assert.deepEqual(terms, { type: 'list', ordered: false, items: [[{ type: 'strong', children: [t('Term')] }, t(': its words')]] }, 'an empty item closed the first list');
  assert.deepEqual(table, { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('beans')], [t('4')]]] });
  assert.deepEqual(code, { type: 'code', value: 'print("{x}")' });
  assert.deepEqual(one, { type: 'code', value: 'one line' });
  assert.deepEqual(raw, { type: 'paragraph', content: [t('<b>raw</b>')] });
  assert.deepEqual(quote, { type: 'blockquote', content: [t('said once said twice')] });
  assert.equal(strings(doc).some((s) => s.includes('%') || s.includes('note to self')), false, 'settings and comments are dropped');
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.kind, n.path]), [['markup_kept_as_text', 'txt2tags', 'raw', '/blocks/9']]);
});

test('an empty first line means no header, and an unclosed ``` area runs to the end as code', () => {
  const { doc } = fromTxt2tags('\nNo header here.\n\n```\nall\n```still code\n');
  assert.equal(doc.title, undefined);
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('No header here.')] }, { type: 'code', value: 'all\n```still code' }]);
});

test('an unsafe address, or an image out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromTxt2tags('\n[bad javascript:alert(1)] [up ../secret.pdf] [../x.png] [/etc/x.png]\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(strings(doc.blocks[0].content).join(''), 'bad up ../x.png /etc/x.png');
});

test('{ } < > in the file stay text, as written', () => {
  const { doc } = fromTxt2tags('<b>{x}</b>\n\n\n= <i>{y}</i> =\n\nA { brace } and <script>alert(1)</script> and **<i>**.\n\n| <x> | {y} |\n');
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, '<b>{x}</b>');
  assert.deepEqual(doc.blocks[0].content, [t('<i>{y}</i>')]);
  assert.deepEqual(doc.blocks[1].content, [t('A { brace } and <script>alert(1)</script> and '), { type: 'strong', children: [t('<i>')] }, t('.')]);
  assert.deepEqual(doc.blocks[2].rows, [[[t('<x>')], [t('{y}')]]]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list']);
  assert.deepEqual(doc.blocks[1].content.at(-2), { type: 'link', href: './map.html', children: [t('the map')] });
  assert.deepEqual(format.ends, ['t2t']);
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested list indents', `\n${Array.from({ length: 60_000 }, (_, i) => `${' '.repeat(i % 200)}- word`).join('\n')}`, { budget: 2_000_000 }],
    ['100,000 unclosed ** runs', `\n${'**word '.repeat(50_000)}\n\n${'**word\n\n'.repeat(50_000)}`, { budget: 500_000 }],
    ['an unclosed ``` area of 1 MB', `\n\`\`\`\n${'word word\n'.repeat(100_000)}`, { budget: 500_000 }],
  ];
  for (const [what, input, limits] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromTxt2tags(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.ok(strings(doc).join(' ').includes('word'), what);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ['**a ', '//a ', '__a ', '--a ', '``a ', '[a ', '[a b ', '[', 'http:// ', '- ', '| ', '\t', '= ', '"""\n']) {
    const { doc } = underBudget(1000, () => fromTxt2tags(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '\n', '=', '= =', '====== x ======', '+ x +', '-', '+', ':', '|', '||', '```', '"""', "'''", '[]', '[ ]', '[x.png]', '**', '``', '%', '%!x', 'http://', 'www.']) {
    assert.equal(validate(fromTxt2tags(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
    assert.equal(validate(fromTxt2tags(`\n${s}`).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
