// SPDX-License-Identifier: Apache-2.0
// Every importer of a dependency or settings file hides the password in an address, wherever in the file it is
// written, through the shared URL masking (import-mask.js, url-secret.js). Each format's own sample is read with an
// address in the place of each of its words. A format file added later is read here too, so it fails until its
// importer uses the shared masking, or until it is listed below as another kind of file. Synthetic values only.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromGemfile } from './gemfile-import.js';
import { hideInAddresses } from './import-mask.js';
import { fromPodfile } from './podfile-import.js';

// Formats that are not dependency or settings files: documents, API descriptions, data and captions.
const OTHER_KINDS = new Set(
  `asciidoc asyncapi avro bbcode bibtex bruno canvas confluence creole dita djot docbook fountain gemtext
    graphql haddock har http insomnia jats jira jsonschema latex man markua marp moinmoin muse norg openapi
    openrpc opml org pandoc-json pmwiki pod postman proto quarto rdoc rst rtf sitemap slack sql srt tei textile
    twiki txt2tags typst vimwiki vtt wikitext xwiki zim`.split(/\s+/),
);

// Shell commands have their own rules in the shared masking (url-mask-shell.js), which scripts/url-mask-grammar.test.mjs
// holds: the fields those rules decide on are not asked about here.
const BY_SHELL_RULES = { crontab: /%$/, dockerfile: /%$/, systemd: /%$|signature/ };

const SECRET = 'Synth9pwQx7';
const ADDRESSES = {
  'user and password': `https://bob:${SECRET}@h.example.test/x`,
  'a password holding /': `https://bob:${SECRET}/ab@h.example.test/x`,
  'a password holding #': `https://bob:${SECRET}#ab@h.example.test/x`,
  'a password holding ?': `https://bob:${SECRET}?ab@h.example.test/x`,
  'a password holding @': `https://bob:ab@${SECRET}@h.example.test/x`,
  'a password holding //': `https://bob:Zm9v//${SECRET}==@h.example.test`,
  'a token as the user': `https://ghp_${SECRET}abcd@h.example.test/x`,
  'a query field': `https://h.example.test/x?a=1&token=${SECRET}&b=2`,
  'a signature': `https://h.example.test/x?sig=${SECRET}`,
  'a query field written with %': `https://h.example.test/x?%74oken=${SECRET}`,
  'a password and a query field written with %': `https://bob:${SECRET}@h.example.test/x?%74oken=${SECRET}`,
  'a ; field': `jdbc:sqlserver://h.example.test;user=u;password=${SECRET};x=1`,
  'the second of two': `https://a.example.test/x|https://bob:${SECRET}@h.example.test`,
};

/** The words of `source` in whose place an address shows its password, as `word: which address`. */
function shownPlaces(read, source, addresses = Object.entries(ADDRESSES)) {
  const shown = [];
  for (const word of source.matchAll(/[^\s"',{}[\]()<>;=]+/g)) {
    for (const [name, address] of addresses) {
      const result = read(source.slice(0, word.index) + address + source.slice(word.index + word[0].length));
      if (JSON.stringify(result).includes(SECRET)) shown.push(`${word[0]}: ${name}`);
      else if (result.doc) assert.ok(validate(result.doc).ok, `${word[0]}: ${name}`);
    }
  }
  return shown;
}

const files = readdirSync(new URL('./formats/', import.meta.url)).filter((f) => f.endsWith('.js') && !OTHER_KINDS.has(f.slice(0, -3)));

for (const file of files) {
  test(`${file.slice(0, -3)}: no password in an address is shown, in the place of any word of its sample`, async () => {
    const { format } = await import(`./formats/${file}`);
    const addresses = Object.entries(ADDRESSES).filter(([name]) => !BY_SHELL_RULES[format.id]?.test(name));
    assert.deepEqual(shownPlaces((text) => format.read(text, { name: `x.${format.ends[0]}` }), format.sample, addresses), []);
  });
}

test('the check above fails for an importer that does not use the shared masking', () => {
  assert.ok(files.length > 25);
  const read = (text) => ({ doc: { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: text }] }] }, notices: [] });
  assert.equal(shownPlaces(read, 'a b').length, 2 * Object.keys(ADDRESSES).length);
});

