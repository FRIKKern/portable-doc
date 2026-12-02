// SPDX-License-Identifier: Apache-2.0
// fromRst: a Sphinx page's reStructuredText as a doc that passes validate.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { RST_KEPT_AS_TEXT, fromRst } from './index.js';

const t = (value) => ({ type: 'text', value });
const valid = (doc) => {
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors, null, 1));
};

const LINES = [
  '.. _top:',
  '',
  '==========',
  'User guide',
  '==========',
  '',
  ':Author: Docs team',
  ':Version: 1.2',
  '',
  'Intro with **bold**, *soft*, ``code`` and `the site <https://example.com/>`_.',
  '',
  '.. _install:',
  '',
  'Install',
  '=======',
  '',
  'Steps:',
  '',
  '#. Get the package.',
  '',
  '   a. Download it.',
  '   b. Unpack it.',
  '',
  '#. Run it.',
  '',
  '.. code-block:: python',
  '',
  '   import guide',
  '   guide.run()',
  '',
  'Options',
  '-------',
  '',
  '+--------+---------+',
  '| Name   | Default |',
  '+========+=========+',
  '| width  | 80      |',
  '+--------+---------+',
  '| colour | auto    |',
  '+--------+---------+',
  '',
  '.. warning::',
  '',
  '   Back up first.',
  '',
  '.. figure:: images/flow.png',
  '   :alt: The flow',
  '   :width: 400',
  '',
  '   How data flows.',
  '',
  'See :ref:`install` before you start.',
  '',
  '.. toctree::',
  '   :maxdepth: 2',
  '',
  '   intro',
  '   usage',
];

test('a Sphinx page imports as a valid doc: title, meta, sections with a label, lists, code, table, callout, figure, :ref: and the toctree as text', () => {
  const { doc, notices } = fromRst(LINES.join('\n'));
  valid(doc);
  assert.equal(doc.title, 'User guide');
  assert.deepEqual(doc.meta, { author: 'Docs team', version: '1.2' });
  assert.deepEqual(doc.blocks, [
    {
      type: 'paragraph',
      content: [
        t('Intro with '),
        { type: 'strong', children: [t('bold')] },
        t(', '),
        { type: 'em', children: [t('soft')] },
        t(', '),
        { type: 'code', value: 'code' },
        t(' and '),
        { type: 'link', href: 'https://example.com/', children: [t('the site')] },
        t('.'),
      ],
    },
    { type: 'heading', level: 2, id: 'install', content: [t('Install')] },
    { type: 'paragraph', content: [t('Steps:')] },
    {
      type: 'list',
      ordered: true,
      items: [
        { content: [t('Get the package.')], children: [{ type: 'list', ordered: true, items: [[t('Download it.')], [t('Unpack it.')]] }] },
        [t('Run it.')],
      ],
    },
    { type: 'code', value: 'import guide\nguide.run()', lang: 'python' },
    { type: 'heading', level: 3, content: [t('Options')] },
    { type: 'table', head: [[t('Name')], [t('Default')]], rows: [[[t('width')], [t('80')]], [[t('colour')], [t('auto')]]] },
    { type: 'callout', tone: 'warning', content: [t('Back up first.')] },
    { type: 'figure', child: { type: 'image', src: './images/flow.png', alt: 'The flow', width: 400 }, caption: 'How data flows.' },
    { type: 'paragraph', content: [t('See '), { type: 'link', href: '#install', children: [t('Install')] }, t(' before you start.')] },
    { type: 'paragraph', content: [t('intro usage')] },
  ]);
  assert.deepEqual(notices, [
    { code: RST_KEPT_AS_TEXT, path: '/blocks/10', line: LINES.indexOf('.. toctree::') + 1, kind: 'toctree directive', fix: 'toctree directive kept as its words' },
  ]);
});

test('literal blocks after ::, a simple table, the other admonitions, a numbered start and unknown roles', () => {
  const { doc, notices } = fromRst([
    'Run this::',
    '',
    '   make all',
    '',
    '=====  =====',
    'Key    Value',
    '=====  =====',
    'a      one',
    'b      two',
    '=====  =====',
    '',
    '.. tip:: Save often.',
    '',
    '.. admonition:: Read me',
    '',
    '   Words.',
    '',
    '3. three',
    '4. four',
    '',
    'Call :func:`~pkg.mod.run` and :doc:`intro`.',
  ].join('\n'));
  valid(doc);
  assert.equal(doc.title, undefined);
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [t('Run this:')] },
    { type: 'code', value: 'make all' },
    { type: 'table', head: [[t('Key')], [t('Value')]], rows: [[[t('a')], [t('one')]], [[t('b')], [t('two')]]] },
    { type: 'callout', tone: 'success', content: [t('Save often.')] },
    { type: 'callout', tone: 'info', title: 'Read me', content: [t('Words.')] },
    { type: 'list', ordered: true, items: [[t('three')], [t('four')]], start: 3 },
    { type: 'paragraph', content: [t('Call '), { type: 'code', value: 'run' }, t(' and intro.')] },
  ]);
  assert.deepEqual(notices.map((n) => n.kind), [':func: role', ':doc: role']);
});

test('odd input never throws and still validates', () => {
  for (const src of ['', '::', '..', '====\n', '+--+\n| a', '=== ===\nx y', '- \n', '#.', '.. figure:: javascript:alert(1)\n\n   Cap']) {
    const { doc } = fromRst(src);
    valid(doc);
  }
});
