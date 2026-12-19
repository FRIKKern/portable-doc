// SPDX-License-Identifier: Apache-2.0
// Postman and shell hide the whole user part. The shared URL masker keeps the user name.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fromPostman } from './postman-import.js';
import { hideShellSecrets, hideValueSecrets, urlCredentials } from './shell-secrets.js';
import { hideUrlPassword } from './url-secret.js';

function postman(url) {
  const info = { name: 'Synthetic', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' };
  const item = [{ name: 'Read', request: { method: 'GET', url } }];
  const { doc } = fromPostman(JSON.stringify({ info, item }));
  return doc.blocks.find((b) => b.type === 'api-endpoint').path;
}

// Each password must stop at the same @ with a path, a query, a fragment or a port after the host.
const passwords = [
  'pa@ss', 'pa=ss', 'pa;ss', 'pa&ss', 'pa:ss', 'pa/ss', 'pa%ss', 'pa%40ss', 'pa#ss', 'pa?ss',
  'p@TAIL==;more', 'p@TAIL==&more', '//AB=CD', '//AB', 'pa//ss', '//AB/CD', 'pa//', 'pa/?#ss', 'p@one@two', 'p@a=b',
];
const destinations = ['host/x=y', 'host?to=a@b', 'host#ref@x', 'host//section@x?to=a@b', 'host:8443/a@b?to=c@d', '[2001:db8::1]:443/x=y?to=a@b'];
for (const password of passwords) {
  test(`URL userinfo with ${password} keeps the exact host, path, query and fragment`, () => {
    for (const destination of destinations) {
      const url = `https://u:${password}@${destination}`;
      const masked = `https://(hidden)@${destination}`;
      assert.equal(postman(url), masked, `Postman ${url}`);
      assert.equal(urlCredentials(url), masked, `shell URL ${url}`);
      assert.equal(hideShellSecrets(`curl --url ${url}`).text, `curl --url ${masked}`, `command ${url}`);
      assert.equal(hideValueSecrets(`DB=${url}`).text, `DB=${masked}`, `environment ${url}`);
      assert.equal(hideUrlPassword(url), `https://u:(hidden)@${destination}`, `URL ${url}`);
    }
  });
}
