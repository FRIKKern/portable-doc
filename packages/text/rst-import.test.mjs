// A Sphinx page imports: sections by their underline, a lone first title the doc's title, labels as
// ids and :ref: as #links to them, lists, code, tables, admonitions, figures and links; any other
// directive or role keeps its words with one rst_kept_as_text notice per kind.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromRst, RST_KEPT_AS_TEXT } from './index.js';

const t = (value) => ({ type: 'text', value });
const read = (rst) => {
  const out = fromRst(rst);
  assert.deepEqual(validate(out.doc), { ok: true }, rst);
  return out;
};

const GUIDE = `:tocdepth: 2

=====
Guide
=====

.. _install:

Install
=======

Set up the tool.

#. First step

   #. Sub step one
   #. Sub step two

#. Second step

.. code-block:: python

   print("hi")

Usage
-----

+------+-------+
| Name | Value |
+======+=======+
| a    | 1     |
+------+-------+

.. warning:: Back up first.

.. figure:: _static/chart.png
   :alt: A chart
   :width: 200

   Sales by month.

See :ref:\`install\` and \`Python <https://www.python.org>\`_.

.. toctree::
   :maxdepth: 2

   intro
   api
`;

test('a Sphinx guide imports as a valid doc with its title, sections, list, code, table, warning, figure and links', () => {
  const { doc, notices } = read(GUIDE);
  assert.equal(doc.title, 'Guide');
  assert.deepEqual(doc.meta, { tocdepth: '2' });
  const [install, para, list, code, usage, table, warning, figure, see, toc] = doc.blocks;
  assert.equal(doc.blocks.length, 10);
  assert.deepEqual(install, { type: 'heading', level: 2, content: [t('Install')], id: 'install' });
  assert.deepEqual(para, { type: 'paragraph', content: [t('Set up the tool.')] });
  assert.deepEqual(list, {
    type: 'list',
    ordered: true,
    items: [
      { content: [t('First step')], children: [{ type: 'list', ordered: true, items: [[t('Sub step one')], [t('Sub step two')]] }] },
      [t('Second step')],
    ],
  });
  assert.deepEqual(code, { type: 'code', value: 'print("hi")', lang: 'python' });
  assert.deepEqual(usage, { type: 'heading', level: 3, content: [t('Usage')] });
  assert.deepEqual(table, { type: 'table', head: [[t('Name')], [t('Value')]], rows: [[[t('a')], [t('1')]]] });
  assert.deepEqual(warning, { type: 'callout', tone: 'warning', content: [t('Back up first.')] });
  assert.deepEqual(figure, { type: 'figure', child: { type: 'image', src: './_static/chart.png', alt: 'A chart', width: 200 }, caption: 'Sales by month.' });
  assert.deepEqual(see.content, [
    t('See '),
    { type: 'link', href: '#install', children: [t('Install')] },
    t(' and '),
    { type: 'link', href: 'https://www.python.org', children: [t('Python')] },
    t('.'),
  ]);
  assert.deepEqual(toc, { type: 'paragraph', content: [t('intro\napi')] });
  const line = GUIDE.split('\n').indexOf('.. toctree::') + 1;
  assert.deepEqual(notices.map(({ code, kind, path, line: at }) => ({ code, kind, path, line: at })), [{ code: RST_KEPT_AS_TEXT, kind: 'the toctree directive', path: '/blocks/9', line }]);
});

test('a literal block after ::, a simple table, inline marks and a named target read too', () => {
  const rst = 'Intro::\n\n   $ pip install tool\n\n====  =====\nName  Kind\n====  =====\na     *x*\n====  =====\n\n- **bold** and ``code``\n- see Python_\n\n.. _Python: https://www.python.org\n';
  const { doc, notices } = read(rst);
  assert.deepEqual(doc, {
    blocks: [
      { type: 'paragraph', content: [t('Intro:')] },
      { type: 'code', value: '$ pip install tool' },
      { type: 'table', head: [[t('Name')], [t('Kind')]], rows: [[[t('a')], [{ type: 'em', children: [t('x')] }]]] },
      {
        type: 'list',
        ordered: false,
        items: [
          [{ type: 'strong', children: [t('bold')] }, t(' and '), { type: 'code', value: 'code' }],
          [t('see '), { type: 'link', href: 'https://www.python.org', children: [t('Python')] }],
        ],
      },
    ],
  });
  assert.deepEqual(notices, []);
});

test('a role or directive not read keeps its words, with one notice per kind', () => {
  const { doc, notices } = read('Call :func:`~pkg.mod.run` and :func:`stop`.\n\n.. toctree::\n\n   a\n\n.. toctree::\n\n   b\n');
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [t('Call run and stop.')] },
    { type: 'paragraph', content: [t('a')] },
    { type: 'paragraph', content: [t('b')] },
  ]);
  assert.deepEqual(notices.map((n) => [n.kind, n.path, n.line]), [['the :func: role', '/blocks/0', 1], ['the toctree directive', '/blocks/1', 3]]);
});
