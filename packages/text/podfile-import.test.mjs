// SPDX-License-Identifier: Apache-2.0
// fromPodfile reads a CocoaPods Podfile (podfile-import.js): a facts table, a heading and pods table per target
// nested under its abstract target, a source's token hidden, hooks shown as code and other Ruby listed, never
// run; { } < > kept as text; and hostile files cut by the import's work meter under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fileRow, formatOf } from '../cli/import-formats.js';
import { RUNTIME, fromPodfile } from './podfile-import.js';

const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : n.children ? words(n.children) : n.value)).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => words(i.content)) : b.type === 'code' ? b.value : words(b.content);

const FILE = `# The app's pods.

platform :ios, '15.0'
source 'https://cdn.cocoapods.org/'
source 'https://ci-bot:ghp_s3cretToken@github.com/acme/Specs.git'
use_frameworks! :linkage => :static

abstract_target 'Shared' do
  pod 'Alamofire', '~> 5.8'
  # Images.
  pod 'Kingfisher', '>= 7.0', '< 8.0'

  target 'App' do
    pod 'Firebase', :subspecs => ['Analytics', 'Crashlytics'], :configurations => ['Release']
    pod 'Core', :path => '../Core' # local
    pod 'Charts', :git => 'https://github.com/danielgindi/Charts.git', :tag => 'v5.0.0'
  end

  target 'AppTests' do
    inherit! :search_paths
    pod 'Quick',
      '~> 7.0'
  end
end

if ENV['CI']
  pod 'Flipper'
end
API_TOKEN = 'abc123'

post_install do |installer|
  installer.pods_project.targets.each do |t|
    t.build_configurations.each { |c| c.build_settings['SWIFT_VERSION'] = '5.0' }
  end
end
`;

test('a Podfile imports to facts, nested targets with pods tables, hooks as code and other Ruby listed; the token is hidden', () => {
  const { doc, notices } = fromPodfile(FILE, undefined, { title: 'Podfile' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Podfile');
  assert.deepEqual(doc.blocks.map(short), [
    "The app's pods.",
    ['Fact | Value', 'Platform | ios 15.0', 'Source | [https://cdn.cocoapods.org/](https://cdn.cocoapods.org/)', 'Source | [https://(hidden)@github.com/acme/Specs.git](https://github.com/acme/Specs.git)', 'Flag | use_frameworks! linkage: static'],
    '## Shared (abstract target)',
    ['Pod | Constraint | Source | Subspecs | Note', '`Alamofire` | ~> 5.8 |  |  | ', '`Kingfisher` | >= 7.0, < 8.0 |  |  | Images.'],
    '### App',
    [
      'Pod | Constraint | Source | Subspecs | Note',
      '`Firebase` |  |  | Analytics, Crashlytics | configurations: Release',
      '`Core` |  | path: ../Core |  | local',
      '`Charts` |  | git: [https://github.com/danielgindi/Charts.git](https://github.com/danielgindi/Charts.git); tag: v5.0.0 |  | ',
    ],
    '### AppTests',
    'Settings: inherit! search_paths',
    ['Pod | Constraint | Source | Subspecs | Note', '`Quick` | ~> 7.0 |  |  | '],
    '## Install hooks',
    '`post_install` runs Ruby while pods install; shown as written, never run.',
    "post_install do |installer|\n  installer.pods_project.targets.each do |t|\n    t.build_configurations.each { |c| c.build_settings['SWIFT_VERSION'] = '5.0' }\n  end\nend",
    '## Evaluated at runtime',
    'These lines use Ruby beyond the Podfile words. They were not run, so what they would add is not in the tables above.',
    ["`if ENV['CI']`", "`pod 'Flipper'`", '`end`', "`API_TOKEN = '(hidden)'`"],
  ]);
  assert.ok(!JSON.stringify(doc).includes('s3cretToken'));
  assert.ok(!JSON.stringify(doc).includes('ci-bot'));
  assert.ok(!JSON.stringify(doc).includes('abc123'));
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[RUNTIME, 26]]);
  // *.podfile is taken by its ending; a file named Podfile by --from podfile, titled by its name.
  assert.equal(formatOf('ios/app.podfile', '')?.id, 'podfile');
  assert.equal(fileRow('podfile').read("pod 'X'", { name: 'ios/Podfile' }).doc.title, 'Podfile');
});

test('{ } < > in names, constraints and notes stay text', () => {
  const { doc } = fromPodfile("target '<App>' do\n  # Use <script>alert(1)</script> {{ x }}\n  pod '<b>{v}</b>', '< 2', :configurations => ['{Debug}']\nend\n");
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), ['## <App>', ['Pod | Constraint | Source | Subspecs | Note', '`<b>{v}</b>` | < 2 |  |  | configurations: {Debug}; Use <script>alert(1)</script> {{ x }}']]);
  for (const b of doc.blocks) for (const n of JSON.stringify(b).match(/"type":"\w+"/g)) assert.ok(['"type":"text"', '"type":"code"', `"type":"${b.type}"`].includes(n), n);
});

test('100,000 pod lines, 20,000 nested targets and an unclosed do of 1 MB end with the budget notice, each under 1 s', () => {
  const CASES = {
    pods: Array.from({ length: 100_000 }, (_, i) => `pod 'P${i}', '~> 1.${i}'`).join('\n'),
    nested: Array.from({ length: 20_000 }, (_, i) => `target 'T${i}' do`).join('\n'),
    unclosed: `post_install do |i|\n${'  x = 1\n'.repeat(131_072)}`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromPodfile(text, { budget: 200_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this Podfile was not read: the import's work budget ran out.", name);
    // Under the default budget each is read to its end, still under 1 s.
    underBudget(1000, () => fromPodfile(text));
  }
});
