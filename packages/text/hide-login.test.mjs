// SPDX-License-Identifier: Apache-2.0
// hideLogin (masked-doc.js) shows all between an address's // and the @ that ends its login as (hidden). An importer
// had an older step of its own there, then the shared masking: that is the floor. Whatever the two hid is hidden here,
// for each address and for two on a line. Synthetic values only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { hideInText, hideLogin } from './masked-doc.js';

const NGINX = { start: '//', variables: /^(?:\$(?:\w+|\{\w+\}))+$/ };
const OLDER = [
  [NGINX, (text) => text.replace(/\/\/[^\s/@'"]{1,256}@/g, '//(hidden)@')],
  [{ one: true }, (text) => text.replace(/^([a-z][\w+.-]*:\/\/)([^/?#]*)@/i, '$1(hidden)@')],
];

test('a login is hidden in one piece, up to the @ that ends it', () => {
  for (const [address, shown] of [
    ['https://bob:Zz9pw@h.example.test/x', 'https://(hidden)@h.example.test/x'],
    ['https://KEYZz9:@h.example.test/x', 'https://(hidden)@h.example.test/x'],
    ['https://KEYZz9:pw@h.example.test?token=foo@bar', 'https://(hidden)@h.example.test?token=foo@bar'],
    ['https://bob:Zz9@pw@h.example.test/@scope/x?a=1&mail=a@b.example', 'https://(hidden)@h.example.test/@scope/x?a=1&mail=a@b.example'],
    ['https://bob:Zz9//pw@h.example.test/x', 'https://(hidden)@h.example.test/x'],
    ['https://bob:Zz9/pw@h.example.test/x', 'https://(hidden)@h.example.test/x'],
    ['https://bob:Zz9?pw@h.example.test/x', 'https://(hidden)@h.example.test/x'],
    ['https://bob:Zz9#pw@[::1]:8080/x', 'https://(hidden)@[::1]:8080/x'],
    [`https://bob:${'z'.repeat(300)}@h.example.test/x`, 'https://(hidden)@h.example.test/x'],
    ['https://bob:Zz9@h.example.test/x https://h.example.test/y?a=1&mail=a@b.example', 'https://(hidden)@h.example.test/x https://h.example.test/y?a=1&mail=a@b.example'],
    ['https://bob:Zz9/pw@h.example.test/x|https://eve:Zz9;pw@h.example.test/y', 'https://(hidden)@h.example.test/x|https://(hidden)@h.example.test/y'],
    // No @ before the query, or a / in the password and an @ in a field: the field goes along.
    ['https://h.example.test?mail=a@b.example&b=2', 'https://(hidden)&b=2'],
    ['https://bob:Zz9/pw@h.example.test/x?mail=a@b.example&b=2', 'https://(hidden)&b=2'],
  ]) {
    assert.equal(hideLogin(address), shown);
    assert.equal(hideLogin(address, NGINX), shown);
  }
});

test('an address with no login stays', () => {
  for (const address of [
    'https://h.example.test:8443/@scope/x', 'https://h.example.test/x.git@v1', 'https://$host:$port/@x', 'https://${HOST}:${PORT}/@x', 'https://%HOST%:%PORT%/@x', 'http://unix:/run/a.sock:/@x', 'http://[::1]:8080/@scope/x', 'http://[fe80::1%25eth0]:$port/@scope/x', 'http://[::1]/@x', 'https://h.example.test/x?mail=a@b.example', 'a@b.example', '/a/b@c',
  ]) assert.equal(hideLogin(address, { variables: NGINX.variables }), address);
  assert.equal(hideLogin('git+ssh://git@h.example.test/x.git@v1', { keep: 'git' }), 'git+ssh://git@h.example.test/x.git@v1');
});

test('whatever the older step and the shared masking hid is hidden, for each address and for two on a line', () => {
  let k = 0;
  const word = () => `Q${String(++k % 100_000).padStart(5, '0')}z`;
  const logins = [() => '', () => `${word()}@`, () => `${word()}:@`, () => `:${word()}@`, ...['', '@', '/', '//', '?', '#', ';', ',', '%', '='].map((sign) => () => `${word()}:${word()}${sign}${word()}@`)];
  const hosts = ['h.example.test', 'h', 'h:8443', '$host:$port', '[::1]:8080'];
  const paths = [() => '', () => '/', () => `/${word()}`, () => `/@${word()}/x`, () => '/x@v1'];
  const queries = [
    () => '', () => `?token=${word()}`, () => `?token=${word()}@${word()}`, () => `?a=${word()}&token=${word()}@${word()}&b=${word()}`, () => `?password=${word()}@${word()}.example&token=${word()}`,
    () => `?mail=${word()}@${word()}`, () => `?token=${word()}//${word()}&mail=${word()}@${word()}`, () => `#${word()}@${word()}`,
  ];
  const addresses = () => logins.flatMap((login) => hosts.flatMap((host) => paths.flatMap((path) => queries.map((query) => `https://${login()}${host}${path()}${query()}`))));
  const second = addresses();
  let tried = 0;
  let more = 0;
  for (const [i, first] of addresses().entries()) {
    for (const text of [first, ...[' ', ',', '|'].map((sign, n) => first + sign + second[(i * 7919 + n * 104_729) % second.length])]) {
      for (const [options, older] of OLDER) {
        tried++;
        const floor = hideInText(older(text), options.variables);
        const shown = hideInText(hideLogin(text, options), options.variables);
        for (const part of text.match(/Q\d+z/g) ?? []) {
          if (!floor.includes(part)) assert.ok(!shown.includes(part), `${text}\n${floor}\n${shown}`);
          else if (!shown.includes(part)) more++;
        }
      }
    }
  }
  assert.ok(tried > 20_000 && more > 1000, `${tried} tried, ${more} parts more`);
});

test('1 MB of any one piece is read in linear time', () => {
  const login = 'https://a:b@h.example.test/x?';
  const second = ',a://b:c/d@';
  underBudget(400, () => hideLogin(login + second.repeat(10_000), NGINX));
  for (const piece of ['token=1&', '(hidden)', '//', '//a:b/', '://a:b/', 'a://', 'a://b@', 'x', '@', '?', '?@', '?a=', '|', ' ']) underBudget(400, () => hideLogin(login + piece.repeat(1_000_000 / piece.length), NGINX));
});
