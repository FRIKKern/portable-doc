// SPDX-License-Identifier: Apache-2.0
// fromGemfile reads a Ruby Gemfile (gemfile-import.js): a facts table, a table per group with constraints,
// platforms, require, source and notes; a source's token hidden; other Ruby listed as runtime code and never run;
// { } < > kept as text; and hostile files cut by the import's work meter under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fileRow, formatOf } from '../cli/import-formats.js';
import { RUNTIME, fromGemfile } from './gemfile-import.js';

const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : n.children ? words(n.children) : n.value)).join('');
const short = (b) =>
  b.type === 'heading' ? `## ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => words(i.content)) : words(b.content);
const HEAD = 'Gem | Constraint | Platforms | Require | Source | Note';

const FILE = `source "https://ci:s3cretToken@gems.example.com"
source 'https://rubygems.org'
ruby '3.2.2'
gemspec path: 'engine'

# The web framework.
gem 'rails', '~> 7.1', '>= 7.1.2'
gem 'pg', require: false # the database
gem 'kaminari', git: 'https://github.com/kaminari/kaminari.git', branch: 'main'
gem 'local_lib', path: '../local_lib'
gem 'rspec-rails', github: 'rspec/rspec-rails',
  group: :test

group :development, :test do
  gem 'debug', platforms: %i[ mri windows ]
  platforms :jruby do
    gem 'jdbc'
  end
  group :test do
    gem 'capybara', '>= 3'
  end
end

if ENV['CI']
  gem 'simplecov'
end
gem 'x' if RUBY_VERSION > '3'
`;

test('a Gemfile imports to a facts table and a table per group; the token is hidden and other Ruby is listed, never run', () => {
  const { doc, notices } = fromGemfile(FILE, undefined, { title: 'Gemfile' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Gemfile');
  assert.deepEqual(doc.blocks.map(short), [
    [
      'Fact | Value',
      'Sources | [https://gems.example.com](https://gems.example.com) (credentials hidden), [https://rubygems.org](https://rubygems.org)',
      'Ruby version | 3.2.2',
      'Gemspec | yes (path: engine)',
    ],
    '## Gems',
    [
      HEAD,
      '`rails` | ~> 7.1, >= 7.1.2 |  |  |  | The web framework.',
      '`pg` |  |  | false |  | the database',
      '`kaminari` |  |  |  | git: [https://github.com/kaminari/kaminari.git](https://github.com/kaminari/kaminari.git) (branch: main) | ',
      '`local_lib` |  |  |  | path: ../local_lib | ',
    ],
    '## Group: test',
    [HEAD, '`rspec-rails` |  |  |  | github: rspec/rspec-rails | '],
    '## Group: development, test',
    [HEAD, '`debug` |  | mri, windows |  |  | ', '`jdbc` |  | jruby |  |  | ', '`capybara` | >= 3 |  |  |  | '],
    '## Evaluated at runtime',
    'These lines use Ruby beyond the Gemfile words. They were not run, so the gems they would add are not in the tables above.',
    ["`if ENV['CI']`", "`gem 'simplecov'`", '`end`', "`gem 'x' if RUBY_VERSION > '3'`"],
  ]);
  assert.ok(!JSON.stringify(doc).includes('s3cretToken'));
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[RUNTIME, 24]]);
  // *.gemfile is taken by its ending; a file named Gemfile by --from gemfile, titled by its name.
  assert.equal(formatOf('app/deps.gemfile', '')?.id, 'gemfile');
  assert.equal(fileRow('gemfile').read('gem "rails"', { name: 'app/Gemfile' }).doc.title, 'Gemfile');
});

test('{ } < > in names, constraints and notes stay text, and "#{…}" is runtime code', () => {
  const { doc } = fromGemfile('# Use <script>alert(1)</script> {{ x }}\ngem "<b>{v}</b>", "<i>"\ngem "a#{b}"\n');
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short).slice(0, 2), ['## Gems', [HEAD, '`<b>{v}</b>` | <i> |  |  |  | Use <script>alert(1)</script> {{ x }}']]);
  assert.deepEqual(short(doc.blocks.at(-1)), ['`gem "a#{b}"`']);
  for (const b of doc.blocks) for (const n of JSON.stringify(b).match(/"type":"\w+"/g)) assert.ok(['"type":"text"', '"type":"code"', `"type":"${b.type}"`].includes(n), n);
});

test('100,000 gems, 20,000 nested groups, an unclosed do of 1 MB and a 5 MB string end with the budget notice, each under 1 s', () => {
  const CASES = {
    gems: Array.from({ length: 100_000 }, (_, i) => `gem "g${i}", "~> 1.${i}", require: false`).join('\n'),
    nested: `${Array.from({ length: 20_000 }, (_, i) => `group :g${i} do`).join('\n')}\ngem "x"\n${'end\n'.repeat(20_000)}`,
    unclosed: `group :a do\n${'gem "y"\n'.repeat(131_072)}`,
    string: `gem "${'x'.repeat(5_000_000)}"\n`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromGemfile(text, { budget: 200_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this Gemfile was not read: the import's work budget ran out.", name);
    // Under the default budget each ends under 1 s too.
    underBudget(1000, () => fromGemfile(text));
  }
});
