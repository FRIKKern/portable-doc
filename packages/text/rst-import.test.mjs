import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { fromRst, toRst } from './index.js';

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

test('a wide simple or grid table is charged its cells before it is built: 16 kB and 64 kB of columns finish in under 1 s, with the budget notice', () => {
  const n = 8000;
  const simple = underBudget(1000, () => fromRst(`${'= '.repeat(n)}=\n${'a\n'.repeat(n)}`));
  assert.deepEqual(simple.notices, [{ code: 'import_work_spent', rule: 'budget', path: '/blocks/0', line: 1, lines: n + 1 }]);
  assert.equal(simple.doc.blocks.length, 1);
  assert.equal(simple.doc.blocks[0].type, 'paragraph');
  const g = 21_000;
  const grid = underBudget(1000, () => fromRst(`+${'-+'.repeat(g)}\n${'|\n'.repeat(g)}`));
  assert.deepEqual(grid.notices.map((x) => [x.code, x.line]), [['import_work_spent', 1]]);
  // A table of ordinary size is read as before, its short rows padded.
  const small = fromRst('=====  =====\nA      B\n=====  =====\n1\n3      4\n=====  =====\n');
  assert.deepEqual(small.doc.blocks[0].rows, [[[t('1')], []], [[t('3')], [t('4')]]]);
});

