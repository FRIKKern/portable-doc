// SPDX-License-Identifier: Apache-2.0
// fromTextile reads Textile (textile-import.js): a sample of each form imports as its blocks, every shared
// case toTextile writes reads back with its words, unsafe addresses stay text, and hostile texts stop on
// the import's work meter well under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { format } from './formats/textile.js';
import { IMPORT_WORK } from './import-work.js';
import { toPlainText, toTextile } from './index.js';
import { fromTextile } from './textile-import.js';

const t = (value) => ({ type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });

test('a sample with two heading levels, every mark, a nested list, a table, bc.. code, bq., an image and a footnote imports as those blocks', () => {
  const textile = [
    'h2(#setup). Setup',
    '',
    'Run *now*, **fast**, _here_, __there__, -old- +new+ @make ship@ x^2^ H~2~O %{color:red}red% [*so*]on, see "the docs(Docs)":https://example.com/docs.[1]',
    '',
    'h3(note){color:blue}. Steps',
    '',
    '# Build',
    '#* lint',
    '#* test',
    '# Ship',
    '',
    'table(plain).',
    '|_. Env|_. Host|',
    '|prod|"api":https://api.example.com|',
    '',
    'bc.. if (a) {',
    '',
    '  go();',
    '}',
    '',
    'bq. Ship *small*.',
    '\u2014 Ana',
    '',
    '<pre><code class="js">let a = 1;',
    '',
    'let b = 2;</code></pre>',
    '',
    '!https://example.com/a.png(A chart)! and !b.png!:https://example.com',
    '',
    'Done &amp; &#42;really&#x2A;.',
    '',
    'fn1. Mind the *gap*.',
  ].join('\r\n');
  const { doc, notices } = format.read(textile);
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 2, id: 'setup', content: [t('Setup')] },
    p(
      t('Run '), { type: 'strong', children: [t('now')] }, t(', '), { type: 'strong', children: [t('fast')] }, t(', '), { type: 'em', children: [t('here')] }, t(', '),
      { type: 'em', children: [t('there')] }, t(', '), { type: 'strike', children: [t('old')] }, t(' '), { type: 'underline', children: [t('new')] }, t(' '),
      { type: 'code', value: 'make ship' }, t(' x'), { type: 'text', value: '2', marks: ['sup'] }, t(' H'), { type: 'text', value: '2', marks: ['sub'] }, t('O red '),
      { type: 'strong', children: [t('so')] }, t('on, see '), { type: 'link', href: 'https://example.com/docs', children: [t('the docs')] }, t('.[1]'),
    ),
    { type: 'heading', level: 3, content: [t('Steps')] },
    { type: 'list', ordered: true, items: [{ content: [t('Build')], children: [{ type: 'list', ordered: false, items: [[t('lint')], [t('test')]] }] }, [t('Ship')]] },
    { type: 'table', head: [[t('Env')], [t('Host')]], rows: [[[t('prod')], [{ type: 'link', href: 'https://api.example.com', children: [t('api')] }]]] },
    { type: 'code', value: 'if (a) {\n\n  go();\n}' },
    { type: 'blockquote', content: [t('Ship '), { type: 'strong', children: [t('small')] }, t('.')], cite: 'Ana' },
    { type: 'code', value: 'let a = 1;\n\nlet b = 2;', lang: 'js' },
    { type: 'image', src: 'https://example.com/a.png', alt: 'A chart' },
    p(t('and')),
    { type: 'image', src: 'b.png' },
    p(t('Done & *really*.')),
    { type: 'footnote', notes: [{ text: 'Mind the gap.' }] },
  ]);
  assert.ok(validate(doc).ok);
  assert.deepEqual(notices, []);
});

test('a javascript: link, an unsafe image and a path out of the folder are kept as their words; fn numbers are renumbered in order', () => {
  const { doc } = fromTextile('Click "here":javascript:alert(1) now.\n\n!javascript:x.png(bad)!\n\n!../../secret.png!\n\nSee[7] and[3].\n\nfn7. Seven\n\nfn3. Three\n');
  assert.deepEqual(doc.blocks, [
    p(t('Click here now.')),
    p(t('bad')),
    p(t('../../secret.png')),
    p(t('See[1] and[2].')),
    { type: 'footnote', notes: [{ text: 'Seven' }, { text: 'Three' }] },
  ]);
});

const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
// Every string a doc holds but its types: texts, titles, alts and addresses.
const strings = (v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => (k === 'type' ? [] : strings(x))) : []);

test('every shared case toTextile writes imports back valid, with every word of its text that the markup holds', async () => {
  const cases = await fixtureCases();
  assert.ok(cases.length > 100);
  let checked = 0;
  for (const { folder, name, blocks } of cases) {
    const textile = toTextile({ blocks });
    const written = new Set(wordsIn(textile.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))));
    const want = new Set(wordsIn(toPlainText(blocks)).filter((w) => written.has(w)));
    const { doc } = fromTextile(textile);
    assert.ok(validate(doc).ok, `${folder}/${name}`);
    const got = new Set(wordsIn(strings(doc.blocks).join('\n')));
    assert.deepEqual([...want].filter((w) => !got.has(w)), [], `${folder}/${name}`);
    checked += want.size;
  }
  assert.ok(checked > 1000, 'too few words checked');
});

test('hostile texts end on the work meter under 1 s: 60,000 nested list markers, a bc.. block of 1 MB with no end, a 10,000 by 10,000 table', () => {
  const budgetEnd = (read) => {
    assert.ok(validate(read.doc).ok);
    assert.equal(read.notices.at(-1).code, IMPORT_WORK.notice);
    assert.equal(read.notices.at(-1).rule, 'budget');
  };
  budgetEnd(underBudget(1000, () => fromTextile(`${'#*'.repeat(30_000)} deep\n`.repeat(40))));
  const code = `bc.. ${'if (a) { b(); }\n\n'.repeat(62_000)}`;
  assert.ok(code.length > 1_000_000);
  budgetEnd(underBudget(1000, () => fromTextile(code, { budget: 500_000 })));
  // On the whole budget the block is read as one code block to the end.
  const whole = underBudget(1000, () => fromTextile(code));
  assert.deepEqual(whole.doc.blocks.map((b) => b.type), ['code']);
  const table = `${'|x'.repeat(10_000)}|\n`.repeat(10_000);
  const read = underBudget(1000, () => fromTextile(table));
  budgetEnd(read);
  assert.equal(read.doc.blocks[0].type, 'table');
  // The rest is the text from the line the meter stopped at, as written: rows of 20,002 characters.
  assert.equal(read.doc.blocks.at(-1).content[0].value.length, table.length - (read.notices.at(-1).line - 1) * 20_002 - 1);
});
