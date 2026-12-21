// SPDX-License-Identifier: Apache-2.0
// fromPyRequirements hides a URL's user and password up to the last @ before its host, so a password
// with an @ left in it is hidden whole: no part of it is shown in the URL or as the index host.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { HIDDEN, fromPyRequirements } from './pyrequirements-import.js';

// Every text and code value in the doc, in order.
const words = (node) => (Array.isArray(node) ? node.map(words).join(' ') : node && typeof node === 'object' ? (typeof node.value === 'string' ? node.value : Object.values(node).map(words).join(' ')) : '');

test('a password with an @ in it is hidden whole, in a requirement URL and an index URL', () => {
  const { doc } = fromPyRequirements(
    ['-i https://alice:s3c@ret@pypi.example.com/simple', '--extra-index-url https://bob:x@y@extra.example.com/simple', 'foo @ https://carol:p@ss@files.example.com/foo-1.0.whl', ''].join('\n'),
  );
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  const all = words(doc);
  for (const secret of ['s3c', 'ret@', 'alice', 'x@y', 'y@extra', 'bob', 'ss@', 'carol']) assert.ok(!all.includes(secret), `${secret} is shown in: ${all}`);
  assert.ok(all.includes(`https://${HIDDEN}@files.example.com/foo-1.0.whl`), all);
  assert.match(all, /Index: +pypi\.example\.com/);
  assert.match(all, /Extra index: +extra\.example\.com/);
});

test('an @ after the host is still the URL’s own, and a git user is still shown', () => {
  const { doc } = fromPyRequirements('-e git+ssh://git@github.com/acme/tool.git@v1.0#egg=tool\nbar @ https://files.example.com/a@b/bar.whl\n');
  const all = words(doc);
  assert.ok(all.includes('git+ssh://git@github.com/acme/tool.git@v1.0#egg=tool'), all);
  assert.ok(all.includes('https://files.example.com/a@b/bar.whl'), all);
});

test('a long run of @ and : before the host is hidden whole, in linear time', () => {
  const run = `https://${'a@:'.repeat(50_000)}`;
  const { doc } = underBudget(1000, () => fromPyRequirements(`-i ${run}\nfoo @ ${run}\n`));
  assert.ok(!words(doc).includes('a@:a'));
});
