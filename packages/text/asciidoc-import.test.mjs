// SPDX-License-Identifier: Apache-2.0
// fromAsciiDoc: an AsciiDoc page's sections, lists, code, tables, admonitions, links and images
// as a doc that passes validate, and what it does not read kept as text with one notice per kind.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { ASCIIDOC_KEPT_AS_TEXT, fromAsciiDoc } from './index.js';

const t = (value) => ({ type: 'text', value });
const valid = (doc) => {
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors, null, 1));
};
const lineOf = (text, line) => text.split('\n').indexOf(line) + 1;

const GUIDE = `= Field Guide
:author: Ada Writer
:product: Portable Widget

Intro about {product} with *bold*, _italic_, \`code\` and https://example.com/docs[the docs].

[[setup]]
== Setup

[#install]
=== Install

* first step
** nested step
* second step

[start=3]
. three
. four

[source,java]
----
class Main {}
----

[cols="1,2",options="header"]
|===
|Name |Size

|small |10
|large |20
|===

WARNING: Back up first.
See <<setup,the setup>>.

image::diagram.png[A diagram,300,200]

ifdef::env-github[]
`;

test('a guide imports as a doc with its title, meta, sections and ids, lists, code, table, callout and image, and passes validate', () => {
  const { doc, notices } = fromAsciiDoc(GUIDE);
  valid(doc);
  assert.equal(doc.title, 'Field Guide');
  assert.deepEqual(doc.meta, { author: 'Ada Writer', product: 'Portable Widget' });
  assert.deepEqual(doc.blocks, [
    {
      type: 'paragraph',
      content: [
        t('Intro about Portable Widget with '), { type: 'strong', children: [t('bold')] }, t(', '),
        { type: 'em', children: [t('italic')] }, t(', '), { type: 'code', value: 'code' }, t(' and '),
        { type: 'link', href: 'https://example.com/docs', children: [t('the docs')] }, t('.'),
      ],
    },
    { type: 'heading', level: 2, content: [t('Setup')], id: 'setup' },
    { type: 'heading', level: 3, content: [t('Install')], id: 'install' },
    {
      type: 'list',
      ordered: false,
      items: [
        { content: [t('first step')], children: [{ type: 'list', ordered: false, items: [[t('nested step')]] }] },
        [t('second step')],
      ],
    },
    { type: 'list', ordered: true, items: [[t('three')], [t('four')]], start: 3 },
    { type: 'code', value: 'class Main {}', lang: 'java' },
    { type: 'table', head: [[t('Name')], [t('Size')]], rows: [[[t('small')], [t('10')]], [[t('large')], [t('20')]]] },
    { type: 'callout', tone: 'warning', content: [t('Back up first. See '), { type: 'link', href: '#setup', children: [t('the setup')] }, t('.')] },
    { type: 'image', src: './diagram.png', alt: 'A diagram', width: 300, height: 200 },
    { type: 'paragraph', content: [t('ifdef::env-github[]')] },
  ]);
  assert.deepEqual(notices, [{
    code: ASCIIDOC_KEPT_AS_TEXT,
    path: '/blocks/9',
    line: lineOf(GUIDE, 'ifdef::env-github[]'),
    kind: 'ifdef::',
    count: 1,
    fix: 'kept as text: the import does not read ifdef::',
  }]);
});

const BLOCKS = `[NOTE]
.Before you start
====
Read this first.

* one
====

|===
|A |B

|1 |2
|===

----
plain
----

....
literal text
....

ifdef::a[]

ifdef::b[]
`;

test('a [NOTE] ==== block is a titled callout with a body, a first line then a blank line heads a table, and one notice counts each kind', () => {
  const { doc, notices } = fromAsciiDoc(BLOCKS);
  valid(doc);
  assert.equal(doc.title, undefined);
  assert.equal(doc.meta, undefined);
  assert.deepEqual(doc.blocks, [
    {
      type: 'callout',
      tone: 'info',
      title: 'Before you start',
      content: [t('Read this first.')],
      slots: { body: [{ type: 'list', ordered: false, items: [[t('one')]] }] },
    },
    { type: 'table', head: [[t('A')], [t('B')]], rows: [[[t('1')], [t('2')]]] },
    { type: 'code', value: 'plain' },
    { type: 'code', value: 'literal text' },
    { type: 'paragraph', content: [t('ifdef::a[]')] },
    { type: 'paragraph', content: [t('ifdef::b[]')] },
  ]);
  assert.deepEqual(notices.map((n) => [n.kind, n.path, n.line, n.count]), [['ifdef::', '/blocks/4', lineOf(BLOCKS, 'ifdef::a[]'), 2]]);
});

test('TIP:, IMPORTANT: and CAUTION: take the tones > [!type] uses, and link: and xref: are links', () => {
  const { doc } = fromAsciiDoc('TIP: a\n\nIMPORTANT: b\n\nCAUTION: c\n\nSee link:https://example.com/a[A^] and xref:other.adoc#top[Other].\n');
  valid(doc);
  assert.deepEqual(doc.blocks.slice(0, 3).map((b) => b.tone), ['success', 'info', 'danger']);
  assert.deepEqual(doc.blocks[3].content, [
    t('See '), { type: 'link', href: 'https://example.com/a', children: [t('A')] }, t(' and '),
    { type: 'link', href: './other.adoc#top', children: [t('Other')] }, t('.'),
  ]);
});