test('Gemfile and Podfile: a source, a note, an option, a name, a block and a line kept as code', () => {
  const gemfile = [
    'source "@"', 'ruby "3.3.0", engine: "@"', 'gemspec path: "@"', '# see @ there\ngem "a"', 'gem "a" # see @ there', 'gem "@"', 'gem "a", "@"',
    'gem "a", git: "@", branch: "b"', 'gem "a", git: "https://h.example.test", ref: "@"', 'gem "a", github: "@"', 'gem "a", path: "@"', 'gem "a", source: "@"',
    'gem "a", require: "@"', 'gem "a", platforms: ["@"]', 'gem "a", glob: "@"', 'gem "a", group: "@"', 'gem "a",\n  "1.0", # see @ there\n  glob: "x"',
    'group "@" do\n  gem "a"\nend', 'source "@" do\n  gem "a"\nend', 'git "@", tag: "t" do\n  gem "a"\nend', 'platforms "@" do\n  gem "a"\nend',
    'eval_gemfile "@"', 'if x("@")\n  gem "a"\nend', 'if x\n  # see @ there\nend',
  ];
  const podfile = [
    'platform :ios, "@"', 'source "@"', 'workspace "@"', 'project "@", "Debug" => "@"', 'use_frameworks! :linkage => "@"', '# see @ there\npod "a"', 'pod "a" # see @ there',
    'pod "@"', 'pod "a", "@"', 'pod "a", :git => "@", :branch => "b"', 'pod "a", :git => "https://h.example.test", :tag => "@"', 'pod "a", :path => "@"', 'pod "a", :podspec => "@"',
    'pod "a", :subspecs => ["@"]', 'pod "a", :x => { :y => "@" }', 'target "@" do\n  pod "a"\nend', 'target "a" do\n  source "@"\nend',
    'post_install do |i|\n  # see @ there\n  puts "@"\nend', 'x = y("@")', 'if x\n  # see @ there\nend',
  ];
  for (const [read, places] of [[fromGemfile, gemfile], [fromPodfile, podfile]]) {
    for (const place of places) {
      for (const [name, address] of Object.entries(ADDRESSES)) {
        const { doc } = read(place.replaceAll('@', () => address));
        assert.ok(validate(doc).ok, `${place}: ${name}`);
        assert.ok(!JSON.stringify(doc).includes(SECRET), `${place}: ${name}`);
      }
    }
  }
});

test('a text with no password in it is left as written', () => {
  for (const text of [
    'see https://docs.example.test:8443/a?b=1&c=2#top and http://[::1]:8080/x, a|b; c=d',
    'https://h.example.test?package=@babel/core', 'https://h.example.test:8443?package=@babel/core', 'https://h.example.test/@scope/name@1.2',
    'ssh://git@h.example.test/a.git', 'git@h.example.test:a/b.git', 'amqp://guest@h.example.test', 'mailto:a@b.example.test',
    'key=value', "token=ENV['T']", 'set token=abc, then see https://h.example.test/x', '{"key": "v"}', 'ok ?a:b',
    'https://#{user}:#{token_for_the_mirror}@h.example.test', 'https://${GH_USER}:${GH_TOKEN}@h.example.test', 'https://{user}:{token}@h.example.test',
    'https://h.example.test/x?token=${TOKEN}', 'https://(hidden)@h.example.test', '(https://h.example.test/x?token=(hidden))',
  ]) assert.equal(hideInAddresses(text), text);
  assert.equal(hideInAddresses('https://h.example.test/x?token=$arg_token', { dollar: true }), 'https://h.example.test/x?token=$arg_token');
});

test('large files and long runs of address characters are read in linear time', () => {
  const lines = (n, line) => Array.from({ length: n }, (_, i) => line(i)).join('\n');
  for (const [name, text] of Object.entries({
    notes: lines(20_000, (i) => `# note ${i}\ngem "g${i}", "~> ${i}"`),
    passwords: lines(12_000, (i) => `gem "g${i}" # https://u:pw${i}@h.example.test/${i}?token=t${i}`),
    'one word of addresses': `# ${'https://a:b@h/x?token=q|'.repeat(40_000)}\ngem "x"`,
    '@ and :': `# https://${'a@:'.repeat(300_000)}\ngem "x"`,
    '://h?': `# ${'://h?'.repeat(200_000)}@\ngem "x"`,
    '://[': `# ${'://['.repeat(200_000)}@h=\ngem "x"`,
    '{': `# https://${'{'.repeat(500_000)}@h\ngem "x"`,
    '{a}': `# https://${'{a}'.repeat(300_000)}x@h\ngem "x"`,
    'name=': `# ${'a=https://h?b='.repeat(50_000)}@\ngem "x"`,
    'a long name': `# ${'=a'.repeat(200_000)}${'b'.repeat(500_000)}://h?c=@\ngem "x"`,
    '%': `# ${'https://h/?%74=a,'.repeat(50_000)}\ngem "x"`,
  })) assert.ok(validate(underBudget(1000, () => fromGemfile(text)).doc).ok, name);
});

test('URL masking that cannot finish is a usage failure, not a throw (decision 0022)', () => {
  assert.deepEqual(fromGemfile(`# https://a:b@h/${'a'.repeat(2_000_001)}\ngem "x"`), {
    doc: null, notices: [], failure: { kind: 'usage', message: 'URL masking could not finish' },
  });
});
