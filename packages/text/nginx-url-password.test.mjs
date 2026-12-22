// SPDX-License-Identifier: Apache-2.0
// fromNginx shows a password in an address hidden in its doc and its notices, and what it hid itself stays hidden: a
// login is hidden in one piece (hideLogin), then the shared masking reads the finished doc (masked-doc.js). A file with no password in an address reads as it did. URL
// masking that cannot finish is a usage failure, never a throw (decision 0022). Synthetic values only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromNginx } from './nginx-import.js';
import { hideUrlPassword } from './url-secret.js';

// Each place an address can be written, with § where it goes: in a server block, then elsewhere in the file.
const IN_SERVER = [
  'location / { proxy_pass "§"; }', 'location "§" { root /a; }', 'location / { root "§"; }', 'location / { alias "§"; }', 'location / { return 301 "§"; }', 'location / { try_files $uri "§"; }', 'location / { proxy_set_header Origin "§"; }',
  'location / { add_header Link "§" always; }', '# see § there\n  location / { root /a; }', 'root "§";', 'return 301 "§";', 'proxy_pass "§";', 'index "§";', 'ssl_certificate "§";', 'add_header Link "§";', 'listen "§";', 'include "§";',
];
const PLACES = [
  ...IN_SERVER.map((line) => `http {\n server {\n  server_name a.example;\n  ${line}\n }\n}`),
  'include "§";', '# see § there\nserver { listen 80; }', 'server { server_name "§"; }', 'upstream "§" { server a; }', 'upstream up { server "§" weight=2; }', 'upstream up { hash "§"; server a; }', '# see § there\nupstream up { server a; }',
];
const at = (place, address) => fromNginx(place.replaceAll('§', () => address), undefined, { title: 'nginx.conf' });
const HALVES = ['Synth9pwQ', 'Zeta7kvRm'];
const [A, B] = HALVES;

