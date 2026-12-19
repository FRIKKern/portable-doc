// SPDX-License-Identifier: Apache-2.0
// fromCaddyfile hides the password in an address it shows: an upstream, a redirect target or a header value written
// https://user:pass@host keeps its user and host and shows (hidden) for the password, one holding an @ too.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { HIDDEN, fromCaddyfile } from './caddyfile-import.js';

const SRC = `example.com {
\treverse_proxy https://alice:s3c@ret@backend:8080
\tredir /old https://bob:hunter2@other.example/new
\theader X-Up https://carol:pw0rd@up.example
}
`;

const walk = (v, out = []) => {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => walk(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => walk(x, out));
  return out;
};

test('no password of an address reaches the doc', () => {
  const { doc } = fromCaddyfile(SRC);
  assert.ok(validate(doc).ok);
  const all = walk(doc).join('\n');
  for (const secret of ['s3c', 'ret@backend', 'hunter2', 'pw0rd']) assert.ok(!all.includes(secret), `${secret} is shown`);
});

test('the user, host and path are kept, the password shown hidden', () => {
  const all = walk(fromCaddyfile(SRC).doc).join('\n');
  assert.ok(all.includes(`https://alice:${HIDDEN}@backend:8080`), all);
  assert.ok(all.includes(`https://bob:${HIDDEN}@other.example/new`), all);
  assert.ok(all.includes(`https://carol:${HIDDEN}@up.example`), all);
});

test('a redirect to an address with a password is still a link, its href hidden too', () => {
  const links = [];
  const find = (v) => {
    if (Array.isArray(v)) v.forEach(find);
    else if (v && typeof v === 'object') {
      if (v.type === 'link') links.push(v.href);
      Object.values(v).forEach(find);
    }
  };
  find(fromCaddyfile(SRC).doc);
  assert.deepEqual(links, [`https://bob:${HIDDEN}@other.example/new`]);
});
