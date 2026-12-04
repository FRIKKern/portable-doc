// SPDX-License-Identifier: Apache-2.0
// fromCreole reads a WikiCreole 1.0 page (creole-import.js): headings, marks, links, images, nested lists, a
// table, code, breaks, dividers and plugins import as their blocks; import reads a .creole file by its format
// file alone; no address is fetched and nothing outside the folder is named; and hostile pages stop on the
// import's work meter under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { fromCreole } from './creole-import.js';
import { IMPORT_WORK } from './import-work.js';

const t = (value) => ({ type: 'text', value });

// Runs `read` with a fetch that records every call, and fails when there was one.
function noFetch(read) {
  const was = globalThis.fetch;
  const asked = [];
  globalThis.fetch = (url) => {
    asked.push(`${url}`);
    return Promise.reject(new Error('fetched'));
  };
  try {
    return read();
  } finally {
    globalThis.fetch = was;
    assert.deepEqual(asked, []);
  }
}

test('a Creole page with headings, marks, links, an image, nested lists, a table, code, a break, a divider and plugins imports as those blocks', () => {
  const page = [
    '= Trip plan =',
    '== Gear',
    'Pack **boots** and //socks, see http://example.com/tides// today.',
    'Read [[https://example.com/map|the map]] and [[Packing List#food]]; ~**not bold~**.',
    'Mark __u__, x^^2^^, H,,2,,O, ##mono## and {{{a**b}}}.\\\\Next line',
    '{{./shore.png|the shore}}',
    '',
    '* water',
    '** bottle',
    '# leave',
    '',
    '|=Item|=Count|',
    '|rope|[[Knots|2]]|',
    '',
    '{{{',
    'print("**low** tide")',
    '}}}',
    '----',
    '<<toc depth=2>> and <<toc>>',
  ].join('\r\n');
  const { doc, notices } = noFetch(() => fromCreole(page));
  assert.deepEqual(doc, {
    blocks: [
      { type: 'heading', level: 1, content: [t('Trip plan')] },
      { type: 'heading', level: 2, content: [t('Gear')] },
      {
        type: 'paragraph',
        content: [
          t('Pack '), { type: 'strong', children: [t('boots')] }, t(' and '),
          { type: 'em', children: [t('socks, see '), { type: 'link', href: 'http://example.com/tides', children: [t('http://example.com/tides')] }] },
          t(' today. Read '), { type: 'link', href: 'https://example.com/map', children: [t('the map')] }, t(' and '),
          { type: 'link', href: './Packing%20List.json#food', children: [t('Packing List#food')] }, t('; **not bold**. Mark '),
          { type: 'underline', children: [t('u')] }, t(', x'), { type: 'text', value: '2', marks: ['sup'] }, t(', H'), { type: 'text', value: '2', marks: ['sub'] },
          t('O, '), { type: 'code', value: 'mono' }, t(' and '), { type: 'code', value: 'a**b' }, t('.\nNext line'),
        ],
      },
      { type: 'image', src: './shore.png', alt: 'the shore' },
      { type: 'list', ordered: false, items: [{ content: [t('water')], children: [{ type: 'list', ordered: false, items: [[t('bottle')]] }] }] },
      { type: 'list', ordered: true, items: [[t('leave')]] },
      { type: 'table', head: [[t('Item')], [t('Count')]], rows: [[[t('rope')], [{ type: 'link', href: './Knots.json', children: [t('2')] }]]] },
      { type: 'code', value: 'print("**low** tide")' },
      { type: 'divider' },
      { type: 'paragraph', content: [t('toc depth=2 and toc')] },
    ],
  });
  assert.ok(validate(doc).ok);
  assert.deepEqual(notices, [{ code: 'markup_kept_as_text', importer: 'creole', path: '/blocks/9', line: 19, kind: 'toc', fix: 'the <<toc>> plugin has no doc form; its words are kept' }]);
  // import reads a .creole file by its format file, the same way.
  assert.equal(formatOf('Trip.creole', page)?.id, 'creole');
  assert.deepEqual(importText('wiki/Trip.creole', page), { doc, notices });
});

test('unsafe addresses and paths out of the folder keep only their words', () => {
  const page = '[[javascript:alert(1)|click]] [[../../etc/passwd|up]] {{/etc/x.png|root}} {{../up.png}} {{javascript:x}} [[/abs]] [[~/home]] ~http://example.com';
  const { doc, notices } = noFetch(() => fromCreole(page));
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('click up root ../up.png javascript:x /abs ~/home http://example.com')] }]);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
});

test('hostile pages end on the work meter under 1 s: 60,000 nested list markers, 100,000 unclosed ** runs, an unclosed {{{ of 1 MB', () => {
  const budgetEnd = (read) => {
    assert.ok(validate(read.doc).ok);
    assert.equal(read.notices.at(-1).code, IMPORT_WORK.notice);
    assert.equal(read.notices.at(-1).rule, 'budget');
    return read;
  };
  const items = `* top\n${Array.from({ length: 60_000 }, (_, i) => `${'*'.repeat(1 + (i % 64))} item ${i}`).join('\n')}\n${'#'.repeat(60_000)} last\n`;
  budgetEnd(noFetch(() => underBudget(1000, () => fromCreole(items, { budget: 1_000_000 }))));
  underBudget(1000, () => fromCreole(items));
  const stars = '**open\n\n'.repeat(100_000);
  const cut = budgetEnd(underBudget(1000, () => fromCreole(stars, { budget: 200_000 })));
  assert.equal(cut.doc.blocks[0].content[0].value, '**open');
  underBudget(1000, () => fromCreole(stars));
  const code = `{{{\n${'x = 1\n'.repeat(180_000)}`;
  assert.ok(code.length > 1_000_000);
  budgetEnd(underBudget(1000, () => fromCreole(code, { budget: 1_000_000 })));
  // On the whole budget the unclosed {{{ is a paragraph, every word kept.
  const whole = underBudget(1000, () => fromCreole(code));
  assert.deepEqual(whole.notices, []);
  assert.equal(whole.doc.blocks.length, 1);
  assert.ok(whole.doc.blocks[0].content[0].value.startsWith('{{{ x = 1 x = 1'));
  const inline = `See {{{${'y'.repeat(1_000_000)}`;
  budgetEnd(underBudget(1000, () => fromCreole(inline, { budget: 1_500_000 })));
  // 250,000 unclosed {{{ on one line: a skipped token copies none of the words before it.
  const runs = underBudget(1000, () => fromCreole('{{{a'.repeat(250_000)));
  assert.equal(runs.doc.blocks[0].content[0].value.length, 1_000_000);
});
