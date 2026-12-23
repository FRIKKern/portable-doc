// SPDX-License-Identifier: Apache-2.0
// fromGemfile and fromPodfile show a password in an address hidden, wherever it is written: a source, an option, a
// name, a note, a block and a line kept as code. A file with no password in an address reads as it did. URL masking
// that cannot finish is a usage failure, never a throw (decision 0022). What is found in a Gemfile's list of groups is
// hidden as the file is read, then the finished doc is masked (masked-doc.js); what was hidden stays hidden. Synthetic
// values only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromGemfile } from './gemfile-import.js';
import { hideInText } from './masked-doc.js';
import { fromPodfile } from './podfile-import.js';
import { hideUrlPassword } from './url-secret.js';

// Each place an address can be written, with § where it goes.
const PLACES = [
  [fromGemfile, [
    'source "§"', 'ruby "3", engine: "§"', 'gemspec path: "§"', '# see § there\ngem "a"', 'gem "a" # see § there', 'gem "a",\n  "1" # see § there', 'gem "§"', 'gem "a", "§"', 'gem "a", git: "§", branch: "b"',
    'gem "a", git: "https://h.example.test", ref: "§"', 'gem "a", github: "§"', 'gem "a", path: "§"', 'gem "a", source: "§"', 'gem "a", require: "§"', 'gem "a", platforms: ["§"]', 'gem "a", glob: "§"', 'gem "a", group: "§"',
    'group "§" do\n  gem "a"\nend', 'source "§" do\n  gem "a"\nend', 'git "§", tag: "t" do\n  gem "a"\nend', 'platforms "§" do\n  gem "a"\nend', 'eval_gemfile "§"', 'if x("§")\n  # see § there\nend',
  ]],
  [fromPodfile, [
    'platform :ios, "§"', 'source "§"', 'workspace "§"', 'project "§"', 'use_frameworks! :linkage => "§"', '# see § there\npod "a"', 'pod "a" # see § there', 'pod "§"', 'pod "a", "§"', 'pod "a", :git => "§", :branch => "b"',
    'pod "a", :git => "https://h.example.test", :tag => "§"', 'pod "a", :path => "§"', 'pod "a", :podspec => "§"', 'pod "a", :subspecs => ["§"]', 'pod "a", :x => { :y => "§" }', 'target "§" do\n  pod "a"\nend',
    'target "a" do\n  source "§"\nend', 'post_install do |i|\n  # see § there\n  puts "§"\nend', 'x = y("§")',
  ]],
];
const inEach = (address, check) => {
  for (const [read, places] of PLACES) for (const place of places) check(read(place.replaceAll('§', () => address)), `${place}\n${address}`);
};

const HALVES = ['Synth9pwQ', 'Zeta7kvRm'];
const [A, B] = HALVES;