test('label lines and stray * characters are read in one pass: 200 kB of either finishes in under 1 s', () => {
  const labels = underBudget(1000, () => fromRst('.. _a:\n'.repeat(Math.ceil(200_000 / 7))));
  assert.deepEqual(labels.doc.blocks, []);
  for (const unit of ['*a ', '**a ', '``a ', 'a-', 'a.', '`a ', '|a ', ':a:`']) {
    const { doc } = underBudget(1000, () => fromRst(unit.repeat(Math.ceil(200_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
  // A label still names the section after the labels and blank lines below it; marks still pair.
  const page = fromRst('.. _one:\n\n.. _two:\n\nTitle\n=====\n\nSee :ref:`one` and *ab* **b** ``c`` d_ and a-b_.\n\n.. _d: https://d.example\n.. _a-b: https://ab.example\n');
  const para = page.doc.blocks.at(-1).content;
  assert.deepEqual(para.filter((x) => x.type !== 'text').map((x) => [x.type, x.href ?? x.value ?? x.children[0].value]), [['link', '#one'], ['em', 'ab'], ['strong', 'b'], ['code', 'c'], ['link', 'https://d.example'], ['link', 'https://ab.example']]);
  assert.deepEqual(para.find((x) => x.href === '#one').children, [t('Title')]);
});

test('a line ending in a long run of spaces or tabs is trimmed in one pass: under 1 s', () => {
  for (const page of [`${' '.repeat(200_000)}x`, `${'\t'.repeat(25_000)}x`, `* ${'\t'.repeat(25_000)}x`]) underBudget(1000, () => fromRst(page));
});

test('list-tables, ones that are no table and nested ones read in linear time: 200 kB of each in under 1 s', () => {
  underBudget(1000, () => fromRst(`.. list-table::\n   :header-rows: 1\n\n${'   * - a\n     - b\n'.repeat(10_000)}`));
  underBudget(1000, () => fromRst('.. list-table::\n\n   * - a\n\n       b\n\n'.repeat(5000)));
  let nested = '';
  for (let k = 0; k < 200; k++) nested += `${' '.repeat(3 * k)}.. list-table::\n\n`;
  underBudget(1000, () => fromRst(`${nested}${' '.repeat(600)}* - a\n`));
});

test('a backslash-escaped * is no closer, and an escaped backslash leaves the * after it one: em and strong read back as toRst writes them', () => {
  const para = (rst) => fromRst(rst).doc.blocks[0].content;
  // *a\\* is a\ in em; *x\** and **x\*** are x* in em and strong; *\** is * in em.
  assert.deepEqual(para('*a\\\\*'), [{ type: 'em', children: [t('a\\')] }]);
  assert.deepEqual(para('*\\\\*'), [{ type: 'em', children: [t('\\')] }]);
  assert.deepEqual(para('*x\\**'), [{ type: 'em', children: [t('x*')] }]);
  assert.deepEqual(para('*\\**'), [{ type: 'em', children: [t('*')] }]);
  assert.deepEqual(para('**x\\***'), [{ type: 'strong', children: [t('x*')] }]);
  assert.deepEqual(para('**\\*a\\***'), [{ type: 'strong', children: [t('*a*')] }]);
  // An escaped * still ends nothing: *a\* and *\* stay their words, and **a\** is no strong.
  assert.deepEqual(para('*a\\* b'), [t('*a* b')]);
  assert.deepEqual(para('*\\*'), [t('**')]);
  assert.deepEqual(para('**a\\** b'), [t('**a** b')]);
  // A one-character em ends on its own *, never on a later one: two marks on a line stay two.
  assert.deepEqual(para('*a* and *x\\**'), [{ type: 'em', children: [t('a')] }, t(' and '), { type: 'em', children: [t('x*')] }]);
  assert.deepEqual(para('*a* and *bc*'), [{ type: 'em', children: [t('a')] }, t(' and '), { type: 'em', children: [t('bc')] }]);
  assert.deepEqual(para('*\\** and *a*'), [{ type: 'em', children: [t('*')] }, t(' and '), { type: 'em', children: [t('a')] }]);
  assert.deepEqual(para('**a** and **x\\***'), [{ type: 'strong', children: [t('a')] }, t(' and '), { type: 'strong', children: [t('x*')] }]);
  assert.deepEqual(para('**x** and **a\\\\**'), [{ type: 'strong', children: [t('x')] }, t(' and '), { type: 'strong', children: [t('a\\')] }]);
  // A * before a letter or digit is a word's, as toRst leaves it unescaped: *a*b* is a*b in em, *a*b no em.
  assert.deepEqual(para('*a*b*'), [{ type: 'em', children: [t('a*b')] }]);
  assert.deepEqual(para('*a*b'), [t('*a*b')]);
  // Each mark toRst writes around text holding \ or * reads back as that mark and those words.
  for (const [value, mark] of [['a\\', 'em'], ['\\', 'em'], ['x*', 'em'], ['*', 'em'], ['x*', 'strong'], ['*', 'strong'], ['\\*a\\*', 'strong'], ['a\\', 'strong'], ['a*b', 'em'], ['**a*b**', 'em'], ['a*b', 'strong']]) {
    const rst = toRst({ title: 'T', blocks: [{ type: 'paragraph', content: [{ type: 'text', value, marks: [mark] }] }] });
    assert.deepEqual(fromRst(rst).doc.blocks, [{ type: 'paragraph', content: [{ type: mark, children: [t(value)] }] }], `${mark} ${value}`);
  }
  // Escape runs and runs of * are still read in one pass: 200 kB of each in under 1 s.
  for (const unit of ['\\', '\\*', '*\\*', '**\\**', '*a\\\\', '*x\\*']) {
    const { doc } = underBudget(1000, () => fromRst(unit.repeat(Math.ceil(200_000 / unit.length))));
    assert.equal(validate(doc).ok, true, unit);
  }
});

test('a link holds no link: a bare URL or name_ in a link\'s words stays its text, so a link toRst writes with its URL as words reads back as one link', () => {
  const link = (href, children) => ({ type: 'link', href, children });
  const blocks = (src) => fromRst(`${src}\n`).doc.blocks;
  const para = (content) => [{ type: 'paragraph', content }];
  // A link whose words are its own URL, as toRst writes it, comes back as that one link.
  const doc = { title: 'T', blocks: para([link('https://a.example/', [t('https://a.example/')])]) };
  const rst = toRst(doc);
  assert.match(rst, /`https:\/\/a\.example\/ <https:\/\/a\.example\/>`__/);
  const back = fromRst(rst).doc;
  assert.ok(validate(back).ok);
  assert.deepEqual(back.blocks, doc.blocks);
  // A different URL or a named target's name in a link's words is text too, in em and strong as well.
  assert.deepEqual(blocks('.. _guide: https://b.example/\n\n`see https://c.example/ or guide_ <https://a.example/>`_'), para([link('https://a.example/', [t('see https://c.example/ or guide_')])]));
  assert.deepEqual(blocks('`**https://c.example/** <https://a.example/>`_'), para([link('https://a.example/', [{ type: 'strong', children: [t('https://c.example/')] }])]));
  // Outside a link both stay links.
  assert.deepEqual(blocks('.. _guide: https://b.example/\n\nsee https://c.example/ or guide_'), para([t('see '), link('https://c.example/', [t('https://c.example/')]), t(' or '), link('https://b.example/', [t('guide')])]));
});

test('a :ref: in a link\'s words, or to a heading whose words hold a link or a :ref:, is never a link in a link and never recurses forever', () => {
  const link = (href, children) => ({ type: 'link', href, children });
  const read = (src) => {
    const { doc } = fromRst(`${src}\n`);
    assert.ok(validate(doc).ok);
    return doc.blocks;
  };
  const links = (nodes, inside = false) =>
    nodes.flatMap((n) => (n.type === 'link' ? [inside, ...links(n.children, true)] : Array.isArray(n.children) ? links(n.children, inside) : []));
  // A :ref: takes a heading's words, and that heading's link becomes its words in the :ref:'s one link.
  const viaHeading = read('.. _guide:\n\nSee `site <https://a.example/>`_\n=================================\n\nSee :ref:`guide`');
  assert.deepEqual(viaHeading.at(-1), { type: 'paragraph', content: [t('See '), link('#guide', [t('See site')])] });
  assert.ok(!viaHeading.flatMap((b) => links(b.content ?? [])).includes(true));
  // A heading whose words :ref: itself is read once, with no stack overflow.
  const self = read('.. _loop:\n\nSee :ref:`loop`\n===============\n\nAnd :ref:`loop`');
  assert.deepEqual(self.at(-1), { type: 'paragraph', content: [t('And '), link('#loop', [t('See loop')])] });
  assert.ok(!self.flatMap((b) => links(b.content ?? [])).includes(true));
  // A :ref: with words, a named phrase reference or em inside a link's words stays words.
  assert.deepEqual(read('.. _guide:\n\nGuide\n=====\n\n`*see https://c.example/ or guide_* <https://a.example/>`_').at(-1), {
    type: 'paragraph',
    content: [link('https://a.example/', [{ type: 'em', children: [t('see https://c.example/ or guide_')] }])],
  });
});

test('a link whose words hold a ` reads back as that link, and `words` that are no link read as before', () => {
  const read = (rst) => {
    const { doc, notices } = importText('page.rst', rst);
    assert.equal(validate(doc).ok, true, rst);
    assert.deepEqual(notices, [], rst);
    return doc.blocks;
  };
  const p = (...content) => ({ type: 'paragraph', content });
  const href = 'https://example.com/p';
  for (const words of ['Se `npm run` her', '`npm`', 'a ` b', 'a\\`']) {
    const rst = toRst({ blocks: [p({ type: 'link', href, children: [t(words)] }, t(' slutt'))] });
    assert.deepEqual(read(rst), [p({ type: 'link', href, children: [t(words)] }, t(' slutt'))], rst);
  }
  assert.deepEqual(read('See :ref:`the \\`care\\` part <care>` now.'), [p(t('See '), { type: 'link', href: '#care', children: [t('the `care` part')] }, t(' now.'))]);
  const em = (value) => ({ type: 'em', children: [t(value)] });
  assert.deepEqual(read('`C:\\` og `D`'), [p(em('C:\\'), t(' og '), em('D'))]);
  for (const unit of ['`a\\` ', ':ref:`\\` ', '\\`', '`\\`_ ']) underBudget(1000, () => fromRst(unit.repeat(40_000)));
});

test('words with a ` and no address to link keep that address as text, and a long run of spaces in them reads in linear time', () => {
  const read = (rst) => importText('page.rst', rst).doc.blocks[0].content;
  assert.deepEqual(read('Se `kj\u00f8r \\`x\\` <javascript:alert(1)>`_ n\u00e5'), [t('Se kj\u00f8r `x` <javascript:alert(1)> n\u00e5')]);
  assert.deepEqual(read('Se `del \\`x\\` her`_ n\u00e5'), [t('Se del `x` her n\u00e5')]);
  for (const s of [`\`\\\`${' '.repeat(80_000)}x\`_`, `\`${' '.repeat(80_000)}x\`_`, `:ref:\`a${' '.repeat(80_000)}x\``]) underBudget(500, () => fromRst(s));
});

test('a callout of any kind may begin with a list, code, a table, a picture, another callout, a field or nothing: every word is kept', () => {
  // Each first block: its lines, its words, and what it reads as (null: a paragraph, the callout's own words).
  const FIRST = {
    'a bullet list': [['* alpha', '* beta'], ['alpha', 'beta'], 'list'],
    'a numbered list': [['1. alpha', '2. beta'], ['alpha', 'beta'], 'list'],
    'a code block': [['.. code-block:: py', '', '   alpha = 1'], ['alpha'], 'code'],
    'a literal block': [['::', '', '   alpha = 1'], ['alpha'], 'code'],
    'a grid table': [['+-------+------+', '| alpha | beta |', '+-------+------+'], ['alpha', 'beta'], 'table'],
    'a simple table': [['===== ====', 'alpha beta', '===== ===='], ['alpha', 'beta'], 'table'],
    'a list-table': [['.. list-table::', '', '   * - alpha', '     - beta'], ['alpha', 'beta'], 'table'],
    'an image': [['.. image:: a.png', '   :alt: alpha'], ['alpha'], 'image'],
    'a figure': [['.. figure:: a.png', '', '   alpha beta'], ['alpha', 'beta'], 'figure'],
    'a callout': [['.. tip::', '', '   * alpha'], ['alpha'], 'callout'],
    'a callout with a title': [['.. admonition:: alpha', '', '   * beta'], ['alpha', 'beta'], 'callout'],
    'a field': [[':Name: alpha'], ['Name', 'alpha'], null],
    'words': [['alpha beta'], ['alpha', 'beta'], null],
    'nothing': [[], [], undefined],
  };
  const pad = (lines, n) => lines.map((l) => (l === '' ? '' : ' '.repeat(n) + l));
  const words = (x) => JSON.stringify(x);
  const HEADS = [
    ...['note', 'tip', 'warning', 'danger', 'important', 'caution', 'attention', 'hint', 'error', 'admonition'].map((name) => [`.. ${name}::`, '']),
    ['.. note::\n   :class: wide\n   :name: here', ''],
    ['.. admonition:: Title words', 'Title words'],
  ];
  for (const [head, title] of HEADS) {
    for (const [what, [lines, kept, type]] of Object.entries(FIRST)) {
      for (const more of [[], ['', 'gamma'], ['', 'gamma', '', '* delta']]) {
        const own = [head, '', ...pad([...lines, ...more], 3)].join('\n');
        for (const rst of [`${own}\n\nafter\n`, `* item\n\n${pad(own.split('\n'), 2).join('\n')}\n\nafter\n`]) {
          const { doc } = importText('page.rst', rst);
          assert.equal(validate(doc).ok, true, rst);
          for (const w of [...kept, ...more.flatMap((l) => l.match(/\w+/g) ?? []), 'after']) assert.ok(words(doc).includes(w), `${what}: ${w} is lost from\n${rst}`);
        }
        const [box, after] = importText('page.rst', `${own}\n\nafter\n`).doc.blocks;
        assert.equal(box.type, 'callout', own);
        assert.equal(box.title ?? '', title, own);
        assert.deepEqual(after, { type: 'paragraph', content: [t('after')] }, own);
        if (type) assert.deepEqual([box.content, box.slots.body[0].type], [[], type], own);
      }
    }
  }
  // A first paragraph all in bold is still the title, whatever stands after it, and alone it is the words.
  const read = (rst) => importText('page.rst', rst).doc.blocks[0];
  assert.deepEqual(read('.. note::\n\n   **Mind**\n\n   * a\n'), { type: 'callout', tone: 'info', title: 'Mind', content: [], slots: { body: [{ type: 'list', ordered: false, items: [[t('a')]] }] } });
  assert.deepEqual(read('.. note::\n\n   **Mind**\n').content, [{ type: 'strong', children: [t('Mind')] }]);
});
