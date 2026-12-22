// SPDX-License-Identifier: Apache-2.0
// Every importer of a dependency or settings file hides the password in an address, wherever in the file it is
// written (import-mask.js). The places are in import-mask-places.mjs, the addresses are made in import-mask-cases.mjs:
// signs in the user, the password and a field's value, written as each format writes them, short and longer than any
// importer's cut. Ordinary content is read exactly as it is written. Every format file is either tested here or
// named below with why not, so a new one fails until its importer hides them too. Synthetic values only.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromBrewfile } from './brewfile-import.js';
import { fromComposer } from './composer-import.js';
import { fromDockerfile } from './dockerfile-import.js';
import { fromDotenv } from './dotenv-import.js';
import { fromGemfile } from './gemfile-import.js';
import { hideInAddresses } from './import-mask.js';
import { HALVES, ORDINARY, WAYS, addresses } from './import-mask-cases.mjs';
import { PLACES } from './import-mask-places.mjs';
import { fromNginx } from './nginx-import.js';
import { fromPodfile } from './podfile-import.js';
import { fromSystemd } from './systemd-import.js';

const list = (names) => names.split(' ');
// Formats that are not tested here, by why.
const OTHER_KINDS = {
  'a document people write, not a dependency or settings file': list(
    'asciidoc bbcode bibtex canvas confluence creole dita djot docbook fountain gemtext haddock jats jira latex man markua marp moinmoin muse norg opml org pandoc-json pmwiki pod quarto rdoc rst rtf slack tei textile twiki txt2tags typst vimwiki wikitext xwiki zim',
  ),
  'captions, a sitemap or a database script': list('srt vtt sitemap sql'),
  'a description of an API or its data, or saved requests to one': list('asyncapi avro bruno graphql har http insomnia jsonschema openapi openrpc postman proto'),
  'a dependency file whose reader has its own rules for an address, held by gomod-url-at-in-password.test.mjs': list('gomod'),
};

const READ = 'https://reach.example.test/x';
const formats = readdirSync(new URL('./formats/', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3));

test('every format is tested here or named with why it is another kind, once', () => {
  const others = Object.values(OTHER_KINDS).flat();
  assert.deepEqual([...others, ...Object.keys(PLACES)].sort(), [...formats].sort());
});

// Fields that the shared masking's rules for commands decide on (scripts/url-mask-grammar.test.mjs holds them).
const BY_COMMAND_RULES = { command: /%/, unit: /%|sig/ };

let seed = 1;
for (const [id, places] of Object.entries(PLACES)) {
  test(`${id}: no password in an address is shown, in any place`, async () => {
    const { format } = await import(`./formats/${id}.js`);
    const read = (file) => format.read(file, { name: `x.${format.ends[0]}` });
    assert.ok(places.length > 4, 'too few places');
    for (const { as, file } of places) {
      // The place shows what is written there, so a password would be seen.
      assert.ok(JSON.stringify(read(file.replaceAll('§', READ))).includes('reach.example.test'), `not reached: ${file}`);
      for (const way of WAYS[as]) {
        seed += 2;
        for (const { address, field } of [...addresses(seed, 60), ...addresses(seed, 30, 130), ...addresses(seed, 30, 600)]) {
          if (field && BY_COMMAND_RULES[as]?.test(field)) continue;
          const result = read(file.replaceAll('§', () => way(address)));
          assert.ok(result.doc && validate(result.doc).ok, `${file}\n${address}`);
          const shown = JSON.stringify(result);
          for (const half of HALVES) assert.ok(!shown.includes(half), `${file}\n${address}\nwritten ${way(address)}`);
        }
      }
    }
  });
}

test('the addresses hold what they should: both halves, every sign, each kind', () => {
  const made = addresses(1, 300);
  for (const { address } of made) for (const half of HALVES) assert.ok(address.includes(half), address);
  for (const sign of ['?', '#', '//', ',', '%', '@', ':', '\\', '{', '}', '$']) assert.ok(made.some(({ address }) => address.includes(HALVES[0] + sign + HALVES[1])), sign);
  assert.ok(made.filter(({ field }) => field).length > 30);
  assert.ok(made.some(({ field }) => field === '%74oken'));
  assert.ok(addresses(1, 60, 600).some(({ address }) => address.length > 600));
});

test('an importer reads the same bytes when no address holds a password', () => {
  const UNITS = { json: 'escaped', hcl: 'escaped', ruby: 'escaped', xml: 'xml' };
  for (const places of Object.values(PLACES)) {
    for (const { as, file } of places) {
      for (const way of WAYS[as]) {
        for (const text of ORDINARY) {
          const written = file.replaceAll('§', () => way(text));
          assert.equal(hideInAddresses(written, { units: UNITS[as] }), written);
        }
      }
    }
  }
  for (const format of [undefined, { units: 'escaped' }, { units: 'xml' }, { variables: 'nginx' }]) for (const text of ORDINARY) assert.equal(hideInAddresses(text, format), text);
  for (const text of ['https://#{user}:#{token_for_the_mirror}@h.example.test/x', 'https://#{ENV["U"]}:#{ENV["T"]}@h.example.test/x', "token=ENV['T']", 'https://$(User):$(Token)@h.example.test/x', 'https://{$U}:{$T}@h.example.test', 'https://{env.U}:{env.T}@h.example.test', 'https://%s:%s@h.example.test/x', '(https://h.example.test/x?token=(hidden))']) assert.equal(hideInAddresses(text), text);
  assert.equal(hideInAddresses('https://h.example.test/x?token=$arg_token', { variables: 'nginx' }), 'https://h.example.test/x?token=$arg_token');
});

