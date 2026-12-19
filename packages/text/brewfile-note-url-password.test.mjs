// SPDX-License-Identifier: Apache-2.0
// fromBrewfile shows a URL's password hidden in an option, a note and cask_args, as it does in a tap address:
// a comment or an option that names a mirror with its password printed it as written. Synthetic values only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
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

test('ordinary notes and options are kept as written', () => {
  const src = `# see https://docs.example:8443/a?b=1&c=2#top and http://[::1]:8080/x, a|b; c=d\nbrew "wget", args: ["with-x"]`;
  const out = seen(src);
  assert.ok(out.includes('see https://docs.example:8443/a?b=1&c=2#top and http://[::1]:8080/x, a|b; c=d'), out);
  assert.ok(out.includes('args: [\\"with-x\\"]') || out.includes('with-x'), out);
  assert.ok(!out.includes('(hidden)'), out);
});
