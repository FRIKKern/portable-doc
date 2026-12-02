import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromRst } from './index.js';

const t = (value) => ({ type: 'text', value });

test('a Sphinx page reads as a valid doc: title and meta, two section levels with a label, a nested enumerated list, a code-block, a grid table, a warning, a figure, a :ref: and a toctree kept as text', () => {
  const rst = [
    'Field Guide',
    '===========',
    '',
    ':author: A. Writer',
    '',
    'Intro',
    '-----',
    '',
    'See :ref:`care` and `the site <https://example.com>`_ for **Garden** use.',
    '',
    '#. Dig',
    '#. Plant',
    '',
    '   3. Deep',
    '   4. Wide',
    '',
    '.. code-block:: python',
    '',
    '   def bed():',
    '       return 4',
    '',
    '.. _care:',
    '',
    'Care',
    '~~~~',
    '',
    '+------+------+',
    '| Name | Rows |',
    '+======+======+',
    '| Bean | 4    |',
    '+------+------+',
    '',
    '.. warning:: Mind the *frost*.',
    '',
    '.. figure:: beds.png',
    '   :alt: Raised beds',
    '   :width: 640',
    '',
    '   Beds in spring.',
    '',
    '.. toctree::',
    '   :maxdepth: 2',
    '',
    '   install',
    '   usage',
  ].join('\n');
  const { doc, notices } = fromRst(rst);
  assert.deepEqual(doc, {
    title: 'Field Guide',
    meta: { author: 'A. Writer' },
    blocks: [
      { type: 'heading', level: 2, content: [t('Intro')] },
      {
        type: 'paragraph',
        content: [
          t('See '),
          { type: 'link', href: '#care', children: [t('Care')] },
          t(' and '),
          { type: 'link', href: 'https://example.com', children: [t('the site')] },
          t(' for '),
          { type: 'strong', children: [t('Garden')] },
          t(' use.'),
        ],
      },
      {
        type: 'list',
        ordered: true,
        items: [[t('Dig')], { content: [t('Plant')], children: [{ type: 'list', ordered: true, start: 3, items: [[t('Deep')], [t('Wide')]] }] }],
      },
      { type: 'code', value: 'def bed():\n    return 4', lang: 'python' },
      { type: 'heading', level: 3, content: [t('Care')], id: 'care' },
      { type: 'table', head: [[t('Name')], [t('Rows')]], rows: [[[t('Bean')], [t('4')]]] },
      { type: 'callout', tone: 'warning', content: [t('Mind the '), { type: 'em', children: [t('frost')] }, t('.')] },
      { type: 'figure', child: { type: 'image', src: 'beds.png', alt: 'Raised beds', width: 640 }, caption: 'Beds in spring.' },
      { type: 'paragraph', content: [t('install usage')] },
    ],
  });
  assert.deepEqual(
    notices.map(({ code, kind, path, line }) => ({ code, kind, path, line })),
    [{ code: 'rst_kept_as_text', kind: 'toctree::', path: '/blocks/8', line: 41 }],
  );
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
});

test('an overlined title, a literal block after ::, a named target, a simple table, an admonition with a title and an unknown role kept as its words', () => {
  const rst = [
    '=======',
    ' Notes',
    '=======',
    '',
    'Setup',
    '=====',
    '',
    'Read the guide_ first::',
    '',
    '   pip install garden',
    '',
    '.. _guide: https://example.com/guide',
    '',
    '=====  =====',
    'Name   Rows',
    '=====  =====',
    'Bean   4',
    '=====  =====',
    '',
    '.. admonition:: Before you start',
    '',
    '   Water early.',
    '',
    '   - Morning',
    '   - Evening',
    '',
    'See :py:func:`plant` and ``bed``.',
  ].join('\n');
  const { doc, notices } = fromRst(rst);
  assert.deepEqual(doc, {
    title: 'Notes',
    blocks: [
      { type: 'heading', level: 2, content: [t('Setup')] },
      { type: 'paragraph', content: [t('Read the '), { type: 'link', href: 'https://example.com/guide', children: [t('guide')] }, t(' first:')] },
      { type: 'code', value: 'pip install garden' },
      { type: 'table', head: [[t('Name')], [t('Rows')]], rows: [[[t('Bean')], [t('4')]]] },
      {
        type: 'callout',
        tone: 'info',
        title: 'Before you start',
        content: [t('Water early.')],
        slots: { body: [{ type: 'list', ordered: false, items: [[t('Morning')], [t('Evening')]] }] },
      },
      { type: 'paragraph', content: [t('See plant and '), { type: 'code', value: 'bed' }, t('.')] },
    ],
  });
  assert.deepEqual(
    notices.map(({ code, kind, path, line }) => ({ code, kind, path, line })),
    [{ code: 'rst_kept_as_text', kind: ':py:func:', path: '/blocks/5', line: 27 }],
  );
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
});

test('a list-table cell of two paragraphs is no table: the directive keeps both paragraphs\' words, with a notice', () => {
  const rst = [
    '.. list-table::',
    '',
    '   * - Bean',
    '     - Water early.',
    '',
    '       Shade at noon.',
  ].join('\n');
  const { doc, notices } = fromRst(rst);
  assert.deepEqual(doc, { blocks: [{ type: 'paragraph', content: [t('* - Bean - Water early. Shade at noon.')] }] });
  assert.deepEqual(
    notices.map(({ code, kind, path, line }) => ({ code, kind, path, line })),
    [{ code: 'rst_kept_as_text', kind: 'list-table::', path: '/blocks/0', line: 1 }],
  );
  const r = validate(doc);
  assert.ok(r.ok, JSON.stringify(r.errors));
});
