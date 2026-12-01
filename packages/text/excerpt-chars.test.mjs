import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toExcerpt } from './index.js';

const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const count = (s) => [...segmenter.segment(s)].length;
const family = '👨‍👩‍👧‍👦';

test('chars 160 cuts a 300-character doc after the last whole word that fits', () => {
  const words = Array.from({ length: 60 }, (_, i) => String.fromCharCode(97 + (i % 26)).repeat(1 + ((i * 7) % 9)));
  const full = words.join(' ');
  assert.ok(full.length > 300, `the doc has ${full.length} characters`);
  const out = toExcerpt([para(full)], { chars: 160 });
  assert.ok(count(out) <= 160, `${count(out)} graphemes`);
  assert.ok(out.endsWith('…'), out);
  const kept = out.slice(0, -1);
  assert.ok(full.startsWith(`${kept} `), 'it ends after a whole word');
  // The next word would not have fit.
  const next = words[kept.split(' ').length];
  assert.ok(count(`${kept} ${next}…`) > 160);
});

test('an emoji at the cut is never split', () => {
  const doc = [para(`aaaa bbbb cccc ${family.repeat(5)} dddd`)];
  // Counted as graphemes the fourth word is 5 long, so it fits in 21 with the "…" and not in 20.
  assert.equal(toExcerpt(doc, { chars: 21 }), `aaaa bbbb cccc ${family.repeat(5)}…`);
  assert.equal(toExcerpt(doc, { chars: 20 }), 'aaaa bbbb cccc…');
  // A first word too long to fit is cut between graphemes, each emoji whole.
  const out = toExcerpt([para(family.repeat(30))], { chars: 20 });
  assert.equal(out, `${family.repeat(19)}…`);
  assert.equal(count(out), 20);
});

test('given words and chars, the shorter cut wins', () => {
  const doc = [para('one two three four five six seven eight nine ten eleven twelve')];
  assert.equal(toExcerpt(doc, { words: 5, chars: 1000 }), 'one two three four five…');
  assert.equal(toExcerpt(doc, { words: 500, chars: 20 }), 'one two three four…');
  // A doc that fits has no ellipsis.
  assert.equal(toExcerpt([para('Short and sweet.')], { chars: 20 }), 'Short and sweet.');
  assert.equal(toExcerpt([], { chars: 160 }), '');
});

test('chars out of range, and neither option, throw a TypeError', () => {
  for (const options of [{ chars: 10 }, { chars: 19 }, { chars: 1001 }, { chars: 20.5 }, { chars: '160' }, { words: 5, chars: 10 }, {}, { words: undefined, chars: undefined }, undefined]) {
    assert.throws(() => toExcerpt([para('Hello')], options), TypeError, JSON.stringify(options));
  }
  assert.equal(toExcerpt([para('Hello')], { chars: 20 }), 'Hello');
  assert.equal(toExcerpt([para('Hello')], { chars: 1000 }), 'Hello');
});
