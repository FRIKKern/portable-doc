// SPDX-License-Identifier: Apache-2.0
// fromTxt2tags: a txt2tags source reads as a doc with its header as title and meta, unsafe addresses stay
// words, { } < > stay text, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/txt2tags.js';
import { fromTxt2tags } from './txt2tags-import.js';

const t = (value) => ({ type: 'text', value });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const SOURCE = `Field Guide
Ada Lovelace
2026-05-01

%!target: html
%!options: --toc
% a comment line

= Set up =[setup]
++ Pack ++

**Bold** //italic// __under__ --gone-- \`\`a**b\`\` and [the site https://example.com/b] or https://example.com/a.
""raw **text**"" stays.

[img/map.png]

- one
  - two
  + three
  -
- four
-

: Tent
  a roof for the night

|| Name | Count |
| beans | 4 |

\`\`\`
first();
**not bold**
\`\`\`

\`\`\` one();

"""
<b>raw</b>
"""

\tA quote
\tgoes on.

--------------------
`;

test('a txt2tags source reads as header meta, headings with ids, marks, links, an image, lists, a table, code, raw text, a quote and a divider', () => {
  const { doc, notices } = fromTxt2tags(SOURCE);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Field Guide');
  assert.deepEqual(doc.meta, { author: 'Ada Lovelace', date: '2026-05-01' });
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'heading', 'paragraph', 'image', 'list', 'list', 'table', 'code', 'code', 'paragraph', 'blockquote', 'divider']);
  const [h1, h2, para, image, bullets, defs, table, code, one, raw, quote] = doc.blocks;
  assert.deepEqual(h1, { type: 'heading', level: 1, id: 'setup', content: [t('Set up')] });
  assert.deepEqual(h2, { type: 'heading', level: 2, content: [t('Pack')] });
  assert.deepEqual(para.content, [
    { type: 'strong', children: [t('Bold')] }, t(' '),
    { type: 'em', children: [t('italic')] }, t(' '),
    { type: 'underline', children: [t('under')] }, t(' '),
    { type: 'strike', children: [t('gone')] }, t(' '),
    { type: 'code', value: 'a**b' }, t(' and '),
    { type: 'link', href: 'https://example.com/b', children: [t('the site')] }, t(' or '),
    { type: 'link', href: 'https://example.com/a', children: [t('https://example.com/a')] },
    t('. raw **text** stays.'),
  ]);
  assert.deepEqual(image, { type: 'image', src: 'img/map.png' });
  assert.deepEqual(bullets.items[0].content, [t('one')]);
  assert.deepEqual(bullets.items[0].children, [
    { type: 'list', ordered: false, items: [[t('two')]] },
    { type: 'list', ordered: true, items: [[t('three')]] },
  ]);
  assert.deepEqual(bullets.items.slice(1), [[t('four')]], 'an empty item inside closes only its level');
  assert.deepEqual(defs.items, [[{ type: 'strong', children: [t('Tent')] }, t(': a roof for the night')]]);
  assert.deepEqual(table, { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('beans')], [t('4')]]] });
  assert.deepEqual(code, { type: 'code', value: 'first();\n**not bold**' });
  assert.deepEqual(one, { type: 'code', value: 'one();' });
  assert.deepEqual(raw, { type: 'paragraph', content: [t('<b>raw</b>')] });
  assert.deepEqual(quote, { type: 'blockquote', content: [t('A quote goes on.')] });
  assert.ok(!strings(doc).some((s) => /target|options|comment/.test(s)), 'settings and comments are dropped');
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.kind, n.count, n.path]), [['markup_kept_as_text', 'txt2tags', 'raw', 1, '/blocks/9']]);
});

test('a first empty line means no header', () => {
  const { doc } = fromTxt2tags('\nNot a title\n\n= Head =\n');
  assert.equal(doc.title, undefined);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['paragraph', 'heading']);
});

test('{ } < > in doc text stay text, never markup', () => {
  const { doc } = fromTxt2tags('\n<script>{x}</script> **<b>{y}</b>**\n\n| <i> | {z} |\n');
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks[0].content, [t('<script>{x}</script> '), { type: 'strong', children: [t('<b>{y}</b>')] }]);
  assert.deepEqual(doc.blocks[1].rows, [[[t('<i>')], [t('{z}')]]]);
});

test('an unsafe address, or a link or image out of the folder, is kept as words', () => {
  const { doc } = fromTxt2tags('\n[bad javascript:alert(1)] [up ../secret.html] [../x.png] [/etc/x.png] [js data:x.png]\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(strings(doc).join(''), 'bad up ../x.png /etc/x.png js');
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Packing List');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list']);
  assert.deepEqual(format.ends, ['t2t']);
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested list indents', `\n- top\n${' '.repeat(60_000)}- word\n${Array.from({ length: 60_000 }, (_, i) => `${' '.repeat(i % 100)}- word`).join('\n')}`, { budget: 500_000 }, 'word'],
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
  for (const unit of ['**a ', '//a ', '--a ', '``a ', '[a ', '[a b ', 'http:// ', '| ', '%%%\n', '"""\n', '- a\n -\n']) {
    const { doc } = underBudget(1000, () => fromTxt2tags(`\n${unit.repeat(Math.ceil(300_000 / unit.length))}`));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '=', '= =', '==x=', '+', '-', ':', '|', '||', '```', '"""', "'''", '[]', '[ ]', '[x.png', '**', '////', 'http://', '%%%', '\t', '\n-\n', '\n:\n  x', '\n- a\n\n\n- b']) {
    assert.equal(validate(fromTxt2tags(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
