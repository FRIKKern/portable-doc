// SPDX-License-Identifier: Apache-2.0
// Postman and shell hide the whole user part. The shared URL masker keeps the user name.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fromPostman } from './postman-import.js';
import { hideShellSecrets, hideValueSecrets, urlCredentials } from './shell-secrets.js';
import { hideUrlPassword } from './url-secret.js';

function postman(url, raw = false) {
  const info = { name: 'Synthetic', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' };
  const request = raw ? { method: 'POST', url: 'h', body: { mode: 'raw', raw: url } } : { method: 'GET', url };
  const item = [{ name: 'Read', request }];
  const { doc } = fromPostman(JSON.stringify({ info, item }));
  if (raw) return doc.blocks.find((b) => b.type === 'code').value;
  return doc.blocks.find((b) => b.type === 'api-endpoint').path;
}

// In an ambiguous token, a path or fragment ending in @x could itself be part of the password.
// Mask through that last @ even if this hides a host or port. Keep a clear trailing ?to=a@b.
const passwords = [
  'pa@ss', 'pa=ss', 'pa;ss', 'pa&ss', 'pa:ss', 'pa/ss', 'pa%ss', 'pa%40ss', 'pa#ss', 'pa?ss',
  'p@TAIL==;more', 'p@TAIL==&more', '//AB=CD', '//AB', 'pa//ss', '//AB/CD', 'pa//', 'pa/?#ss', 'p@one@two', 'p@a=b',
  '123;ab=cd', 'p@TAIL;more=abc', 'pa/ss/', 'p@TAIL/ss',
];
const destinations = [
  ['host/x=y', 'host/x=y'],
  ['host?to=a@b', 'host?to=a@b'],
  ['host#ref@x', 'x'],
  ['host//section@x?to=a@b', 'x?to=a@b'],
  ['host:8443/a@b?to=c@d', 'b?to=c@d'],
  ['[2001:db8::1]:443/x=y?to=a@b', '[2001:db8::1]:443/x=y?to=a@b'],
  ['host/x', 'host/x'],
  ['host', 'host'],
];

assert.ok(passwords.length > 0, 'no passwords');

// Each case checks exact strings, including every prefix and the text after the mask.
function check(url, masked, withUser, rawOnly = false) {
  const actual = { raw: postman(url, true) };
  const expected = { raw: masked };
  if (!rawOnly) {
    Object.assign(actual, {
      postman: postman(url),
      shell: urlCredentials(url),
      command: hideShellSecrets(`curl --url ${url}`).text,
      bare: hideShellSecrets(`curl ${url}`).text,
      environment: hideValueSecrets(`DB=${url}`).text,
      shared: hideUrlPassword(url),
    });
    Object.assign(expected, {
      postman: masked,
      shell: masked,
      command: `curl --url ${masked}`,
      bare: `curl ${masked}`,
      environment: `DB=${masked}`,
      shared: withUser,
    });
  }
  assert.deepEqual(actual, expected, url);
}

function checkRow(password, cases) {
  assert.ok(cases.length > 0, 'no destinations');
  for (const [destination, visible] of cases) {
    check(`https://u:${password}@${destination}`, `https://(hidden)@${visible}`, `https://u:(hidden)@${visible}`);
  }
}

for (const password of passwords) {
  test(`URL userinfo with ${password} masks the complete password`, () => checkRow(password, destinations));
}

test('the URL table rejects an empty destination list', () => {
  assert.throws(() => checkRow('synthetic', []), /no destinations/);
});

const overlaps = ['123;token=abc', 'p@TAIL;token=abc', 'p@TAIL?password=abc'];
test('a secret field crossing the last @ cannot expose either part of the password', () => {
  assert.ok(overlaps.length > 0);
  for (const password of overlaps) check(`https://u:${password}@Synth9`, 'https://(hidden)', 'https://u:(hidden)');
});

const regressions = [
  ["https://u:pa'ss@host", 'https://(hidden)@host', 'https://u:(hidden)@host'],
  ['https://u:p@TAIL#token=abc@Synth9', 'https://(hidden)', 'https://u:(hidden)'],
  ['note=x\nhttps://u:p@TAIL;token=abc@host/x', 'note=x\nhttps://(hidden)'],
  ['https://guest@host/mod@v1', 'https://guest@host/mod@v1', 'https://guest@host/mod@v1'],
];
assert.ok(regressions.length > 0);
for (const [input, masked, withUser] of regressions) {
  test(`URL boundary in ${JSON.stringify(input)}`, () => {
    assert.ok(input.length > 0 && masked.length > 0);
    check(input, masked, withUser, input.includes('\n'));
  });
}
