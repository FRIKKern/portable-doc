// SPDX-License-Identifier: Apache-2.0
// hideInText (masked-doc.js) puts (hidden) in the place of a password in an address. Two things that are none stay as
// written: an IPv6 host, and a closing brace after (hidden). All else is hidden as it was. Synthetic values only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromCaddyfile } from './caddyfile-import.js';
import { fromGemfile } from './gemfile-import.js';
import { hideInText } from './masked-doc.js';
import { fromNginx } from './nginx-import.js';
import { fromPodfile } from './podfile-import.js';
import { fromPyRequirements } from './pyrequirements-import.js';
import { fromTerraform } from './terraform-import.js';

const same = (texts) => {
  for (const text of texts) assert.equal(hideInText(text), text);
};
const becomes = (pairs) => {
  for (const [text, shown] of pairs) assert.equal(hideInText(text), shown, text);
};

test('an IPv6 host stays, with its port, its path and its plain fields', () => {
  for (const host of ['::1', '2001:db8::1', '1:2:3:4:5:6:7:8', '2001:db8:0:0:0:ffff:192.0.2.1', '::ffff:10.0.0.1']) {
    becomes([
      [`http://[${host}]:8080/x?key=value&email=alice@example.com`, `http://[${host}]:8080/x?key=(hidden)&email=alice@example.com`],
      [`see http://[${host}]/@scope/x?a=1&token=Zz9pw&email=alice@example.com there`, `see http://[${host}]/@scope/x?a=1&token=(hidden)&email=alice@example.com there`],
      [`http://[${host}]/x?token=Zz9pw@x`, `http://[${host}]/x?token=(hidden)`],
    ]);
    same([`http://[${host}]:8080/@scope/x`, `http://[${host}]:8080/x?email=alice@example.com`]);
  }
});

test('anything else after an IPv6 host, or a host that is none, is hidden as before', () => {
  becomes([
    ['http://[::1]:8080/x?next=https%3A%2F%2Fbob%3AZz9pw%40h&key=a&mail=b@c.example', 'http://[:(hidden)@c.example'],
    ['http://[::1]:8080/x?%74oken=Zz9pw&key=a&mail=b@c.example', 'http://[:(hidden)@c.example'],
    ['http://[::1]:8080/x?next=bob:Zz9pw&key=a&mail=b@c.example', 'http://[:(hidden)@c.example'],
    ['http://[::1]?key=Zz9pw&mail=b@c.example', 'http://[:(hidden)@c.example'],
    ['http://[::1]:8080?key=Zz9pw&mail=b@c.example', 'http://[:(hidden)@c.example'],
    ['http://[1:2:3]/x?key=Zz9pw&mail=b@c.example', 'http://[1:(hidden)@c.example'],
    ['http://[1:2:3:4:5:6:7:8:9]/x?key=Zz9pw&mail=b@c.example', 'http://[1:(hidden)@c.example'],
    ['http://[::1::2]/x?key=Zz9pw&mail=b@c.example', 'http://[:(hidden)@c.example'],
  ]);
});

test('a closing brace after what is hidden already stays', () => {
  same(['see {https://h.example.test/x?token=(hidden)}', '{"a": {https://h.example.test/x?token=(hidden)}}', '{https://h.example.test/x?token=(hidden)}, b']);
  const shown = JSON.stringify(fromCaddyfile('a.example {\n  respond "{https://h.example.test/x?token=(hidden)}"\n}').doc);
  assert.ok(shown.includes('{https://h.example.test/x?token=(hidden)}'), shown);
});

test('an address with an IPv6 host reads as the same one with a host name', () => {
  for (const port of ['', ':8080']) {
    for (const path of ['/', '/x', '/@scope/x', '/a/ghp_Zz9pw/b']) {
      for (const query of ['key=a&mail=b@c.example', 'a=b&token=Zz9pw@x&c=d', 'mail=b@c.example&sig=Zz9pw', 'a=b&code=c&password=Zz9pw&to=d@e.example']) {
        const read = (host) => hideInText(`see http://${host}${port}${path}?${query} there`).replace(host, 'HOST');
        assert.equal(read('[2001:db8::1]'), read('h.example.test'));
        assert.ok(!read('[2001:db8::1]').includes('=Zz9pw'));
      }
    }
  }
});

