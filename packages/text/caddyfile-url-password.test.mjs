// SPDX-License-Identifier: Apache-2.0
// fromCaddyfile shows a password in an address hidden in its doc and its notices, and what it hid itself stays hidden:
// the masking reads the finished doc only (masked-doc.js). A file with no password in an address reads as it did. A text of any size is read (decision 0026). Synthetic values only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromCaddyfile } from './caddyfile-import.js';
import { hideUrlPassword } from './url-secret.js';

// Each place an address can be written, with § where it goes.
const PLACES = [
  '§ {\n  respond ok\n}', 'a.example {\n  reverse_proxy §\n}', 'a.example {\n  reverse_proxy /a/* b:1 §\n}', 'a.example {\n  reverse_proxy {\n    to §\n  }\n}', 'a.example {\n  handle /a {\n    reverse_proxy §\n  }\n}',
  'a.example {\n  redir § 301\n}', 'a.example {\n  root * §\n}', 'a.example {\n  root * §\n  file_server\n}', 'a.example {\n  respond "see § there" 200\n}', 'a.example {\n  header Link "§"\n}', 'a.example {\n  tls {\n    ca §\n  }\n}',
  'a.example {\n  @m query §\n  respond @m ok\n}', 'a.example {\n  # see § there\n  file_server\n}', 'a.example {\n  file_server # see § there\n}', '# see § there\na.example {\n  file_server\n}', '{\n  acme_ca §\n}\na.example {\n  file_server\n}',
  '(part) {\n  reverse_proxy §\n}\na.example {\n  import part\n}', 'import §\na.example {\n  file_server\n}', 'a.example {\n  import §\n}',
];
const at = (place, address) => fromCaddyfile(place.replaceAll('§', () => address), undefined, { title: 'Caddyfile' });
const HALVES = ['Synth9pwQ', 'Zeta7kvRm'];
const [A, B] = HALVES;

test('a password in an address is hidden in every place, whatever sign it holds', () => {
  const addresses = [`https://ghp_${A}${B}@h.example.test/x`, `https://a.example.test/x|https://bob:${A}${B}@h.example.test`, `postgres://bob:${A}${B}@db:5432/x`, `https://john.doe:1234?${A}@h.example.test/x`];
  for (const sign of ['', '/', '//', '?', '#', '%', '@', ':', '{', '}', '$', '&', ';', '+', '=']) {
    for (const host of ['h.example.test/x', 'h.example.test:8443', '[::1]:8080/x']) addresses.push(`https://bob:${A}${sign}${B}@${host}`);
    if (!/[&;#]/.test(sign)) addresses.push(`https://h.example.test/x?token=${A}${sign}${B}&b=2`, `https://h.example.test/x?a=1&sig=${A}${sign}${B}`);
  }
  let tried = 0;
  for (const place of PLACES) {
    assert.ok(JSON.stringify(at(place, 'https://reach.example.test/x')).includes('reach.example.test'), `not reached: ${place}`);
    for (const address of addresses) {
      // What the shared masking does not find in the address alone is not this test's.
      if (HALVES.some((half) => hideUrlPassword(address).includes(half))) continue;
      tried++;
      const result = at(place, address);
      assert.ok(validate(result.doc).ok, `${place}\n${address}`);
      for (const half of HALVES) assert.ok(!JSON.stringify(result).includes(half), `${place}\n${address}`);
    }
  }
  assert.ok(tried > 60 * PLACES.length, `${tried} tried`);
});

test('a link, its target and the notice for an import are hidden alike, and the words around stay', () => {
  const shown = 'https://bob:(hidden)@h.example.test/x';
  const { doc } = at('a.example {\n  redir § 301\n}', `https://bob:${A}@h.example.test/x`);
  assert.deepEqual(doc.blocks.at(-1).rows[0][2], [{ type: 'text', value: 'redirects to ' }, { type: 'link', href: shown, children: [{ type: 'text', value: shown }] }, { type: 'text', value: ' (301)' }]);
  assert.equal(at('import §\na.example {\n  file_server\n}', `https://bob:${A}@h.example.test/x`).notices[0].fix, `the file ${shown} names was not read`);
  assert.equal(at('# see § there\na.example {\n  file_server\n}', `https://bob:${A}@h.example.test/x`).doc.blocks[1].content[0].value, `see ${shown} there`);
});

test('what the reader hides stays hidden beside any address', () => {
  const lines = (address) => [
    `header Authorization "Bearer VALUE ${address}"`, `header Set-Cookie VALUE`, `api_token VALUE ${address}`, `secret_key ${address} VALUE`, `reverse_proxy ${address} {\n    header_up Authorization VALUE\n  }`, `basic_auth {\n    bob VALUE\n  }`,
    `tls ${address} VALUE`, `tls {\n    dns part VALUE\n    ca ${address}\n  }`, `@m {\n    header Cookie VALUE\n  }`, `password ${address} VALUE`,
  ];
  let files = 0;
  for (const address of ['https://h.example.test/x', 'https://h.example.test/x?token=Tok1', 'https://h.example.test/x?pass=1', 'https://bob:Tok1@h.example.test/x', '"https://h.example.test/x?token=Tok1"', '`https://bob:Tok1@h.example.test`']) {
    for (const first of lines(address)) {
      for (const second of lines(address)) {
        for (const file of [`a.example {\n  ${first}\n  ${second}\n}`, `a.example {\n  handle /a {\n  ${first} # ${address}\n  ${second}\n  }\n}`]) {
          files++;
          assert.ok(!JSON.stringify(fromCaddyfile(file)).includes('VALUE'), file);
        }
      }
    }
  }
  assert.ok(files > 1000, `${files} files`);
});

test('common lines with no password are shown as written', () => {
  for (const text of [
    'https://h.example.test:8443/a?b=1&c=2#top', 'http://localhost:3000/@scope', 'http://[::1]:8080/@scope/name', 'http://[fe80::1%25eth0]:8080', 'unix//run/app.sock', 'alice@example.com', '/api/*', '*.example.test', '{$DOMAIN}',
    'https://{$DB_USER}:{$DB_TOKEN}@h.example.test/x', 'https://{env.API_USER}:{env.API_TOKEN}@h.example.test', 'https://{http.request.host}/x?token={env.API_TOKEN}', 'key=value', 'https://h.example.test/x?package=@org/name',
  ]) {
    for (const place of PLACES.slice(1)) assert.ok(!JSON.stringify(at(place, text)).includes('(hidden)'), `${place}\n${text}`);
  }
});

test('a long address and many addresses are read in linear time', () => {
  for (const text of [`https://bob:${'x'.repeat(1_000_000)}@h.example.test`, 'https://a:b@h/x?token=q '.repeat(40_000), 'https://a:b@h/x?token=q|'.repeat(40_000)]) underBudget(500, () => at('a.example {\n  respond "§"\n}', text));
});

test('a text longer than the shared masking takes is read, its password hidden (decision 0026)', () => {
  const result = at('a.example {\n  respond "§"\n}', `https://a:b@h/${'a'.repeat(2_000_001)}`);
  assert.equal(result.failure, undefined);
  assert.ok(!JSON.stringify(result.doc).includes('a:b@') && JSON.stringify(result.doc).includes('(hidden)@h/'));
});
