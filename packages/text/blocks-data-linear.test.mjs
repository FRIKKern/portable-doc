// A data block's figures and source refs are read in linear time. A figure is a number only when the whole
// string is one, tested by a regex whose digit runs cannot split a long run of digits two ways; an https:// ref's
// label drops its trailing slashes by a walk back from the end, not by /\/+$/, which retries from each slash of a
// long run inside the ref. Both were a square on a hostile string.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toMarkdown, toPlainText } from './index.js';

const RUN = 100_000;
const digits = '1'.repeat(RUN);
const stat = (extra) => ({ blocks: [{ type: 'stat', value: '71', label: 'units', ...extra }] });

test('a source ref holding a long run of slashes inside is labelled in linear time', () => {
  const ref = `https://example.com${'/'.repeat(RUN)}x`;
  const out = underBudget(250, () => toMarkdown(stat({ source: ref })));
  assert.equal(out, `**71** — units\n\nSource: [example.com${'/'.repeat(RUN)}x](${ref})\n`);
});

test('a source ref ending in a long run of slashes drops them all from its label, in linear time', () => {
  const ref = `https://example.com/a${'/'.repeat(RUN)}`;
  const out = underBudget(250, () => toMarkdown(stat({ source: ref })));
  assert.equal(out, `**71** — units\n\nSource: [example.com/a](${ref})\n`);
});

test('a source label drops only its trailing slashes', () => {
  assert.equal(toMarkdown(stat({ source: 'https://example.com/a///' })), '**71** — units\n\nSource: [example.com/a](https://example.com/a///)\n');
  assert.equal(toMarkdown(stat({ source: 'https://example.com//a' })), '**71** — units\n\nSource: [example.com//a](https://example.com//a)\n');
  assert.equal(toPlainText(stat({ source: 'https://example.com/a///' })), '71 — units\n\nSource: https://example.com/a///\n');
  assert.equal(toPlainText({ blocks: [{ type: 'stat', value: '71', source: 'https:////' }] }), '71\n\nSource: https:////\n');
});

test('a trend figure of a long run of digits that is no number is dropped in linear time', () => {
  const spark = [`${digits}x`, `${digits}.${digits}x`, `${digits}e${digits}x`, `.${digits}x`, `-${digits}.x`, '2'];
  const out = underBudget(250, () => toPlainText(stat({ spark })));
  assert.equal(out, '71 — units\n\nTrend: 2\n');
});

test('a heatmap cell of a long run of digits that is no number reads as 0, in linear time', () => {
  const heat = { type: 'heatmap', cells: [[`${digits}x`, '2']], rowLabels: ['a'], colLabels: ['p', 'q'] };
  const out = underBudget(250, () => toPlainText({ blocks: [heat] }));
  assert.equal(out, '   p  q\n-  -  -\na  0  2\n');
});

test('a figure is a number only when the whole string is one', () => {
  const spark = ['1', '2.5', '.5', '1.', '1e3', '-2', '+3', ' 4 ', '1E-2', 'x1', '1x', '.', '1.2.3', 'e3', '1e', '--1', ' 1'];
  assert.equal(toPlainText(stat({ spark })), '71 — units\n\nTrend: 1, 2.5, 0.5, 1, 1000, -2, 3, 4, 0.01, 1\n');
});
