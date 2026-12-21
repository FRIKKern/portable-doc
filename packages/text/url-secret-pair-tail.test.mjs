// SPDX-License-Identifier: Apache-2.0
// A secret pair that starts inside a user:password span and runs past it: its tail is hidden up to the next URL of a
// list and its | or , separator, both are kept, and that URL's own secrets are still hidden. Every position hidden
// before stays hidden.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { hideUrlPassword, urlPasswords } from './url-secret.js';

const PASS = ['Synth', '9'].join('');
const hidden = (s) => urlPasswords(s).map(({ start, end }) => s.slice(start, end));

test('a pair that starts inside a user:password span hides its tail', () => {
  const s = `https://u:ab@h;password=x@${PASS}`;
  assert.equal(hideUrlPassword(s), 'https://u:(hidden)');
  assert.deepEqual(hidden(s), [`ab@h;password=x@${PASS}`]);
  assert.equal(hideUrlPassword(`https://u:ab@h;token=x@${PASS} next`), 'https://u:(hidden) next');
  assert.equal(hideUrlPassword(`https://u:ab@h?password=x@${PASS}`), 'https://u:(hidden)');
  assert.equal(hideUrlPassword(`https://u:ab@h;password=x@${PASS};db=1`), 'https://u:(hidden);db=1');
  // The same shape with a host and path after it: the pair's value runs to its end, so they are hidden with it.
  assert.equal(hideUrlPassword('https://u:a;password=b@h/x'), 'https://u:(hidden)');
});

test('the next URL of a list is kept whole after such a pair', () => {
  assert.equal(hideUrlPassword('https://u:ab@h;password=x@y|https://docs.example/guide'), 'https://u:(hidden)|https://docs.example/guide');
  assert.equal(hideUrlPassword('https://u:ab@h;password=x@y,ftp://docs.example/a,b'), 'https://u:(hidden),ftp://docs.example/a,b');
  // Without a user:password span the pair is hidden whole, as before.
  assert.equal(hideUrlPassword('u:ab@h;password=x@y|https://docs.example/guide'), 'u:ab@h;password=(hidden)');
});

test("the next URL's own password and secret pairs stay hidden", () => {
  const s = 'https://u:ab@h;password=x@y|https://alice:topsecret@docs.example/guide?token=t2';
  assert.equal(hideUrlPassword(s), 'https://u:(hidden)|https://alice:(hidden)@docs.example/guide?token=(hidden)');
  assert.deepEqual(hidden(s), ['ab@h;password=x@y', 'topsecret', 't2']);
  // A secret pair still inside the first URL's tail is hidden with it.
  assert.equal(
    hideUrlPassword('https://u:ab@h;password=x@y?token=t9|https://alice:topsecret@docs.example/guide?token=t2'),
    'https://u:(hidden)|https://alice:(hidden)@docs.example/guide?token=(hidden)',
  );
  // The next URL holds such a pair too (a ; or a ? one), and a third URL follows: each is kept, each secret hidden.
  for (const sep of [';password=', '?token=']) {
    assert.equal(
      hideUrlPassword(`https://u:ab@h;password=x@y|https://alice:a${sep}b@d|https://docs.example/guide?token=t3`),
      'https://u:(hidden)|https://alice:(hidden)|https://docs.example/guide?token=(hidden)',
      sep,
    );
  }
  // A key name or a value shown hidden already is not one.
  assert.equal(hideUrlPassword('https://u:ab@h;password=x@y|https://d/g?KeyName=n?token=(hidden)'), 'https://u:(hidden)|https://d/g?KeyName=n?token=(hidden)');
});

test('a pair after the span, a list of such URLs and a // read through', () => {
  assert.equal(hideUrlPassword(`postgres://app:x@h/db?password=${PASS}`), 'postgres://app:(hidden)@h/db?password=(hidden)');
  assert.equal(hideUrlPassword('https://u:a?password=x@h|https://u:b?password=y@h2'), 'https://u:(hidden)|https://u:(hidden)');
  assert.equal(hideUrlPassword('https://user:Zm9v//YmFy==@host;password=x@tail|https://d/'), 'https://user:(hidden)');
});

test('many overlapping pairs and URLs are read in linear time', () => {
  const MB = 1024 * 1024;
  for (const text of [
    'https://u:ab@h;password=x@y|'.repeat(MB / 28),
    'https://u:ab@h;password=x@y' + '|https://a:b@d/?token=t'.repeat(MB / 24),
    'https://u:ab@h;password=x@y' + '|https://a:b?token=t@d'.repeat(MB / 24),
    'https://u:ab@h;password=x@y|https://d/' + '?token='.repeat(MB / 8),
    'https://u:ab@h;password=x@y|https://d/' + '?a'.repeat(MB / 2),
  ]) underBudget(1000, () => hideUrlPassword(text));
});
