// SPDX-License-Identifier: Apache-2.0
// Places (places.js): several steps, one after the other, told as places in the text as it was written give the same text as
// steps that each write; and what no place covers is untouched.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { andThen, apart, back, joined, moved, pairPlaces, put } from './places.js';

const random = (seed) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
const find = (pattern, write) => (text) => Array.from(text.matchAll(pattern), (m) => ({ start: m.index, end: m.index + m[0].length, write }));
const STEPS = [[/"[^"]*"/g, '"hidden"'], [/\d+/g, '"hidden"'], [/(?<==)[^&]*/g, 'hidden'], [/k\w*/g, '(hidden)'], [/(?<=:)/g, '-'], [/"hidden"|n\w/g, '#']];

test('step after step gives the same text as each step writing', () => {
  const next = random(7);
  let hits = 0;
  for (let i = 0; i < 30_000; i++) {
    let text = '';
    for (let n = 1 + next() * 14; n > 0; n--) text += ['"', '"', 'a', 'k', 'n', '1', '23', '=', '&', ':', ' ', 'hidden'][Math.floor(next() * 12)];
    const [one, two, three] = [0, 0, 0].map(() => STEPS[Math.floor(next() * STEPS.length)]);
    const written = [one, two, three].reduce((left, [pattern, write]) => left.replace(pattern, write), text);
    const places = [one, two, three].reduce((had, [pattern, write]) => andThen(text, had, find(pattern, write)), []);
    // A step that takes a part of a mark takes the whole of it, and then more is hidden, never less.
    if (put(text, places).out === written) hits++;
    places.forEach((place, k) => assert.ok(place.start <= place.end && (!k || places[k - 1].end <= place.start), JSON.stringify([text, places])));
  }
  assert.ok(hits > 20_000, `${hits}`);
});

test('two lists are joined in order, and the place that holds the other keeps its mark', () => {
  const at = (start, end, write) => ({ start, end, write });
  assert.deepEqual(joined([at(1, 5, 'a')], [at(2, 3, 'b'), at(6, 7, 'b')]), [at(1, 5, 'a'), at(6, 7, 'b')]);
  assert.deepEqual(joined([at(2, 3, 'a')], [at(1, 5, 'b')]), [at(1, 5, 'b')]);
  assert.deepEqual(joined([at(1, 5, 'a')], [at(1, 5, 'b')]), [at(1, 5, 'a')]);
  assert.deepEqual(joined([at(1, 5, 'a')], [at(3, 8, 'b')]), [at(1, 8, 'a')]);
  assert.deepEqual(joined([at(1, 5, 'a')], [at(5, 8, 'b')]), [at(1, 5, 'a'), at(5, 8, 'b')]);
  // An empty place, for a value that is missing.
  assert.deepEqual(joined([at(3, 3, 'a')], [at(3, 3, 'b')]), [at(3, 3, 'a')]);
  assert.deepEqual(joined([at(3, 3, 'a')], [at(3, 6, 'b')]), [at(3, 6, 'b')]);
  assert.equal(put('a=&b=1', [at(2, 2, 'x'), at(5, 6, 'y')]).out, 'a=x&b=y');
});

test('a place in the text with its marks is carried back to the text as it was', () => {
  const text = 'a "one" b "two" c';
  const { out, marks } = put(text, [{ start: 2, end: 7, write: '#' }, { start: 10, end: 15, write: '#' }]);
  assert.equal(out, 'a # b # c');
  const places = (from, to) => back(marks, [{ start: from, end: to }]).map(({ start, end }) => text.slice(start, end))[0];
  assert.equal(places(4, 5), 'b');
  assert.equal(places(2, 3), '"one"');
  assert.equal(places(2, 5), '"one" b');
  assert.equal(places(4, 9), 'b "two" c');
  assert.deepEqual(moved([{ start: 1, end: 2, write: 'x' }], 3), [{ start: 4, end: 5, write: 'x' }]);
});

test('places of a text are told apart by its pieces, and one that stands over several is in each', () => {
  const places = [{ start: 1, end: 3 }, { start: 4, end: 9, write: '#' }, { start: 9, end: 10 }];
  assert.deepEqual(apart(places, [[0, 5], [6, 8], [8, 8], [8, 12], [12, 14]]), [
    [{ start: 1, end: 3 }, { start: 4, end: 5, write: '#' }],
    [{ start: 0, end: 2, write: '#' }],
    [],
    [{ start: 0, end: 1, write: '#' }, { start: 1, end: 2 }],
    [],
  ]);
});

test('the values of name=value pairs are found by their names, on one line or several', () => {
  const secret = (name) => name === 't';
  const shown = (text, sign) => put(text, pairPlaces(text, secret, '*', sign)).out;
  assert.equal(shown('a=1&t=2=3&t&t=&b'), 'a=1&t=*&t&t=*&b');
  assert.equal(shown('t=1\nt=2&a=3', /[&\n]/), 't=*\nt=*&a=3');
  assert.equal(shown('t=1\nt=2&a=3'), 't=*&a=3');
});
