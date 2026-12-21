// SPDX-License-Identifier: Apache-2.0
// fromInsomnia counts a left-out resource only by a _type its own LEFT_OUT table names, so a resource typed
// constructor, toString or __proto__ is not counted as "1 function Object() { [native code] }" or "1 [object Object]".
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromInsomnia } from './insomnia-import.js';

const words = (nodes) => nodes.map((n) => n.value ?? words(n.children ?? [])).join('');
const exported = (resources) => JSON.stringify({ _type: 'export', __export_format: 4, resources });
const WS = { _id: 'wrk_1', _type: 'workspace', name: 'Shop API' };

test('a _type named like an inherited member is not counted as left out', () => {
  const { doc } = fromInsomnia(exported([WS, { _type: 'constructor' }, { _type: 'toString' }, { _type: '__proto__' }, { _type: 'hasOwnProperty' }]));
  assert.ok(validate(doc).ok);
  const text = doc.blocks.map((b) => words(b.content ?? [])).join('\n');
  assert.doesNotMatch(text, /native code|\[object Object\]|Not shown/);
});

test('the left-out types it does name are still counted', () => {
  const { doc } = fromInsomnia(exported([WS, { _type: 'constructor' }, { _type: 'cookie_jar' }, { _type: 'unit_test' }, { _type: 'unit_test' }]));
  const last = doc.blocks.at(-1);
  assert.equal(words(last.content), 'Not shown: 1 cookie jar, 2 tests.');
});
