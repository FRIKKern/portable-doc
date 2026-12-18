// SPDX-License-Identifier: Apache-2.0
// fromMoinMoin: a MoinMoin 1.9 page reads as a doc, its addresses pass safeUrl and safeImageUrl, the
// words of the page stay words, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { format } from './formats/moinmoin.js';
import { fromMoinMoin } from './moinmoin-import.js';

const t = (value) => ({ type: 'text', value });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);
const plainOf = (b) => strings(b.content).join('');

const PAGE = `#pragma section-numbers off
#format wiki
## a comment
= Field guide =

<<TableOfContents(2)>>

== Set up ==

'''Bold ''and italic'' done''' and [[https://example.com/b|the site]], [[Camp Site]], https://example.com/a.
{{attachment:map.png|The map}}

 * one
  * two
  1. three
 * four

||'''Name'''||'''Count'''||
||beans||<-2>[[Pack|4]]||||

{{{#!python
print("{x}")
}}}

----

__under__ ^up^ ,,down,, \`mono\` {{{inline}}} --(gone)-- <<Include(Other)>> <<Include(Again)>>
`;

test('a MoinMoin page reads as a title, a toc, headings, marks, links, an image, nested lists, a table, code and a divider', () => {
  const { doc, notices } = fromMoinMoin(PAGE);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['toc', 'heading', 'paragraph', 'image', 'list', 'table', 'code', 'divider', 'paragraph']);
  const [toc, heading, para, image, list, table, code, , marks] = doc.blocks;
  assert.deepEqual(toc, { type: 'toc', depth: 2 });
  assert.deepEqual(heading, { type: 'heading', level: 2, content: [t('Set up')] });
  assert.deepEqual(para.content, [
    { type: 'strong', children: [t('Bold '), { type: 'em', children: [t('and italic')] }, t(' done')] },
    t(' and '),
    { type: 'link', href: 'https://example.com/b', children: [t('the site')] },
    t(', '),
    { type: 'link', href: './camp-site.json', children: [t('Camp Site')] },
    t(', '),
    { type: 'link', href: 'https://example.com/a', children: [t('https://example.com/a')] },
    t('.'),
  ]);
  assert.deepEqual(image, { type: 'image', src: 'map.png', alt: 'The map' });
  assert.equal(list.ordered, false);
  assert.deepEqual(list.items.map((i) => (Array.isArray(i) ? i : i.content)), [[t('one')], [t('four')]]);
  assert.deepEqual(list.items[0].children.map((l) => [l.ordered, l.items]), [[false, [[t('two')]]], [true, [[t('three')]]]]);
  assert.deepEqual(table, { type: 'table', rows: [[[{ type: 'strong', children: [t('Name')] }], [{ type: 'strong', children: [t('Count')] }]], [[t('beans')], [{ type: 'link', href: './pack.json', children: [t('4')] }]]] });
  assert.deepEqual(code, { type: 'code', value: 'print("{x}")', lang: 'python' });
  assert.deepEqual(marks.content.filter((n) => n.type !== 'text' || n.marks), [
    { type: 'underline', children: [t('under')] },
    { type: 'text', value: 'up', marks: ['sup'] },
    { type: 'text', value: 'down', marks: ['sub'] },
    { type: 'code', value: 'mono' },
    { type: 'code', value: 'inline' },
    { type: 'strikethrough', children: [t('gone')] },
  ]);
  assert.ok(plainOf(marks).endsWith('Include Other Include Again'), 'a macro keeps its words');
  assert.equal(JSON.stringify(doc).includes('pragma'), false, '#pragma, #format and ## lines are left out');
  assert.equal(JSON.stringify(doc).includes('comment'), false);
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.kind, n.count]), [
    ['moin_table_markup_dropped', 'moinmoin', undefined, 2],
    ['markup_kept_as_text', 'moinmoin', 'Include', 2],
  ]);
});

test('an unsafe address, or a page or image out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromMoinMoin('[[javascript:alert(1)|bad]] [[attachment:../secret.pdf|up]] {{attachment:../x.png|out}} {{/etc/x.png|root}} {{javascript:x.png|js}}\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(plainOf(doc.blocks[0]), 'bad up out root js');
});

test('{ } < > in the page stay text, as written', () => {
  const { doc } = fromMoinMoin("= <b>{x}</b> =\n\nA { brace } and <script>alert(1)</script> and '''<i>'''.\n\n||<x>||{y}||\n");
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, '<b>{x}</b>');
  assert.deepEqual(doc.blocks[0].content, [t('A { brace } and <script>alert(1)</script> and '), { type: 'strong', children: [t('<i>')] }, t('.')]);
  assert.ok(strings(doc.blocks[1]).includes('{y}'));
});

test('a ! before a CamelCase word is its escape and is left out; any other ! stays', () => {
  const { doc } = fromMoinMoin('See !WikiWord, !!FieldGuide, x!WikiWord; ! !Camel !lowerCase a!b [[Camp Site|!CampSite]]\n');
  const [words, campSite] = doc.blocks[0].content;
  assert.equal(words.value, 'See WikiWord, !FieldGuide, x!WikiWord; ! !Camel !lowerCase a!b ');
  assert.deepEqual(campSite, { type: 'link', href: './camp-site.json', children: [t('CampSite')] });
  assert.deepEqual(fromMoinMoin('`!WikiWord` {{{!WikiWord}}}\n').doc.blocks[0].content.map((n) => n.value), ['!WikiWord', ' ', '!WikiWord']);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['paragraph', 'list']);
  assert.deepEqual(format.ends, ['moin']);
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested list indents', `${' '.repeat(60_000)}* top\n${Array.from({ length: 60_000 }, (_, i) => `${' '.repeat(1 + (i % 100))}* word`).join('\n')}`, { budget: 2_000_000 }, 'word'],
    ["100,000 unclosed ''' runs", `${"'''word ".repeat(50_000)}\n\n${"'''word\n\n".repeat(50_000)}`, { budget: 500_000 }, 'word'],
    ['an unclosed {{{ of 1 MB', `{{{\n${'some code here\n'.repeat(70_000)}`, { budget: 500_000 }, 'some code here'],
  ];
  for (const [what, input, limits, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromMoinMoin(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc).join(' ').includes(word), what);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ["''a ", "'''a ", '[[a ', '{{a ', '{{{a ', '<<a ', '^a ', '`a ', '--(a ', 'http:// ', '||[[', '||{{{', '{{{\n', ' * __a\n', "'", '!', '!AbCd', '!Ab', '[[a|http://b/!AbCd__ ', '_http://b/!AbCd ', '__http://b/__']) {
    const { doc } = underBudget(1000, () => fromMoinMoin(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '=', '= =', '====== x ======', ' *', ' 1.', '||', '||||', '{{{', '}}}', '[[]]', '[[|]]', '{{}}', '{{|}}', '<<>>', '<<TableOfContents(9)>>', '----', "''", "'''''", 'http://', '[[#]]', '#', '##']) {
    assert.equal(validate(fromMoinMoin(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
