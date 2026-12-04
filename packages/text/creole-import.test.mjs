// SPDX-License-Identifier: Apache-2.0
// fromCreole reads a WikiCreole 1.0 page (creole-import.js): headings, marks, links to the docs beside it, bare
// addresses, images, nested lists, tables, code, breaks and dividers import as their blocks; ~ escapes; plugins keep
// their words with a notice; import reads a .creole file by its format file; no address is fetched; and hostile
// pages stop on the import's work meter under 1 s.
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
    asked.push(String(url));
    return Promise.reject(new Error('fetched'));
  };
  try {
    return read();
  } finally {
    globalThis.fetch = was;
    assert.deepEqual(asked, []);
  }
}

test('a Creole page with headings, marks, links, an image, a nested list, a table, code, a break and a divider imports as those blocks', () => {
  const page = [
    '= Trip plan =',
    '== Gear',
    '**Pack //boots near http://example.com/map// now**, __maps__, m^^2^^, H,,2,,O and ##rope##.',
    'See [[Coast|the coast]], [[Front Page]] and [[https://example.com/tides|tides]], {{{**raw**}}} ~**not bold~**.',
    '{{shore.png|The shore}}',
    '* water',
    '** bottle',
    '# leave',
    '|= Day |= Walk |',
    '| Mon | [[Hut|the hut]] |',
    '| Tue |',
    '{{{',
    'print("**low tide**")',
    ' }}}',
    '}}}',
    'Line one\\\\',
    'line two <<toc depth=2>>',
    '----',
  ].join('\r\n');
  const { doc, notices } = noFetch(() => fromCreole(page));
  assert.deepEqual(doc, {
    blocks: [
      { type: 'heading', level: 1, content: [t('Trip plan')] },
      { type: 'heading', level: 2, content: [t('Gear')] },
      {
        type: 'paragraph',
        content: [
          { type: 'strong', children: [t('Pack '), { type: 'em', children: [t('boots near '), { type: 'link', href: 'http://example.com/map', children: [t('http://example.com/map')] }] }, t(' now')] },
          t(', '), { type: 'underline', children: [t('maps')] }, t(', m'), { type: 'text', value: '2', marks: ['sup'] }, t(', H'), { type: 'text', value: '2', marks: ['sub'] },
          t('O and '), { type: 'code', value: 'rope' },
          t('. See '), { type: 'link', href: './Coast.json', children: [t('the coast')] }, t(', '), { type: 'link', href: './Front%20Page.json', children: [t('Front Page')] },
          t(' and '), { type: 'link', href: 'https://example.com/tides', children: [t('tides')] }, t(', '), { type: 'code', value: '**raw**' }, t(' **not bold**.'),
        ],
      },
      { type: 'image', src: 'shore.png', alt: 'The shore' },
      { type: 'list', ordered: false, items: [{ content: [t('water')], children: [{ type: 'list', ordered: false, items: [[t('bottle')]] }] }] },
      { type: 'list', ordered: true, items: [[t('leave')]] },
      { type: 'table', head: [[t('Day')], [t('Walk')]], rows: [[[t('Mon')], [{ type: 'link', href: './Hut.json', children: [t('the hut')] }]], [[t('Tue')], []]] },
      { type: 'code', value: 'print("**low tide**")\n}}}' },
      { type: 'paragraph', content: [t('Line one\nline two toc depth=2')] },
      { type: 'divider' },
    ],
  });
  assert.ok(validate(doc).ok);
  assert.deepEqual(notices, [{ code: 'markup_kept_as_text', importer: 'creole', path: '/blocks/8', line: 16, kind: 'toc', fix: 'the <<toc>> plugin has no doc form; its words are kept' }]);
  // import trip.creole reads it the same way, by the format file alone.
  assert.equal(formatOf('trip.creole', page)?.id, 'creole');
  assert.deepEqual(importText('wiki/trip.creole', page), { doc, notices });
});

test('one notice per plugin name; paths out of the folder, interwiki names and unsafe addresses keep only their words', () => {
  const page = '<<toc>> <<toc>> <<include x>>\n\n[[../secret|up]] [[a/b|slash]] [[Wiki:Page|inter]] [[javascript:alert(1)|js]] {{../up.png|up}} {{/etc/x.png}} {{javascript:x.png|bad}} ~http://example.com\n';
  const { doc, notices } = noFetch(() => fromCreole(page));
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [t('toc toc include x')] },
    { type: 'paragraph', content: [t('up slash inter js up /etc/x.png bad http://example.com')] },
  ]);
  assert.deepEqual(notices.map((n) => [n.kind, n.line, n.path]), [['toc', 1, '/blocks/0'], ['include', 1, '/blocks/0']]);
  assert.ok(validate(doc).ok);
});

test('hostile pages end on the work meter under 1 s: 60,000 nested list markers, 100,000 unclosed ** runs, an unclosed {{{ of 1 MB', () => {
  const budgetEnd = (read) => {
    assert.ok(validate(read.doc).ok);
    assert.equal(read.notices.at(-1).code, IMPORT_WORK.notice);
    assert.equal(read.notices.at(-1).rule, 'budget');
    return read;
  };
  const items = `* top\n${Array.from({ length: 60_000 }, (_, i) => `${'*'.repeat(1 + (i % 64))} item ${i}`).join('\n')}\n`;
  budgetEnd(noFetch(() => underBudget(1000, () => fromCreole(items, { budget: 1_000_000 }))));
  underBudget(1000, () => fromCreole(items));
  const markers = `* ${'*'.repeat(60_000)} deep\n`;
  assert.ok(validate(underBudget(1000, () => fromCreole(markers)).doc).ok);
  const stars = '**open\n\n'.repeat(100_000);
  const cut = budgetEnd(underBudget(1000, () => fromCreole(stars, { budget: 200_000 })));
  assert.equal(cut.doc.blocks[0].content[0].value, '**open');
  underBudget(1000, () => fromCreole(stars));
  const code = `{{{\n${'x = 1\n'.repeat(180_000)}`;
  assert.ok(code.length > 1_000_000);
  budgetEnd(underBudget(1000, () => fromCreole(code, { budget: 500_000 })));
  // On the whole budget the unclosed {{{ is a paragraph, every word kept.
  const whole = underBudget(1000, () => fromCreole(code));
  assert.deepEqual(whole.notices, []);
  assert.equal(whole.doc.blocks.length, 1);
  assert.ok(whole.doc.blocks[0].content[0].value.startsWith('{{{ x = 1 x = 1'));
  underBudget(1000, () => fromCreole(`{{{${'a'.repeat(1_000_000)}`));
});
