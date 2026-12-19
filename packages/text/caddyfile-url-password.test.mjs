// SPDX-License-Identifier: Apache-2.0
// fromCaddyfile hides the password in an address it shows: an upstream, a redirect target or a header value written
// https://user:pass@host keeps its user and host and shows (hidden) for the password, one holding an @ or a ' too.
// An @ in a path or a query is no user part, nor is a : in an IPv6 [host], so a redirect keeps its host; an import
// notice hides the same secrets.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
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

const linksOf = (doc) => {
  const links = [];
  const find = (v) => {
    if (Array.isArray(v)) v.forEach(find);
    else if (v && typeof v === 'object') {
      if (v.type === 'link') links.push(v.href);
      Object.values(v).forEach(find);
    }
  };
  find(doc);
  return links;
};

test('an @ in a query is no user part: the redirect keeps its host and its words', () => {
  const href = 'https://example.org?email=alice@example.net';
  const { doc } = fromCaddyfile(`example.com {\n\tredir /old ${href}\n}\n`);
  assert.deepEqual(linksOf(doc), [href]);
  assert.ok(walk(doc).includes(href));
});

test("a password holding a ' is hidden whole, in the redirect's words and href", () => {
  const { doc } = fromCaddyfile("example.com {\n\tredir /old https://alice:pa'ss@up.example/new\n}\n");
  const all = walk(doc).join('\n');
  assert.ok(!/pa'ss|'ss@/.test(all), all);
  assert.deepEqual(linksOf(doc), [`https://alice:${HIDDEN}@up.example/new`]);
  assert.ok(all.includes(`https://alice:${HIDDEN}@up.example/new`), all);
});

test('an import notice hides the password and a secret pair of the address it names', () => {
  const { doc, notices } = fromCaddyfile('import https://alice:s3cr3t@files.example/sites.caddy?token=tok123\n');
  const said = JSON.stringify(notices);
  for (const secret of ['s3cr3t', 'tok123']) {
    assert.ok(!said.includes(secret), said);
    assert.ok(!walk(doc).join('\n').includes(secret));
  }
  assert.ok(said.includes(`https://alice:${HIDDEN}@files.example/sites.caddy?token=${HIDDEN}`), said);
});

for (const href of ['https://[2001:db8::1]/?email=a@b.example', 'https://[2001:db8::1]:8443/cb?next=x@evil.example', 'https://[::1]:8443/u/@me']) {
  test(`an IPv6 host is no user part: ${href} is kept as written`, () => {
    const { doc } = fromCaddyfile(`example.com {\n\tredir /old ${href}\n}\n`);
    assert.deepEqual(linksOf(doc), [href]);
    assert.ok(walk(doc).includes(href));
  });
}

test('a password before an IPv6 host is hidden, the host, port and path kept', () => {
  const { doc } = fromCaddyfile('example.com {\n\tredir /old https://u:p@[::1]:8443/u/@me\n}\n');
  const want = `https://u:${HIDDEN}@[::1]:8443/u/@me`;
  assert.deepEqual(linksOf(doc), [want]);
  assert.ok(walk(doc).includes(want), walk(doc).join('\n'));
});

test('every address in a word is read: each password of a list joined by , is hidden', () => {
  const { doc } = fromCaddyfile('example.com {\n\theader X-Upstreams https://alice:FIRST@one.example,https://bob:SECOND@two.example\n}\n');
  const all = walk(doc).join('\n');
  for (const secret of ['FIRST', 'SECOND']) assert.ok(!all.includes(secret), all);
  assert.ok(all.includes(`https://alice:${HIDDEN}@one.example,https://bob:${HIDDEN}@two.example`), all);
});

test('an address in a query is read too: its password is hidden', () => {
  const { doc } = fromCaddyfile('example.com {\n\tredir /old https://example.org:443?next=https://x:y@z\n}\n');
  const want = `https://example.org:443?next=https://x:${HIDDEN}@z`;
  assert.deepEqual(linksOf(doc), [want]);
  assert.ok(walk(doc).includes(want), walk(doc).join('\n'));
});

test('a secret pair in a user part is hidden without taking in the host and path', () => {
  const { doc } = fromCaddyfile('example.com {\n\tredir /old https://u;token=a:pw@backend.example/path\n}\n');
  const all = walk(doc).join('\n');
  assert.ok(!all.includes('pw@'), all);
  assert.deepEqual(linksOf(doc), [`https://u;token=${HIDDEN}@backend.example/path`]);
});

for (const [line, secrets] of [
  ['redir /old https://https://alice:TYPOPW@host.example/x', ['TYPOPW']],
  ['reverse_proxy https://a:SEMIPW@h1;https://b:SEMI2@h2', ['SEMIPW', 'SEMI2']],
  ['redir /old web+app://https://alice:NESTPW@host.example/x', ['NESTPW']],
]) {
  test(`an address right after another's :// is read: ${line}`, () => {
    const { doc } = fromCaddyfile(`example.com {\n\t${line}\n}\n`);
    const all = walk(doc).join('\n');
    for (const secret of secrets) assert.ok(!all.includes(secret), all);
    assert.ok(all.includes(`:${HIDDEN}@`), all);
  });
}

test('a run of :// with no address in it is read once and kept as written', () => {
  const { doc } = fromCaddyfile('example.com {\n\tredir /old https://://://\n}\n');
  assert.ok(walk(doc).includes('https://://://'));
  const long = `https${'://'.repeat(50000)}`;
  const { doc: big } = underBudget(1000, () => fromCaddyfile(`example.com {\n\tredir /old ${long}\n}\n`));
  assert.ok(walk(big).includes(long));
});

for (const href of ['https://foo.example;token=bar.example:8443/path', 'https://foo.example&token=bar.example:8443/path']) {
  test(`a name=value in a host is no secret pair: ${href} is kept as written`, () => {
    const { doc } = fromCaddyfile(`example.com {\n\tredir /old ${href}\n\theader X-Up ${href}\n\tbackend_note ${href}\n}\n`);
    assert.deepEqual(linksOf(doc), [href]);
    const all = walk(doc);
    assert.ok(all.includes(href), all.join('\n'));
    assert.ok(all.includes(`X-Up ${href}`), all.join('\n'));
    assert.ok(!all.join('\n').includes(HIDDEN), all.join('\n'));
  });
}

test('a password before a host holding a name=value is hidden, the host kept', () => {
  const { doc } = fromCaddyfile('example.com {\n\tredir /old https://u:p@foo.example;token=bar.example:8443/x\n}\n');
  assert.deepEqual(linksOf(doc), [`https://u:${HIDDEN}@foo.example;token=bar.example:8443/x`]);
});

test('a secret pair after the host is still hidden when the host holds a name=value', () => {
  const { doc } = fromCaddyfile('example.com {\n\tredir /old https://foo.example;token=bar.example:8443/p?token=REAL\n}\n');
  assert.deepEqual(linksOf(doc), [`https://foo.example;token=bar.example:8443/p?token=${HIDDEN}`]);
});

test('many hosts holding a name=value are read in linear time', () => {
  const words = 'https://h.example;token=x '.repeat(50000);
  const { doc } = underBudget(1000, () => fromCaddyfile(`example.com {\n\theader X-Up ${words}\n}\n`, { budget: 1e9 }));
  assert.ok(!walk(doc).join('\n').includes(HIDDEN));
});
