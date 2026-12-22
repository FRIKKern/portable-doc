// SPDX-License-Identifier: Apache-2.0
// hideInText (masked-doc.js) puts (hidden) in the place of a password in an address, and leaves the rest of the text as
// it was: an IPv6 host, a closing brace, a regular expression. Synthetic values only.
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
  for (const [text, shown] of pairs) assert.equal(hideInText(text), shown);
};

test('an IPv6 host, its port and its path stay, and a secret field after them is hidden', () => {
  becomes([
    ['http://[::1]:8080/x?key=value&email=alice@example.com', 'http://[::1]:8080/x?key=(hidden)&email=alice@example.com'],
    ['see http://[::1]:8080/x?token=Zz9pw&email=alice@example.com there', 'see http://[::1]:8080/x?token=(hidden)&email=alice@example.com there'],
    ['http://[fe80::1%25eth0]/x?a=1&sig=Zz9pw&to=a@b.example', 'http://[fe80::1%25eth0]/x?a=1&sig=(hidden)&to=a@b.example'],
    ['http://[::ffff:10.0.0.1]?token=Zz9pw@x', 'http://[::ffff:10.0.0.1]?token=(hidden)'],
    ['http://[::1]/x;password=Zz9pw@x', 'http://[::1]/x;password=(hidden)'],
    ['http://[::1]:8080/x?a=b@c|https://bob:Zz9pw@h.example.test/y', 'http://[::1]:8080/x?a=b@c|https://bob:(hidden)@h.example.test/y'],
  ]);
  same(['http://[::1]:8080/@scope/x', 'http://[fe80::1%25eth0]:8080/@scope/x', 'http://[::1]/x?a=1&email=alice@example.com', 'http://[2001:db8::1]:443/a@b']);
});

test('brackets that hold no IPv6 host are not one', () => {
  becomes([
    ['https://[a:Zz9]pw@h.example.test/x', 'https://[a:(hidden)@h.example.test/x'],
    ['https://[a:Zz9]:pw@h.example.test/x', 'https://[a:(hidden)@h.example.test/x'],
    ['https://[a:bc]@h.example.test/x', 'https://[a:(hidden)@h.example.test/x'],
    ['https://[a:bc]/pw@h.example.test/x', 'https://[a:(hidden)@h.example.test/x'],
  ]);
});

test('a closing brace after what is hidden already, or after a variable, stays', () => {
  same(['see {https://h.example.test/x?token=(hidden)}', '{"a": {https://h.example.test/x?token=(hidden)}}', '{https://bob:(hidden)@h.example.test/x}', '{https://h.example.test/x?token=$TOKEN}']);
  const shown = JSON.stringify(fromCaddyfile('a.example {\n  respond "{https://h.example.test/x?token=(hidden)}"\n}').doc);
  assert.ok(shown.includes('{https://h.example.test/x?token=(hidden)}'), shown);
});

test('a regular expression with a / and a ? is no address', () => {
  same(['^/a/b?key=1', '~ ^/a/b?key=1&sig=2', '~*^/a/b?key=1', '^/(?:a|b)/c?key=1', '/a/.*/b?key=1', '/a/[^/]+/b?key=1', '/a/\\d+/b?key=1']);
  const { doc } = fromNginx('server {\n  location ~ ^/a/b?key=1 { return 200 ok; }\n}');
  assert.equal(doc.blocks.at(-1).rows[0][1][0].value, '^/a/b?key=1');
  // An address in one, and a path with a field, are masked as before.
  becomes([
    ['^https://bob:Zz9pw@h.example.test/a', '^https://bob:(hidden)@h.example.test/a'],
    ['/a/b?key=Zz9pw', '/a/b?key=(hidden)'],
    ['^/a/b?key=1|https://bob:Zz9pw@h.example.test/a', '^/a/b?key=(hidden)'],
    ['^/a/b?key=1,https://h.example.test/a?token=Zz9pw', '^/a/b?key=(hidden)'],
    ['^/a/b?key=1|a/b?token=Zz9pw', '^/a/b?key=(hidden)'],
    ['^/a/b?key=(hidden)&sig=Zz9pw', '^/a/b?key=(hidden)&sig=(hidden)'],
    ['a/b?key=Zz9pw', 'a/b?key=(hidden)'],
    ['../a/b?x=1&token=Zz9pw', '../a/b?x=1&token=(hidden)'],
  ]);
});

test('an apostrophe in an address does not end it, and one around it does', () => {
  becomes([
    ["https://h.example.test/users/O'Brien?token=Zz9pw", "https://h.example.test/users/O'Brien?token=(hidden)"],
    ["https://h.example.test/x?filter=name%20eq%20'bob'&api_key=Zz9pw", "https://h.example.test/x?filter=name%20eq%20'bob'&api_key=(hidden)"],
    ["see https://h.example.test/x?token=Zz9pw&f='bob'&sig=Zz9pw now", "see https://h.example.test/x?token=(hidden)&f='bob'&sig=(hidden) now"],
    ["'https://h.example.test/x?token=Zz9pw'", "'https://h.example.test/x?token=(hidden)'"],
  ]);
  same(["it's https://h.example.test/x 'a;key=1'", "'https://h.example.test/x';key=1", "'https://h.example.test/x?a=1','key=1'", "a='b';key=1"]);
  const { doc } = fromGemfile("gem 'a' # https://h.example.test/users/O'Brien?token=Zz9pw\n");
  assert.ok(!JSON.stringify(doc).includes('Zz9pw'));
});

test('an ordinary file shows every address as it was written', () => {
  const texts = ['http://[::1]:8080/@scope/x', 'http://[::1]/x?a=1&email=alice@example.com', '{https://h.example.test/x?a=1}', '^/a/b?page=1', "https://h.example.test/users/O'Brien?page=2", 'git+ssh://git@h.example.test/x.git@v1'];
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
  for (const piece of ["'", "https://h/O'x?token=q&", "'https://h/x?token=q'", 'http://[::1]/x?token=q@', 'http://[::1]:8/x?a=b@c|', '^/a/b?key=1 ', 'https://[a:q]b@h ', '(hidden)}']) {
    underBudget(500, () => hideInText(`https://a:b@h/x?token=q ${piece.repeat(1_000_000 / piece.length)}`));
  }
});
