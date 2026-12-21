// makeinfo and TeX set -- and --- as dashes and `` and '' as curly quotes in running text. toTexinfo
// writes doc text as written, so each such pair in it is parted by an empty @w{}, also where two runs
// meet; code, a formula and an address are set as written already and keep their pairs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toTexinfo } from './writers/texinfo.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const body = (...blocks) => toTexinfo(blocks, { body: true });

test('dashes and doubled quotes in prose are parted, so each character shows as written', () => {
  assert.equal(body({ type: 'paragraph', content: [t("run --force, then --- wait; ``quoted''")] }),
    "run -@w{}-force, then -@w{}-@w{}- wait; `@w{}`quoted'@w{}'\n");
});

test('a pair split across two runs is parted where they meet', () => {
  assert.equal(body({ type: 'paragraph', content: [t('a-'), t('-b')] }), 'a-@w{}-b\n');
  assert.equal(body({ type: 'paragraph', content: [t('x-'), t('-y', ['bold'])] }), 'x-@strong{-y}\n');
});

test('headings, titles and link words are prose too', () => {
  const out = toTexinfo({ title: 'Before -- after', blocks: [{ type: 'heading', level: 1, content: [t('Up -- down')] }, { type: 'paragraph', content: [t('see', [{ type: 'link', href: 'https://example.com/a--b' }])] }, { type: 'paragraph', content: [t("it''s", [{ type: 'link', href: 'https://example.com/' }])] }] });
  assert.match(out, /^@settitle Before -@w\{\}- after$/m);
  assert.match(out, /^@chapter Up -@w\{\}- down$/m);
  assert.match(out, /@uref\{https:\/\/example\.com\/a--b, see\}/);
  assert.match(out, /@uref\{https:\/\/example\.com\/, it'@w\{\}'s\}/);
});

test('code, code blocks and maths keep their pairs as written', () => {
  assert.equal(body({ type: 'paragraph', content: [t('--force', ['code'])] }), '@code{--force}\n');
  assert.equal(body({ type: 'code', value: "a -- b ``c''" }), "@example\na -- b ``c''\n@end example\n");
  assert.equal(body({ type: 'equation', tex: "f''" }), "@math{f''}\n");
});

test('many marked runs side by side are joined in linear time, each pair seam still parted', () => {
  // Each join reads only the two runs' end characters, never the words joined so far.
  const content = Array.from({ length: 80_000 }, (_, i) => t(i % 2 ? '-w-' : 'w', [i % 2 ? 'em' : 'strong']));
  const out = underBudget(250, () => body({ type: 'paragraph', content }));
  assert.equal(out, `${'@strong{w}@emph{-w-}'.repeat(40_000)}\n`);
  assert.equal(body({ type: 'paragraph', content: [t('a-', ['em']), t('-b')] }), '@emph{a-}-b\n');
  assert.equal(body({ type: 'paragraph', content: [t('a-'), t('-b-'), t('-c')] }), 'a-@w{}-b-@w{}-c\n');
});
