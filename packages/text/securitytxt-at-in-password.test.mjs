// SPDX-License-Identifier: Apache-2.0
// The title's host from a Canonical URL (securitytxt-import.js): a user:password ends at the authority's last @,
// so no piece of a password with @ in it lands in the title, while an @ after the first / ? or # is path, query
// or fragment and leaves the host alone. A long authority full of @ is read in linear time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromSecurityTxt } from './securitytxt-import.js';

const NOW = Date.parse('2026-12-01T00:00:00Z');
const titleOf = (canonical) => fromSecurityTxt(`Contact: mailto:security@example.com\nExpires: 2027-06-30T23:59:59Z\nCanonical: ${canonical}\n`, undefined, { now: NOW }).doc.title;

test('a password with one or more @ never reaches the title', () => {
  assert.equal(titleOf('https://user:p@ss@example.com/.well-known/security.txt'), 'Security contact for example.com');
  assert.equal(titleOf('https://user:a@b@c@example.com:8443/security.txt'), 'Security contact for example.com');
  assert.equal(titleOf('http://@@@example.org'), 'Security contact for example.org');
  assert.equal(titleOf('HTTPS://me:@secret@example.net?x=1'), 'Security contact for example.net');
});

test('an @ in the path, query or fragment leaves the host as it is', () => {
  assert.equal(titleOf('https://example.com/team@security/security.txt'), 'Security contact for example.com');
  assert.equal(titleOf('https://example.com?mail=a@b.example'), 'Security contact for example.com');
  assert.equal(titleOf('https://example.com#to@x.example'), 'Security contact for example.com');
  assert.equal(titleOf('https://user@example.com/p@th?q=@#f@'), 'Security contact for example.com');
  assert.equal(titleOf('https://example.com:443/'), 'Security contact for example.com');
});

test('userinfo with no host after it gives no host', () => {
  assert.equal(titleOf('https://user:p@ss@/security.txt'), 'Security contact');
});

test('an authority full of @ is read in linear time', () => {
  const at = '@'.repeat(200_000);
  const out = underBudget(250, () => [titleOf(`https://${at}example.com/`), titleOf(`https://${'a@'.repeat(100_000)}/`), titleOf(`https://${at}`)]);
  assert.deepEqual(out, ['Security contact for example.com', 'Security contact', 'Security contact']);
});
