import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { ASCIIDOC_KEPT_AS_TEXT, fromAsciiDoc } from './index.js';

// fromAsciiDoc: the common subset of AsciiDoc (Antora, Asciidoctor) as a doc that passes validate.

const t = (value) => ({ type: 'text', value });
const para = (...content) => ({ type: 'paragraph', content });

const GUIDE = [
  '= Install Guide',
  ':author: Ada Example',
  ':product: Widget',
  '',
  '[[intro]]',
  '== Introduction',
  '',
  '{product} runs on *any* host. See <<setup,the setup>> and https://example.com/docs[the docs].',
  '',
  '[#setup]',
  '=== Setup',
  '',
  '. Download',
  '.. Unpack it',
  '. Run',
  '',
  '[source,java]',
  '----',
  'class Main {}',
  '----',
  '',
  '[cols="1,1",options="header"]',
  '|===',
  '|Name |Kind',
  '|a |b',
  '|===',
  '',
  'WARNING: Back up first.',
  '',
  'image::diagram.png[Flow,640,480]',
  '',
  'ifdef::env-github[]',
].join('\n');

test('a guide with sections, ids, a nested list, source, a table, a WARNING: and an image imports as a valid doc', () => {
  const { doc, notices } = fromAsciiDoc(GUIDE);
  assert.equal(doc.title, 'Install Guide');
  assert.deepEqual(doc.meta, { author: 'Ada Example', product: 'Widget' });
  assert.deepEqual(doc.blocks, [
    { type: 'heading', id: 'intro', level: 2, content: [t('Introduction')] },
    para(
      t('Widget runs on '),
      { type: 'strong', children: [t('any')] },
      t(' host. See '),
      { type: 'link', href: '#setup', children: [t('the setup')] },
      t(' and '),
      { type: 'link', href: 'https://example.com/docs', children: [t('the docs')] },
      t('.'),
    ),
    { type: 'heading', id: 'setup', level: 3, content: [t('Setup')] },
    {
      type: 'list',
      ordered: true,
      items: [{ content: [t('Download')], children: [{ type: 'list', ordered: true, items: [[t('Unpack it')]] }] }, [t('Run')]],
    },
    { type: 'code', value: 'class Main {}', lang: 'java' },
    { type: 'table', head: [[t('Name')], [t('Kind')]], rows: [[[t('a')], [t('b')]]] },
    { type: 'callout', tone: 'warning', content: [t('Back up first.')] },
    { type: 'image', src: './diagram.png', alt: 'Flow', width: 640, height: 480 },
    para(t('ifdef::env-github[]')),
  ]);
  const v = validate(doc);
  assert.ok(v.ok, JSON.stringify(v.errors));
  assert.deepEqual(notices, [{ code: ASCIIDOC_KEPT_AS_TEXT, path: '/blocks/8', line: 32, lines: 1, kind: 'ifdef::' }]);
});

test('each admonition word is a callout in the tone > [!type] gives it, and a [NOTE] ==== block keeps its title and body', () => {
  const words = ['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION'];
  const { doc } = fromAsciiDoc(words.map((w) => `${w}: Read me.`).join('\n\n'));
  assert.deepEqual(doc.blocks.map((b) => b.tone), ['info', 'success', 'info', 'warning', 'danger']);
  const block = fromAsciiDoc('.Before you start\n[NOTE]\n====\nOne _step_.\n\n* a\n* b\n====').doc.blocks;
  assert.deepEqual(block, [
    {
      type: 'callout',
      tone: 'info',
      title: 'Before you start',
      content: [t('One '), { type: 'em', children: [t('step')] }, t('.')],
      slots: { body: [{ type: 'list', ordered: false, items: [[t('a')], [t('b')]] }] },
    },
  ]);
  assert.ok(validate(block).ok);
});

test('a table with no options takes its head from a first line followed by a blank line; [start=3] and .... are kept', () => {
  const { doc } = fromAsciiDoc('|===\n|A |B\n\n|1 |2\n|===\n\n[start=3]\n. three\n. four\n\n....\nraw *text*\n....');
  assert.deepEqual(doc.blocks, [
    { type: 'table', head: [[t('A')], [t('B')]], rows: [[[t('1')], [t('2')]]] },
    { type: 'list', ordered: true, start: 3, items: [[t('three')], [t('four')]] },
    { type: 'code', value: 'raw *text*' },
  ]);
  assert.equal(fromAsciiDoc('|===\n|A |B\n|1 |2\n|===').doc.blocks[0].head, undefined);
});

test('link:, xref: and `code` read as marks; an address that is not safe keeps its words', () => {
  const { doc } = fromAsciiDoc('Run `make` or see link:guide.html[the guide] and link:javascript:alert(1)[this].');
  assert.deepEqual(doc.blocks, [
    para(t('Run '), { type: 'code', value: 'make' }, t(' or see '), { type: 'link', href: './guide.html', children: [t('the guide')] }, t(' and this.')),
  ]);
});

test('a description list and a sidebar keep their words, with one notice per kind', () => {
  const { doc, notices } = fromAsciiDoc('CPU:: the processor\nRAM:: the memory\n\n****\nAside.\n****\n\ninclude::a.adoc[]\ninclude::b.adoc[]');
  assert.deepEqual(doc.blocks, [para(t('CPU:: the processor RAM:: the memory')), para(t('Aside.')), para(t('include::a.adoc[]')), para(t('include::b.adoc[]'))]);
  assert.deepEqual(notices.map((n) => [n.kind, n.path, n.line]), [['description list', '/blocks/0', 1], ['sidebar block', '/blocks/1', 4], ['include::', '/blocks/2', 8]]);
  assert.ok(validate(doc).ok);
});
