// SPDX-License-Identifier: Apache-2.0
// fromGemfile reads a Ruby Gemfile (gemfile-import.js): a facts table and a table per group, a source's user
// and password hidden, git and path gems shown and never read, other Ruby listed as runtime code and never
// run; { } < > kept as text; and hostile files cut by the import's work meter under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fileRow, formatOf } from '../cli/import-formats.js';
import { RUNTIME, fromGemfile } from './gemfile-import.js';

const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : n.children ? words(n.children) : n.value)).join('');
const short = (b) =>
  b.type === 'heading' ? `## ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => words(i.content)) : words(b.content);

const FILE = `# Gems for the shop.
source "https://bot:s3cretToken@gems.example.com/private"
source 'https://rubygems.org'
ruby '3.3.0'

gemspec

gem 'rails', '~> 7.1', '>= 7.1.2'
# The database.
gem 'pg', '>= 1.1'
gem 'bootsnap', require: false # boots faster
gem 'kaminari', git: 'https://github.com/kaminari/kaminari.git', branch: 'main'
gem 'shop_core', path: '../shop_core'
gem 'tzinfo-data',
  platforms: [:windows, :jruby]

group :development, :test do
  gem 'rspec-rails', '~> 6.0'
  platforms :mri do
    gem 'byebug'
  end
end

group :test do
  gem 'capybara', github: 'teamcapybara/capybara', tag: 'v3.40.0'
end

if ENV['CI']
  gem 'simplecov'
end
version = File.read('.gem-version')
`;

test('a Gemfile imports to a facts table and a table per group; the token is hidden, no path is read and other Ruby is listed, never run', () => {
  const { doc, notices } = fromGemfile(FILE, undefined, { title: 'Gemfile' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Gemfile');
  const head = 'Gem | Constraint | Platforms | Require | Source | Note';
  assert.deepEqual(doc.blocks.map(short), [
    [
      'Field | Value',
      'Sources | [https://gems.example.com/private](https://gems.example.com/private) (user and password hidden), [https://rubygems.org](https://rubygems.org)',
      'Ruby version | 3.3.0',
      'Gemspec | yes',
    ],
    '## Default gems',
    [
      head,
      '`rails` | ~> 7.1, >= 7.1.2 |  |  |  | ',
      '`pg` | >= 1.1 |  |  |  | The database.',
      '`bootsnap` |  |  | false |  | boots faster',
      '`kaminari` |  |  |  | git [https://github.com/kaminari/kaminari.git](https://github.com/kaminari/kaminari.git) (branch main) | ',
      '`shop_core` |  |  |  | path ../shop_core | ',
      '`tzinfo-data` |  | windows, jruby |  |  | ',
    ],
    '## Groups development, test',
    [head, '`rspec-rails` | ~> 6.0 |  |  |  | ', '`byebug` |  | mri |  |  | '],
    '## Group test',
    [head, '`capybara` |  |  |  | GitHub teamcapybara/capybara (tag v3.40.0) | '],
    '## Evaluated at runtime',
    'These lines use Ruby beyond the Gemfile words. They were not run, so the gems they would add are not in the tables above.',
    ["`if ENV['CI']`", "`gem 'simplecov'`", '`end`', "`version = File.read('.gem-version')`"],
  ]);
  assert.ok(!JSON.stringify(doc).includes('s3cretToken'));
  assert.ok(!JSON.stringify(doc).includes('bot:'));
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[RUNTIME, 28]]);
  // *.gemfile is taken by its ending; a file named Gemfile by --from gemfile, titled by its name.
  assert.equal(formatOf('shop/app.gemfile', '')?.id, 'gemfile');
  assert.equal(fileRow('gemfile').read("gem 'rails'", { name: 'shop/Gemfile' }).doc.title, 'Gemfile');
});

test('{ } < > in names, constraints, options and notes stay text, and "#{…}" is runtime code', () => {
  const { doc } = fromGemfile('# Use <script>alert(1)</script> {{ x }}\ngem "<b>{v}</b>", "< 2", require: "<i>"\ngem "a#{b}"\n');
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short).slice(0, 2), ['## Default gems', ['Gem | Constraint | Platforms | Require | Source | Note', '`<b>{v}</b>` | < 2 |  | <i> |  | Use <script>alert(1)</script> {{ x }}']]);
  assert.deepEqual(short(doc.blocks.at(-1)), ['`gem "a#{b}"`']);
  for (const b of doc.blocks) for (const n of JSON.stringify(b).match(/"type":"\w+"/g)) assert.ok(['"type":"text"', '"type":"code"', `"type":"${b.type}"`].includes(n), n);
});

test('a git source with user and password inside an if block is listed as runtime code with them left out', () => {
  const { doc } = fromGemfile("if ENV['PRIVATE']\n  gem 'acme', git: 'https://bot:s3cret@git.example.com/acme.git'\nend\n");
  assert.ok(validate(doc).ok);
  assert.ok(!JSON.stringify(doc).includes('s3cret'));
  assert.deepEqual(short(doc.blocks.at(-1)), ["`if ENV['PRIVATE']`", "`gem 'acme', git: 'https://git.example.com/acme.git'`", '`end`']);
});

test('100,000 gem lines, 20,000 nested group blocks, an unclosed do of 1 MB and a 5 MB string end with the budget notice, each under 1 s', () => {
  const CASES = {
    gems: Array.from({ length: 100_000 }, (_, i) => `gem "g${i}", "~> 1.${i}"`).join('\n'),
    nested: `${Array.from({ length: 20_000 }, (_, i) => `group :g${i} do`).join('\n')}\ngem "x"\n${'end\n'.repeat(20_000)}`,
    unclosed: `group :a do\n${'gem "y"\n'.repeat(131_072)}`,
    string: `gem "${'x'.repeat(5_000_000)}"\n`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromGemfile(text, { budget: 200_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this Gemfile was not read: the import's work budget ran out.", name);
    // Under the default budget each ends too, still under 1 s.
    assert.ok(validate(underBudget(1000, () => fromGemfile(text)).doc).ok, name);
  }
});
