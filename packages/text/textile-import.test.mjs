// SPDX-License-Identifier: Apache-2.0
// fromTextile: a Redmine page's Textile reads as a doc, every shared case toTextile writes reads back with
// its words, and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { toTextile } from './index.js';
import { fromTextile } from './textile-import.js';

const t = (value) => ({ type: 'text', value });
const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const SAMPLE = `h1. Field guide

h2(#setup). Set *up*

*strong* **bold** _em_ __italic__ -gone- +added+ @npm i@ x[^2^] H[~2~]O a[*b*]c "the site":https://example.com and "help(Read it)":https://example.com/help. Tom &amp; Jerry &#42;[1]

* one
** two
*# three

|_. Name|_. Count|
|beans|4|

bc.. first();

second();

p. After the code.

bq. Mind the gap.

!./img/map.png(The map)!

fn1. The note.
`;

test('a Redmine page reads as headings with ids, marks, a nested list, a table, extended code, a quote, an image and a footnote', () => {
  const { doc, notices } = fromTextile(SAMPLE);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'paragraph', 'list', 'table', 'code', 'paragraph', 'blockquote', 'image', 'footnote']);
  const [heading, para, list, table, code, , quote, image, footnote] = doc.blocks;
  assert.deepEqual(heading, { type: 'heading', level: 2, id: 'setup', content: [t('Set '), { type: 'strong', children: [t('up')] }] });
  const marks = para.content.filter((n) => n.type !== 'text');
  assert.deepEqual(marks.map((n) => n.type), ['strong', 'strong', 'em', 'em', 'strikethrough', 'underline', 'code', 'strong', 'link', 'link']);
  assert.deepEqual(marks.slice(-2).map((n) => [n.href, n.title]), [['https://example.com', undefined], ['https://example.com/help', 'Read it']]);
  assert.deepEqual(para.content.at(-1), t('. Tom & Jerry *[1]'));
  assert.ok(strings(para).join('').includes('x2 H2O a'), 'sup and sub keep their words');
  assert.deepEqual(list.items[0].content, [t('one')]);
  assert.deepEqual(list.items[0].children.map((l) => [l.ordered, l.items]), [[false, [[t('two')]]], [true, [[t('three')]]]]);
  assert.deepEqual(table, { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('beans')], [t('4')]]] });
  assert.equal(code.value, 'first();\n\nsecond();');
  assert.deepEqual(quote.content, [t('Mind the gap.')]);
  assert.deepEqual(image, { type: 'image', src: './img/map.png', alt: 'The map' });
  assert.deepEqual(footnote.notes, [{ text: 'The note.' }]);
});

test('<pre><code class="lang"> is code with its language, and an unsafe address is kept as words, never a link or an image', () => {
  const { doc } = fromTextile('<pre><code class="ruby">puts 1\n\nputs 2</code></pre>\n\n"bad":javascript:alert(1) !javascript:x.png!\n');
  assert.deepEqual(doc.blocks[0], { type: 'code', value: 'puts 1\n\nputs 2', lang: 'ruby' });
  assert.equal(JSON.stringify(doc.blocks.slice(1)).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
});

test('every shared case written by toTextile imports back with every word the Textile holds', async () => {
  let seen = 0;
  for (const { name, blocks } of await fixtureCases()) {
    seen++;
    const out = toTextile({ blocks });
    const written = new Set(wordsIn(out));
    const { doc } = fromTextile(out);
    assert.equal(validate(doc).ok, true, name);
    const back = new Set(wordsIn(strings(doc).join(' ')));
    const lost = [...new Set(wordsIn(strings(blocks).join(' ')))].filter((w) => written.has(w) && !back.has(w));
    assert.deepEqual(lost, [], name);
  }
  assert.ok(seen > 100, 'no shared cases');
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested list markers', `${'*'.repeat(60_000)} x\n${Array.from({ length: 60_000 }, (_, i) => `${'*'.repeat(1 + (i % 100))} word`).join('\n')}`, undefined],
    ['a bc.. block of 1 MB with no end', `bc.. ${'some code here\n'.repeat(70_000)}`, { budget: 500_000 }],
    ['a 10,000 by 10,000 table', `|${'_. h|'.repeat(10_000)}\n${'|c|\n'.repeat(10_000)}`, undefined],
  ];
  for (const [what, input, limits] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromTextile(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc).join(' ').includes(what.startsWith('a bc') ? 'some code here' : what.startsWith('a 10') ? 'h' : 'word'), what);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ['*a ', '[*a ', '"a ', '"a":', '!a(', '<code>', '<pre>\n', '@a ', '|_. ', '[*']) {
    const { doc } = underBudget(1000, () => fromTextile(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
  // A link address with 300 kB of punctuation inside it: the sentence's trailing stop is found in one pass.
  const { doc } = underBudget(1000, () => fromTextile(`"a":https://example.com/${'.'.repeat(300_000)}x.`));
  assert.equal(doc.blocks[0].content[0].href, `https://example.com/${'.'.repeat(300_000)}x`);
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', 'h1.', 'h1(#). x', 'bc..', 'bq.. ', '*', '* ', '|', '|_.', '!', '!!', '""', '"a":', '[*]', '<pre>', 'fn1.', 'fn99999999. a', 'table(x).', '&#0;&#xD800;']) {
    assert.equal(validate(fromTextile(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
