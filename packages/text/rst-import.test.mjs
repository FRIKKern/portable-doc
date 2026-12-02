import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromRst } from './index.js';

const t = (value) => ({ type: 'text', value });
const at = (notices) => notices.map(({ code, path, line }) => ({ code, path, line }));

test('a Sphinx page reads as a valid doc: title and meta, labelled sections, a nested enumerated list, code, a grid table, a warning, a figure and a :ref: link; a toctree keeps its words', () => {
  const rst = [
    ':Author: A. Gardener',
    '',
    '=============',
    'Garden guide',
    '=============',
    '',
    'Intro text with **strong**, *em*, ``code`` and `the site <https://example.com>`_.',
    '',
    '.. _planting:',
    '',
    'Planting',
    '========',
    '',
    '3. Dig',
    '4. Sow',
    '',
    '   #. Beans',
    '   #. Peas',
    '',
    'See :ref:`planting` and :ref:`Soil <soil>`.',
    '',
    '.. _soil:',
    '',
    'Soil',
    '----',
    '',
    '.. code-block:: python',
    '',
    '   print("hi")',
    '',
    '+------+------+',
    '| Name | Rows |',
    '+======+======+',
    '| Bean | 4    |',
    '+------+------+',
    '',
    '.. warning:: Frost kills seedlings.',
    '',
    '.. figure:: beans.png',
    '   :alt: Bean rows',
    '   :width: 300',
    '',
    '   Bean rows in May.',
    '',
    '.. toctree::',
    '   :maxdepth: 2',
    '',
    '   intro',
    '   usage',
    '',
  ].join('\n');
  const { doc, notices } = fromRst(rst);
  assert.equal(doc.title, 'Garden guide');
  assert.deepEqual(doc.meta, { author: 'A. Gardener' });
  assert.deepEqual(doc.blocks, [
    {
      type: 'paragraph',
      content: [
        t('Intro text with '),
        { type: 'strong', children: [t('strong')] },
        t(', '),
        { type: 'em', children: [t('em')] },
        t(', '),
        { type: 'code', value: 'code' },
        t(' and '),
        { type: 'link', href: 'https://example.com', children: [t('the site')] },
        t('.'),
      ],
    },
    { type: 'heading', level: 1, content: [t('Planting')], id: 'planting' },
    {
      type: 'list',
      ordered: true,
      start: 3,
      items: [[t('Dig')], { content: [t('Sow')], children: [{ type: 'list', ordered: true, items: [[t('Beans')], [t('Peas')]] }] }],
    },
    {
      type: 'paragraph',
      content: [t('See '), { type: 'link', href: '#planting', children: [t('Planting')] }, t(' and '), { type: 'link', href: '#soil', children: [t('Soil')] }, t('.')],
    },
    { type: 'heading', level: 2, content: [t('Soil')], id: 'soil' },
    { type: 'code', value: 'print("hi")', lang: 'python' },
    { type: 'table', head: [[t('Name')], [t('Rows')]], rows: [[[t('Bean')], [t('4')]]] },
    { type: 'callout', tone: 'warning', content: [t('Frost kills seedlings.')] },
    { type: 'figure', child: { type: 'image', src: 'beans.png', alt: 'Bean rows', width: 300 }, caption: 'Bean rows in May.' },
    { type: 'paragraph', content: [t('intro usage')] },
  ]);
  assert.deepEqual(at(notices), [{ code: 'rst_directive_kept_as_text', path: '/blocks/9', line: 45 }]);
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
});

test('a literal block, a titled admonition, a simple table, nested bullets and a named target read; a :doc: role and a substitution keep their words, one notice each', () => {
  const rst = [
    'Intro',
    '=====',
    '',
    'Run this::',
    '',
    '   make all',
    '',
    '.. admonition:: Before you start',
    '   :class: tip',
    '',
    '   Read the notes.',
    '',
    '=====  =====',
    'Name   Rows',
    '=====  =====',
    'Bean   4',
    'Pea    2',
    '=====  =====',
    '',
    '- one',
    '- two',
    '',
    '  * deep',
    '',
    'Read the docs_ and :doc:`usage`. |version| is out, |version| still.',
    '',
    '.. _docs: https://example.com/docs',
  ].join('\n');
  const { doc, notices } = fromRst(rst);
  assert.equal(doc.title, 'Intro');
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [t('Run this:')] },
    { type: 'code', value: 'make all' },
    { type: 'callout', tone: 'info', title: 'Before you start', content: [t('Read the notes.')] },
    { type: 'table', head: [[t('Name')], [t('Rows')]], rows: [[[t('Bean')], [t('4')]], [[t('Pea')], [t('2')]]] },
    { type: 'list', ordered: false, items: [[t('one')], { content: [t('two')], children: [{ type: 'list', ordered: false, items: [[t('deep')]] }] }] },
    {
      type: 'paragraph',
      content: [t('Read the '), { type: 'link', href: 'https://example.com/docs', children: [t('docs')] }, t(' and usage. |version| is out, |version| still.')],
    },
  ]);
  assert.deepEqual(at(notices), [
    { code: 'rst_role_kept_as_text', path: '/blocks/5', line: 25 },
    { code: 'rst_substitution_kept_as_text', path: '/blocks/5', line: 25 },
  ]);
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
});

test('fromRst never throws: no text, a bare title and unclosed markup each give a valid doc', () => {
  for (const rst of [undefined, '', 'Only\n====\n', '``open *half **and `tick', '.. note::', '- \n#.\n+--+\n']) {
    const { doc } = fromRst(rst);
    assert.ok(validate(doc).ok, String(rst));
  }
});
