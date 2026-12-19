// SPDX-License-Identifier: Apache-2.0
// A URL password holding a raw @ is hidden whole, up to the last @ before the host's first /, in a command line, an
// Environment value and a lone URL; a token user, a token before a port and an @ in the path keep reading as before.
import assert from 'node:assert/strict';
import test from 'node:test';
import { hideShellSecrets, hideValueSecrets, urlCredentials } from './shell-secrets.js';
import { fromSystemd } from './systemd-import.js';

test('urlCredentials hides a password holding @ up to the host', () => {
  assert.equal(urlCredentials('https://alice:s3c@ret@example.com/a'), 'https://(hidden)@example.com/a');
  assert.equal(urlCredentials('postgres://u:p@ss@db:5432/x'), 'postgres://(hidden)@db:5432/x');
  assert.equal(urlCredentials('https://alice:a@b@c@example.com'), 'https://(hidden)@example.com');
});

test('a command line and an Environment value leave no piece of the password', () => {
  const line = hideShellSecrets('curl https://alice:s3c@ret@example.com/a').text;
  assert.equal(line, 'curl https://(hidden)@example.com/a');
  assert.doesNotMatch(line, /ret/);
  const value = hideValueSecrets('DB=postgres://u:p@ss@db:5432/x').text;
  assert.doesNotMatch(value, /ss@/);
  assert.match(value, /@db:5432\/x/);
});

test('a systemd unit shows the host, not the end of the password', () => {
  const src = '[Service]\nExecStart=/usr/bin/curl https://alice:s3c@ret@example.com/a\nEnvironment=DB=postgres://u:p@ss@db:5432/x\n';
  const json = JSON.stringify(fromSystemd(src));
  assert.doesNotMatch(json, /s3c|ret@|p@ss|ss@db/);
  assert.match(json, /example\.com\/a/);
  assert.match(json, /@db:5432/);
});

test('a token user, a token before a port and an @ in the path read as before', () => {
  assert.equal(urlCredentials('https://ghp_abcdefghijklmnop1234@github.com/mod@v1'), 'https://(hidden)@github.com/mod@v1');
  assert.equal(urlCredentials('https://TOKEN@host:8443/u/@me'), 'https://(hidden)@host:8443/u/@me');
  assert.equal(urlCredentials('https://u:p/ss@host'), 'https://(hidden)@host');
});
