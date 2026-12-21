// Front matter reads in one walk: a plain value's trailing blanks, a flow list's commas, a key line with a stray
// carriage return, many keys and many | blocks each cost a square in the regexes and scans they replace.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { frontMatter } from './front-matter.js';

const RUN = 100_000;
const pad = ' '.repeat(RUN);
const read = (body) => underBudget(250, () => frontMatter(`---\n${body}\n---\nText`));

test('a plain value with a long run of blanks inside reads in linear time', () => {
  assert.deepEqual(read(`title: a${pad}b`), { lines: 3, body: 'Text', keys: { title: `a${pad}b` } });
});

test('a flow list of many items reads in linear time', () => {
  const items = Array.from({ length: RUN }, (_, i) => `t${i}`);
  assert.deepEqual(read(`tags: [${items.join(',')}]`), { lines: 3, body: 'Text', keys: { tags: items } });
});

test('a key line with a long run of blanks then a carriage return reads in linear time, and leaves keys unset', () => {
  assert.deepEqual(read(`title: T\nk:${pad}\rx`), { lines: 4, body: 'Text' });
});

test('a list item with a long run of blanks, # then a carriage return reads in linear time, and leaves keys unset', () => {
  assert.deepEqual(read(`tags:\n- a${pad}#\rx`), { lines: 4, body: 'Text' });
});

test('many keys read in linear time', () => {
  const keys = Object.fromEntries(Array.from({ length: RUN / 2 }, (_, i) => [`k${i}`, `v${i}`]));
  const body = Object.entries(keys).map(([k, v]) => `${k}: ${v}`).join('\n');
  assert.deepEqual(read(body), { lines: RUN / 2 + 2, body: 'Text', keys });
});

test('many | blocks read in linear time', () => {
  const keys = Object.fromEntries(Array.from({ length: RUN }, (_, i) => [`k${i}`, `x${i}\n`]));
  const body = Object.keys(keys).map((k, i) => `${k}: |\n  x${i}`).join('\n');
  assert.deepEqual(read(body), { lines: 2 * RUN + 2, body: 'Text', keys });
});

test('the walks read values, commas and key lines as before', () => {
  const keysOf = (body) => frontMatter(`---\n${body}\n---\n`).keys;
  assert.deepEqual(keysOf("a: x  # note\nb: 'it''s'  \nc: \"q\" # c\nd: -x#y\ne: x #"), { a: 'x', b: "it's", c: 'q', d: '-x#y', e: 'x' });
  assert.deepEqual(keysOf(`tags: [a, 'b, c', "d, e", 'f''g', h]`), { tags: ['a', 'b, c', 'd, e', "f'g", 'h'] });
  assert.deepEqual(keysOf('k:\n- one\n- two # n\n-\tthree'), { k: ['one', 'two', 'three'] });
  for (const body of ['a: "x\\y"', "a: 'x", 'a: x #\ry', 'a: [x, "y\\, z"]', 'a: [x,,y]', 'a: null', 'a: x: y', 'k:\tv\rw', 'a: b\na: c', 'k:v']) {
    assert.equal(keysOf(body), undefined, body);
  }
  assert.deepEqual(keysOf('k:\t v '), { k: 'v' });
});