test('a password in an address is hidden in every place, with the signs such an address can hold', () => {
  const addresses = [`https://ghp_${A}${B}@h.example.test/x`, `https://a.example.test/x|https://bob:${A}${B}@h.example.test`, `postgres://bob:${A}${B}@db:5432/x`, `https://john.doe:1234?${A}@h.example.test/x`, `https://bob:${A}${'a'.repeat(300)}${B}@h.example.test`];
  for (const sign of ['', '/', '?', '#', ',', '%', '@', '//', ':', '{', '}', '$', '&', ';', '+', '=']) {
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

test('a link, its target and the notice for an include are hidden alike, and the words around stay', () => {
  const shown = 'https://h.example.test/x?token=(hidden)';
  const { doc } = at(PLACES[4], `https://h.example.test/x?token=${A}`);
  assert.deepEqual(doc.blocks.at(-1).rows[0][2], [{ type: 'text', value: 'returns ' }, { type: 'code', value: '301' }, { type: 'text', value: ' ' }, { type: 'link', href: shown, children: [{ type: 'text', value: shown }] }]);
  assert.equal(at('include "§";', `https://h.example.test/x?token=${A}`).notices[0].fix, `the file ${shown} names was not read`);
  assert.equal(at(PLACES[8], `https://bob:${A}@h.example.test/x`).doc.blocks.at(-1).rows[0][3][0].value, 'see https://bob:(hidden)@h.example.test/x there');
});

test('what the reader hides stays hidden beside any address', () => {
  const lines = (address) => [
    `proxy_set_header Authorization "Basic VALUE ${address}";`, 'proxy_set_header X-Api-Key VALUE;', `add_header Set-Cookie "a=VALUE; b=${address}";`, 'auth_basic_user_file VALUE;', `proxy_ssl_password_file "${address}" VALUE;`, 'ssl_certificate_key VALUE;',
    'proxy_pass http://bob:VALUE@h.example.test;', `return 301 "http://bob:VALUE@h.example.test ${address}";`,
  ];
  let files = 0;
  for (const address of ['https://h.example.test/x', 'https://h.example.test/x?token=Tok1', 'https://h.example.test/x?pass=1', 'https://bob:Tok1@h.example.test/x', 'https://$host/x?key=$arg_key', "https://h.example.test/x?token=Tok1'"]) {
    for (const first of lines(address)) {
      for (const second of lines(address)) {
        for (const file of [`server {\n ${first}\n ${second} # ${address}\n}`, `server {\n location / {\n  ${first}\n  ${second}\n }\n}`, `server {\n ${first}\n location "${address}" { ${second} }\n}`]) {
          files++;
          assert.ok(!JSON.stringify(fromNginx(file)).includes('VALUE'), file);
        }
      }
    }
  }
  assert.ok(files > 1000, `${files} files`);
});

test('a login is hidden in one piece, and the rest of the address is masked as in any text', () => {
  const [proxy] = PLACES;
  const shown = (address) => at(proxy, address).doc.blocks.at(-1).rows[0][2][1].value;
  for (const sign of ['', '/', '?', '@', '//', '@@', '=', ';']) assert.equal(shown(`https://bob:${A}${sign}${B}@h.example.test/x`), 'https://(hidden)@h.example.test/x', sign);
  for (const [address, want] of [
    [`https://${A}:pw@h.example.test?token=foo@bar`, 'https://(hidden)@h.example.test?token=(hidden)'],
    [`https://${A}:@h.example.test?a=1&token=foo@bar`, 'https://(hidden)@h.example.test?a=1&token=(hidden)'],
    [`https://bob:${A}@h.example.test/x?token=${B}&email=alice@example.com`, 'https://(hidden)@h.example.test/x?token=(hidden)&email=alice@example.com'],
    [`https://bob:${A}@h.example.test/x https://h.example.test/y?token=${B}&contact=ops@example.com`, 'https://(hidden)@h.example.test/x https://h.example.test/y?token=(hidden)&contact=ops@example.com'],
    [`https://bob:${A.repeat(60)}@h.example.test/x`, 'https://(hidden)@h.example.test/x'],
    ['https://$user:$pass@h.example.test/x', 'https://(hidden)@h.example.test/x'],
    ['https://h.example.test:8443/@scope/x', 'https://h.example.test:8443/@scope/x'],
  ]) assert.equal(shown(address), want);
});

test('common lines with no password are shown as written', () => {
  for (const text of [
    'https://h.example.test:8443/a?b=1&c=2#top', 'http://localhost:3000/@scope', 'http://[::1]:8080/@scope/name', 'http://unix:/run/app.sock:/x', 'https://$host$request_uri', 'https://$host/x?token=$arg_token2', 'https://$remote_user:$http_x_pw1@h.example.test/x',
    'https://${user}:${pw}@h.example.test/x', 'alice@example.com', '@named', '/api/', '~ ^/a(?<id>b)$', '*.example.test', 'key=value', 'https://h.example.test/x?package=@org/name',
  ]) {
    // The reader's own rule hides a user and password in some places, a variable or not.
    for (const place of PLACES) if (!/^https:\/\/\$[^/]*@/.test(text) || place.includes('see §')) assert.ok(!JSON.stringify(at(place, text)).includes('(hidden)'), `${place}\n${text}`);
  }
});

test('a long address and many addresses are read in linear time', () => {
  for (const text of [`https://bob:${'x'.repeat(1_000_000)}@h.example.test`, 'https://a:b@h/x?token=q '.repeat(40_000), 'https://a:b@h/x?token=q|'.repeat(40_000), `https://a:b@h/x?${'token=1&'.repeat(125_000)}`]) underBudget(500, () => at(PLACES[4], text));
});

test('URL masking that cannot finish is a usage failure, not a throw (decision 0022)', () => {
  assert.deepEqual(at(PLACES[4], `https://a:b@h/${'a'.repeat(2_000_001)}`), { doc: null, notices: [], failure: { kind: 'usage', message: 'URL masking could not finish' } });
});
