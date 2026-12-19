// SPDX-License-Identifier: Apache-2.0
// Postman and shell hide the whole user part. The shared URL masker keeps the user name.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fromPostman } from './postman-import.js';
import { hideShellSecrets, hideValueSecrets, urlCredentials } from './shell-secrets.js';
import { hideUrlPassword } from './url-secret.js';

import { casesFor, outputs, overlaps, passwords, regressions } from '../../scripts/lib/url-userinfo-cases.mjs';

const api = { fromPostman, hideShellSecrets, hideValueSecrets, urlCredentials, hideUrlPassword };
function check(rows) {
  assert.ok(rows.length > 0);
  for (const row of rows) {
    const { actual, expected } = outputs(api, row);
    assert.ok(row[0].length > 0 && Object.values(expected).every((s) => s.length > 0));
    assert.deepEqual(actual, expected, row[0]);
  }
}

assert.ok(passwords.length > 0);
for (const password of passwords) {
  test(`URL userinfo with ${password} masks the complete password`, () => check(casesFor(password)));
}

test('the URL table rejects an empty destination list', () => {
  assert.throws(() => casesFor('synthetic', []), /no destinations/);
});

test('a secret field crossing the last @ cannot expose either part of the password', () => check(overlaps));

assert.ok(regressions.length > 0);
for (const row of regressions) {
  test(`URL boundary in ${JSON.stringify(row[0])}`, () => check([row]));
}
