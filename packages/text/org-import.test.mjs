import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromOrg } from './index.js';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';

const t = (value) => ({ type: 'text', value });
const at = (notices) => notices.map(({ code, path, line }) => ({ code, path, line }));

test('an Org file reads as a valid doc: keywords as title and meta, headings, a checklist, source, a table, marks, a file link and a footnote', () => {
  const org = [
    '#+TITLE: Garden notes',
    '#+AUTHOR: A. Gardener',
    '#+FILETAGS: :garden:notes:',
    '',
    '* TODO Plant beans :spring:outdoor:',
    ':PROPERTIES:',
    ':CREATED: 2026-03-01',
    ':END:',
    'Soil first[fn:1].',
    '',
    '** DONE [#A] Buy seeds',
    '- [ ] Water',
    '  - [X] Morning',
    '- [-] Weed',
    '',
    '#+BEGIN_SRC python',
    'print("hi")',
    '#+END_SRC',
    '',
    '| Name | Rows |',
    '|------+------|',
    '| Bean | 4    |',
    '',
    '*bold* /italic/ _under_ +gone+ =verb= ~code~ and [[file:other.org][the other note]].',
    '',
    '[fn:1] Loam is best.',
    '',
  ].join('\n');
  const { doc, notices } = fromOrg(org);
  assert.equal(doc.title, 'Garden notes');
  assert.deepEqual(doc.meta, { author: 'A. Gardener', tags: ['garden', 'notes'] });
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: [t('Plant beans')], meta: { todo: 'TODO', tags: ['spring', 'outdoor'] } },
    { type: 'paragraph', content: [t('Soil first[1].')] },
    { type: 'heading', level: 2, content: [t('Buy seeds')], meta: { todo: 'DONE', priority: 'A' } },
    {
      type: 'list',
      ordered: false,
      task: true,
      items: [
        { content: [t('Water')], checked: false, children: [{ type: 'list', ordered: false, task: true, items: [{ content: [t('Morning')], checked: true }] }] },
        { content: [t('Weed')], checked: false },
      ],
    },
    { type: 'code', value: 'print("hi")', lang: 'python' },
    { type: 'table', head: [[t('Name')], [t('Rows')]], rows: [[[t('Bean')], [t('4')]]] },
    {
      type: 'paragraph',
      content: [
        { type: 'strong', children: [t('bold')] },
        t(' '),
        { type: 'em', children: [t('italic')] },
        t(' '),
        { type: 'underline', children: [t('under')] },
        t(' '),
        { type: 'strikethrough', children: [t('gone')] },
        t(' '),
        { type: 'code', value: 'verb' },
        t(' '),
        { type: 'code', value: 'code' },
        t(' and '),
        { type: 'link', href: './other.org', children: [t('the other note')] },
        t('.'),
      ],
    },
    { type: 'footnote', notes: [{ text: 'Loam is best.' }] },
  ]);
  assert.deepEqual(at(notices), [
    { code: 'org_drawer_dropped', path: '/blocks/0', line: 6 },
    { code: 'org_checkbox_partial', path: '/blocks/3', line: 14 },
  ]);
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
});

test('a quote, a tip, an #+INCLUDE and another keyword: a blockquote, a callout, text with a notice and a dropped line with one', () => {
  const org = ['#+BEGIN_QUOTE', 'Less is more.', '#+END_QUOTE', '#+BEGIN_TIP', 'Water early.', '#+END_TIP', '#+INCLUDE: "other.org"', '#+STARTUP: overview'].join('\n');
  const { doc, notices } = fromOrg(org);
  assert.deepEqual(doc, {
    blocks: [
      { type: 'blockquote', content: [t('Less is more.')] },
      { type: 'callout', tone: 'success', content: [t('Water early.')] },
      { type: 'paragraph', content: [t('#+INCLUDE: "other.org"')] },
    ],
  });
  assert.deepEqual(at(notices), [
    { code: 'include_not_followed', path: '/blocks/2', line: 7 },
    { code: 'org_keyword_dropped', path: '/blocks/2', line: 8 },
  ]);
  assert.equal(validate(doc).ok, true);
});

test('a file of 100 000 #+BEGIN or drawer lines that never close reads in linear time, each line kept as text', () => {
  for (const line of ['#+begin_x', ':x:']) {
    const org = Array.from({ length: 100_000 }, () => line).join('\n');
    const { doc } = underBudget(2000, () => fromOrg(org));
    assert.equal(doc.blocks.length, 100_000);
    assert.ok(doc.blocks.every((b) => b.type === 'paragraph' && b.content.length === 1 && b.content[0].value === line), line);
  }
});

test('mark and link openers find their closers without walking the rest of the run: 200 kB of each finishes in under 1 s', () => {
  for (const unit of ['*a ', '/a ', '_a ', '+a ', '=a ', '~a ', '[[a', '[[file:', '[[a][b', '[[a]x']) {
    const { doc } = underBudget(1000, () => fromOrg(unit.repeat(Math.ceil(200_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
  // Marks nested past MAX_DEPTH are their text; marks and links still pair as before.
  assert.equal(validate(underBudget(1000, () => fromOrg(`${'*/'.repeat(20_000)}a${'/*'.repeat(20_000)}`)).doc).ok, true);
  assert.deepEqual(fromOrg('a *b* /c/ [[https://d.example][e]] [[https://f.example]] =g=').doc.blocks[0].content.map((n) => n.type), ['text', 'strong', 'text', 'em', 'text', 'link', 'text', 'link', 'text', 'code']);
  // Past the budget the rest is plain text, with the notice.
  const cut = fromOrg('* A\n\npara one\n\npara *two*\n\nthree', { budget: 20 });
  assert.deepEqual(cut.notices.map((n) => [n.code, n.rule]), [['import_work_spent', 'budget']]);
  assert.deepEqual(cut.doc.blocks.at(-1), { type: 'paragraph', content: [{ type: 'text', value: 'para *two* three' }] });
});

test('a heading with a long run of spaces or tabs after its words finds its tags in one pass: under 1 s', () => {
  for (const page of [`* a${' '.repeat(100_000)}`, `* a${' \t'.repeat(25_000)}:`, `* a${' '.repeat(100_000)}:x:`]) underBudget(1000, () => fromOrg(page));
  assert.deepEqual(fromOrg('* a b  :x:y:  ').doc.blocks[0], { type: 'heading', level: 1, content: [{ type: 'text', value: 'a b' }], meta: { tags: ['x', 'y'] } });
  assert.deepEqual(fromOrg('* :x:').doc.blocks[0].meta, { tags: ['x'] });
  assert.equal(fromOrg('* a :x: b').doc.blocks[0].meta, undefined);
});
