// SPDX-License-Identifier: Apache-2.0
// fromCreole: a WikiCreole 1.0 page reads as a doc, every shared case toCreole writes reads back with its
// words, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { toCreole } from './creole.js';
import { fromCreole } from './creole-import.js';
import { format } from './formats/creole.js';

const t = (value) => ({ type: 'text', value });
const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const PAGE = `= Field guide

== Set up ==

**Bold //and italic http://example.com/a// done** and [[https://example.com/b|the site]], [[Camp Site]].
Line one\\\\ line two ~** stays ~~ and {{{x**y}}} too.

{{./img/map.png|The map}}

* one
** two
*# three
# first

|= Name |= Count |
| beans | [[Pack|4]] |

{{{
first();
 }}}
}}}

----

__under__ ^^up^^ ,,down,, ##mono## <<TableOfContents>> <<TableOfContents depth=2>>
`;

test('a Creole page reads as a title, headings, marks, links, an image, nested lists, a table, code and a divider', () => {
  const { doc, notices } = fromCreole(PAGE);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'image', 'list', 'list', 'table', 'code', 'divider', 'paragraph']);
  const [heading, para, image, bullets, numbers, table, code, , marks] = doc.blocks;
  assert.deepEqual(heading, { type: 'heading', level: 2, content: [t('Set up')] });
  assert.deepEqual(para.content[0], { type: 'strong', children: [t('Bold '), { type: 'em', children: [t('and italic '), { type: 'link', href: 'http://example.com/a', children: [t('http://example.com/a')] }] }, t(' done')] });
  assert.deepEqual(para.content.slice(1, 5), [
    t(' and '),
    { type: 'link', href: 'https://example.com/b', children: [t('the site')] },
    t(', '),
    { type: 'link', href: './Camp%20Site.json', children: [t('Camp Site')] },
  ]);
  assert.deepEqual(para.content.slice(5), [t('. Line one\nline two ** stays ~ and '), { type: 'code', value: 'x**y' }, t(' too.')]);
  assert.deepEqual(image, { type: 'image', src: './img/map.png', alt: 'The map' });
  assert.deepEqual(bullets.items[0].content, [t('one')]);
  assert.deepEqual(bullets.items[0].children.map((l) => [l.ordered, l.items]), [[false, [[t('two')]]], [true, [[t('three')]]]]);
  assert.deepEqual(numbers, { type: 'list', ordered: true, items: [[t('first')]] });
  assert.deepEqual(table, { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('beans')], [{ type: 'link', href: './Pack.json', children: [t('4')] }]]] });
  assert.deepEqual(code, { type: 'code', value: 'first();\n}}}' });
  assert.deepEqual(marks.content.filter((n) => n.type !== 'text' || n.marks), [
    { type: 'underline', children: [t('under')] },
    { type: 'text', value: 'up', marks: ['sup'] },
    { type: 'text', value: 'down', marks: ['sub'] },
    { type: 'code', value: 'mono' },
  ]);
  assert.ok(plainOf(marks).endsWith('TableOfContents TableOfContents depth=2'), 'a plugin keeps its words');
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.kind, n.count, n.line]), [['markup_kept_as_text', 'creole', 'TableOfContents', 2, 25]]);
});
const plainOf = (b) => strings(b.content).join('');

test('an unsafe address, or a page or image out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromCreole('[[javascript:alert(1)|bad]] [[../secret|up]] {{../x.png|out}} {{/etc/x.png|root}} {{javascript:x.png|js}}\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(plainOf(doc.blocks[0]), 'bad up out root js');
});

test('words ending in ~ keep their mark, link or code: ~~ before a closer is an escaped ~, not an escaped closer', () => {
  const para = (content) => fromCreole(toCreole({ blocks: [{ type: 'paragraph', content }] })).doc.blocks;
  const one = (value, marks) => para([{ type: 'text', value, marks }]);
  assert.deepEqual(one('a~', ['italic']), [{ type: 'paragraph', content: [{ type: 'em', children: [t('a~')] }] }]);
  assert.deepEqual(one('x~~', ['bold']), [{ type: 'paragraph', content: [{ type: 'strong', children: [t('x~~')] }] }]);
  assert.deepEqual(one('a~', ['sup']), [{ type: 'paragraph', content: [{ type: 'text', value: 'a~', marks: ['sup'] }] }]);
  assert.deepEqual(one('go ~', [{ type: 'link', attrs: { href: 'https://example.com/' } }]), [{ type: 'paragraph', content: [{ type: 'link', href: 'https://example.com/', children: [t('go ~')] }] }]);
  // {{{ }}} holds its words as written: a ~ there escapes nothing.
  assert.deepEqual(one('a~', ['code']), [{ type: 'paragraph', content: [{ type: 'code', value: 'a~' }] }]);
  // An odd run still escapes the closer.
  assert.deepEqual(fromCreole('//a~~~// b').doc.blocks, [{ type: 'paragraph', content: [t('//a~// b')] }]);
});

