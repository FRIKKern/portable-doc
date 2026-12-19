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

test('a password starting with // has no digits that could name a port', () => {
  assert.equal(hideUrlPassword('https://u://AB@host'), 'https://u:(hidden)@host');
  assert.equal(hideUrlPassword('https://u://AB==@host/x'), 'https://u:(hidden)@host/x');
});

test('a list of URLs joined by , or | still splits at each ://', () => {
  assert.equal(hideUrlPassword('https://u:p//q@h1,https://v:r@h2|direct'), 'https://u:(hidden)@h1,https://v:(hidden)@h2|direct');
  assert.equal(hideUrlPassword('https://u:p@h|https://v:q@k'), 'https://u:(hidden)@h|https://v:(hidden)@k');
});

test('a second scheme still hides its own password if the first // did not reach an @', () => {
  assert.equal(hideUrlPassword('https://u://v:pass@host'), 'https://u://v:(hidden)@host');
});

test('a // in a path is not a password', () => {
  assert.equal(hideUrlPassword('https://h/a//b@c'), 'https://h/a//b@c');
  assert.equal(hideUrlPassword('https://h:8443/a//u/@me'), 'https://h:8443/a//u/@me');
});

test('a long password holding // and a long run of / are each read in linear time', () => {
  const long = `https://u:${'A'.repeat(200000)}//B@h`;
  assert.equal(underBudget(2000, () => urlPasswords(long)).length, 1);
  const slashes = `https://u:p${'/'.repeat(200000)}@h ${'https://h//'.repeat(20000)}`;
  underBudget(2000, () => urlPasswords(slashes));
});

test('a // in a query, after a port, is not read as a password, so the query secret stays hidden', () => {
  assert.equal(
    hideUrlPassword('https://a.example:8443?next=//h&password=user@Synth9#frag'),
    'https://a.example:8443?next=//h&password=(hidden)#frag',
  );
});

test('a protocol-relative URL after , is not joined to the URL before it', () => {
  assert.equal(hideUrlPassword('https://a.example:8443,//b.example/p@q'), 'https://a.example:8443,//b.example/p@q');
  assert.equal(hideUrlPassword('https://u:Zm9v//YmFy==@h/x'), 'https://u:(hidden)@h/x');
});

test('a // after a ; or & pair is not read as a password, so the pair secret stays hidden', () => {
  assert.equal(
    hideUrlPassword('jdbc:sqlserver://db.example:1433;user=sa;password=ab//cd@Synth9'),
    'jdbc:sqlserver://db.example:1433;user=sa;password=(hidden)',
  );
  assert.equal(hideUrlPassword('https://a.example:8443//p&password=user@Synth9'), 'https://a.example:8443//p&password=(hidden)');
});

test('a pair = is not base64 padding, but padding before the @ is', () => {
  assert.equal(hideUrlPassword('https://a.example:8443//password=user@Synth9'), 'https://a.example:8443//password=user@Synth9');
  assert.equal(hideUrlPassword('https://u:Zm9v//YmFy==@h'), 'https://u:(hidden)@h');
});

test('a pair that starts inside a password read through a // and runs past it is hidden to its end', () => {
  assert.equal(hideUrlPassword('redis://u:a//b=@h;password=x@Synth9'), 'redis://u:(hidden)');
  assert.equal(hideUrlPassword('https://u:a//b=@h&key==+@|.'), 'https://u:(hidden)');
});

test('a port before a // is not a password, so host:port//path/@handle is left as written', () => {
  assert.equal(hideUrlPassword('https://a.example:8443//users/@me'), 'https://a.example:8443//users/@me');
  assert.equal(hideUrlPassword('https://a.example:8443//users@me'), 'https://a.example:8443//users@me');
  assert.equal(hideUrlPassword('https://a.example:p//a/b/@c'), 'https://a.example:p//a/b/@c');
});

test('an overlapping password is hidden to its end while the next URL stays readable', () => {
  for (const sep of ['|', ',']) {
    const next = `${sep}https://docs.example/guide`;
    const url = `https://u:ab@h;password=x@Synth9${next}`;
    assert.equal(hideUrlPassword(url), `https://u:(hidden)${next}`);
    assert.equal(hideUrlPassword(`${url}?token=Synth8`), `https://u:(hidden)${next}?token=(hidden)`);
  }
  assert.equal(hideUrlPassword('https://u:ab@h;password=x@Synth9'), 'https://u:(hidden)');
  assert.equal(hideUrlPassword('https://u:ab@h;password=x@Synth9,more|still-secret'), 'https://u:(hidden)');
  assert.equal(hideUrlPassword('password=https://u:a#Synth9@host'), 'password=(hidden)@host');
});
