// SPDX-License-Identifier: Apache-2.0
// fromPackageJson hides a URL's password and a NAME=value secret in every field it shows as words, as its
// header promises and composer-import.js does: the description, license, repository directory, the engines,
// os and cpu lines and the title, not only the code cells and links. Values are synthetic.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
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

// Each field kind on one value: words (description), a link (homepage), a code cell (a script and a dependency range);
// a safe link shows its address twice, as href and words, so a kept address is seen at least four times.
const shown = (value) => {
  const doc = read({ name: 'demo', version: '1.0.0', description: value, homepage: value, scripts: { fetch: `curl ${value}` }, dependencies: { dep: value } });
  return JSON.stringify(doc);
};

test('an @ in a query or fragment is no user part: the address is kept, in words, links and code alike', () => {
  for (const url of ['https://example.org?package=@babel/core', 'https://example.org/x#@scope', 'https://example.org?q=a@b']) {
    const text = shown(url);
    assert.doesNotMatch(text, /\(hidden\)/, url);
    assert.ok(text.split(url).length - 1 >= 4, `${url}: ${text}`);
  }
});

test('a secret query value holding @ is hidden whole, with its host kept, in words, links and code alike', () => {
  const text = shown('https://example.org?token=abc@plant9Z');
  assert.doesNotMatch(text, /plant9Z|abc@/, text);
  assert.equal(text.split('https://example.org?token=(hidden)').length - 1, 4, text);
});

test('a password holding @ is hidden up to the last @ of the authority', () => {
  const text = shown('https://alice:s3c@ret@registry.example.com/x?package=@babel/core');
  assert.doesNotMatch(text, /s3c|ret@/, text);
  assert.equal(text.split('https://(hidden)@registry.example.com/x?package=@babel/core').length - 1, 4, text);
});

test('ordinary addresses read as before: IPv6, a port, a registry tarball, a scoped package', () => {
  for (const url of ['http://[::1]:8080/a?b=c#d', 'https://example.org:8443/u/@me', 'https://registry.npmjs.org/pkg/-/pkg-1.0.0.tgz', 'npm:@scope/pkg@^1.0.0']) {
    assert.ok(shown(url).split(url).length - 1 >= 4, url);
  }
});

// The stand-in hide uses for a shielded // is made only when needed and is never in the text, so text
// holding every code unit (the private-use ones too) ends quickly and keeps every ( and / as written.
test('text holding every code unit still ends, and a hidden password reads (hidden)', () => {
  let all = '';
  for (let c = 0; c <= 0xffff; c++) all += String.fromCharCode(c);
  const value = `${all}${all.slice(0xe000)} https://example.org?package=@babel/core https://alice:s3cret@registry.example.com/demo`;
  const text = underBudget(400, () => shown(value));
  assert.doesNotMatch(text, /s3cret/);
  assert.ok(text.includes('https://(hidden)@registry.example.com/demo'));
  assert.ok(text.includes('https://example.org?package=@babel/core'));
});

test('a password holding ? or # before its @ is hidden in words, code and links, and makes no link', () => {
  for (const url of ['https://alice:p?ss@registry.example.com/demo', 'https://alice:p#ss@registry.example.com/demo', 'https://TOKEN?x@registry.example.com/demo']) {
    const doc = read({ name: 'demo', version: '1.0.0', description: url, homepage: url, repository: { url }, scripts: { fetch: `curl ${url}` } });
    const text = JSON.stringify(doc);
    assert.doesNotMatch(text, /alice|p\?ss|p#ss|TOKEN\?x/, `${url}: ${text}`);
    assert.doesNotMatch(text, /"type":"link"/, `${url}: ${text}`);
    assert.ok(text.split('https://(hidden)@registry.example.com/demo').length - 1 >= 4, `${url}: ${text}`);
  }
});

test('an @ in the query of a host with a port, or of an IPv6 host, is no user part either', () => {
  for (const url of ['https://example.org?package=@babel/core', 'https://example.org:8443?package=@babel/core', 'https://[::1]:8080?package=@babel/core', 'http://localhost:3000#@scope']) {
    const text = shown(url);
    assert.doesNotMatch(text, /\(hidden\)/, url);
    assert.ok(text.split(url).length - 1 >= 4, `${url}: ${text}`);
  }
});

// The stand-in stays at most four code units however long a run of private-use units the text holds, so a long
// run beside many shielded // ends quickly, throws nothing and keeps every // as written.
test('a long private-use run beside many shielded // ends quickly and keeps them', () => {
  const value = `\ue000${'\ue001'.repeat(65536)}${' //a.b?@'.repeat(5000)}`;
  const text = underBudget(400, () => shown(value));
  assert.equal(text.split(' //a.b?@').length - 1, 4 * 5000, text.slice(0, 200));
  assert.doesNotMatch(text, /\(hidden\)/);
});

test('an empty port or an empty [] is no host: a ? or # password after it is hidden and makes no link', () => {
  for (const url of ['https://alice.bob:?s3cret@registry.example.com/demo', 'https://localhost:?s3cret@registry.example.com/demo', 'https://localhost:#s3cret@registry.example.com/demo', 'https://[]?s3cret@registry.example.com/demo']) {
    const doc = read({ name: 'demo', version: '1.0.0', description: url, homepage: url, repository: { url }, scripts: { fetch: `curl ${url}` } });
    const text = JSON.stringify(doc);
    assert.doesNotMatch(text, SECRETS, `${url}: ${text}`);
    assert.doesNotMatch(text, /"type":"link"/, `${url}: ${text}`);
  }
});
