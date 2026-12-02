import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromAsciiDoc } from './index.js';

const t = (value) => ({ type: 'text', value });
const at = (notices) => notices.map(({ code, path, line, kind }) => ({ code, path, line, kind }));

test('an AsciiDoc page reads as a valid doc: title, meta, sections with ids, a nested list, source, a table, a warning, an image, and ifdef:: kept as text', () => {
  const adoc = [
    '= Install guide',
    ':author: A. Writer',
    ':product: Gardener',
    '',
    'Welcome to {product}.',
    '',
    '[[setup]]',
    '== Set up',
    '',
    '* Get the seeds',
    '** Beans',
    '* Water them',
    '',
    '[source,java]',
    '----',
    'class A {}',
    '----',
    '',
    '[[soil]]',
    '=== Soil',
    '',
    '[cols="1,1",options="header"]',
    '|===',
    '|Name |Rows',
    '|Bean |4',
    '|===',
    '',
    'WARNING: Mind the *frost*, see <<setup,the setup>>.',
    '',
    'image::bed.png[Raised bed,640,480]',
    '',
    'ifdef::env-site[]',
    'Shown on the site.',
    'endif::[]',
  ].join('\n');
  const { doc, notices } = fromAsciiDoc(adoc);
  assert.equal(doc.title, 'Install guide');
  assert.deepEqual(doc.meta, { author: 'A. Writer', product: 'Gardener' });
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [t('Welcome to Gardener.')] },
    { id: 'setup', type: 'heading', level: 1, content: [t('Set up')] },
    {
      type: 'list',
      ordered: false,
      items: [{ content: [t('Get the seeds')], children: [{ type: 'list', ordered: false, items: [[t('Beans')]] }] }, [t('Water them')]],
    },
    { type: 'code', value: 'class A {}', lang: 'java' },
    { id: 'soil', type: 'heading', level: 2, content: [t('Soil')] },
    { type: 'table', head: [[t('Name')], [t('Rows')]], rows: [[[t('Bean')], [t('4')]]] },
    {
      type: 'callout',
      tone: 'warning',
      content: [t('Mind the '), { type: 'strong', children: [t('frost')] }, t(', see '), { type: 'link', href: '#setup', children: [t('the setup')] }, t('.')],
    },
    { type: 'image', src: './bed.png', alt: 'Raised bed', width: 640, height: 480 },
    { type: 'paragraph', content: [t('ifdef::env-site[]')] },
    { type: 'paragraph', content: [t('Shown on the site.')] },
    { type: 'paragraph', content: [t('endif::[]')] },
  ]);
  assert.deepEqual(at(notices), [{ code: 'asciidoc_kept_as_text', path: '/blocks/8', line: 32, kind: 'ifdef::' }]);
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
});

test('[start=N] lists, a titled [NOTE] block, a TIP:, a literal block, marks and link macros, and a sidebar read as written with a notice', () => {
  const adoc = [
    '[start=3]',
    '. Three',
    '.. Three a',
    '. Four',
    '',
    '[NOTE]',
    '.Before you start',
    '====',
    'Read this first.',
    '',
    '* one',
    '====',
    '',
    'TIP: Water early.',
    '',
    '....',
    'literal  text',
    '....',
    '',
    'Use _care_ and `npm ci`, see link:faq.html[the FAQ] or https://example.com[the site].',
    '',
    '****',
    'In a sidebar.',
    '****',
  ].join('\n');
  const { doc, notices } = fromAsciiDoc(adoc);
  assert.deepEqual(doc, {
    blocks: [
      {
        type: 'list',
        ordered: true,
        start: 3,
        items: [{ content: [t('Three')], children: [{ type: 'list', ordered: true, items: [[t('Three a')]] }] }, [t('Four')]],
      },
      {
        type: 'callout',
        tone: 'info',
        title: 'Before you start',
        content: [t('Read this first.')],
        slots: { body: [{ type: 'list', ordered: false, items: [[t('one')]] }] },
      },
      { type: 'callout', tone: 'success', content: [t('Water early.')] },
      { type: 'code', value: 'literal  text' },
      {
        type: 'paragraph',
        content: [
          t('Use '),
          { type: 'em', children: [t('care')] },
          t(' and '),
          { type: 'code', value: 'npm ci' },
          t(', see '),
          { type: 'link', href: './faq.html', children: [t('the FAQ')] },
          t(' or '),
          { type: 'link', href: 'https://example.com', children: [t('the site')] },
          t('.'),
        ],
      },
      { type: 'paragraph', content: [t('In a sidebar.')] },
    ],
  });
  assert.deepEqual(at(notices), [{ code: 'asciidoc_kept_as_text', path: '/blocks/5', line: 22, kind: 'sidebar' }]);
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
});