test("a heading's closing = run goes after an even ~ run, and keeps one = after an odd one, which escapes it", () => {
  const heading = (s) => fromCreole(`p\n\n${s}\n`).doc.blocks[1];
  for (const [creole, words] of [['= a~=', 'a='], ['= a~~=', 'a~'], ['= a~~~=', 'a~='], ['= a~~~~=', 'a~~'], ['== a~~===', 'a~'], ['== a~===', 'a='], ['= ~~=', '~'], ['= ~=', '='], ['= a~~ =', 'a~'], ['= a~~', 'a~']]) {
    assert.deepEqual(heading(creole)?.content, [t(words)], creole);
  }
  // Every one of them as toCreole writes it reads back with its words.
  for (const words of ['a~', 'a~~', 'a=', 'a~=', '~', '=', 'a~==']) {
    assert.deepEqual(fromCreole(toCreole({ blocks: [{ type: 'paragraph', content: [t('p')] }, { type: 'heading', level: 2, content: [t(words)] }] })).doc.blocks[1].content, [t(words)], words);
  }
});

test("words ending in : keep their italics, before or inside them, and an address's // is still never italic", () => {
  const para = (content) => fromCreole(toCreole({ blocks: [{ type: 'paragraph', content }] })).doc.blocks[0].content;
  assert.deepEqual(para([{ type: 'text', value: 'Note:', marks: ['italic'] }, t(' then')]), [{ type: 'em', children: [t('Note:')] }, t(' then')]);
  assert.deepEqual(para([t('see:'), { type: 'text', value: 'this', marks: ['italic'] }]), [t('see:'), { type: 'em', children: [t('this')] }]);
  assert.deepEqual(fromCreole('a //b~:// c\n').doc.blocks[0].content, [t('a '), { type: 'em', children: [t('b:')] }, t(' c')]);
  // An even ~ run is an escaped ~, so the : and the // after it stay an address's.
  assert.deepEqual(fromCreole('//a~~:// b\n').doc.blocks[0].content, [t('//a~:// b')]);
  assert.deepEqual(fromCreole('//go to http://x.io// now\n').doc.blocks[0].content, [{ type: 'em', children: [t('go to '), { type: 'link', href: 'http://x.io', children: [t('http://x.io')] }] }, t(' now')]);
});

test('a table cell ends a [[ ]], {{ }} or << >> where a paragraph does: an escaped closer keeps it open past a |', () => {
  const cell = (s) => fromCreole(`|${s}|x|\n`).doc.blocks[0].rows[0];
  const para = (s) => fromCreole(`${s}\n`).doc.blocks[0];
  assert.deepEqual(cell('[[a|x~]]|y]]'), [para('[[a|x~]]|y]]').content, [t('x')]]);
  assert.deepEqual(cell('<<p x~>>|y>>'), [para('<<p x~>>|y>>').content, [t('x')]]);
  assert.deepEqual(cell('{{a.png|x~}}|y}}'), [[t('x}}|y')], [t('x')]]);
  // An even ~ run before the closer is an escaped ~: the pair ends there, as in a paragraph.
  assert.deepEqual(cell('[[a|x~~]]|y'), [[{ type: 'link', href: './a.json', children: [t('x~')] }], [t('y')], [t('x')]]);
  // {{{ }}} holds its words as written: a ~ there escapes nothing.
  assert.deepEqual(cell('{{{a~}}}|y'), [[{ type: 'code', value: 'a~' }], [t('y')], [t('x')]]);
  // A {{{ with no }}} is as written, all three {: the {{ in it opens nothing, so the | still parts the cells.
  assert.deepEqual(cell('{{{a~}}|b}}'), [[t('{{{a}}')], [t('b}}')], [t('x')]]);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['paragraph', 'list']);
  assert.deepEqual(format.ends, ['creole']);
});

test('every shared case written by toCreole imports back with every word the Creole holds', async () => {
  let seen = 0;
  for (const { name, blocks } of await fixtureCases()) {
    seen++;
    const out = toCreole({ blocks });
    const written = new Set(wordsIn(out));
    const { doc } = fromCreole(out);
    assert.equal(validate(doc).ok, true, name);
    const back = new Set(wordsIn(strings(doc).join(' ')));
    const lost = [...new Set(wordsIn(strings(blocks).join(' ')))].filter((w) => written.has(w) && !back.has(w));
    assert.deepEqual(lost, [], name);
  }
  assert.ok(seen > 100, 'no shared cases');
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested list markers', `* top\n${'*'.repeat(60_000)} word\n${Array.from({ length: 60_000 }, (_, i) => `${'*'.repeat(1 + (i % 100))} word`).join('\n')}`, undefined, 'word'],
    ['100,000 unclosed ** runs', `${'**word '.repeat(50_000)}\n\n${'**word\n\n'.repeat(50_000)}`, { budget: 500_000 }, 'word'],
    ['an unclosed {{{ of 1 MB', `{{{\n${'some code here\n'.repeat(70_000)}`, { budget: 500_000 }, 'some code here'],
    ['an unclosed inline {{{ of 1 MB', `a {{{${' word'.repeat(200_000)}`, { budget: 500_000 }, 'word'],
  ];
  for (const [what, input, limits, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromCreole(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc).join(' ').includes(word), what);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ['**a ', '//a ', '[[a ', '{{a ', '{{{a ', '<<a ', '~', 'http:// ', '|[[', '|{{{', '{{{\n', '* **a\n', '~://', '//a~:// ', '|[[~]]', '|<<~>>', '=~', '= a~~=\n']) {
    const { doc } = underBudget(1000, () => fromCreole(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '=', '= =', '=======', '*', '#', '|', '|=', '||', '{{{', '}}}', '[[]]', '[[|]]', '{{}}', '{{|}}', '<<>>', '~', '\\\\', '----', '**', '////', 'http://', '[[#]]', '~http://x.com']) {
    assert.equal(validate(fromCreole(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