test('a regular expression, and a query with signs of one, is hidden as before', () => {
  becomes([
    ['^/a/b?key=1', '^/a/b?key=(hidden)'],
    ['~^/a/b?token=Zz9pw', '~^/a/b?token=(hidden)'],
    ['^/a/b?a=1&sig=Zz9pw', '^/a/b?a=1&sig=(hidden)'],
    ['^/a/b?key=1|https://bob:Zz9pw@h.example.test/a', '^/a/b?key=(hidden)'],
    ['^/a/b?key=1,/c?token=Zz9pw', '^/a/b?key=(hidden)'],
    ['^/a/b?key=1|/c?token=Zz9pw', '^/a/b?key=(hidden)'],
    ['^/a/b?key=(hidden)&sig=Zz9pw', '^/a/b?key=(hidden)&sig=(hidden)'],
    ['^/a/b?key=Zz9pw@x', '^/a/b?key=(hidden)'],
    ['302 /search?q=St.+Louis&token=Zz9pw', '302 /search?q=St.+Louis&token=(hidden)'],
    ['/search?q=foo.*bar&api_key=Zz9pw', '/search?q=foo.*bar&api_key=(hidden)'],
    ['/api/v1/files/v1.0.+patch?token=Zz9pw', '/api/v1/files/v1.0.+patch?token=(hidden)'],
    ['/api/search?q=(?help)&token=Zz9pw', '/api/search?q=(?help)&token=(hidden)'],
    ['{"next":"\\/auth\\/callback?token=Zz9pw"}', '{"next":"\\/auth\\/callback?token=(hidden)"}'],
    ['/a/.*/b?key=Zz9pw', '/a/.*/b?key=(hidden)'],
    ['^https://bob:Zz9pw@h.example.test/a', '^https://bob:(hidden)@h.example.test/a'],
  ]);
  for (const read of [fromNginx, fromCaddyfile, fromGemfile, fromPodfile, fromTerraform, fromPyRequirements]) {
    for (const text of ['server { location / { return 302 /search?q=St.+Louis&token=Zz9pw; } }', 'a.example {\n  respond `{"next":"\\/auth\\/callback?token=Zz9pw"}` 200\n}', '# /search?q=St.+Louis&token=Zz9pw\ngem "a"', 'pod "a" # /search?q=St.+Louis&token=Zz9pw', 'variable "a" {\n  description = "/search?q=St.+Louis&token=Zz9pw"\n}', 'pkg==1 # /search?q=St.+Louis&token=Zz9pw']) {
      const shown = JSON.stringify(read(text));
      assert.ok(!shown.includes('token=Zz9pw'), `${read.name}\n${text}\n${shown}`);
    }
  }
});

test('an ordinary file shows every address as it was written', () => {
  const texts = ['http://[::1]:8080/@scope/x', 'http://[2001:db8:0:0:0:ffff:192.0.2.1]:8080/x?email=alice@example.com', '{https://h.example.test/x?a=1}', '^/a/b?page=1', '^/(?:a|b)/ghp_1a2b/c$', 'git+ssh://git@h.example.test/x.git@v1', 'https://h.example.test/search?q=St.+Louis&page=2'];
  for (const [name, read] of Object.entries({
    Gemfile: (text) => fromGemfile(`gem "a", "1.0" # ${text}\n`),
    Podfile: (text) => fromPodfile(`target "${text}" do\n  pod "a", "1.0"\nend\n`),
    Caddyfile: (text) => fromCaddyfile(`a.example {\n  respond "${text}" 200\n}\n`),
    Terraform: (text) => fromTerraform(`variable "a" {\n  description = "${text}"\n}\n`),
    nginx: (text) => fromNginx(`# ${text}\nserver { listen 80; }\n`),
    requirements: (text) => fromPyRequirements(`pkg==1 # ${text}\n`),
  })) {
    for (const text of texts) {
      const shown = JSON.stringify(read(text));
      assert.ok(shown.includes(JSON.stringify(text).slice(1, -1)) && !shown.includes('(hidden)'), `${name}\n${text}\n${shown}`);
    }
  }
});

test('1 MB of any one of these pieces is read in linear time', () => {
  for (const piece of ['http://[::1]/x?token=q@ ', 'http://[::1]:8/x?key=b&c=d@e|', '^/a/b?key=1 ', '(hidden)}']) {
    underBudget(500, () => hideInText(`https://a:b@h/x?token=q ${piece.repeat(1_000_000 / piece.length)}`));
    underBudget(500, () => hideInText(`http://[::1]/x?token=q${piece.repeat(1_000_000 / piece.length)}@h`));
  }
});
