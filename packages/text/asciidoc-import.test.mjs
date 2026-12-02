import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromAsciiDoc } from './index.js';

const t = (value) => ({ type: 'text', value });
const at = (notices) => notices.map(({ code, kind, path, line }) => ({ code, kind, path, line }));

test('an AsciiDoc guide reads as a valid doc: title and meta, sections with ids, a nested list, source, a table, a warning, an image', () => {
  const adoc = [
    '= Install guide', // 1
    ':author: Ada Lovelace',
    ':product: Widget',
    '',
    '[[intro]]', // 5
    '== Introduction',
    '',
    'Install {product} with *care*, see link:https://example.com/docs[the docs] or <<setup,Setup>>.',
    '',
    '[#setup]', // 10
    '=== Setup',
    '',
    '* Download',
    '** Check the _checksum_',
    '* Run `install`', // 15
    '',
    '[source,java]',
    '----',
    'class A {}',
    '----', // 20
    '',
    '[cols="1,1"]',
    '|===',
    '| Name | Value',
    '', // 25
    '| port | 8080',
    '|===',
    '',
    'WARNING: Back up first.',
    '', // 30
    'image::diagram.png[Flow,600,400]',
    '',
    'ifdef::env-github[]',
    'ifdef::backend-pdf[]',
    '',
  ].join('\n');
  const { doc, notices } = fromAsciiDoc(adoc);
  assert.equal(doc.title, 'Install guide');
  assert.deepEqual(doc.meta, { author: 'Ada Lovelace', product: 'Widget' });
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: [t('Introduction')], id: 'intro' },
    {
      type: 'paragraph',
      content: [
        t('Install Widget with '),
        { type: 'strong', children: [t('care')] },
        t(', see '),
        { type: 'link', href: 'https://example.com/docs', children: [t('the docs')] },
        t(' or '),
        { type: 'link', href: '#setup', children: [t('Setup')] },
        t('.'),
      ],
    },
    { type: 'heading', level: 2, content: [t('Setup')], id: 'setup' },
    {
      type: 'list',
      ordered: false,
      items: [
        { content: [t('Download')], children: [{ type: 'list', ordered: false, items: [[t('Check the '), { type: 'em', children: [t('checksum')] }]] }] },
        [t('Run '), { type: 'code', value: 'install' }],
      ],
    },
    { type: 'code', value: 'class A {}', lang: 'java' },
    { type: 'table', head: [[t('Name')], [t('Value')]], rows: [[[t('port')], [t('8080')]]] },
    { type: 'callout', tone: 'warning', content: [t('Back up first.')] },
    { type: 'image', src: './diagram.png', alt: 'Flow', width: 600, height: 400 },
    { type: 'paragraph', content: [t('ifdef::env-github[]')] },
    { type: 'paragraph', content: [t('ifdef::backend-pdf[]')] },
  ]);
  // Two ifdef:: lines, one notice: one per kind.
  assert.deepEqual(at(notices), [{ code: 'asciidoc_kept_as_text', kind: 'ifdef::', path: '/blocks/8', line: 33 }]);
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
});

test('[start=N], a titled [NOTE] block, a literal block, bare and xref links, and a description list kept as text', () => {
  const adoc = [
    '[start=3]', // 1
    '. Three',
    '.. Three a',
    '. Four',
    '', // 5
    '.Before you start',
    '[NOTE]',
    '====',
    'Read this.',
    '', // 10
    '* one',
    '====',
    '',
    '....',
    'raw text', // 15
    '....',
    '',
    'See https://example.com. and xref:other.adoc#top[Other].',
    '',
    'Term:: Definition', // 20
  ].join('\n');
  const { doc, notices } = fromAsciiDoc(adoc);
  assert.deepEqual(doc, {
    blocks: [
      { type: 'list', ordered: true, start: 3, items: [{ content: [t('Three')], children: [{ type: 'list', ordered: true, items: [[t('Three a')]] }] }, [t('Four')]] },
      { type: 'callout', tone: 'info', title: 'Before you start', content: [t('Read this.')], slots: { body: [{ type: 'list', ordered: false, items: [[t('one')]] }] } },
      { type: 'code', value: 'raw text' },
      {
        type: 'paragraph',
        content: [
          t('See '),
          { type: 'link', href: 'https://example.com', children: [t('https://example.com')] },
          t('. and '),
          { type: 'link', href: './other.adoc#top', children: [t('Other')] },
          t('.'),
        ],
      },
      { type: 'paragraph', content: [t('Term:: Definition')] },
    ],
  });
  assert.deepEqual(at(notices), [{ code: 'asciidoc_kept_as_text', kind: 'description list', path: '/blocks/4', line: 20 }]);
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
});
