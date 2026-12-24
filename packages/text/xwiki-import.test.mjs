// SPDX-License-Identifier: Apache-2.0
// fromXWiki: an XWiki 2.1 page reads as a doc, its addresses pass safeUrl and safeImageUrl, script macros
// stay plain text, the words of the page stay words, and hostile inputs end on the work meter's budget
// notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { format } from './formats/xwiki.js';
import { fromXWiki } from './xwiki-import.js';

const t = (value) => ({ type: 'text', value });
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);
const plainOf = (b) => strings(b.content).join('');

const PAGE = `= Field guide =

{{toc/}}

== Set up ==

**Bold //and italic// done** and [[the site>>https://example.com/b]], [[Camp.Site]], [[Main.WebHome]], https://example.com/a.
[[image:map.png||alt="The map"]]

* one
** two
*1. three
* four

|= Name |= Count
| beans | [[4>>Pack||anchor="HTop"]]

> said once
>> said twice

{{code language="Python"}}
print("{x}")
{{/code}}

----

{{info}}
Mind the **tide**.

* a
{{/info}}

{{warning title="Heads up"}}Low water{{/warning}}

{{groovy}}
println "**hi** {{x}}"
{{/groovy}}

__under__ --gone-- ##mono## ^^up^^ ,,down,, {{{verbatim}}} ~**not bold~** {{include reference="A.B"/}}
`;

test('an XWiki page reads as a title, a toc, headings, marks, links, an image, nested lists, a table, a quote, code, a divider and callouts', () => {
  const { doc, notices } = fromXWiki(PAGE);
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['toc', 'heading', 'paragraph', 'image', 'list', 'table', 'blockquote', 'code', 'divider', 'callout', 'callout', 'paragraph', 'paragraph']);
  const [toc, heading, para, image, list, table, quote, code, , info, warning, groovy, marks] = doc.blocks;
  assert.deepEqual(toc, { type: 'toc' });
  assert.deepEqual(heading, { type: 'heading', level: 2, content: [t('Set up')] });
  assert.deepEqual(para.content, [
    { type: 'strong', children: [t('Bold '), { type: 'em', children: [t('and italic')] }, t(' done')] },
    t(' and '),
    { type: 'link', href: 'https://example.com/b', children: [t('the site')] },
    t(', '),
    { type: 'link', href: './site.json', children: [t('Camp.Site')] },
    t(', '),
    { type: 'link', href: './main.json', children: [t('Main.WebHome')] },
    t(', '),
    { type: 'link', href: 'https://example.com/a', children: [t('https://example.com/a')] },
    t('.'),
  ]);
  assert.deepEqual(image, { type: 'image', src: 'map.png', alt: 'The map' });
  assert.equal(list.ordered, false);
  assert.deepEqual(list.items.map((i) => (Array.isArray(i) ? i : i.content)), [[t('one')], [t('four')]]);
  assert.deepEqual(list.items[0].children.map((l) => [l.ordered, l.items]), [[false, [[t('two')]]], [true, [[t('three')]]]]);
  assert.deepEqual(table, { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('beans')], [{ type: 'link', href: './pack.json#top', children: [t('4')] }]]] });
  assert.deepEqual(quote, { type: 'blockquote', content: [t('said once\nsaid twice')] });
  assert.deepEqual(code, { type: 'code', value: 'print("{x}")', lang: 'python' });
  assert.deepEqual(info, { type: 'callout', tone: 'info', content: [t('Mind the '), { type: 'strong', children: [t('tide')] }, t('.')], slots: { body: [{ type: 'list', ordered: false, items: [[t('a')]] }] } });
  assert.deepEqual(warning, { type: 'callout', tone: 'warning', title: 'Heads up', content: [t('Low water')] });
  assert.deepEqual(groovy, { type: 'paragraph', content: [t('println "**hi** {{x}}"')] }, 'a script body stays plain text');
  assert.deepEqual(marks.content.filter((n) => n.type !== 'text' || n.marks), [
    { type: 'underline', children: [t('under')] },
    { type: 'strikethrough', children: [t('gone')] },
    { type: 'code', value: 'mono' },
    { type: 'text', value: 'up', marks: ['sup'] },
    { type: 'text', value: 'down', marks: ['sub'] },
    { type: 'code', value: 'verbatim' },
  ]);
  assert.ok(plainOf(marks).endsWith(' **not bold** A.B'), 'a ~ escapes, and a macro keeps its words');
  assert.deepEqual(notices.map((n) => [n.code, n.importer, n.kind, n.count]), [
    ['markup_kept_as_text', 'xwiki', 'groovy', 1],
    ['markup_kept_as_text', 'xwiki', 'include', 1],
  ]);
});

