// SPDX-License-Identifier: Apache-2.0
// fromPodfile reads a CocoaPods Podfile (podfile-import.js): a facts table, a heading and pods table per
// target nested under its abstract target, a source token hidden, hooks shown as code and other Ruby listed,
// never run; { } < > kept as text; and hostile files cut by the import's work meter under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fileRow, formatOf } from '../cli/import-formats.js';
import { RUNTIME, fromPodfile } from './podfile-import.js';

const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : n.children ? words(n.children) : n.value)).join('');
const short = (b) =>
  b.type === 'heading'
    ? `${'#'.repeat(b.level)} ${words(b.content)}`
    : b.type === 'table'
      ? [b.head, ...b.rows].map((r) => r.map(words).join(' | '))
      : b.type === 'list'
        ? b.items.map((i) => words(i.content))
        : b.type === 'code'
          ? `${b.lang}: ${b.value}`
          : words(b.content);

const FILE = `platform :ios, '13.0'
source 'https://github.com/CocoaPods/Specs.git'
source 'https://ci:ghp_s3cretToken@git.example.com/acme/specs.git'
use_frameworks!

abstract_target 'Shared' do
  pod 'Alamofire', '~> 5.8' # networking
  target 'App' do
    # Images.
    pod 'Kingfisher', '>= 7.0', '< 8.0'
    pod 'MyKit', :path => '../MyKit'
  end
  target 'AppTests' do
    inherit! :search_paths
    pod 'Quick', :git => 'https://github.com/Quick/Quick.git', :branch => 'main'
    pod 'Firebase', :subspecs => ['Analytics', 'Crashlytics'],
      :configurations => ['Debug']
  end
end

if ENV['CI']
  pod 'Fastlane'
end

post_install do |installer|
  installer.pods_project.targets.each do |t|
    t.build_configurations.each { |c| c.build_settings['API_KEY'] = 'abc123' }
  end
end
`;

test('a Podfile imports to facts and per-target pods tables; the token is hidden, the hook shown and other Ruby listed, never run', () => {
  const { doc, notices } = fromPodfile(FILE, undefined, { title: 'Podfile' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Podfile');
  const HEAD = 'Pod | Constraint | Source | Subspecs | Note';
  assert.deepEqual(doc.blocks.map(short), [
    ['Setting | Value', 'Platform | ios 13.0', 'Source | [https://github.com/CocoaPods/Specs.git](https://github.com/CocoaPods/Specs.git)', 'Source | [https://(hidden)@git.example.com/acme/specs.git](https://git.example.com/acme/specs.git)', '`use_frameworks!` | '],
    '## Shared (abstract target)',
    [HEAD, '`Alamofire` | ~> 5.8 |  |  | networking'],
    '### App',
    [HEAD, '`Kingfisher` | >= 7.0, < 8.0 |  |  | Images.', '`MyKit` |  | path: ../MyKit |  | '],
    '### AppTests',
    'Settings: `inherit! search_paths`',
    [HEAD, '`Quick` |  | git: [https://github.com/Quick/Quick.git](https://github.com/Quick/Quick.git) branch: main |  | ', '`Firebase` |  |  | Analytics, Crashlytics | configurations: Debug'],
    '## Install hooks',
    '`post_install`: shown as written, never run.',
    "ruby: post_install do |installer|\n  installer.pods_project.targets.each do |t|\n    t.build_configurations.each { |c| c.build_settings['API_KEY'] = (hidden) }\n  end\nend",
    '## Evaluated at runtime',
    'These lines use Ruby beyond the Podfile words. They were not run, so what they would add is not in the tables above.',
    ["`if ENV['CI']`", "`pod 'Fastlane'`", '`end`'],
  ]);
  assert.ok(!JSON.stringify(doc).includes('s3cretToken') && !JSON.stringify(doc).includes('abc123'));
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[RUNTIME, 21]]);
  // *.podfile is taken by its ending; a file named Podfile by --from podfile, titled by its name.
  assert.equal(formatOf('ios/app.podfile', '')?.id, 'podfile');
  assert.equal(fileRow('podfile').read("pod 'A'", { name: 'ios/Podfile' }).doc.title, 'Podfile');
});

test('{ } < > in names, constraints and notes stay text, and "#{…}" is runtime code', () => {
  const { doc } = fromPodfile('# Use <script>alert(1)</script> {{ x }}\npod "<b>{v}</b>", "~> {1}", :configurations => ["<i>"]\npod "a#{b}"\n');
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short).slice(0, 2), ['## All targets', ['Pod | Constraint | Source | Subspecs | Note', '`<b>{v}</b>` | ~> {1} |  |  | Use <script>alert(1)</script> {{ x }}; configurations: <i>']]);
  assert.deepEqual(short(doc.blocks.at(-1)), ['`pod "a#{b}"`']);
  for (const b of doc.blocks) for (const n of JSON.stringify(b).match(/"type":"\w+"/g)) assert.ok(['"type":"text"', '"type":"code"', `"type":"${b.type}"`].includes(n), n);
});

test('100,000 pod lines, 20,000 nested target blocks and an unclosed do of 1 MB end with the budget notice, each under 1 s', () => {
  const CASES = {
    pods: Array.from({ length: 100_000 }, (_, i) => `pod 'P${i}', '~> 1.${i}'`).join('\n'),
    nested: Array.from({ length: 20_000 }, (_, i) => `target 'T${i}' do`).join('\n'),
    unclosed: `post_install do |installer|\n${'  puts "x"\n'.repeat(100_000)}`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromPodfile(text, { budget: 200_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this Podfile was not read: the import's work budget ran out.", name);
    // Under the default budget each is read to its end, still under 1 s.
    assert.ok(validate(underBudget(1000, () => fromPodfile(text)).doc).ok, name);
  }
});
