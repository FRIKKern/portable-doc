// SPDX-License-Identifier: Apache-2.0
// fromTxt2tags: txt2tags source reads as a doc with its header as meta, raw areas are text with a notice,
// addresses pass safeUrl and safeImageUrl, the words stay words, and hostile inputs end on the work meter's
// budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/txt2tags.js';
import { fromTxt2tags } from './txt2tags-import.js';

const t = (value) => ({ type: 'text', value });
const mark = (type, value) => ({ type, children: [t(value)] });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const PAGE = `Packing Guide
A. Walker
2026-12-01

%!target: html
%!options: --toc
% a comment, left out

%%%
a comment area
%%%

= Gear =[gear]

++ Water ++

Pack **water**, //maps//, __boots__, --sand-- and \`\`mono\`\`.
See [the trail http://example.com/t], http://example.com/a and [up ../secret].
[images/map.png]

- tent
  - poles
  - pegs
- stove
-

+ first
+ second

: Lazy
put off until needed
: Strict
now

|| Item | Weight |
| tent | 2 kg |
| stove | 1 kg |

\`\`\`
make pack
\`\`\`

\`\`\` one = line

"""
<b>raw</b>
"""

\tA quote that
\tspans lines.

--------------------
`;

test('a .t2t file reads as its header, headings with anchors, every mark, links, an image, each list kind, a table, code, a raw area, a quote and a divider', () => {
  const { doc, notices } = fromTxt2tags(PAGE);
  assert.equal(validate(doc).ok, true, JSON.stringify(validate(doc)));
  assert.equal(doc.title, 'Packing Guide');
  assert.deepEqual(doc.meta, { author: 'A. Walker', date: '2026-12-01' });
  assert.equal(strings(doc).join(' ').includes('comment'), false, 'comments and settings are left out');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'heading', 'paragraph', 'image', 'list', 'list', 'list', 'table', 'code', 'code', 'paragraph', 'blockquote', 'divider']);
  const [gear, water, para, image, bullets, numbered, defs, table, area, line, raw, quote] = doc.blocks;
  assert.deepEqual(gear, { type: 'heading', level: 1, content: [t('Gear')], id: 'gear' });
  assert.deepEqual(water, { type: 'heading', level: 2, content: [t('Water')] });
  assert.deepEqual(para.content, [
    t('Pack '),
    mark('strong', 'water'),
    t(', '),
    mark('em', 'maps'),
    t(', '),
    mark('underline', 'boots'),
    t(', '),
    mark('strikethrough', 'sand'),
    t(' and '),
    { type: 'code', value: 'mono' },
    t('. See '),
    { type: 'link', href: 'http://example.com/t', children: [t('the trail')] },
    t(', '),
    { type: 'link', href: 'http://example.com/a', children: [t('http://example.com/a')] },
    t(' and up.'),
  ]);
  assert.deepEqual(image, { type: 'image', src: 'images/map.png' });
  assert.deepEqual(bullets, { type: 'list', ordered: false, items: [{ content: [t('tent')], children: [{ type: 'list', ordered: false, items: [[t('poles')], [t('pegs')]] }] }, [t('stove')]] });
  assert.deepEqual(numbered, { type: 'list', ordered: true, items: [[t('first')], [t('second')]] });
  assert.deepEqual(defs.items, [[mark('strong', 'Lazy'), t(': put off until needed')], [mark('strong', 'Strict'), t(': now')]]);
  assert.deepEqual(table, { type: 'table', head: [[t('Item')], [t('Weight')]], rows: [[[t('tent')], [t('2 kg')]], [[t('stove')], [t('1 kg')]]] });
  assert.deepEqual(area, { type: 'code', value: 'make pack' });
  assert.deepEqual(line, { type: 'code', value: 'one = line' });
  assert.deepEqual(raw.content, [t('<b>raw</b>')]);
  assert.deepEqual(quote.content, [t('A quote that spans lines.')]);
  assert.deepEqual(
    notices.map(({ code, importer, kind, count, path, line: at }) => ({ code, importer, kind, count, path, at })),
    [{ code: 'markup_kept_as_text', importer: 'txt2tags', kind: 'raw', count: 1, path: '/blocks/10', at: 45 }],
  );
});

test('a first line left empty means no header: the first lines are the body', () => {
  const { doc } = fromTxt2tags('\n= Only =\nWords\n');
  assert.equal(doc.title, undefined);
  assert.equal(doc.meta, undefined);
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph']);
});

test('an unsafe address, or a link or image out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromTxt2tags('\n[bad javascript:alert(1)] [up ../secret] [root /etc/passwd] [../x.png] [/etc/x.png] [javascript:x.png]\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(strings(doc.blocks[0].content).join('').includes('bad up root'), true);
});

test('{ } < > in the text stay text, as written', () => {
  const { doc } = fromTxt2tags('<b>{x}</b>\n<i>{a}</i>\n\n== <i>{h}</i> ==\n\nA { brace } and <script>alert(1)</script> and **<i>**.\n\n- <x> {y}\n\n| {c} | <d> |\n');
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, '<b>{x}</b>');
  assert.deepEqual(doc.meta, { author: '<i>{a}</i>' });
  assert.deepEqual(doc.blocks[0].content, [t('<i>{h}</i>')]);
  assert.deepEqual(doc.blocks[1].content, [t('A { brace } and <script>alert(1)</script> and '), mark('strong', '<i>'), t('.')]);
  assert.deepEqual(doc.blocks[2].items, [[t('<x> {y}')]]);
  assert.deepEqual(doc.blocks[3].rows, [[[t('{c}')], [t('<d>')]]]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.equal(doc.title, 'Packing list');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list']);
  assert.equal(doc.blocks[0].id, 'gear');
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
  for (const unit of ['**a ', '//a ', '__a ', '--a ', '``a ', '[a ', '[a b', 'http://. ', '```\n', '"""\n', '%%%\n', '\ta\n', '- a\n', '| a\n', '= a\n', '=a=[', '[']) {
    const { doc } = underBudget(1000, () => fromTxt2tags(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '\n', '=', '\n= =', '\n====== x ======', '\n-', '\n+', '\n:', '\n: ', '\n||', '\n|', '\n```', '\n"""', "\n'''", '\n%%%', '\n[]', '\n[ ]', '\n****', '\n\t', 'a\nb\nc\n- \n  -\n-']) {
    assert.equal(validate(fromTxt2tags(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
