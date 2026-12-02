import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromRst } from './index.js';

const t = (value) => ({ type: 'text', value });
const at = (notices) => notices.map(({ code, path, line }) => ({ code, path, line }));

test('a Sphinx page reads as a valid doc: title, labelled sections, a nested list, code, a grid table, a warning, a figure, a :ref: and a toctree kept as text', () => {
  const lines = [
    '=====',
    'Guide',
    '=====',
    '',
    ':author: A. Writer',
    ':language: en',
    '',
    'Read :ref:`install` first, or see `the site <https://example.com>`_.',
    '',
    '.. _install:',
    '',
    'Install',
    '=======',
    '',
    '#. Get it',
    '#. Set it up',
    '',
    '   #. Unpack',
    '   #. Run',
    '',
    '.. code-block:: python',
    '',
    '   print("hi")',
    '',
    'Details',
    '-------',
    '',
    '+------+------+',
    '| Name | Rows |',
    '+======+======+',
    '| Bean | 4    |',
    '+------+------+',
    '',
    '.. warning:: Keep it dry.',
    '',
    '.. figure:: plot.png',
    '   :alt: A plot',
    '   :width: 300',
    '',
    '   The yield by week.',
    '',
    '.. toctree::',
    '   :maxdepth: 2',
    '',
    '   intro',
    '   usage',
    '',
  ];
  const { doc, notices } = fromRst(lines.join('\n'));
  assert.equal(doc.title, 'Guide');
  assert.deepEqual(doc.meta, { author: 'A. Writer', lang: 'en' });
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: [t('Guide')] },
    {
      type: 'paragraph',
      content: [
        t('Read '),
        { type: 'link', href: '#install', children: [t('Install')] },
        t(' first, or see '),
        { type: 'link', href: 'https://example.com', children: [t('the site')] },
        t('.'),
      ],
    },
    { type: 'heading', level: 2, content: [t('Install')], id: 'install' },
    {
      type: 'list',
      ordered: true,
      items: [[t('Get it')], { content: [t('Set it up')], children: [{ type: 'list', ordered: true, items: [[t('Unpack')], [t('Run')]] }] }],
    },
    { type: 'code', value: 'print("hi")', lang: 'python' },
    { type: 'heading', level: 3, content: [t('Details')] },
    { type: 'table', head: [[t('Name')], [t('Rows')]], rows: [[[t('Bean')], [t('4')]]] },
    { type: 'callout', tone: 'warning', content: [t('Keep it dry.')] },
    { type: 'figure', child: { type: 'image', src: './plot.png', alt: 'A plot', width: 300 }, caption: 'The yield by week.' },
    { type: 'paragraph', content: [t('.. toctree::')] },
    { type: 'paragraph', content: [t('intro usage')] },
  ]);
  assert.deepEqual(at(notices), [{ code: 'rst_directive_kept_as_text', path: '/blocks/9', line: lines.indexOf('.. toctree::') + 1 }]);
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
});

test('marks, named targets, a bullet list, a :: literal block, a simple table, a titled admonition and a hint; an unknown role keeps its words with one notice', () => {
  const rst = [
    'Intro',
    '-----',
    '',
    'Use **bold**, *it*, ``x = 1`` and `Docs`_ or Docs_; see :py:func:`run`.',
    '',
    '.. _Docs: https://docs.example.com',
    '',
    '- one',
    '- two',
    '',
    'Example::',
    '',
    '    a = 1',
    '',
    '=====  =====',
    'Name   Rows',
    '=====  =====',
    'Bean   4',
    '=====  =====',
    '',
    '.. admonition:: Mind the frost',
    '',
    '   Cover at night.',
    '',
    '.. hint:: Water early.',
  ].join('\n');
  const { doc, notices } = fromRst(rst);
  const docs = (words) => ({ type: 'link', href: 'https://docs.example.com', children: [t(words)] });
  assert.deepEqual(doc, {
    title: 'Intro',
    blocks: [
      { type: 'heading', level: 1, content: [t('Intro')] },
      {
        type: 'paragraph',
        content: [
          t('Use '),
          { type: 'strong', children: [t('bold')] },
          t(', '),
          { type: 'em', children: [t('it')] },
          t(', '),
          { type: 'code', value: 'x = 1' },
          t(' and '),
          docs('Docs'),
          t(' or '),
          docs('Docs'),
          t('; see run.'),
        ],
      },
      { type: 'list', ordered: false, items: [[t('one')], [t('two')]] },
      { type: 'paragraph', content: [t('Example:')] },
      { type: 'code', value: 'a = 1' },
      { type: 'table', head: [[t('Name')], [t('Rows')]], rows: [[[t('Bean')], [t('4')]]] },
      { type: 'callout', tone: 'info', title: 'Mind the frost', content: [t('Cover at night.')] },
      { type: 'callout', tone: 'success', content: [t('Water early.')] },
    ],
  });
  assert.deepEqual(at(notices), [{ code: 'rst_role_kept_as_text', path: '/blocks/1', line: 4 }]);
  assert.equal(validate(doc).ok, true);
});
