// SPDX-License-Identifier: Apache-2.0
// fromBrewfile shows a URL's password hidden in an option, a note, cask_args and a tap address: a comment or an
// option that names a mirror with its password printed it as written, and a tap's https address kept a ?token= or a
// password holding / in its link. URL masking that cannot finish is a usage failure, never a throw (decision 0022).
// Synthetic values only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromBrewfile } from './brewfile-import.js';

const SECRET = 'synthPass123';
const seen = (src) => JSON.stringify(fromBrewfile(src).doc);

test('a URL password in a note, an option or cask_args is shown hidden', () => {
  for (const src of [
    `# mirror https://bob:${SECRET}@mirror.example\nbrew "wget"`,
    `brew "wget" # from https://bob:${SECRET}@mirror.example`,
    `brew "x", args: ["https://bob:${SECRET}@x.example"]`,
    `cask_args appdir: "https://bob:${SECRET}@x.example"\ncask "a"`,
    `tap "a/b", "https://git.example/a/b", note: "https://h.example/?token=${SECRET}"`,
  ]) {
    const out = seen(src);
    assert.ok(!out.includes(SECRET), `${src} shows its password: ${out}`);
    assert.ok(out.includes('(hidden)'), `${src} says nothing is hidden: ${out}`);
  }
});

test("a tap address's token is hidden in the link's text and its href, and its user and password are left out", () => {
  for (const [src, password] of [
    [`tap "a/b", "https://git.example/a/b?token=${SECRET}"`, SECRET],
    ['tap "a/b", "https://bob:pa/ss@git.example/a/b"', 'pa/ss'],
  ]) {
    const { doc } = fromBrewfile(src);
    assert.ok(validate(doc).ok, src);
    const out = JSON.stringify(doc);
    assert.ok(!out.includes(password), `${src} shows its password: ${out}`);
    const cell = doc.blocks.find((b) => b.type === 'table').rows[0][1];
    const link = cell.find((n) => n.type === 'link');
    if (cell.at(-1).value === ' (user and password hidden)') {
      assert.equal(link.href, 'https://git.example/a/b', src);
      continue;
    }
    if (link) {
      assert.ok(link.href.includes('(hidden)') || link.href.includes('%28hidden%29'), `${src}: ${link.href}`);
      assert.ok(link.children.every((n) => n.value.includes('(hidden)')), `${src}: ${JSON.stringify(link.children)}`);
    } else assert.ok(cell.some((n) => n.value?.includes('(hidden)')), `${src}: ${JSON.stringify(cell)}`);
  }
});

test('a tap address with nothing secret in it stays a link, as written', () => {
  const cell = fromBrewfile('tap "a/b", "https://git.example/a/b"').doc.blocks.find((b) => b.type === 'table').rows[0][1];
  assert.deepEqual(cell, [{ type: 'link', href: 'https://git.example/a/b', children: [{ type: 'text', value: 'https://git.example/a/b' }] }]);
});

test('URL masking that cannot finish is a usage failure, not a throw (decision 0022)', () => {
  // A note longer than URL masking takes (2,000,000 characters) but inside the import's work budget.
  const src = `# ${'a'.repeat(2_000_001)}\nbrew "x"`;
  assert.deepEqual(fromBrewfile(src), {
    doc: null, notices: [], failure: { kind: 'usage', message: 'URL masking could not finish' },
  });
});

test('ordinary notes and options are kept as written', () => {
  const src = `# see https://docs.example:8443/a?b=1&c=2#top and http://[::1]:8080/x, a|b; c=d\nbrew "wget", args: ["with-x"]`;
  const { doc } = fromBrewfile(src);
  assert.ok(validate(doc).ok);
  const out = JSON.stringify(doc);
  assert.ok(out.includes('see https://docs.example:8443/a?b=1&c=2#top and http://[::1]:8080/x, a|b; c=d'), out);
  assert.ok(out.includes('args: with-x'), out);
  assert.ok(!out.includes('(hidden)'), out);
});
