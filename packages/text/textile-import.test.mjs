// SPDX-License-Identifier: Apache-2.0
// fromTextile reads Textile, as Redmine keeps it, into a doc: headings with their ids, every mark, links,
// nested lists, a table with a head, bc.. code over two paragraphs, a quote with its cite, an image and a
// footnote; every shared case toTextile writes comes back with its words; and hostile texts are cut by the
// import's one work meter. Synthetic texts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { IMPORT_WORK } from './import-work.js';
import { toPlainText, toTextile } from './index.js';
import { fromTextile } from './textile-import.js';

const t = (value) => [{ type: 'text', value }];
const PAGE = `h2(#setup). Set up

h3(note). Marks

Some *strong*, **bold**, _em_, __italic__, -gone-, +added+, @x = 1@, mc^2^, H~2~O, a [*bold*]word, &#42;stars&#42; and "the site(Home)":https://example.com/a. See note[1].

* One
** Inner
* Two

|_. Name|_. Age|
|Bo|3|

bc.. let a = 1;

let b = 2;

bq. Pack light.
— Ana

!https://example.com/p.png(A map)!

<pre><code class="ruby">puts 1</code></pre>

fn1. The note.
`;

test('a Redmine page imports to headings with an id, every mark, a nested list, a table, bc.. code, a quote, an image, code and a footnote', () => {
  const { doc, notices } = fromTextile(PAGE);
  assert.ok(validate(doc).ok);
  assert.deepEqual(notices, []);
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 2, content: t('Set up'), id: 'setup' },
    { type: 'heading', level: 3, content: t('Marks') },
    {
      type: 'paragraph',
      content: [
        ...t('Some '), { type: 'strong', children: t('strong') }, ...t(', '), { type: 'strong', children: t('bold') }, ...t(', '), { type: 'em', children: t('em') },
        ...t(', '), { type: 'em', children: t('italic') }, ...t(', '), { type: 'strike', children: t('gone') }, ...t(', '), { type: 'underline', children: t('added') },
        ...t(', '), { type: 'code', value: 'x = 1' }, ...t(', mc'), { type: 'text', value: '2', marks: ['sup'] }, ...t(', H'), { type: 'text', value: '2', marks: ['sub'] },
        ...t('O, a '), { type: 'strong', children: t('bold') }, ...t('word, *stars* and '),
        { type: 'link', href: 'https://example.com/a', title: 'Home', children: t('the site') }, ...t('. See note[1].'),
      ],
    },
    { type: 'list', ordered: false, items: [{ content: t('One'), children: [{ type: 'list', ordered: false, items: [{ content: t('Inner') }] }] }, { content: t('Two') }] },
    { type: 'table', head: [t('Name'), t('Age')], rows: [[t('Bo'), t('3')]] },
    { type: 'code', value: 'let a = 1;\n\nlet b = 2;' },
    { type: 'blockquote', content: t('Pack light.'), cite: 'Ana' },
    { type: 'image', src: 'https://example.com/p.png', alt: 'A map' },
    { type: 'code', value: 'puts 1', lang: 'ruby' },
    { type: 'footnote', notes: [{ text: 'The note.' }] },
  ]);
});

test('notes are numbered by their place, an unsafe address keeps only its words, and odd input stays valid', () => {
  const { doc } = fromTextile('A[7] and B[9] and C[3].\n\nfn9. Nine.\n\nfn7. Seven.\n');
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: t('A[1] and B[2] and C[3].') }, { type: 'footnote', notes: [{ text: 'Seven.' }, { text: 'Nine.' }] }]);
  const unsafe = fromTextile('"words":javascript:alert(1) !javascript:x.png(pic)! !../up.png(up)! (see "it":https://example.com/a).');
  assert.deepEqual(unsafe.doc.blocks, [{ type: 'paragraph', content: [...t('words pic up (see '), { type: 'link', href: 'https://example.com/a', children: t('it') }, ...t(').')] }]);
  for (const input of [undefined, null, 42, '', '*', 'bc..', 'h2.', '|', '|_.|', '* ', '<pre>', 'fn1.', '"":', '!!', '[*]']) assert.ok(validate(fromTextile(input).doc).ok, `${input}`);
});

test('every shared case toTextile writes imports back as a valid doc with the words it holds', async () => {
  const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
  const lost = [];
  let checked = 0;
  for (const c of await fixtureCases()) {
    const out = toTextile({ blocks: c.blocks });
    const { doc } = fromTextile(out);
    assert.ok(validate(doc).ok, `${c.folder}/${c.name}`);
    const back = new Set(wordsIn(toPlainText(doc)));
    // The words the page holds: a word Textile writes only as an address or a setting is not among them.
    const held = new Set(wordsIn(out));
    for (const w of new Set(wordsIn(toPlainText({ blocks: c.blocks })))) {
      if (!held.has(w)) continue;
      checked += 1;
      if (!back.has(w)) lost.push(`${c.folder}/${c.name}: ${w}`);
    }
  }
  assert.deepEqual(lost, []);
  assert.ok(checked > 100, 'too few words checked');
});

test('hostile texts end on the work meter under 1 s: 60,000 nested list markers, a bc.. block of 1 MB with no end, a 10,000 by 10,000 table', () => {
  const budgetEnd = (read) => {
    assert.ok(validate(read.doc).ok);
    assert.equal(read.notices.at(-1).code, IMPORT_WORK.notice);
    assert.equal(read.notices.at(-1).rule, 'budget');
  };
  budgetEnd(underBudget(1000, () => fromTextile(`${'#*'.repeat(30_000)} deep\n`.repeat(40))));
  const code = `bc.. ${'if (a) { b(); }\n'.repeat(65_000)}`;
  assert.ok(code.length > 1_000_000);
  budgetEnd(underBudget(1000, () => fromTextile(code, { budget: 500_000 })));
  // On the whole budget the unended bc.. block is one code block, to the text's end.
  const whole = underBudget(1000, () => fromTextile(code));
  assert.deepEqual(whole.doc.blocks.map((b) => b.type), ['code']);
  const table = `${'|x'.repeat(10_000)}|\n`.repeat(10_000);
  const read = underBudget(1000, () => fromTextile(table));
  budgetEnd(read);
  assert.equal(read.doc.blocks[0].type, 'table');
  // The rest is the text from the line the meter stopped at, as written: rows of 20,002 characters.
  assert.equal(read.doc.blocks.at(-1).content[0].value.length, table.length - (read.notices.at(-1).line - 1) * 20_002 - 1);
});
