// SPDX-License-Identifier: Apache-2.0
// fromGemfile and fromPodfile show a password in an address hidden, wherever it is written: a source, an option, a
// name, a note, a block and a line kept as code. A file with no password in an address reads as it did. URL masking
// that cannot finish is a usage failure, never a throw (decision 0022). Synthetic values only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromGemfile, shownText } from './gemfile-import.js';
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
  for (const sign of ['', '/', '//', '?', '#', ',', '%', '@', ':', '{', '}', '$', '&', ';', '+', '=']) {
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
  assert.ok(tried > 70, `${tried} addresses tried`);
});

test('an address with a password is no link, and the words around it stay', () => {
  const cell = (doc, column) => doc.blocks.find((b) => b.type === 'table').rows[0][column];
  assert.deepEqual(cell(fromGemfile(`gem "a" # curl "https://h.example.test/x?token=${A}" then`).doc, 5), [{ type: 'text', value: 'curl "https://h.example.test/x?token=(hidden)" then' }]);
  assert.deepEqual(cell(fromGemfile(`gem "a", glob: "https://h.example.test/x?token=${A}\\nnext"`).doc, 5), [{ type: 'text', value: 'glob: https://h.example.test/x?token=(hidden) next' }]);
  assert.deepEqual(cell(fromPodfile(`pod "a", :git => "https://h.example.test/x?token=${A}"`).doc, 2), [{ type: 'text', value: 'git ' }, { type: 'text', value: 'https://h.example.test/x?token=(hidden)' }]);
});

test('what holds no password is shown as written', () => {
  for (const text of [
    'https://h.example.test:8443/a?b=1&c=2#top', 'https://h.example.test/@scope/name@1.2', 'https://example.org?package=@babel/core', 'http://registry:8080?package=@babel/core', 'http://localhost:3000#@scope',
    'http://[::1]:8080/@scope/name', 'http://[::1]:8080/x?email=alice@example.com', 'http://[fe80::1%25eth0]:8080/@scope/name', 'ssh://git@h.example.test/a.git', 'git@h.example.test:a/b.git', 'alice@example.com',
    'https://#{user}:#{token_for_the_mirror}@h.example.test/x', 'https://#{ENV.fetch(:T)}@h.example.test/x', 'https://${GH_USER}:${GH_TOKEN}@h.example.test/x', 'https://${HOST}:${PORT}/@x', 'https://h.example.test/x?token=${GH_TOKEN}',
    'key=value', 'see https://h.example.test/x for key=value', "token=ENV['T']", 'cond?key=1:0', '${VAR:?password=missing}', 'https://h.example.test/x?token=(hidden)',
  ]) assert.equal(shownText(text), text);
});

test('long runs of the signs in an address are read in linear time', () => {
  for (const run of ['${a}', '#{a}', '$A', '{a}', 'a@:', '://', '://[', '://h.e?a=@', '&token=a', '@/', '(hidden)', 'a.', '/?', 'https://a:b@h/x?token=q|']) {
    underBudget(500, () => shownText(`https://${run.repeat(Math.ceil(1_000_000 / run.length))}@h.example.test/x`));
  }
});

test('URL masking that cannot finish is a usage failure, not a throw (decision 0022)', () => {
  const failure = { doc: null, notices: [], failure: { kind: 'usage', message: 'URL masking could not finish' } };
  assert.deepEqual(fromGemfile(`# https://a:b@h/${'a'.repeat(2_000_001)}\ngem "x"`), failure);
  assert.deepEqual(fromPodfile(`# https://a:b@h/${'a'.repeat(2_000_001)}\npod "x"`), failure);
});
