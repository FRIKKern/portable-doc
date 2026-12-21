// SPDX-License-Identifier: Apache-2.0
// fromHaddock: Haddock markup reads as a doc, references are inline code with a notice per kind, addresses
// pass safeUrl and safeImageUrl, the words stay words, and hostile inputs end on the work meter's budget
// notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/haddock.js';
import { fromHaddock } from './haddock-import.js';
import { toHaddock } from './writers/haddock.js';

const t = (value) => ({ type: 'text', value });
const code = (value) => ({ type: 'code', value });
const strong = (value) => ({ type: 'strong', children: [t(value)] });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const PAGE = String.raw`= Guide

#usage#
== Usage

/Lazy/ and __strict__ with @mono@, not and/or nor me@home; \/kept\/ as written.
See 'foldr', 'Data.List.map', '(<>)', "Data.Map", "Data.Map#v:insert" and it's fine.
Read <https://hackage.haskell.org/ Hackage>, [the guide](https://example.com/g) and https://example.com/a.
<<images/map.png The map>>
![Logo](logo.png)

* one
    - inner
* two

(1) first
(2) second

1. third

[lazy]: put off until needed
[strict]:

> main :: IO ()
> main = pure ()

@
f x = x
@

>>> 1 + 1
2

prop> reverse (reverse xs) == xs

Inline \(x^2\) maths.

\[ \sum_i x_i \]
`;

test('a .haddock file reads as headings, every mark, references, both link and image forms, each list kind, code, an example, maths and an anchor', () => {
  const { doc, notices } = fromHaddock(PAGE);
  assert.equal(validate(doc).ok, true, JSON.stringify(validate(doc)));
  assert.equal(doc.title, 'Guide');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'image', 'image', 'list', 'list', 'list', 'list', 'code', 'code', 'code', 'code', 'paragraph', 'equation']);
  const [heading, para, image, logo, bullets, numbered, dotted, defs, bird, at, example, prop, inlineMaths, display] = doc.blocks;
  assert.deepEqual(heading, { type: 'heading', level: 2, content: [t('Usage')], id: 'usage' });
  assert.deepEqual(para.content, [
    { type: 'em', children: [t('Lazy')] },
    t(' and '),
    strong('strict'),
    t(' with '),
    code('mono'),
    t(', not and/or nor me@home; /kept/ as written. See '),
    code('foldr'),
    t(', '),
    code('Data.List.map'),
    t(', '),
    code('(<>)'),
    t(', '),
    code('Data.Map'),
    t(', '),
    code('Data.Map#v:insert'),
    t(" and it's fine. Read "),
    { type: 'link', href: 'https://hackage.haskell.org/', children: [t('Hackage')] },
    t(', '),
    { type: 'link', href: 'https://example.com/g', children: [t('the guide')] },
    t(' and '),
    { type: 'link', href: 'https://example.com/a', children: [t('https://example.com/a')] },
    t('.'),
  ]);
  assert.deepEqual(image, { type: 'image', src: 'images/map.png', alt: 'The map' });
  assert.deepEqual(logo, { type: 'image', src: 'logo.png', alt: 'Logo' });
  assert.deepEqual(bullets, { type: 'list', ordered: false, items: [{ content: [t('one')], children: [{ type: 'list', ordered: false, items: [[t('inner')]] }] }, [t('two')]] });
  assert.deepEqual(numbered, { type: 'list', ordered: true, items: [[t('first')], [t('second')]] });
  assert.deepEqual(dotted, { type: 'list', ordered: true, items: [[t('third')]] });
  assert.deepEqual(defs, { type: 'list', ordered: false, items: [[strong('lazy'), t(': put off until needed')], [strong('strict')]] });
  assert.deepEqual(bird, { type: 'code', value: 'main :: IO ()\nmain = pure ()', lang: 'haskell' });
  assert.deepEqual(at, { type: 'code', value: 'f x = x', lang: 'haskell' });
  assert.deepEqual(example, { type: 'code', value: '>>> 1 + 1\n2', lang: 'haskell-repl' });
  assert.deepEqual(prop, { type: 'code', value: 'prop> reverse (reverse xs) == xs', lang: 'haskell' });
  assert.deepEqual(inlineMaths.content, [t('Inline '), code('x^2'), t(' maths.')]);
  assert.deepEqual(display, { type: 'equation', tex: '\\sum_i x_i', display: true });
  assert.deepEqual(
    notices.map(({ code: c, importer, kind, count, path }) => ({ c, importer, kind, count, path })),
    [
      { c: 'markup_kept_as_text', importer: 'haddock', kind: 'identifier', count: 3, path: '/blocks/1' },
      { c: 'markup_kept_as_text', importer: 'haddock', kind: 'module', count: 1, path: '/blocks/1' },
      { c: 'markup_kept_as_text', importer: 'haddock', kind: 'module anchor', count: 1, path: '/blocks/1' },
    ],
  );
});

