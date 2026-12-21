// SPDX-License-Identifier: Apache-2.0
// fromMan's named escapes read only the glyph table's own names: \[constructor] or \(__ named like an
// Object.prototype member is an unknown escape (dropped, as any unknown name is), never function source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decode, fromMan } from './man-import.js';

const INHERITED = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__', 'isPrototypeOf', 'toLocaleString'];

test('a bracket escape named like an Object.prototype member decodes to nothing', () => {
  for (const name of INHERITED) assert.equal(decode(`a\\[${name}]b`), 'ab', name);
});

test('a two-character escape is read from own names too', () => {
  // No two-character Object.prototype name exists; the lookup still goes through the same guard.
  assert.equal(decode('a\\(zzb'), 'ab');
});

test('a page with such escapes imports with no function source in its text', () => {
  const src = INHERITED.map((n) => `.PP\nx \\[${n}] y`).join('\n');
  const text = JSON.stringify(fromMan(src).doc.blocks);
  assert.doesNotMatch(text, /native code|function|\[object Object\]/);
});

test('the known glyphs still map as before', () => {
  const cases = {
    '\\(em': '—', '\\[em]': '—', '\\(en': '–', '\\[co]': '©', '\\[dq]': '"', '\\(aq': "'",
    '\\(bu': '•', '\\[rg]': '®', '\\(tm': '™', '\\[->]': '→', '\\(<=': '≤', '\\[Fo]': '«',
    '\\[lB]': '[', '\\(rs': '\\', '\\[u00E9]': 'é',
  };
  for (const [esc, want] of Object.entries(cases)) assert.equal(decode(`a${esc}b`), `a${want}b`, esc);
});

test('the one-character escapes still map as before', () => {
  assert.equal(decode('a\\-b'), 'a-b');
  assert.equal(decode('a\\eb'), 'a\\b');
  assert.equal(decode('a\\~b'), 'a b');
  assert.equal(decode('a\\&b'), 'ab');
  assert.equal(decode('a\\qb'), 'aqb');
});