test('what is around a hidden password stays', () => {
  for (const [text, shown] of [
    ['see (https://bob:synthPass1@h.example.test/x), then', 'see (https://bob:(hidden)@h.example.test/x), then'],
    ['[https://h.example.test/x?token=synthPass1]', '[https://h.example.test/x?token=(hidden)]'],
    ['https://h.example.test?%74oken=synthPass1&email=a@b.example', 'https://h.example.test?%74oken=(hidden)&email=a@b.example'],
    ['https://john.doe:1234?synthPass1@h.example.test/x', 'https://john.doe:(hidden)@h.example.test/x'],
    ['https://u:synthPass1@[::1]:8080/@scope/name', 'https://u:(hidden)@[::1]:8080/@scope/name'],
    ['https://a.example.test/x,https://bob:synthPass1@h.example.test', 'https://a.example.test/x,https://bob:(hidden)@h.example.test'],
  ]) assert.equal(hideInAddresses(text), shown);
  assert.equal(hideInAddresses('"https:\\/\\/bob:a\\/\\/b@h.example.test\\/x"', { units: 'escaped' }), '"https:\\/\\/bob:(hidden)@h.example.test\\/x"');
  assert.equal(hideInAddresses('<a>https://bob:a&#47;b@h.example.test</a>', { units: 'xml' }), '<a>https://bob:(hidden)@h.example.test</a>');
});

test('an address continued on the next line, or in a credential id, is hidden whole', () => {
  for (const { doc } of [
    fromDockerfile('FROM a\nENV B=https://bob:synth\\\nPass1@h.example.test/x'),
    fromDockerfile('# escape=`\nFROM a\nENV B=https://bob:synth`\nPass1@h.example.test/x'),
    fromSystemd('[Service]\nSetCredential=id?token=synthPass1:data'),
  ]) assert.doesNotMatch(JSON.stringify(doc), /synth|Pass1/);
});

test('a hidden value is still counted, and an address with one is no link', () => {
  const env = fromDotenv('A=https://bob:synthPass1@h.example.test/x\n', undefined, { name: '.env.example' });
  assert.match(env.notices[0].fix, /^1 value /);
  for (const { doc } of [fromPodfile('source "https://h.example.test/x?token=synthPass1"'), fromComposer('{"homepage":"https://h.example.test/x?token=synthPass1","require":{}}')]) {
    assert.match(JSON.stringify(doc), /token=\(hidden\)/);
    assert.doesNotMatch(JSON.stringify(doc), /"href"/);
  }
});

test('a value whose name is an address stays hidden when the word that said so is hidden too', () => {
  const name = 'https://bob:myTOKENpw1@h.example.test/x';
  for (const { doc } of [
    fromComposer(JSON.stringify({ require: {}, scripts: { [name]: 'VALUE' } })), fromPodfile(`pod "a", :x => { "${name}" => "VALUE" }`),
    fromNginx(`http { server { listen 80; add_header ${name} VALUE; } }`), fromDockerfile('FROM a\nARG https://u:p@c@secret@h=VALUE'),
    fromSystemd('[Service]\nExecStart=/bin/a https://u:p@c@secret@h=VALUE'), fromSystemd('[Service]\nEnvironment=https://u:p@c@secret@h=VALUE'),
  ]) {
    assert.match(JSON.stringify(doc), /\(hidden\)|\(set\)/);
    assert.doesNotMatch(JSON.stringify(doc), /VALUE|TOKEN|secret/);
  }
});

test('large files and long runs of the signs in an address are read in linear time', () => {
  const nginx = (address) => `http { server { listen 80; location / { proxy_pass ${address}; } } }`;
  underBudget(100, () => fromNginx(nginx(`https://${'$aa'.repeat(10_000)}:x@h.example.test`)));
  const lines = (n, line) => Array.from({ length: n }, (_, i) => line(i)).join('\n');
  for (const text of [lines(20_000, (i) => `# note ${i}\ngem "g${i}", "~> ${i}"`), lines(12_000, (i) => `gem "g${i}" # https://u:pw${i}@h.example.test/${i}?token=t${i}`)]) {
    assert.ok(validate(underBudget(1000, () => fromGemfile(text)).doc).ok);
  }
  const RUNS = ['$aa', '$A', '${', '${a}', '#{a', '{', '{a}', '{{', '%A', '%s', '(hidden)', 'a@:', '@/', 'a:', 'a,', '://', ':///', '://[', '://h?a=@', '://a.b:1?x=', 'a://b:c//', '=a://', 'a=https://h?b=', 'https://a:b@h/x?token=q|', '&token=a', '\\\\', '\\u002f', '&#47;', 'a.', '?', '/?'];
  for (const format of [undefined, { units: 'escaped' }, { units: 'xml' }, { variables: 'nginx' }]) {
    for (const run of RUNS) {
      const long = run.repeat(Math.ceil(100_000 / run.length));
      underBudget(400, () => [`https://${long}:x@h.example.test`, `https://${long},://x@h`, `https://a:${long}/x@h`, `${long}://x@h?token=a`, `/?a=${long}`].forEach((text) => hideInAddresses(text, format)));
    }
  }
});

test('URL masking that cannot finish is a usage failure, not a throw (decision 0022)', () => {
  for (const read of [fromGemfile, fromBrewfile]) {
    assert.deepEqual(read(`# https://a:b@h/${'a'.repeat(2_000_001)}\n${read === fromGemfile ? 'gem' : 'brew'} "x"`), {
      doc: null, notices: [], failure: { kind: 'usage', message: 'URL masking could not finish' },
    });
  }
});
