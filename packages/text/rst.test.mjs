import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toRst } from './index.js';

const t = (value) => ({ type: 'text', value });
const linked = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });

const DOC = {
  title: 'Guide',
  blocks: [
    { type: 'heading', level: 1, id: 'intro', content: [t('Install')] },
    { type: 'paragraph', content: [t('See '), linked('usage', '#usage'), t(' and the '), linked('docs', 'https://example.com/docs'), t('.[1]')] },
    { type: 'heading', level: 2, id: 'usage', content: [t('Usage')] },
    { type: 'list', items: [{ content: [t('one')], children: [{ type: 'list', ordered: true, items: [[t('a')], [t('b')]] }] }, [t('two')]] },
    { type: 'heading', level: 3, content: [t('Deep')] },
    { type: 'code', lang: 'py', value: "print('hi')\n\n  x = 1" },
    { type: 'table', head: [[t('Name')], [t('Size')]], rows: [[[t('a')], [t('1')]]] },
    { type: 'callout', tone: 'warning', title: 'Careful', content: [t('Mind the gap')] },
    { type: 'figure', child: { type: 'image', src: 'https://example.com/a.png', alt: 'A cat', width: 320 }, caption: 'The cat' },
    { type: 'equation', tex: 'E = mc^2', display: true },
    { type: 'divider' },
    { type: 'paragraph', content: [t('Second note[2].')] },
    { type: 'footnote', notes: [{ text: 'First.' }, { text: 'Second.' }] },
  ],
};

const RST = `=====
Guide
=====

.. _intro:

Install
=======

See :ref:\`usage <usage>\` and the \`docs <https://example.com/docs>\`__.\\ [#f1]_

.. _usage:

Usage
-----

- one

  #. a
  #. b

- two

Deep
~~~~

.. code-block:: py

   print('hi')

     x = 1

.. list-table::
   :header-rows: 1

   * - Name
     - Size
   * - a
     - 1

.. warning::

   **Careful**

   Mind the gap

.. figure:: https://example.com/a.png
   :alt: A cat
   :width: 320px

   The cat

.. math::

   E = mc^2

----

Second note\\ [#f2]_.

.. [#f1] First.
.. [#f2] Second.
`;

test('toRst writes a doc line for line: title, labelled sections, a :ref:, lists, code, a list-table, a callout, a figure, math, a transition and footnotes', () => {
  assert.equal(toRst(DOC), RST);
});

test('toRst escapes text rst reads as markup: stars, backticks, pipes, a closing _, a leading .. or 1., a closing ::', () => {
  const para = (value) => ({ type: 'paragraph', content: [t(value)] });
  const blocks = [para('*stars* stay text'), para('.. not a comment'), para('1. not a list'), para('snake_case and name_ and |sub| and `tick`'), para('ends with::')];
  assert.equal(toRst(blocks), '\\*stars\\* stay text\n\n\\.. not a comment\n\n\\1. not a list\n\nsnake_case and name\\_ and \\|sub\\| and \\`tick\\`\n\nends with:\\:\n');
});

test('toRst keeps a title a first heading says once, sets a heading inside a callout as a rubric, and numbers a list from its start', () => {
  const doc = {
    title: 'Guide',
    blocks: [
      { type: 'heading', level: 1, content: [t('Guide')] },
      { type: 'callout', tone: 'info', content: [t('Read')], slots: { body: [{ type: 'heading', level: 2, content: [t('Inside')] }] } },
      { type: 'list', ordered: true, start: 3, items: [[t('three')], [t('four')]] },
      { type: 'equation', tex: 'a^2' },
    ],
  };
  assert.equal(toRst(doc), 'Guide\n=====\n\n.. note::\n\n   Read\n\n   .. rubric:: Inside\n\n3. three\n4. four\n\n:math:`a^2`\n');
});

test('a mark inside a link is written as its words, and lost names the block', () => {
  const lost = [];
  const blocks = [{ type: 'paragraph', content: [{ type: 'text', value: 'here', marks: [{ type: 'bold' }, { type: 'link', href: 'https://example.com' }] }] }];
  assert.equal(toRst(blocks, { lost }), '`here <https://example.com>`__\n');
  assert.deepEqual(lost.map((l) => l.path), ['/blocks/0']);
});
