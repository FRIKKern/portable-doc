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

test('a token stays masked and a plain username before a port keeps its path', () => {
  const token = 'https://ghp_abcdefghijklmnop1234@github.com/mod@v1';
  assert.equal(urlCredentials(token), 'https://(hidden)@github.com/mod@v1');
  assert.equal(hideShellSecrets(`curl ${token}`).text, 'curl https://(hidden)@github.com/mod@v1');
  assert.equal(hideValueSecrets(`DB=${token}`).text, 'DB=https://(hidden)@github.com/mod@v1');
  assert.equal(urlCredentials('https://TOKEN@host:8443/u/@me'), 'https://(hidden)@host:8443/u/@me');
  assert.equal(urlCredentials('https://u:p/ss@host'), 'https://(hidden)@host');
});

test('overlapping fields and ambiguous fragments and query text are hidden', () => {
  const cases = [
    ['https://u:p@h?token=abc@SYNTHETIC', 'curl --url https://(hidden)'],
    ['https://u:p@h&token=abc@SYNTHETIC', 'curl --url https://(hidden)'],
    ['https://u:p@h?password=abc@SYNTHETIC', 'curl --url https://(hidden)'],
    ['https://u:p@h,secret=abc@SYNTHETIC', 'curl --url https://(hidden)@h,secret=(hidden)'],
    ['https://u:p@h;key=abc@SYNTHETIC', 'curl --url https://(hidden)'],
  ];
  assert.ok(cases.length > 0);
  for (const [url, shown] of cases) {
    const line = hideShellSecrets(`curl --url ${url}`).text;
    assert.equal(line, shown);
    assert.doesNotMatch(line, /SYNTHETIC|abc/);
  }
  assert.equal(urlCredentials('https://u:p@h#frag@x'), 'https://(hidden)@x');
  assert.equal(urlCredentials('https://u:p@h?q=1@x'), 'https://(hidden)@x');
});

test('a password holding @@ is hidden whole', () => {
  assert.equal(urlCredentials('https://u:p@@TAIL@h/x'), 'https://(hidden)@h/x');
  assert.equal(hideShellSecrets('curl https://u:p@@TAIL@h/x').text, 'curl https://(hidden)@h/x');
});

test('a secret word in a pair name still hides its value', () => {
  for (const url of ['https://u:p@c@secret@h=VALUE', 'https://u:p@c@secret@h//x=VALUE', 'https://u:p@c@password@h=VALUE']) {
    assert.doesNotMatch(hideShellSecrets(`curl --url ${url}`).text, /VALUE/, url);
  }
  assert.equal(hideShellSecrets('curl --url https://u:p@c@secret@h=VALUE').text, 'curl --url https://(hidden)@h=(hidden)');
  for (const value of ['//u:p@c@secret@h=VALUE', '//u:p@c@secret@h?x=VALUE', '//u:p@c@password@h/x=VALUE']) {
    assert.doesNotMatch(hideValueSecrets(value).text, /VALUE/, value);
  }
  const src = '[Service]\nExecStart=/usr/bin/curl --url https://u:p@c@secret@h=VALUE\nEnvironment=URL=//u:p@c@secret@h=VALUE\n';
  assert.doesNotMatch(JSON.stringify(fromSystemd(src)), /VALUE/);
  assert.equal(hideShellSecrets('curl https://alice:s3c@ret@example.com/a -d a=1').text, 'curl https://(hidden)@example.com/a -d a=1');
});

test('a JWT inside a password is still seen by the JWT check before the tail is hidden', () => {
  const url = 'https://u:p@eyJx.eyJy.zz@secret;VALUE@host';
  assert.equal(hideShellSecrets(`curl --url "${url}"`).text, 'curl --url (hidden)');
  assert.equal(hideShellSecrets(`curl --url ${url}`).text, 'curl --url (hidden)');
  assert.doesNotMatch(hideValueSecrets(`URL=${url}`).text, /VALUE|eyJ|secret/);
  const src = `[Service]\nExecStart=/usr/bin/curl --url "${url}"\nEnvironment=URL=${url}\n`;
  assert.doesNotMatch(JSON.stringify(fromSystemd(src)), /VALUE|eyJ/);
});

test('equals signs and base64 padding after an @ stay inside the password', () => {
  for (const password of ['p@TAIL==', 'p@TAIL=', 'p@a=b']) {
    const url = `https://u:${password}@host/x`;
    assert.equal(urlCredentials(url), 'https://(hidden)@host/x');
    assert.equal(hideShellSecrets(`curl ${url}`).text, 'curl https://(hidden)@host/x');
    assert.equal(hideValueSecrets(`DB=${url}`).text, 'DB=https://(hidden)@host/x');
  }
});