test('an unsafe address, or a link or image out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromHaddock('<javascript:alert(1) bad> [up](../secret) [root](/etc/passwd) <<../x.png out>> ![abs](/etc/x.png) <<javascript:x.png js>>\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(strings(doc.blocks[0].content).join(''), 'bad up root out abs js');
});

test('{ } < > in the text stay text, as written', () => {
  const { doc } = fromHaddock('= <b>{x}</b>\n\n== <i>{h}</i>\n\nA { brace } and <script>alert(1)</script> and __<i>__.\n\n* <x> {y}\n');
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, '<b>{x}</b>');
  assert.deepEqual(doc.blocks[0].content, [t('<i>{h}</i>')]);
  assert.deepEqual(doc.blocks[1].content, [t('A { brace } and <script>alert(1)</script> and '), strong('<i>'), t('.')]);
  assert.deepEqual(doc.blocks[2].items, [[t('<x> {y}')]]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['paragraph', 'list', 'code']);
  assert.deepEqual(notices.map((n) => [n.kind, n.path]), [['identifier', '/blocks/0'], ['module', '/blocks/0']]);
  assert.deepEqual(format.ends, ['haddock']);
});

test('an ordered list starts at its first item\'s number, so the start toHaddock writes reads back', () => {
  const list = { type: 'list', ordered: true, start: 3, items: [[t('three')], [t('four')]] };
  const written = toHaddock({ blocks: [list] });
  assert.equal(written, '(3) three\n(4) four\n');
  assert.deepEqual(fromHaddock(written).doc.blocks, [list]);
  assert.deepEqual(fromHaddock('7. seven\n8. eight').doc.blocks, [{ type: 'list', ordered: true, start: 7, items: [[t('seven')], [t('eight')]] }]);
  assert.deepEqual(fromHaddock('(0) zero').doc.blocks, [{ type: 'list', ordered: true, start: 0, items: [[t('zero')]] }]);
  // A nested ordered list starts at its own first number; a list from (1), and a bullet list, have no start.
  const nested = { type: 'list', ordered: false, items: [{ content: [t('steps')], children: [{ type: 'list', ordered: true, start: 5, items: [[t('five')], [t('six')]] }] }] };
  assert.deepEqual(fromHaddock(toHaddock({ blocks: [nested] })).doc.blocks, [nested]);
  assert.deepEqual(fromHaddock('(1) one\n(2) two\n\n* a').doc.blocks, [
    { type: 'list', ordered: true, items: [[t('one')], [t('two')]] },
    { type: 'list', ordered: false, items: [[t('a')]] },
  ]);
  // A number past what an integer holds exactly gives no start; the list still reads.
  const huge = fromHaddock('(99999999999999999999) big').doc;
  assert.deepEqual(huge.blocks, [{ type: 'list', ordered: true, items: [[t('big')]] }]);
  assert.equal(validate(huge).ok, true);
  // Long numbers and many numbered lines read in linear time.
  for (const input of [`(${'9'.repeat(300_000)}) a`, `${'9'.repeat(300_000)}. a`, '(12345) a\n'.repeat(30_000)]) {
    const { doc } = underBudget(1000, () => fromHaddock(input));
    assert.equal(validate(doc).ok, true);
    assert.equal(doc.blocks[0].type, 'list');
  }
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested list items', Array.from({ length: 60_000 }, (_, i) => `${' '.repeat(i % 200)}* word`).join('\n'), { budget: 2_000_000 }, 'word'],
    ['100,000 unclosed / runs', `${'/word '.repeat(50_000)}\n\n${'/word\n\n'.repeat(50_000)}`, { budget: 500_000 }, 'word'],
    ['an unclosed @ block of 1 MB', `@\n${'some code here\n'.repeat(70_000)}`, { budget: 500_000 }, 'some code here'],
  ];
  for (const [what, input, limits, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromHaddock(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc).join(' ').includes(word), what);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ['/a ', '__a ', '@a ', "'a", '"A', '<a ', '<<a ', '[a ', '[a](', '![a](', '\\(a ', '\\[a ', '#a ', 'http://. ', '@\n', '> a\n', '>>> a\n', '* /a\n', '[a]: /a\n', '\\']) {
    const { doc } = underBudget(1000, () => fromHaddock(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '=', '= ', '======= x', '*', '-', '(1)', '1.', '[]:', '[a]:', '@', '@\n@', '>', '>>>', 'prop>', '##', '#a#', '\\', '\\(', '\\[\\]', "''", '""', '<>', '<<>>', '[](x)', '![]()', '/ /', '____']) {
    assert.equal(validate(fromHaddock(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
