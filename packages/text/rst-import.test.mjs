// SPDX-License-Identifier: Apache-2.0
// fromRst: a Sphinx page's sections, lists, code, tables, admonitions, figures and :ref: links as a valid doc.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromRst } from './index.js';

const t = (value) => ({ type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });

const GUIDE = `=====
Guide
=====

:author: Ada
:version: 2

Read **this**, *that*, \`\`run()\`\` and \`the site <https://example.com/docs>\`_.

.. _install:

Install
-------

#. First step

   #. Sub one
   #. Sub two

#. Second step

Details
~~~~~~~

.. code-block:: python

   print("hi")

+-------+-------+
| Name  | Value |
+=======+=======+
| a     | 1     |
+-------+-------+

.. warning:: Mind the gap.

.. figure:: images/chart.png
   :alt: A chart
   :width: 400

   The chart caption.

See :ref:\`install\`.

.. toctree::
   :maxdepth: 2

   intro
   usage
`;

test('a Sphinx page imports as a valid doc with its sections, list, code, table, callout, figure and :ref: link', () => {
  const { doc, notices } = fromRst(GUIDE);
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors, null, 1));
  assert.equal(doc.title, 'Guide');
  assert.deepEqual(doc.meta, { author: 'Ada', version: '2' });
  assert.deepEqual(doc.blocks, [
    p(t('Read '), { type: 'strong', children: [t('this')] }, t(', '), { type: 'em', children: [t('that')] }, t(', '), { type: 'code', value: 'run()' }, t(' and '), { type: 'link', href: 'https://example.com/docs', children: [t('the site')] }, t('.')),
    { type: 'heading', level: 1, id: 'install', content: [t('Install')] },
    {
      type: 'list',
      ordered: true,
      items: [{ content: [t('First step')], children: [{ type: 'list', ordered: true, items: [[t('Sub one')], [t('Sub two')]] }] }, [t('Second step')]],
    },
    { type: 'heading', level: 2, content: [t('Details')] },
    { type: 'code', value: 'print("hi")', lang: 'python' },
    { type: 'table', head: [[t('Name')], [t('Value')]], rows: [[[t('a')], [t('1')]]] },
    { type: 'callout', tone: 'warning', content: [t('Mind the gap.')] },
    { type: 'figure', child: { type: 'image', src: './images/chart.png', alt: 'A chart', width: 400 }, caption: 'The chart caption.' },
    p(t('See '), { type: 'link', href: '#install', children: [t('Install')] }, t('.')),
    p(t('intro usage')),
  ]);
  assert.deepEqual(notices, [{ code: 'rst_kept_as_text', path: '/blocks/9', line: 45, kind: '.. toctree::', fix: 'its words are kept; write it as a paragraph, a list or a supported directive' }]);
});

test('a literal block after :: is code, a simple table keeps its header row, and a list keeps its start', () => {
  const { doc } = fromRst('Run this::\n\n    make all\n\n=====  =====\nKey    Value\n=====  =====\nx      1\ny      2\n=====  =====\n\n3. three\n4. four\n\n.. admonition:: Heads up\n\n   Body words.\n');
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks, [
    p(t('Run this:')),
    { type: 'code', value: 'make all' },
    { type: 'table', head: [[t('Key')], [t('Value')]], rows: [[[t('x')], [t('1')]], [[t('y')], [t('2')]]] },
    { type: 'list', ordered: true, start: 3, items: [[t('three')], [t('four')]] },
    { type: 'callout', tone: 'info', title: 'Heads up', content: [t('Body words.')] },
  ]);
});
