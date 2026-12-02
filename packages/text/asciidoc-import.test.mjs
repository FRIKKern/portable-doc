import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromAsciiDoc } from './index.js';

const t = (value) => ({ type: 'text', value });
const at = (notices) => notices.map(({ code, path, line }) => ({ code, path, line }));

test('an AsciiDoc page reads as a valid doc: title and attributes, sections with ids, a nested list, source, a table, a warning, an image, and ifdef:: kept as text', () => {
  const lines = [
    '= Garden Guide',
    ':author: A. Gardener',
    ':product: Seedbox',
    '',
    'Welcome to {product}, see <<watering,the watering part>>.',
    '',
    '[[planting]]',
    '== Planting',
    '',
    '* Beans',
    '** Pole beans',
    '* Peas',
    '',
    '[#watering]',
    '=== Watering',
    '',
    '[source,java]',
    '----',
    'water(beds);',
    '----',
    '',
    '[cols="1,1",options="header"]',
    '|===',
    '| Bed | Rows',
    '| North | 4',
    '|===',
    '',
    'WARNING: Do *not* water at noon.',
    '',
    'image::images/beds.png[Garden beds,640,480]',
    '',
    'ifdef::env-site[]',
    'Shown on the site only.',
    'endif::[]',
  ];
  const { doc, notices } = fromAsciiDoc(lines.join('\n'));
  assert.equal(doc.title, 'Garden Guide');
  assert.deepEqual(doc.meta, { author: 'A. Gardener', product: 'Seedbox' });
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [t('Welcome to Seedbox, see '), { type: 'link', href: '#watering', children: [t('the watering part')] }, t('.')] },
    { type: 'heading', level: 2, content: [t('Planting')], id: 'planting' },
    {
      type: 'list',
      ordered: false,
      items: [{ content: [t('Beans')], children: [{ type: 'list', ordered: false, items: [[t('Pole beans')]] }] }, [t('Peas')]],
    },
    { type: 'heading', level: 3, content: [t('Watering')], id: 'watering' },
    { type: 'code', value: 'water(beds);', lang: 'java' },
    { type: 'table', head: [[t('Bed')], [t('Rows')]], rows: [[[t('North')], [t('4')]]] },
    { type: 'callout', tone: 'warning', content: [t('Do '), { type: 'strong', children: [t('not')] }, t(' water at noon.')] },
    { type: 'image', src: 'images/beds.png', alt: 'Garden beds', width: 640, height: 480 },
    { type: 'paragraph', content: [t('ifdef::env-site[]')] },
    { type: 'paragraph', content: [t('Shown on the site only.')] },
    { type: 'paragraph', content: [t('endif::[]')] },
  ]);
  assert.deepEqual(at(notices), [
    { code: 'asciidoc_kept_as_text', path: '/blocks/8', line: lines.indexOf('ifdef::env-site[]') + 1 },
    { code: 'asciidoc_kept_as_text', path: '/blocks/10', line: lines.indexOf('endif::[]') + 1 },
  ]);
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
});

test('an ordered list with [start], a titled [NOTE] block, a table headed by a blank line and links to a page and a site', () => {
  const adoc = [
    '[start=3]',
    '. Dig',
    '.. Deep',
    '. Sow',
    '',
    '.Before you start',
    '[NOTE]',
    '====',
    'Wear gloves.',
    '',
    'Keep water near.',
    '====',
    '',
    '|===',
    '| Tool | Use',
    '',
    '| Spade | Digging',
    '|===',
    '',
    'Read link:other.adoc[the _other_ page] and https://example.org[the site] or {missing}.',
  ].join('\n');
  const { doc, notices } = fromAsciiDoc(adoc);
  assert.deepEqual(doc, {
    blocks: [
      { type: 'list', ordered: true, items: [{ content: [t('Dig')], children: [{ type: 'list', ordered: true, items: [[t('Deep')]] }] }, [t('Sow')]], start: 3 },
      { type: 'callout', tone: 'info', title: 'Before you start', content: [t('Wear gloves.')], slots: { body: [{ type: 'paragraph', content: [t('Keep water near.')] }] } },
      { type: 'table', head: [[t('Tool')], [t('Use')]], rows: [[[t('Spade')], [t('Digging')]]] },
      {
        type: 'paragraph',
        content: [
          t('Read '),
          { type: 'link', href: './other.adoc', children: [t('the '), { type: 'em', children: [t('other')] }, t(' page')] },
          t(' and '),
          { type: 'link', href: 'https://example.org', children: [t('the site')] },
          t(' or {missing}.'),
        ],
      },
    ],
  });
  assert.deepEqual(notices, []);
  assert.equal(validate(doc).ok, true);
});

test('a .Title over code, a [quote] style and a ____ block keep their words, one notice per kind; a // comment is dropped', () => {
  const adoc = ['// a comment', '.Example', '----', 'ls', '----', '', '[quote, A. Writer]', '____', 'Less is more.', '____'].join('\n');
  const { doc, notices } = fromAsciiDoc(adoc);
  assert.deepEqual(doc, {
    blocks: [
      { type: 'paragraph', content: [t('Example')] },
      { type: 'code', value: 'ls' },
      { type: 'paragraph', content: [t('Less is more.')] },
    ],
  });
  assert.deepEqual(at(notices), [
    { code: 'asciidoc_kept_as_text', path: '/blocks/0', line: 2 },
    { code: 'asciidoc_kept_as_text', path: '/blocks/2', line: 7 },
    { code: 'asciidoc_kept_as_text', path: '/blocks/2', line: 8 },
  ]);
  assert.equal(validate(doc).ok, true);
});
