// SPDX-License-Identifier: Apache-2.0
// fromAsciiDoc: an AsciiDoc file's common subset as a doc that passes validate, and one notice per kind it keeps as text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { ASCIIDOC_KEPT_AS_TEXT, fromAsciiDoc } from './index.js';

const t = (value) => ({ type: 'text', value });
const link = (href, words) => ({ type: 'link', href, children: [t(words)] });
const valid = (doc) => {
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors, null, 1));
};

const GUIDE = `= Install Guide
:author: Ada Lovelace
:product: Widget

[[intro]]
== Introduction

{product} needs *Java 21* and _patience_; see <<setup,the setup>> or https://example.com/docs[the docs].

* one
** nested
* two

[#setup]
=== Setup

[source,java]
----
class Main {}
----

[cols="1,2",options="header"]
|===
|Name |Use
|a |first
|b |second
|===

WARNING: Back up *first*.

image::shots/run.png[Run,640,480]

ifdef::env-github[]
`;

test('a guide with a title, :author:, sections with ids, a nested list, source, a table, a WARNING: and an image imports as a valid doc', () => {
  const { doc, notices } = fromAsciiDoc(GUIDE);
  assert.equal(doc.title, 'Install Guide');
  assert.deepEqual(doc.meta, { author: 'Ada Lovelace', product: 'Widget' });
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 2, id: 'intro', content: [t('Introduction')] },
    { type: 'paragraph', content: [
      t('Widget needs '), { type: 'strong', children: [t('Java 21')] }, t(' and '), { type: 'em', children: [t('patience')] },
      t('; see '), link('#setup', 'the setup'), t(' or '), link('https://example.com/docs', 'the docs'), t('.'),
    ] },
    { type: 'list', ordered: false, items: [{ content: [t('one')], children: [{ type: 'list', ordered: false, items: [[t('nested')]] }] }, [t('two')]] },
    { type: 'heading', level: 3, id: 'setup', content: [t('Setup')] },
    { type: 'code', value: 'class Main {}', lang: 'java' },
    { type: 'table', head: [[t('Name')], [t('Use')]], rows: [[[t('a')], [t('first')]], [[t('b')], [t('second')]]] },
    { type: 'callout', tone: 'warning', content: [t('Back up '), { type: 'strong', children: [t('first')] }, t('.')] },
    { type: 'image', src: './shots/run.png', alt: 'Run', width: 640, height: 480 },
    { type: 'paragraph', content: [t('ifdef::env-github[]')] },
  ]);
  const line = GUIDE.split('\n').indexOf('ifdef::env-github[]') + 1;
  assert.deepEqual(notices, [{ code: ASCIIDOC_KEPT_AS_TEXT, path: '/blocks/8', line, lines: 1, kind: 'ifdef', fix: 'ifdef is not read as AsciiDoc; its words are kept as text' }]);
  valid(doc);
});

test('an ordered list keeps [start=N] and nests .. items, [TIP] over ==== is a callout with a body, .... is code, and a first table row before a blank line is the head', () => {
  const { doc, notices } = fromAsciiDoc('[start=3]\n. three\n.. three a\n. four\n\n[TIP]\n====\nKeep it short.\n\nThen stop.\n====\n\n....\nliteral  text\n....\n\n|===\n|A |B\n\n|1 |2\n|===\n');
  assert.deepEqual(doc, { blocks: [
    { type: 'list', ordered: true, start: 3, items: [{ content: [t('three')], children: [{ type: 'list', ordered: true, items: [[t('three a')]] }] }, [t('four')]] },
    { type: 'callout', tone: 'success', content: [t('Keep it short.')], slots: { body: [{ type: 'paragraph', content: [t('Then stop.')] }] } },
    { type: 'code', value: 'literal  text' },
    { type: 'table', head: [[t('A')], [t('B')]], rows: [[[t('1')], [t('2')]]] },
  ] });
  assert.deepEqual(notices, []);
  valid(doc);
});

test('link: macros, bare addresses and <<id>> are links, an unknown {name} stays, and two include:: lines keep their words with one notice', () => {
  const { doc, notices } = fromAsciiDoc('See link:other.html[the other page], https://example.com. and <<intro>> or {missing}.\n\ninclude::a.adoc[]\ninclude::b.adoc[]\n');
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [
      t('See '), link('./other.html', 'the other page'), t(', '), link('https://example.com', 'https://example.com'), t('. and '), link('#intro', 'intro'), t(' or {missing}.'),
    ] },
    { type: 'paragraph', content: [t('include::a.adoc[]')] },
    { type: 'paragraph', content: [t('include::b.adoc[]')] },
  ]);
  assert.deepEqual(notices.map((n) => [n.path, n.line, n.kind]), [['/blocks/1', 3, 'include']]);
  valid(doc);
});
