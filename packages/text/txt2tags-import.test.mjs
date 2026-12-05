// SPDX-License-Identifier: Apache-2.0
// fromTxt2tags: txt2tags source reads as a doc with its header as title and meta, addresses pass safeUrl and
// safeImageUrl, the words stay words, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/txt2tags.js';
import { fromTxt2tags } from './txt2tags-import.js';

const t = (value) => ({ type: 'text', value });
const mark = (type, value) => ({ type, children: [t(value)] });
const link = (href, value) => ({ type: 'link', href, children: [t(value)] });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const FENCE = '```';
const TICKS = '``';
const PAGE = String.raw`The Field Guide
Ada Writer
2026-05-01

%!target: html
%!encoding: utf-8
% a comment line

= Intro =[intro]

**Bold**, //italic//, __under__, --gone-- and ${TICKS}mono${TICKS}; a ** loose ** pair, http://x stays.
See [the site https://example.com/a] and https://example.com/b. or [the notes notes.html].
[map.png]

++ Steps ++

- one
  - inner
  + counted
- two
-

: Term
  its meaning
: Bare

|| Name | Size |
| tent | 2 kg |
| pegs |

${FENCE}
let x = 1;
${FENCE}

${FENCE} one line

"""
<b>raw</b>
"""

	A quote
	goes on.

--------------------
`;

test('a .t2t file reads as its header, headings with anchors, every mark, links and an image, nested lists, definitions, a table, code, raw words, a quote and a divider', () => {
  const { doc, notices } = fromTxt2tags(PAGE);
  assert.equal(validate(doc).ok, true, JSON.stringify(validate(doc)));
  assert.equal(doc.title, 'The Field Guide');
  assert.deepEqual(doc.meta, { author: 'Ada Writer', date: '2026-05-01' });
  assert.equal(strings(doc).some((s) => s.includes('%') || s.includes('target')), false, 'settings and comments are left out');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'image', 'heading', 'list', 'list', 'table', 'code', 'code', 'paragraph', 'blockquote', 'divider']);
  const [intro, para, image, steps, list, defs, table, area, one, raw, quote] = doc.blocks;
  assert.deepEqual(intro, { type: 'heading', level: 1, content: [t('Intro')], id: 'intro' });
  assert.deepEqual(para.content, [
    mark('strong', 'Bold'),
    t(', '),
    mark('em', 'italic'),
    t(', '),
    mark('underline', 'under'),
    t(', '),
    mark('strikethrough', 'gone'),
    t(' and '),
    { type: 'code', value: 'mono' },
    t('; a ** loose ** pair, '),
    link('http://x', 'http://x'),
    t(' stays. See '),
    link('https://example.com/a', 'the site'),
    t(' and '),
    link('https://example.com/b', 'https://example.com/b'),
    t('. or '),
    link('./notes.html', 'the notes'),
    t('.'),
  ]);
  assert.deepEqual(image, { type: 'image', src: 'map.png' });
  assert.deepEqual(steps, { type: 'heading', level: 2, content: [t('Steps')] });
  assert.deepEqual(list, {
    type: 'list',
    ordered: false,
    items: [{ content: [t('one')], children: [{ type: 'list', ordered: false, items: [[t('inner')]] }, { type: 'list', ordered: true, items: [[t('counted')]] }] }, [t('two')]],
  });
  assert.deepEqual(defs, { type: 'list', ordered: false, items: [[mark('strong', 'Term'), t(': its meaning')], [mark('strong', 'Bare')]] });
  assert.deepEqual(table, { type: 'table', head: [[t('Name')], [t('Size')]], rows: [[[t('tent')], [t('2 kg')]], [[t('pegs')], []]] });
  assert.deepEqual(area, { type: 'code', value: 'let x = 1;' });
  assert.deepEqual(one, { type: 'code', value: 'one line' });
  assert.deepEqual(raw.content, [t('<b>raw</b>')]);
  assert.deepEqual(quote.content, [t('A quote goes on.')]);
  assert.deepEqual(
    notices.map(({ code, importer, kind, count, path }) => ({ code, importer, kind, count, path })),
    [{ code: 'markup_kept_as_text', importer: 'txt2tags', kind: 'raw area', count: 1, path: '/blocks/9' }],
  );
});

test('an empty first line means no header; an empty item closes its list', () => {
  const { doc } = fromTxt2tags('\nNot a title\n\n- a\n-\n- b\n');
  assert.equal(doc.title, undefined);
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [t('Not a title')] },
    { type: 'list', ordered: false, items: [[t('a')]] },
    { type: 'list', ordered: false, items: [[t('b')]] },
  ]);
});

test('an unsafe address, or a link or image out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromTxt2tags('\n[bad javascript:alert(1)] [up ../secret] [root /etc/passwd] [../x.png] [/etc/x.png] [javascript:x.png]\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(strings(doc.blocks[0].content).join(''), 'bad up root [../x.png] [/etc/x.png] [javascript:x.png]');
});

test('{ } < > in the text stay text, as written', () => {
  const { doc } = fromTxt2tags('<b>{x}</b>\n<i>\n{d}\n\n= <i>{h}</i> =\n\nA { brace } and <script>alert(1)</script> and **<i>**.\n\n- <x> {y}\n');
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, '<b>{x}</b>');
  assert.deepEqual(doc.meta, { author: '<i>', date: '{d}' });
  assert.deepEqual(doc.blocks[0].content, [t('<i>{h}</i>')]);
  assert.deepEqual(doc.blocks[1].content, [t('A { brace } and <script>alert(1)</script> and '), mark('strong', '<i>'), t('.')]);
  assert.deepEqual(doc.blocks[2].items, [[t('<x> {y}')]]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.equal(doc.title, 'Packing List');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list']);
  assert.deepEqual(notices, []);
  assert.deepEqual(format.ends, ['t2t']);
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested list indents', `\n${Array.from({ length: 60_000 }, (_, i) => `${' '.repeat(i % 200)}- word`).join('\n')}`, { budget: 2_000_000 }, 'word'],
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
  for (const unit of ['**a ', '//a ', '__a ', '--a ', '``a ', '[a ', '[a.png ', 'http://. ', '```\n', '"""\n', '- a\n', ': a\n', '| a ', '\ta\n', '= a\n', '%\n']) {
    const { doc } = underBudget(1000, () => fromTxt2tags(`\n${unit.repeat(Math.ceil(300_000 / unit.length))}`));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '\n', '=', '= =', '====== x ======', '+', '-', ':', '|', '||', '```', '"""', '``` ', '""" ', '\t', '%', '[]', '[ ]', '****', '//', '[a b]', '\n= a =[]', '\n-\n-\n-']) {
    assert.equal(validate(fromTxt2tags(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
