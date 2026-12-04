// SPDX-License-Identifier: Apache-2.0
// fromTextile: a Textile page reads as a doc, every shared case toTextile writes reads back with its words,
// and hostile inputs end on the work meter's budget notice in under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { toTextile } from './textile.js';
import { fromTextile } from './textile-import.js';
import { format } from './formats/textile.js';

const t = (value) => ({ type: 'text', value });
const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
/** Every string a value holds but a node's type. */
const strings = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(strings) : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').flatMap(([, v]) => strings(v)) : []);

const PAGE = `h1. Field guide

h2(#setup). Set up

h3(intro){color:red}. Before you go

*strong* **bold** _em_ __italic__ -struck- +added+ @x*y@ ^up^ ~down~ and [*hug*]ged, "the site(home)":https://example.com/b. Fish &amp; chips&#33;[1]

* one
** two
*# three
# first

|_. Name |_. Count |
| beans |\\2. 4 |

bc.. first();

second();

p. After the code.

bq. Words worth keeping.

!./img/map.png(The map)!

<pre><code class="ruby">puts 1 < 2</code></pre>

---

fn1. A note on fish.
`;

test('a Textile page reads as a title, headings with ids, marks, links, lists, a table, code, a quote, an image and a note', () => {
  const { doc, notices } = fromTextile(PAGE);
  assert.equal(validate(doc).ok, true);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Field guide');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['heading', 'heading', 'paragraph', 'list', 'list', 'table', 'code', 'paragraph', 'blockquote', 'image', 'code', 'divider', 'footnote']);
  const [setup, before, marks, bullets, numbers, table, code, after, quote, image, pre, , notes] = doc.blocks;
  assert.deepEqual(setup, { type: 'heading', level: 2, id: 'setup', content: [t('Set up')] });
  assert.deepEqual(before, { type: 'heading', level: 3, content: [t('Before you go')] });
  assert.deepEqual(marks.content, [
    { type: 'strong', children: [t('strong')] },
    t(' '),
    { type: 'strong', children: [t('bold')] },
    t(' '),
    { type: 'em', children: [t('em')] },
    t(' '),
    { type: 'em', children: [t('italic')] },
    t(' '),
    { type: 'strikethrough', children: [t('struck')] },
    t(' '),
    { type: 'underline', children: [t('added')] },
    t(' '),
    { type: 'code', value: 'x*y' },
    t(' '),
    { type: 'text', value: 'up', marks: ['sup'] },
    t(' '),
    { type: 'text', value: 'down', marks: ['sub'] },
    t(' and '),
    { type: 'strong', children: [t('hug')] },
    t('ged, '),
    { type: 'link', href: 'https://example.com/b', children: [t('the site')] },
    t('. Fish & chips![1]'),
  ]);
  assert.deepEqual(bullets.items[0].content, [t('one')]);
  assert.deepEqual(bullets.items[0].children.map((l) => [l.ordered, l.items]), [[false, [[t('two')]]], [true, [[t('three')]]]]);
  assert.deepEqual(numbers, { type: 'list', ordered: true, items: [[t('first')]] });
  assert.deepEqual(table, { type: 'table', head: [[t('Name')], [t('Count')]], rows: [[[t('beans')], [t('4')]]] });
  assert.deepEqual(code, { type: 'code', value: 'first();\n\nsecond();' });
  assert.deepEqual(after, { type: 'paragraph', content: [t('After the code.')] });
  assert.deepEqual(quote, { type: 'blockquote', content: [t('Words worth keeping.')] });
  assert.deepEqual(image, { type: 'image', src: './img/map.png', alt: 'The map' });
  assert.deepEqual(pre, { type: 'code', value: 'puts 1 < 2', lang: 'ruby' });
  assert.deepEqual(notes, { type: 'footnote', notes: [{ text: 'A note on fish.' }] });
});

test('notes are numbered as they stand, and their markers follow', () => {
  const { doc } = fromTextile('Salt[7] and pepper[3].\n\nfn7. Sea salt.\n\nfn3. Black.\n');
  assert.deepEqual(doc.blocks[0].content, [t('Salt[1] and pepper[2].')]);
  assert.deepEqual(doc.blocks[1].notes, [{ text: 'Sea salt.' }, { text: 'Black.' }]);
});

