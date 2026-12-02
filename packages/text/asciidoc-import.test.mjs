import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromAsciiDoc } from './index.js';

const t = (value) => ({ type: 'text', value });
const strong = (value) => ({ type: 'strong', children: [t(value)] });

test('an AsciiDoc page reads as a valid doc: title and meta, sections with ids, a nested list, source, a table, a warning, an image, and an ifdef:: kept as text', () => {
  const adoc = [
    '= Field Guide',
    ':author: A. Writer',
    ':product: Garden',
    '',
    '[[intro]]',
    '== Intro',
    '',
    'See <<care,the care notes>> and https://example.com[the site] for *{product}* use.',
    '',
    '* Dig',
    '** Deep',
    '* Plant',
    '',
    '[#care]',
    '=== Care',
    '',
    '[source,java]',
    '----',
    'class Bed {}',
    '----',
    '',
    '[cols="1,1",options="header"]',
    '|===',
    '|Name |Rows',
    '|Bean |4',
    '|===',
    '',
    'WARNING: Mind the *frost*.',
    '',
    'image::beds.png[Raised beds,640,480]',
    '',
    'ifdef::env-github[]',
  ].join('\n');
  const { doc, notices } = fromAsciiDoc(adoc);
  assert.equal(doc.title, 'Field Guide');
  assert.deepEqual(doc.meta, { author: 'A. Writer', product: 'Garden' });
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 2, content: [t('Intro')], id: 'intro' },
    {
      type: 'paragraph',
      content: [
        t('See '),
        { type: 'link', href: '#care', children: [t('the care notes')] },
        t(' and '),
        { type: 'link', href: 'https://example.com', children: [t('the site')] },
        t(' for '),
        strong('Garden'),
        t(' use.'),
      ],
    },
    {
      type: 'list',
      ordered: false,
      items: [{ content: [t('Dig')], children: [{ type: 'list', ordered: false, items: [[t('Deep')]] }] }, [t('Plant')]],
    },
    { type: 'heading', level: 3, content: [t('Care')], id: 'care' },
    { type: 'code', value: 'class Bed {}', lang: 'java' },
    { type: 'table', head: [[t('Name')], [t('Rows')]], rows: [[[t('Bean')], [t('4')]]] },
    { type: 'callout', tone: 'warning', content: [t('Mind the '), strong('frost'), t('.')] },
    { type: 'image', src: 'beds.png', alt: 'Raised beds', width: 640, height: 480 },
    { type: 'paragraph', content: [t('ifdef::env-github[]')] },
  ]);
  assert.deepEqual(
    notices.map(({ code, kind, path, line }) => ({ code, kind, path, line })),
    [{ code: 'asciidoc_kept_as_text', kind: 'ifdef::', path: '/blocks/8', line: 32 }],
  );
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
});

test('an author line, [start=N], a titled [TIP] block, a quote kept as its words, a literal block and xref: and link: macros', () => {
  const adoc = [
    '= Notes',
    'Ann Writer',
    '',
    '[start=3]',
    '. Three',
    '.. Three a',
    '. Four',
    '',
    '.Before you start',
    '[TIP]',
    '====',
    'Water *early*.',
    '',
    '* Morning',
    '====',
    '',
    '[quote]',
    '____',
    'Less is more.',
    '____',
    '',
    '....',
    'raw  text',
    '....',
    '',
    'xref:setup.adoc#beds[Setup] and link:./b.adoc[B].',
  ].join('\n');
  const { doc, notices } = fromAsciiDoc(adoc);
  assert.deepEqual(doc, {
    title: 'Notes',
    meta: { author: 'Ann Writer' },
    blocks: [
      {
        type: 'list',
        ordered: true,
        start: 3,
        items: [{ content: [t('Three')], children: [{ type: 'list', ordered: true, items: [[t('Three a')]] }] }, [t('Four')]],
      },
      {
        type: 'callout',
        tone: 'success',
        title: 'Before you start',
        content: [t('Water '), strong('early'), t('.')],
        slots: { body: [{ type: 'list', ordered: false, items: [[t('Morning')]] }] },
      },
      { type: 'paragraph', content: [t('Less is more.')] },
      { type: 'code', value: 'raw  text' },
      {
        type: 'paragraph',
        content: [
          { type: 'link', href: './setup.adoc#beds', children: [t('Setup')] },
          t(' and '),
          { type: 'link', href: './b.adoc', children: [t('B')] },
          t('.'),
        ],
      },
    ],
  });
  assert.deepEqual(
    notices.map(({ code, kind, path, line }) => ({ code, kind, path, line })),
    [{ code: 'asciidoc_kept_as_text', kind: 'quote block', path: '/blocks/2', line: 18 }],
  );
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
});