test('{{error}} is a danger callout, and an unknown macro body keeps its words', () => {
  const { doc, notices } = fromXWiki('{{error}}Broken{{/error}}\n\n{{box}}\nBoxed **words**\n{{/box}}\n\n{{velocity}}#set($x = 1){{/velocity}}\n');
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(doc.blocks, [
    { type: 'callout', tone: 'danger', content: [t('Broken')] },
    { type: 'paragraph', content: [t('Boxed '), { type: 'strong', children: [t('words')] }] },
    { type: 'paragraph', content: [t('#set($x = 1)')] },
  ]);
  assert.deepEqual(notices.map((n) => n.kind), ['box', 'velocity']);
});

test('an unsafe address, or an image or file out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromXWiki('[[bad>>javascript:alert(1)]] [[up>>attach:../secret.pdf]] [[image:../x.png||alt="out"]] [[image:/etc/x.png||alt="root"]] [[image:javascript:x.png||alt="js"]]\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(plainOf(doc.blocks[0]), 'bad up out root js');
});

test('{ } < > in the page stay text, as written', () => {
  const { doc } = fromXWiki('= <b>{x}</b> =\n\nA { brace } and <script>alert(1)</script> and **<i>**.\n\n| <x> | {y}\n\n{{html}}<img src=x onerror=alert(1)>{{/html}}\n');
  assert.equal(validate(doc).ok, true);
  assert.equal(doc.title, '<b>{x}</b>');
  assert.deepEqual(doc.blocks[0].content, [t('A { brace } and <script>alert(1)</script> and '), { type: 'strong', children: [t('<i>')] }, t('.')]);
  assert.deepEqual(doc.blocks[1].rows, [[[t('<x>')], [t('{y}')]]]);
  assert.deepEqual(doc.blocks[2], { type: 'paragraph', content: [t('<img src=x onerror=alert(1)>')] });
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['paragraph', 'list']);
  assert.deepEqual(doc.blocks[0].content.at(-2), { type: 'link', href: './map.json', children: [t('the map')] });
  assert.deepEqual(format.ends, ['xwiki']);
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested list markers', `${'*'.repeat(60_000)} top\n${Array.from({ length: 60_000 }, (_, i) => `${'*'.repeat(1 + (i % 100))} word`).join('\n')}`, { budget: 2_000_000 }, 'word'],
    ['100,000 unclosed ** runs', `${'**word '.repeat(50_000)}\n\n${'**word\n\n'.repeat(50_000)}`, { budget: 500_000 }, 'word'],
    ['20,000 nested {{info}} macros', `${'{{info}}\nword\n'.repeat(20_000)}${'{{/info}}\n'.repeat(20_000)}`, { budget: 500_000 }, 'word'],
  ];
  for (const [what, input, limits, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromXWiki(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.ok(strings(doc).join(' ').includes(word), what);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ['**a ', '//a ', '[[a ', '{{a ', '{{{a ', '{{info}}', '{{info}}\n', '{{code}}\n', '##a ', '--a ', '~', 'http:// ', '|[[', '|{{', '* **a\n', '=']) {
    const { doc } = underBudget(1000, () => fromXWiki(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', '=', '= =', '====== x ======', '======= x', '*', '1.', '|', '|=', '{{', '}}', '[[]]', '[[>>]]', '[[image:]]', '{{toc/}}', '{{toc depth="9"/}}', '{{code}}{{/code}}', '{{info}}{{/info}}', '{{/info}}', '----', '**', '~', '>', 'http://']) {
    assert.equal(validate(fromXWiki(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});

test('{{ words }} that name no macro stay as written, on one line or over several, and read in linear time', () => {
  const read = (page) => {
    const { doc, notices } = importText('Page.xwiki', page);
    assert.equal(validate(doc).ok, true, page);
    return { blocks: doc.blocks, codes: notices.map((n) => n.kind) };
  };
  const p = (...content) => ({ type: 'paragraph', content });
  for (const page of ['Hei {{ kundenavn }}, velkommen', 'Hei {{\nkundenavn\n}}, velkommen', '{{ kundenavn }}, hei', 'Hei {{Kjære kunde}}!', 'Hei {{/ kunde }}!']) {
    assert.deepEqual(read(page), { blocks: [p(t(page))], codes: [] }, page);
  }
  assert.deepEqual(read('Hei {{ **du** }}').blocks, [p(t('Hei {{ '), { type: 'strong', children: [t('du')] }, t(' }}'))]);
  assert.deepEqual(read('| {{ a | b }} | c').blocks, [{ type: 'table', rows: [[[t('{{ a | b }}')], [t('c')]]] }]);
  // A macro's tag is still no word, and is told of.
  assert.deepEqual(read('a {{box title="x"}}b{{/box}} c'), { blocks: [p(t('a b c'))], codes: ['box'] });
  for (const page of ['{{ a }} '.repeat(20_000), `a ${'{{ '.repeat(20_000)}b }}`]) {
    const { doc } = underBudget(1000, () => fromXWiki(page));
    assert.equal(strings(doc.blocks).join(''), page.trimEnd());
  }
});
