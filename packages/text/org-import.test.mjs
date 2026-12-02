// SPDX-License-Identifier: Apache-2.0
// fromOrg: an Emacs Org file as a doc that passes validate, its blocks, marks and meta from the file.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromOrg } from './index.js';

const t = (value) => ({ type: 'text', value });

const ORG = `#+TITLE: Field notes
#+AUTHOR: Ada
#+DATE: 2026-12-01
#+LANGUAGE: en
#+FILETAGS: :work:notes:
#+STARTUP: overview

* TODO [#A] Plan the trip :travel:urgent:
:PROPERTIES:
:ID: 42
:END:
Some *bold*, /italic/, _under_, +gone+, =x = 1= and ~ls -l~ words.[fn:1]

** DONE Packing
- [X] passport
- [ ] tickets
  - [-] bags

#+BEGIN_SRC python
def hi():
    return 1
#+END_SRC

| Name | Qty |
|------+-----|
| Tea  | 2   |

See [[file:other.org][the other note]] and [[https://example.com]].

#+BEGIN_NOTE
Mind the gap.
#+END_NOTE

#+BEGIN_QUOTE
Said /once/.
#+END_QUOTE

[fn:1] A note.
`;

test('an Org file imports as a valid doc: keywords as title and meta, headings, a checklist, code, a table, marks, links and a footnote', () => {
  const { doc, notices } = fromOrg(ORG);
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors, null, 1));
  assert.equal(doc.title, 'Field notes');
  assert.deepEqual(doc.meta, { author: 'Ada', date: '2026-12-01', language: 'en', tags: ['work', 'notes'] });
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: [t('Plan the trip')], meta: { todo: 'TODO', priority: 'A', tags: ['travel', 'urgent'] } },
    {
      type: 'paragraph',
      content: [
        t('Some '), { type: 'strong', children: [t('bold')] }, t(', '), { type: 'em', children: [t('italic')] }, t(', '),
        { type: 'underline', children: [t('under')] }, t(', '), { type: 'strikethrough', children: [t('gone')] }, t(', '),
        { type: 'code', value: 'x = 1' }, t(' and '), { type: 'code', value: 'ls -l' }, t(' words.[1]'),
      ],
    },
    { type: 'heading', level: 2, content: [t('Packing')], meta: { todo: 'DONE' } },
    {
      type: 'list',
      ordered: false,
      task: true,
      items: [
        { content: [t('passport')], checked: true },
        { content: [t('tickets')], checked: false, children: [{ type: 'list', ordered: false, task: true, items: [{ content: [t('bags')], checked: false }] }] },
      ],
    },
    { type: 'code', value: 'def hi():\n    return 1', lang: 'python' },
    { type: 'table', head: [[t('Name')], [t('Qty')]], rows: [[[t('Tea')], [t('2')]]] },
    {
      type: 'paragraph',
      content: [t('See '), { type: 'link', href: './other.org', children: [t('the other note')] }, t(' and '), { type: 'link', href: 'https://example.com', children: [t('https://example.com')] }, t('.')],
    },
    { type: 'callout', tone: 'info', content: [t('Mind the gap.')] },
    { type: 'blockquote', content: [t('Said '), { type: 'em', children: [t('once')] }, t('.')] },
    { type: 'footnote', notes: [{ text: 'A note.' }] },
  ]);
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [['org_keyword_dropped', 6], ['org_drawer_dropped', 9]]);
  assert.equal(notices[1].lines, 3);
});

test('an #+INCLUDE stays as text with a notice, an unsafe link is its words, an ordered list keeps its start', () => {
  const { doc, notices } = fromOrg('#+INCLUDE: "other.org"\n\n3. three\n4. four\n\n[[javascript:alert(1)][click]]\n');
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [t('#+INCLUDE: "other.org"')] },
    { type: 'list', ordered: true, start: 3, items: [[t('three')], [t('four')]] },
    { type: 'paragraph', content: [t('click')] },
  ]);
  assert.deepEqual(notices.map((n) => n.code), ['org_include_kept_as_text']);
  assert.deepEqual(fromOrg(undefined), { doc: { blocks: [] }, notices: [] });
});
