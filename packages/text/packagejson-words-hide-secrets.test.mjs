// SPDX-License-Identifier: Apache-2.0
// fromPackageJson hides a URL's password and a NAME=value secret in every field it shows as words, as its
// header promises and composer-import.js does: the description, license, repository directory, the engines,
// os and cpu lines and the title, not only the code cells and links. Values are synthetic.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromPackageJson } from './packagejson-import.js';

const SECRETS = /s3cret|hunter2|abc123|zzz999|qq77/;
const read = (pkg) => fromPackageJson(JSON.stringify(pkg), undefined, { title: 'package' }).doc;

test('a password or a TOKEN=value in a field shown as words is hidden', () => {
  const doc = read({
    name: 'demo',
    version: '1.0.0',
    description: 'Mirror of https://alice:s3cret@registry.example.com/demo',
    license: 'SEE https://bob:hunter2@licenses.example.com/x',
    repository: { url: 'https://github.com/acme/demo', directory: 'packages/demo API_TOKEN=abc123' },
    engines: { node: 'https://carol:zzz999@example.com/node' },
    os: ['SECRET=qq77'],
    scripts: { build: 'tsc' },
  });
  const text = JSON.stringify(doc);
  assert.doesNotMatch(text, SECRETS, text);
  assert.match(text, /\(hidden\)@registry\.example\.com/);
  assert.match(text, /API_TOKEN=\(hidden\)/);
});

test('a title holding a URL password is hidden too', () => {
  const doc = read({ name: 'https://dave:s3cret@example.com', version: '1.0.0', scripts: { a: 'b' } });
  assert.doesNotMatch(doc.title, SECRETS);
  assert.match(doc.title, /\(hidden\)@example\.com/);
});

test('words with nothing secret, and a safe homepage link, read as before', () => {
  const doc = read({ name: 'demo', version: '1.0.0', description: 'Turns   the lights on.', homepage: 'https://example.com/demo', scripts: { a: 'b' } });
  assert.equal(doc.title, 'demo 1.0.0');
  assert.deepEqual(doc.blocks[0], { type: 'paragraph', content: [{ type: 'text', value: 'Turns the lights on.' }] });
  assert.match(JSON.stringify(doc), /"type":"link","href":"https:\/\/example\.com\/demo"/);
});
