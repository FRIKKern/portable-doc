// SPDX-License-Identifier: Apache-2.0
// hideUrlPassword and urlPasswords: the password of a URL in any scheme is (hidden), all else kept as written,
// a URL with no password unchanged, an @ in a path kept, and a long hostile run scanned in linear time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { hideUrlPassword, urlPasswords } from './url-secret.js';

const PASS = ['Synth', 'Pass', '9'].join('');

test('the password is (hidden) in each scheme, user, host, port, path and query kept', () => {
  const schemes = ['postgres', 'postgresql', 'mysql', 'mariadb', 'redis', 'rediss', 'mongodb', 'mongodb+srv', 'amqp', 'amqps', 'https', 'ftp'];
  for (const scheme of schemes) {
    const url = `${scheme}://app:${PASS}@db.example.com:5432/app?sslmode=require#x`;
    assert.equal(hideUrlPassword(url), `${scheme}://app:(hidden)@db.example.com:5432/app?sslmode=require#x`, scheme);
  }
  assert.equal(hideUrlPassword(`redis://:${PASS}@cache.example.com:6379/0`), 'redis://:(hidden)@cache.example.com:6379/0');
  assert.equal(hideUrlPassword(`jdbc:mysql://root:${PASS}@localhost/db`), 'jdbc:mysql://root:(hidden)@localhost/db');
  assert.equal(hideUrlPassword(`a=postgres://a:${PASS}@h/1 b="mysql://b:${PASS}@h/2"`), 'a=postgres://a:(hidden)@h/1 b="mysql://b:(hidden)@h/2"');
});

test('a URL with no password, an empty one or an @ in its path is unchanged', () => {
  for (const s of ['amqp://guest@mq.example.com/', 'postgres://app:@db.example.com/app', 'https://example.com/@team/x:y@z', 'user:pass@host', 'no address here', '']) {
    assert.equal(hideUrlPassword(s), s);
    assert.deepEqual(urlPasswords(s), []);
  }
  assert.equal(hideUrlPassword(42), 42);
});

test('urlPasswords gives where each password sits, and leaves one already hidden', () => {
  const s = `x postgres://app:${PASS}@h/db y`;
  const [span] = urlPasswords(s);
  assert.equal(s.slice(span.start, span.end), PASS);
  assert.deepEqual(urlPasswords('postgres://app:(hidden)@h/db mysql://u:[redacted secret]@h'), []);
  assert.equal(hideUrlPassword(hideUrlPassword(s)), hideUrlPassword(s));
});

test('a long run of schemes and colons is read in linear time', () => {
  const MB = 1024 * 1024;
  for (const text of ['a://'.repeat(MB / 4), `x://${'u:'.repeat(MB / 2)}`, `${'a'.repeat(MB)}://${'b@'.repeat(MB / 2)}`]) underBudget(1000, () => hideUrlPassword(text));
});
