// SPDX-License-Identifier: Apache-2.0
// fromPom hides a URL's user and password up to the last "@" before the host (pom-import.js), so a password
// holding "@" leaks no tail; an "@" in the path, query or fragment, or in a git@ address, stays as written;
// and long runs of "@", ":" and letters after "://" still end in one linear pass.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromPom } from './pom-import.js';

const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.value)).join('');
/** The repository URL cell and the "repo.url" property cell for `url`, and the whole doc as JSON. */
const read = (url) => {
  const { doc } = fromPom(`<project><artifactId>a</artifactId><properties><repo.url>${url}</repo.url></properties><repositories><repository><id>r</id><url>${url}</url></repository></repositories></project>`);
  assert.ok(validate(doc).ok);
  const cell = (heading) => {
    const at = doc.blocks.findIndex((b) => b.type === 'heading' && words(b.content) === heading);
    return words(doc.blocks[at + 1].rows[0][1]);
  };
  return { repo: cell('Repositories'), prop: cell('Properties'), all: JSON.stringify(doc) };
};

test('a password with one or more "@" is hidden whole, up to the last "@" before the host', () => {
  const CASES = [
    ['https://ci:p@ss@repo.example.com/maven', 'ss@repo', 'https://(hidden)@repo.example.com/maven'],
    ['https://ci:a@b@c@d@repo.example.com/maven', 'b@c@d', 'https://(hidden)@repo.example.com/maven'],
    ['https://ci@corp:tail@repo.example.com', 'tail', 'https://(hidden)@repo.example.com'],
    ['https://u:x@y@repo.example.com?q=1', 'x@y', 'https://(hidden)@repo.example.com?q=1'],
    ['https://u:x@y@repo.example.com#top', 'x@y', 'https://(hidden)@repo.example.com#top'],
    ['https://u:@@@repo.example.com/m', '@@', 'https://(hidden)@repo.example.com/m'],
    ['ssh://git@repo.example.com/a/b.git', 'git@', 'ssh://(hidden)@repo.example.com/a/b.git'],
  ];
  for (const [url, secret, shown] of CASES) {
    const { repo, prop, all } = read(url);
    assert.equal(repo, shown, url);
    assert.equal(prop, shown, url);
    assert.equal(all.includes(secret), false, `${url} leaks ${secret}`);
  }
});

test('an "@" in the path, query or fragment, or a git@ address with no "://", stays as written', () => {
  const KEPT = [
    'https://repo.example.com/~me@corp/maven',
    'https://repo.example.com/maven?by=a@b.example',
    'https://repo.example.com/maven#a@b',
    'https://repo.example.com/x@y/z?q=a@b#c@d',
    'git@repo.example.com:a/b.git',
  ];
  for (const url of KEPT) {
    const { repo, prop } = read(url);
    assert.equal(prop, url, url);
    assert.equal(repo, url.startsWith('https:') ? `[${url}](${url})` : url, url);
  }
  // Credentials then an "@" in the path: only the part before the host is hidden.
  assert.equal(read('https://u:p@w@repo.example.com/x@y?q=a@b#c@d').repo, 'https://(hidden)@repo.example.com/x@y?q=a@b#c@d');
});

test('long runs of "a@:", "a", ":" and "@" after "://" end in one linear pass', () => {
  const N = 400_000;
  const CASES = {
    'a@:': `https://${'a@:'.repeat(N)}`,
    'a@: then a host': `https://${'a@:'.repeat(N)}h/x`,
    a: `https://${'a'.repeat(3 * N)}`,
    ':': `https://${':'.repeat(3 * N)}`,
    '@': `https://${'@'.repeat(3 * N)}x`,
    'many "://"': `${'://a@'.repeat(N)}`,
    'https:// a@': `${'https://a@'.repeat(N / 4)}`,
  };
  for (const [name, url] of Object.entries(CASES)) {
    const { doc } = underBudget(1000, () => fromPom(`<project><artifactId>a</artifactId><url>${url}</url></project>`));
    assert.ok(validate(doc).ok, name);
  }
});
