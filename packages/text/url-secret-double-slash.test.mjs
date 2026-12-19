// SPDX-License-Identifier: Apache-2.0
// A URL password holding // (base64 often does: ab//cd==) is hidden whole, not shown; only a :// starts the next URL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { hideUrlPassword, urlPasswords } from './url-secret.js';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';

test('a password holding // is hidden whole', () => {
  assert.equal(hideUrlPassword('https://user:pa//ss@host/x'), 'https://user:(hidden)@host/x');
  assert.equal(hideUrlPassword('postgres://app:Zm9v//YmFy==@db:5432/app'), 'postgres://app:(hidden)@db:5432/app');
  assert.equal(hideUrlPassword('redis://:a//b@cache'), 'redis://:(hidden)@cache');
});

test('a list of URLs joined by , or | still splits at each ://', () => {
  assert.equal(hideUrlPassword('https://u:p//q@h1,https://v:r@h2|direct'), 'https://u:(hidden)@h1,https://v:(hidden)@h2|direct');
  assert.equal(hideUrlPassword('https://u:p@h|https://v:q@k'), 'https://u:(hidden)@h|https://v:(hidden)@k');
});

test('a // in a path is not a password', () => {
  assert.equal(hideUrlPassword('https://h/a//b@c'), 'https://h/a//b@c');
  assert.equal(hideUrlPassword('https://h:8443/a//u/@me'), 'https://h:8443/a//u/@me');
});

test('a long run of / after a user part is read in linear time', () => {
  const text = `https://u:p${'/'.repeat(200000)}@h`;
  const spans = underBudget(2000, () => urlPasswords(text));
  assert.equal(spans.length, 1);
});
