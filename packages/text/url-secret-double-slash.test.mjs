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

test('a scheme-like password stays hidden from its leading // through its colon', () => {
  assert.equal(hideUrlPassword('https://u://v:pass@host'), 'https://u:(hidden)@host');
});

test('only a colon before the path can start a password', () => {
  assert.equal(hideUrlPassword('https://h/a//b@c'), 'https://h/a//b@c');
  assert.equal(hideUrlPassword('https://h:8443/a//u/@me'), 'https://h:(hidden)@me');
});

test('a long password holding // and a long run of / are each read in linear time', () => {
  const long = `https://u:${'A'.repeat(200000)}//B@h`;
  assert.equal(underBudget(2000, () => urlPasswords(long)).length, 1);
  const slashes = `https://u:p${'/'.repeat(200000)}@h ${'https://h//'.repeat(20000)}`;
  underBudget(2000, () => urlPasswords(slashes));
});

test('a protocol-relative URL and the next query field are separate tokens', () => {
  assert.equal(
    hideUrlPassword('https://a.example:8443?next=//h&password=user@Synth9#frag'),
    'https://a.example:8443?next=//h&password=(hidden)#frag',
  );
});

test('a protocol-relative URL after , is not joined to the URL before it', () => {
  assert.equal(hideUrlPassword('https://a.example:8443,//b.example/p@q'), 'https://a.example:8443,//b.example/p@q');
  assert.equal(hideUrlPassword('https://u:Zm9v//YmFy==@h/x'), 'https://u:(hidden)@h/x');
});

test('a port-like prefix and its overlapping pair stay hidden', () => {
  assert.equal(
    hideUrlPassword('jdbc:sqlserver://db.example:1433;user=sa;password=ab//cd@Synth9'),
    'jdbc:sqlserver://db.example:(hidden)',
  );
  assert.equal(hideUrlPassword('https://a.example:8443//p&password=user@Synth9'), 'https://a.example:(hidden)');
});

test('a password can start with digits and include an equals sign', () => {
  assert.equal(hideUrlPassword('https://a.example:8443//password=user@Synth9'), 'https://a.example:(hidden)@Synth9');
  assert.equal(hideUrlPassword('https://u:Zm9v//YmFy==@h'), 'https://u:(hidden)@h');
});

test('a pair that starts inside a password read through a // and runs past it is hidden to its end', () => {
  assert.equal(hideUrlPassword('redis://u:a//b=@h;password=x@Synth9'), 'redis://u:(hidden)');
  assert.equal(hideUrlPassword('https://u:a//b=@h&key==+@|.'), 'https://u:(hidden)');
});

test('digits before // and a path handle are ambiguous, so mask to the last @', () => {
  assert.equal(hideUrlPassword('https://a.example:8443//users/@me'), 'https://a.example:(hidden)@me');
  assert.equal(hideUrlPassword('https://a.example:8443//users@me'), 'https://a.example:(hidden)@me');
  assert.equal(hideUrlPassword('https://a.example:p//a/b/@c'), 'https://a.example:(hidden)@c');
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
