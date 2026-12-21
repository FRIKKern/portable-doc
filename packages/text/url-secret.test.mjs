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

test('a password holding / # ? or @, a query or ; pair password, a token used as the user and each URL of a list are hidden', () => {
  assert.equal(hideUrlPassword(`postgres://app:pa/${PASS}@h/db`), 'postgres://app:(hidden)@h/db');
  assert.equal(hideUrlPassword(`postgres://app:pa#${PASS}@h/db redis://:pa?${PASS}@h`), 'postgres://app:(hidden)@h/db redis://:(hidden)@h');
  assert.equal(hideUrlPassword(`jdbc:postgresql://h/db?user=app&password=${PASS}&ssl=true`), 'jdbc:postgresql://h/db?user=app&password=(hidden)&ssl=true');
  assert.equal(hideUrlPassword(`jdbc:sqlserver://h;user=a;password=${PASS};db=x`), 'jdbc:sqlserver://h;user=a;password=(hidden);db=x');
  assert.equal(hideUrlPassword(`postgres://app:x@h/db?password=${PASS}`), 'postgres://app:(hidden)@h/db?password=(hidden)');
  assert.equal(hideUrlPassword(`https://ghp_${PASS}0000000000@github.com/org/mod@main`), 'https://(hidden)@github.com/org/mod@main');
  assert.equal(hideUrlPassword(`https://u:${PASS}@h1,https://u:${PASS}@h2|direct`), 'https://u:(hidden)@h1,https://u:(hidden)@h2|direct');
  assert.equal(hideUrlPassword('see https://example.com/?page=2 and https://h/x@y'), 'see https://example.com/?page=2 and https://h/x@y');
});

test('a password holding @, spaced and first ; pairs, libpq and Azure pairs and ?sig= are hidden; a port or a key name is not', () => {
  assert.equal(hideUrlPassword(`postgres://app:p@${PASS}@db.example.com:5432/app`), 'postgres://app:(hidden)@db.example.com:5432/app');
  assert.equal(hideUrlPassword(`Server=h; Password=${PASS};`), 'Server=h; Password=(hidden);');
  assert.equal(hideUrlPassword(`host=h user=u password=${PASS} dbname=d`), 'host=h user=u password=(hidden) dbname=d');
  assert.equal(hideUrlPassword(`Endpoint=sb://h/;SharedAccessKeyName=n;SharedAccessKey=${PASS}`), 'Endpoint=sb://h/;SharedAccessKeyName=n;SharedAccessKey=(hidden)');
  assert.equal(hideUrlPassword(`AccountName=a;AccountKey=${PASS};x=1 https://h/x?sig=${PASS}&se=1`), 'AccountName=a;AccountKey=(hidden);x=1 https://h/x?sig=(hidden)&se=1');
  assert.equal(hideUrlPassword('https://h:8443/u/@me ?access_token=(hidden)'), 'https://h:8443/u/@me ?access_token=(hidden)');
});

test('a long run of schemes and colons is read in linear time', () => {
  const MB = 1024 * 1024;
  const over = 'a'.repeat(MB) + '://' + 'b@'.repeat(MB / 2);
  assert.throws(() => hideUrlPassword(over), { name: 'MaskingRefused', code: 'masking_limit' });
  for (const text of ['a://'.repeat(MB / 4), `x://${'u:'.repeat(MB / 2)}`, `${'a'.repeat(999_990)}://${'b@'.repeat(500_000)}`, 'a://u:p/x,'.repeat(MB / 10), '?password='.repeat(MB / 10), ';a=b'.repeat(MB / 4), ' '.repeat(MB), '\n'.repeat(MB), `${' '.repeat(MB)}x=1`, ' ;'.repeat(MB / 2)]) underBudget(1000, () => hideUrlPassword(text));
});
