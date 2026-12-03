// SPDX-License-Identifier: Apache-2.0
// fromPlainText reads a .txt note's common shapes (text-import.js), what toPlainText writes reads back,
// and every line is charged to the import's one work meter, so a hostile note stays cheap.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { fromPlainText, toPlainText } from './index.js';
import { IMPORT_WORK, workMeter } from './import-work.js';

const t = (value) => [{ type: 'text', value }];

test('a note with an = title, a - subheading, a nested list, indented code and wrapped paragraphs reads as those blocks', () => {
  const note = [
    'Trip notes',
    '==========',
    '',
    'Packing',
    '-------',
    '',
    '- socks',
    '* maps',
    '  - city',
    '  - trail',
    '- snacks',
    '',
    '3) first',
    '4) second',
    '',
    '    ls -la',
    '',
    '\tcd ~',
    '',
    'We leave at',
    '  nine sharp, see https://example.com',
    '',
    'Back *soon*.',
  ].join('\r\n');
  const { doc, notices } = fromPlainText(note);
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: t('Trip notes') },
    { type: 'heading', level: 2, content: t('Packing') },
    { type: 'list', ordered: false, items: [t('socks'), { content: t('maps'), children: [{ type: 'list', ordered: false, items: [t('city'), t('trail')] }] }, t('snacks')] },
    { type: 'list', ordered: true, start: 3, items: [t('first'), t('second')] },
    { type: 'code', value: 'ls -la\n\ncd ~' },
    { type: 'paragraph', content: t('We leave at nine sharp, see https://example.com') },
    { type: 'paragraph', content: t('Back *soon*.') },
  ]);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  // import note.txt reads it the same way, the ending in any case.
  assert.deepEqual(importText('note.TXT', note), { doc, notices: [] });
});

test('an underline shorter than half its line, or under no line, is text; a paragraph before the heading line stays a paragraph', () => {
  const read = (s) => fromPlainText(s).doc.blocks;
  assert.deepEqual(read('A long title\n==\n'), [{ type: 'paragraph', content: t('A long title ==') }]);
  assert.deepEqual(read('---\n\nwords\nTitle\n---\n'), [
    { type: 'paragraph', content: t('---') },
    { type: 'paragraph', content: t('words') },
    { type: 'heading', level: 2, content: t('Title') },
  ]);
  // A deeper item joins the one nested level; an indented line after an item is more of its words.
  assert.deepEqual(read('- a\n  - b\n    more of b\n      - c\n  more of a\n'), [
    { type: 'list', ordered: false, items: [{ content: t('a more of a'), children: [{ type: 'list', ordered: false, items: [t('b more of b'), t('c')] }] }] },
  ]);
});

// The shared cases with a doc of their own, as the importers' lint test reads them.
const FIXTURES = ['writers', 'headings'].flatMap((dir) => {
  const at = new URL(`../../fixtures/${dir}/`, import.meta.url);
  return fs
    .readdirSync(at)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => ({ name: `${dir}/${f}`, ...JSON.parse(fs.readFileSync(new URL(f, at), 'utf8')) }));
});

// How many list items, at any depth.
function items(value) {
  if (Array.isArray(value)) return value.reduce((n, v) => n + items(v), 0);
  if (!value || typeof value !== 'object') return 0;
  const own = value.type === 'list' && Array.isArray(value.items) ? value.items.length : 0;
  return own + items(Object.values(value));
}
// The top-level headings' texts, in order: a note has no heading inside another block.
const headings = (blocks) => blocks.filter((b) => b.type === 'heading').map((b) => toPlainText([b]).trim());

test('toPlainText of every shared case reads back valid, with the same list item count, and each top-level heading underlined reads back as that heading', () => {
  assert.ok(FIXTURES.length >= 5);
  let checked = 0;
  for (const { name, blocks } of FIXTURES) {
    const want = headings(blocks);
    checked += want.length + items(blocks);
    // toPlainText writes a heading as its line alone; underlined, as a note writes it, it is a heading again.
    const text = toPlainText(blocks)
      .split('\n')
      .map((line) => (want.includes(line) ? `${line}\n${'='.repeat(line.length)}` : line))
      .join('\n');
    const { doc, notices } = fromPlainText(text);
    assert.ok(validate(doc).ok, name);
    assert.deepEqual(notices, [], name);
    assert.equal(items(doc.blocks), items(blocks), `${name}: list items`);
    assert.deepEqual(headings(doc.blocks), want, `${name}: headings`);
  }
  assert.ok(checked > 0, 'no heading or list item to check');
});

test('every line is charged to the import\'s meter: a meter handed in counts the note, and past its budget the rest is one plain paragraph with the notice', () => {
  const meter = workMeter();
  fromPlainText('Title\n=====\n\n- a\n', meter);
  assert.ok(meter.spent >= 'Title=====- a'.length);
  const { doc, notices } = fromPlainText('one\n\ntwo\n\nthree   four\n- five\n', { budget: 7 });
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: t('one') }, { type: 'paragraph', content: t('two three four - five') }]);
  assert.deepEqual(notices, [{ code: IMPORT_WORK.notice, rule: 'budget', path: '/blocks/1', line: 3, lines: 4 }]);
});

test('hostile notes finish under 1 s of CPU each: 100,000 underline lines, deep indents, a huge line and many repeats', () => {
  const unders = '====================\n'.repeat(100_000);
  assert.ok(unders.length >= 2_000_000);
  const read = underBudget(1000, () => fromPlainText(unders));
  assert.ok(validate(read.doc).ok);
  assert.equal(read.doc.blocks.length, 50_000);
  const deep = Array.from({ length: 5000 }, (_, i) => `${' '.repeat(i)}- x`).join('\n');
  const nested = underBudget(1000, () => fromPlainText(deep));
  assert.equal(items(nested.doc.blocks), 5000);
  const huge = underBudget(1000, () => fromPlainText(`${'word '.repeat(400_000)}\n${'='.repeat(10)}\n`));
  assert.equal(huge.doc.blocks.length, 1);
  const many = underBudget(1000, () => fromPlainText('- a\n  wrapped\n'.repeat(100_000)));
  assert.equal(items(many.doc.blocks), 100_000);
  // Past the budget the rest is kept as text, not read.
  const spent = underBudget(1000, () => fromPlainText('    x\n\n'.repeat(200_000), { budget: 100_000 }));
  assert.equal(spent.notices[0].code, IMPORT_WORK.notice);
});
