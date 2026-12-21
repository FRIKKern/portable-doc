// SPDX-License-Identifier: Apache-2.0
// hideSecrets (composer-import.js) hides a URL's whole user:password, up to the last @ before a /, ? or #, so a
// password holding a raw @ (or two in a row) shows no part of itself, and an @ in a query or fragment does not
// swallow a token there; a repository URL read by fromComposer does the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromComposer, hideSecrets } from './composer-import.js';

test('a password holding an @ is hidden whole, up to the host', () => {
  assert.equal(hideSecrets('https://bot:p@ss@repo.example.com/acme.git'), 'https://(hidden)@repo.example.com/acme.git');
  assert.equal(hideSecrets('git clone https://u:a@b@c@host.test/x y'), 'git clone https://(hidden)@host.test/x y');
});

test('two @ in a row in a password are hidden whole', () => {
  assert.equal(hideSecrets('https://u:p@@TAIL@h/x'), 'https://(hidden)@h/x');
});

test('an @ after the host, in a query or fragment, is not taken as part of the password', () => {
  assert.equal(hideSecrets('https://u:p@h?token=abc@SYNTHETIC'), 'https://(hidden)@h?token=(hidden)');
  assert.equal(hideSecrets('https://u:p@h?a=b@c'), 'https://(hidden)@h?a=b@c');
  assert.equal(hideSecrets('https://u:p@h#frag@x'), 'https://(hidden)@h#frag@x');
});

test('with no @ before a ? or #, the first @ before a / still ends what is hidden', () => {
  assert.equal(hideSecrets('https://TOKEN?x@host/p'), 'https://(hidden)@host/p');
  assert.equal(hideSecrets('https://host?x=a@b&token=abc@SYNTHETIC'), 'https://(hidden)@b&token=(hidden)');
  assert.equal(hideSecrets('https://u@b&token=abc@d@@e@f'), 'https://(hidden)@b&token=(hidden)');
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
  for (const s of ['//' + 'a@'.repeat(150_000), '//a@b'.repeat(60_000), '//a'.repeat(100_000), '//' + 'a'.repeat(300_000), '//' + '?'.repeat(300_000), '//a?'.repeat(75_000), '//' + '@?'.repeat(150_000)]) underBudget(1000, () => hideSecrets(s, { code: true }));
});