test('a password in an address is hidden in every place, whatever sign it holds', () => {
  inEach('https://reach.example.test/x', ({ doc }, at) => assert.ok(JSON.stringify(doc).includes('reach.example.test'), `not reached: ${at}`));
  const addresses = [`https://ghp_${A}${B}@h.example.test/x`, `https://a.example.test/x|https://bob:${A}${B}@h.example.test`, `https://john.doe:1234?${A}@h.example.test/x`, `https://localhost:9999#${A}@h.example.test/x`];
  for (const sign of ['', '/', '?', '#', '%', '@', ':', '{', '}', '$', '&', ';', '+', '=']) {
    for (const host of ['h.example.test/x', 'h.example.test:8443', '[::1]:8080/x']) addresses.push(`https://bob:${A}${sign}${B}@${host}`);
    if (!/[&;#]/.test(sign)) addresses.push(`https://h.example.test/x?token=${A}${sign}${B}&b=2`, `https://h.example.test/x?a=1&sig=${A}${sign}${B}`);
  }
  let tried = 0;
  for (const address of addresses) {
    // What the shared masking does not find in the address alone is not this test's.
    if (HALVES.some((half) => hideUrlPassword(address).includes(half))) continue;
    tried++;
    inEach(address, ({ doc }, at) => {
      assert.ok(validate(doc).ok, at);
      for (const half of HALVES) assert.ok(!JSON.stringify(doc).includes(half), at);
    });
  }
  assert.ok(tried > 60, `${tried} addresses tried`);
});

test('a link and its target are hidden alike, and the words around an address stay', () => {
  const cell = (doc, column) => doc.blocks.find((b) => b.type === 'table').rows[0][column];
  const link = { type: 'link', href: 'https://bob:(hidden)@h.example.test/x', children: [{ type: 'text', value: 'https://bob:(hidden)@h.example.test/x' }] };
  assert.deepEqual(cell(fromGemfile(`source "https://bob:1234?a=${A}@h.example.test/x"`).doc, 1), [link]);
  assert.deepEqual(cell(fromPodfile(`source "https://bob:${A}/a@h.example.test/x"`).doc, 1), [link]);
  assert.deepEqual(cell(fromGemfile(`gem "a" # curl "https://h.example.test/x?token=${A}" then`).doc, 5), [{ type: 'text', value: 'curl "https://h.example.test/x?token=(hidden)" then' }]);
  assert.deepEqual(cell(fromGemfile(`gem "a", glob: "https://h.example.test/x?token=${A}\\nnext"`).doc, 5), [{ type: 'text', value: 'glob: https://h.example.test/x?token=(hidden) next' }]);
});

test('common lines with no password are shown as written', () => {
  for (const text of [
    'https://h.example.test:8443/a?b=1&c=2#top', 'https://h.example.test/@scope/name@1.2', 'https://h.example.test/x?package=@org/name', 'http://localhost:3000/@scope', '@scope/name', 'npm:@scope/name@^1.0.0',
    'http://[::1]:8080/@scope/name', 'http://[::1]:8080/x?email=alice@example.com', 'http://[fe80::1%25eth0]:8080/@scope/name', 'ssh://git@h.example.test/a.git', 'git@h.example.test:a/b.git', 'alice@example.com', '>= 1.2, < 3',
    'https://#{user}:#{token_for_the_mirror}@h.example.test/x', "https://#{ENV['T']}@h.example.test/x", 'https://${GH_USER}:${GH_TOKEN}@h.example.test/x', 'https://h.example.test/x?token=${GH_TOKEN}',
    'key=value', 'see https://h.example.test/x for key=value', "token=ENV['T']", 'cond?key=1:0', '${VAR:?password=missing}', 'https://h.example.test/x?token=(hidden)',
  ]) assert.equal(hideInText(text), text);
});

test('a secret the Podfile reader hides stays hidden beside any address in the line', () => {
  const urls = ['https://h.example.test/x', 'https://h.example.test/x?token=Tok1', 'https://h.example.test/x?pass=1', 'https://h.example.test/x?tokenizer=bert', 'https://bob:Tok1@h.example.test/x', 'https://#{org}.example.test/x?sig=Tok1'];
  const brackets = ['()', '[]', '{}', '<>', '||', '!!', '--'];
  const literals = (url) => [`"${url}"`, `'${url}'`, ...['q', 'Q', 'w', 'W', 'r', ''].flatMap((kind) => brackets.map(([open, close]) => `%${kind}${open}${url}${close}`))];
  const statements = (literal) => [
    `url = ${literal}; API_KEY = "VALUE"`, `url = ${literal}; API_KEY = ["VALUE", 'VALUE']`, `url = ${literal}; ENV["SECRET_TOKEN"] = ["VALUE"]`, `f(${literal}, api_key: ["VALUE"])`, `opts = { u: ${literal}, password: ["VALUE"] }`,
    `API_KEY = ["VALUE"]; url = ${literal}`, `url = ${literal}; API_KEY =\n    "VALUE"`, `url = ${literal}; API_KEY = [\n  "VALUE",\n  "VALUE"\n]`,
  ];
  let files = 0;
  for (const url of urls) {
    for (const literal of literals(url)) {
      for (const statement of statements(literal)) {
        for (const file of [statement, `post_install do |i|\n  ${statement}\nend`]) {
          files++;
          const shown = JSON.stringify(fromPodfile(file).doc);
          assert.ok(!shown.includes('VALUE'), `${file}\n${shown}`);
        }
      }
    }
  }
  assert.ok(files > 4000, `${files} files`);
});

test('the masking only puts (hidden) in the place of something: the rest of a text is as it was', () => {
  const parts = ['https://', 'bob:', 'Synth9', '@', 'h.example.test', '/x', '?token=', '&pass=', '//', ' ', '"', "'", '(', ')', '[', ']', '#{x}', '${Y}', ';', '\n', '(hidden)', '%q(', '=', ',', '\\'];
  let state = 7;
  for (let n = 0; n < 20_000; n++) {
    let text = '';
    for (let i = 0; i < 12; i++) text += parts[(state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff) % 65_521 % parts.length];
    const pieces = hideInText(text).split('(hidden)');
    let at = pieces[0].length;
    assert.ok(text.startsWith(pieces[0]) && text.endsWith(pieces.at(-1)), text);
    for (const piece of pieces.slice(1)) {
      const next = text.indexOf(piece, at);
      assert.notEqual(next, -1, text);
      at = next + piece.length;
    }
  }
});

test('more of what is secret in a list of groups is hidden', () => {
  const heading = (option) => fromGemfile(`gem "a", ${option}\n`).doc.blocks.find((block) => block.type === 'heading' && block.level === 2).content[0].value;
  assert.equal(heading('group: "https://bob:Zz9,pw@h.example.test/x"'), 'Groups https://bob:(hidden), (hidden)@h.example.test/x');
  assert.equal(heading('group: [:test, "https://bob:Zz9,pw@h.example.test/x"]'), 'Groups test, https://bob:(hidden), (hidden)@h.example.test/x');
  assert.equal(heading('group: "https://bob:Zz9,pw@h.example.test/x,alice@example.com,test"'), 'Groups https://bob:(hidden), (hidden)@h.example.test/x, alice@example.com, test');
  for (const list of ['https://h.example.test/x?token=${TOKEN},test', 'https://h.example.test:8443/x@v1,alice@example.com']) assert.equal(heading(`group: "${list}"`), `Groups ${list.replace(',', ', ')}`);
  assert.equal(heading('group: "https://h.example.test/x?token=Zz8,https://h.example.test/x?token=Zz9,pw"'), 'Groups https://h.example.test/x?token=(hidden) https://h.example.test/x?token=(hidden) (hidden)');
  assert.equal(heading('group: "https://h.example.test/x?token=Zz9,pw&b=2"'), 'Groups https://h.example.test/x?token=(hidden) (hidden)&b=2');
  for (const list of ['https://bob:Zz9,pw@h.example.test/x,pw@h.example.test/x', 'pw@h.example.test/x,https://bob:Zz9,pw@h.example.test/x', 'https://bob:Zz9,Zz9,pw@h.example.test/x']) assert.ok(!/Zz9|pw@/.test(heading(`group: "${list}"`)), list);
  for (const [option, shown] of [['groups: [:test, :development]', 'Groups test, development'], ['group: :test', 'Group test'], ['group: "a@b,c"', 'Groups a@b, c']]) assert.equal(heading(option), shown);
});

test('long runs of the signs in an address are read in linear time', () => {
  for (const run of ['${a}', '#{a}', '$A', '{a}', 'a@:', '://', '://[', '://h.e?a=@', '&token=a', '@/', '(hidden)', 'a.', '/?', 'https://a:b@h/x?token=q|']) {
    underBudget(500, () => hideInText(`https://${run.repeat(Math.ceil(1_000_000 / run.length))}@h.example.test/x`));
  }
});

test('URL masking that cannot finish is a usage failure, not a throw (decision 0022)', () => {
  const failure = { doc: null, notices: [], failure: { kind: 'usage', message: 'URL masking could not finish' } };
  assert.deepEqual(fromGemfile(`# https://a:b@h/${'a'.repeat(2_000_001)}\ngem "x"`), failure);
  assert.deepEqual(fromPodfile(`# https://a:b@h/${'a'.repeat(2_000_001)}\npod "x"`), failure);
});
