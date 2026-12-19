// SPDX-License-Identifier: Apache-2.0
// hideSecrets (composer-import.js) hides a URL's whole user:password, up to the last @ before the host, so a
// password holding a raw @ shows no part of itself; a repository URL read by fromComposer does the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromComposer, hideSecrets } from './composer-import.js';

test('a password holding an @ is hidden whole, up to the host', () => {
  assert.equal(hideSecrets('https://bot:p@ss@repo.example.com/acme.git'), 'https://(hidden)@repo.example.com/acme.git');
  assert.equal(hideSecrets('git clone https://u:a@b@c@host.test/x y'), 'git clone https://(hidden)@host.test/x y');
});

test('a URL with one @ and one with none read as before', () => {
  assert.equal(hideSecrets('https://bot:secret@repo.example.com/x'), 'https://(hidden)@repo.example.com/x');
  assert.equal(hideSecrets('https://repo.example.com/x mail me@home'), 'https://repo.example.com/x mail me@home');
});

test('a composer repository URL with an @ in its password shows no part of it', () => {
  const doc = fromComposer(JSON.stringify({ name: 'acme/app', repositories: [{ type: 'vcs', url: 'https://bot:t0k@n9@git.example.com/acme/private.git' }] }), undefined, { title: 'composer' });
  const text = JSON.stringify(doc);
  assert.ok(!text.includes('n9@'), text);
  assert.ok(!text.includes('t0k'), text);
  assert.ok(text.includes('https://(hidden)@git.example.com/acme/private.git'), text);
});

test('many @ after // stay linear', () => {
  for (const s of ['//' + 'a@'.repeat(150_000), '//a@b'.repeat(60_000), '//a'.repeat(100_000), '//' + 'a'.repeat(300_000)]) underBudget(1000, () => hideSecrets(s, { code: true }));
});