test('an unsafe address, or an image out of the folder, is kept as words, never a link or an image', () => {
  const { doc } = fromTextile('"bad":javascript:alert(1) !../x.png(out)! !/etc/x.png(root)! !javascript:x.png(js)!\n');
  assert.equal(JSON.stringify(doc).includes('"href"'), false);
  assert.equal(doc.blocks.some((b) => b.type === 'image'), false);
  assert.equal(strings(doc.blocks[0].content).join(''), 'bad out root js');
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample);
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Packing');
  assert.deepEqual(doc.blocks.map((b) => b.type), ['paragraph', 'list']);
  assert.deepEqual(format.ends, ['textile']);
});

test('every shared case written by toTextile imports back with every word the Textile holds', async () => {
  let seen = 0;
  for (const { name, blocks } of await fixtureCases()) {
    seen++;
    const out = toTextile({ blocks });
    const { doc } = fromTextile(out);
    assert.equal(validate(doc).ok, true, name);
    const back = new Set(wordsIn(strings(doc).join(' ')));
    // The words the Textile shows: its own words once its character references are read.
    const shown = new Set(wordsIn(out.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&(?:amp|lt|gt);/g, ' ')));
    const lost = [...new Set(wordsIn(strings(blocks).join(' ')))].filter((w) => shown.has(w) && !back.has(w));
    assert.deepEqual(lost, [], name);
  }
  assert.ok(seen > 100, 'no shared cases');
});

test('hostile inputs end with the budget notice in under 1 s, every word kept', () => {
  const hostile = [
    ['60,000 nested list markers', `* top\n${'*'.repeat(60_000)} word\n${Array.from({ length: 60_000 }, (_, i) => `${'*'.repeat(1 + (i % 100))} word`).join('\n')}`, undefined, 'word'],
    ['a bc.. block of 1 MB with no end', `bc.. start\n${'some code here\n\n'.repeat(62_500)}`, { budget: 500_000 }, 'some code here'],
    ['a 10,000 by 10,000 table', `${'|_. head '.repeat(10_000)}|\n${'| cell |\n'.repeat(10_000)}`, undefined, 'cell'],
    ['a bq.. block of 1 MB', `bq.. ${'quoted words\n\n'.repeat(75_000)}`, { budget: 500_000 }, 'quoted words'],
    ['100,000 unclosed * runs', `${'*word '.repeat(50_000)}\n\n${'*word\n\n'.repeat(50_000)}`, { budget: 500_000 }, 'word'],
  ];
  for (const [what, input, limits, word] of hostile) {
    const { doc, notices } = underBudget(1000, () => fromTextile(input, limits));
    assert.equal(validate(doc).ok, true, what);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', what);
    assert.equal(doc.blocks.at(-1).type, 'paragraph', what);
    assert.ok(strings(doc).join(' ').includes(word), what);
  }
  // Unclosed openers, each closer searched for once: 300 kB of each reads in under 1 s.
  for (const unit of ['*a ', '_a ', '-a ', '@a ', '"a ', '["a":', '[*a ', '!a ', '!<', '<code>', '<pre>\n', '|', '* *a\n', 'bc.. a\n\n']) {
    const { doc } = underBudget(1000, () => fromTextile(unit.repeat(Math.ceil(300_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('anything at all reads without throwing, as a valid doc', () => {
  for (const s of [undefined, '', 'h1.', 'h1. ', 'h7. x', 'p.', 'bc.', 'bc..', 'bq..', 'fn1.', '*', '#', '|', '|_.', '||', '<pre>', '</pre>', '""', '"":', '"a":', '!!', '!(x)!', '[*]', '&#0;', '&#xFFFFFF;', '&#55296;', '---', '@@', '<code></code>']) {
    assert.equal(validate(fromTextile(s).doc).ok, true, JSON.stringify(s) ?? 'undefined');
  }
});
