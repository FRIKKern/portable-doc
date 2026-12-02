// SPDX-License-Identifier: Apache-2.0
// fromOrg: an Org mode file as a doc that passes validate, with what it dropped as notices.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromOrg } from './index.js';

const t = (value) => ({ type: 'text', value });
const valid = (doc) => {
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors, null, 1));
};

const NOTES = `#+TITLE: Field notes
#+AUTHOR: Ada
#+DATE: 2026-12-02
#+LANGUAGE: en
#+FILETAGS: :work:notes:

* TODO Plan the trip :travel:
:PROPERTIES:
:ID: 1234
:END:
Some *bold*, /italic/, _under_, +gone+, =verb= and ~code~ words.[fn:1]

** DONE [#A] Pack
- [ ] tent
- [X] stove
  - [-] fuel
1. first
2. second

#+BEGIN_SRC python
def hi():
    return 1
#+END_SRC

| Name | Qty |
|------+-----|
| tent | 1   |

See [[file:other.org][the other note]] and [[https://example.com]].

[fn:1] A note.
`;

test('an Org file imports as a valid doc: title and meta, headings, marks, checklist, code, table, links and footnote', () => {
  const { doc, notices } = fromOrg(NOTES);
  valid(doc);
  assert.equal(doc.title, 'Field notes');
  assert.deepEqual(doc.meta, { author: 'Ada', date: '2026-12-02', lang: 'en', tags: ['work', 'notes'] });
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: [t('Plan the trip')] },
    {
      type: 'paragraph',
      content: [
        t('Some '), { type: 'strong', children: [t('bold')] }, t(', '), { type: 'em', children: [t('italic')] }, t(', '),
        { type: 'underline', children: [t('under')] }, t(', '), { type: 'strikethrough', children: [t('gone')] }, t(', '),
        { type: 'code', value: 'verb' }, t(' and '), { type: 'code', value: 'code' }, t(' words.[1]'),
      ],
    },
    { type: 'heading', level: 2, content: [t('Pack')] },
    {
      type: 'list',
      ordered: false,
      task: true,
      items: [
        { content: [t('tent')], checked: false },
        { content: [t('stove')], checked: true, children: [{ type: 'list', ordered: false, task: true, items: [{ content: [t('fuel')], checked: false }] }] },
      ],
    },
    { type: 'list', ordered: true, items: [[t('first')], [t('second')]] },
    { type: 'code', value: 'def hi():\n    return 1', lang: 'python' },
    { type: 'table', head: [[t('Name')], [t('Qty')]], rows: [[[t('tent')], [t('1')]]] },
    {
      type: 'paragraph',
      content: [
        t('See '), { type: 'link', href: './other.org', children: [t('the other note')] }, t(' and '),
        { type: 'link', href: 'https://example.com', children: [t('https://example.com')] }, t('.'),
      ],
    },
    { type: 'footnote', notes: [{ text: 'A note.' }] },
  ]);
  assert.deepEqual(notices.map((n) => [n.code, n.path, n.line]), [
    ['org_heading_words_dropped', '/blocks/0', 7],
    ['org_drawer_dropped', '/blocks', 8],
    ['org_heading_words_dropped', '/blocks/2', 13],
  ]);
  assert.deepEqual(notices[0].words, ['TODO', ':travel:']);
  assert.equal(notices[1].lines, 3);
});

test('example, quote and callout blocks, an #+INCLUDE kept as text, and nested ordered lists', () => {
  const { doc, notices } = fromOrg(`#+BEGIN_EXAMPLE
  a
  ,* b
#+END_EXAMPLE
#+BEGIN_QUOTE
Be *brief*.
#+END_QUOTE
#+BEGIN_WARNING
Hot.

More.
#+END_WARNING
#+INCLUDE: "other.org"
3. three
   1. inner
`);
  valid(doc);
  assert.deepEqual(doc.blocks, [
    { type: 'code', value: 'a\n* b' },
    { type: 'blockquote', content: [t('Be '), { type: 'strong', children: [t('brief')] }, t('.')] },
    { type: 'callout', tone: 'warning', content: [t('Hot.')], slots: { body: [{ type: 'paragraph', content: [t('More.')] }] } },
    { type: 'paragraph', content: [t('#+INCLUDE: "other.org"')] },
    { type: 'list', ordered: true, start: 3, items: [{ content: [t('three')], children: [{ type: 'list', ordered: true, items: [[t('inner')]] }] }] },
  ]);
  assert.deepEqual(notices.map((n) => [n.code, n.path, n.line]), [['org_include_kept_as_text', '/blocks/3', 13]]);
});

test('what is not markup stays as typed, and an unsafe link keeps its words only', () => {
  const { doc } = fromOrg('C++ and a/b and snake_case_name, [fn:9] and [[javascript:alert(1)][words]]');
  valid(doc);
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('C++ and a/b and snake_case_name, [fn:9] and words')] }]);
});

test('anything at all imports without throwing, as a valid doc', () => {
  for (const s of ['', '*', '* ', '|', '|-', ':', ':A:', '#+BEGIN_SRC', '- ', '[[', '*a', '[fn::x]', null, '\t- a\n\t\t- b']) valid(fromOrg(s).doc);
});
