// toTypst: a - that ends one run's words, just before a -, a ? or a digit that opens the next run, is
// written \-, as it is inside one run. Typst would read the two as -- (an en dash), -? (a soft hyphen)
// or -1 (a minus sign), so a-, then -b no longer reads back as a–b.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromTypst } from './typst-import.js';
import { toTypst } from './typst.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const write = (...content) => toTypst({ blocks: [p(...content)] });
// The words of the first block read back, marks and all, flattened to one string.
const words = (nodes) => nodes.map((n) => n.value ?? words(n.children ?? [])).join('');
const back = (src) => words(fromTypst(src).doc.blocks[0].content);

test('a - ending one run and a - opening the next are written a\\--b, and read back as a--b, not a–b', () => {
  assert.equal(write(t('a-'), t('-b')), 'a\\--b\n');
  assert.equal(back(write(t('a-'), t('-b'))), 'a--b');
  // One run of the same words was escaped already.
  assert.equal(write(t('a--b')), 'a\\--b\n');
});

test('a - ending one run before ---, -- or - in the next reads back with every dash', () => {
  assert.equal(back(write(t('a-'), t('--b'))), 'a---b');
  assert.equal(back(write(t('a--'), t('-b'))), 'a---b');
  assert.equal(back(write(t('-'), t('-'), t('-'))), '---');
  assert.equal(back(write(t('x '), t('-'), t('- y'))), 'x -- y');
});

test('a - ending a run before a ? or a digit opening the next is written \\-, as one run writes it', () => {
  assert.equal(write(t('a-'), t('?')), 'a\\-?\n');
  assert.equal(write(t('a-?')), 'a\\-?\n');
  assert.equal(write(t('e '), t('-'), t('1')), 'e \\-1\n');
  assert.equal(write(t('e -1')), 'e \\-1\n');
});

test('a - ending a run before a mark, a link or code that opens next is joined as before', () => {
  assert.equal(write(t('a-'), t('-b', ['bold'])), 'a-*\\-b*\n');
  assert.equal(write(t('a-'), t('1', ['italic'])), 'a-_1_\n');
  assert.equal(write(t('a-'), t('-b', ['code'])), 'a-`-b`\n');
  assert.equal(write(t('a-'), t('-b', [{ type: 'link', attrs: { href: 'https://example.com' } }])), 'a-#link("https://example.com")[\\-b]\n');
  assert.equal(back(write(t('a-', ['bold']), t('-b'))), 'a--b');
});

test('a - already escaped stays as it is; one after an escaped backslash is escaped', () => {
  // a then a run of -- : the first - is escaped inside its own run.
  assert.equal(write(t('a'), t('--b')), 'a\\--b\n');
  // A doc's a\ then -: the \ is written \\, so the - after it is bare and gets its own backslash.
  assert.equal(write(t('a\\-'), t('-b')), 'a\\\\\\--b\n');
  assert.equal(back(write(t('a\\-'), t('-b'))), 'a\\--b');
});

test('inside a mark, a - ending one child run before a - opening the next reads back with both', () => {
  const doc = { blocks: [p({ type: 'strong', children: [t('a-'), t('-b')] })] };
  assert.equal(toTypst(doc), '*a\\--b*\n');
  assert.equal(back(toTypst(doc)), 'a--b');
});

test('100,000 runs of - side by side are written in linear time, each - before another escaped, and read back', () => {
  const n = 100_000;
  const doc = { blocks: [p()] };
  doc.blocks[0].content = Array.from({ length: n }, () => t('-'));
  const out = underBudget(400, () => toTypst(doc));
  assert.ok(out === `${'\\-'.repeat(n - 1)}-\n`, 'each - but the last is written \\-');
  assert.ok(back(out) === '-'.repeat(n), 'every - reads back');
});
