// SPDX-License-Identifier: Apache-2.0
// fromPodfile reads a CocoaPods Podfile (podfile-import.js): a facts table and per target a heading and a pods
// table, nested under abstract targets; a source's token hidden; git and path pods shown and never read; hooks
// shown as code and other Ruby listed, never run; { } < > kept as text; hostile files cut by the work meter under 1 s.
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
          ? b.value
          : words(b.content);

const FILE = `platform :ios, '15.0'
source 'https://bot:ghp_s3cretToken@git.example.com/acme/Specs.git'
source 'https://cdn.cocoapods.org/'
use_frameworks! :linkage => :static
inhibit_all_warnings!

abstract_target 'Shared' do
  pod 'Alamofire', '~> 5.8' # networking
  target 'ShopApp' do
    # Images.
    pod 'Kingfisher', '>= 7.0', '< 8.0'
    pod 'ShopCore', :path => '../ShopCore'
  end
  target 'ShopWidget' do
    platform :ios, '16.0'
    pod 'Lottie', :git => 'https://github.com/airbnb/lottie-ios.git', :branch => 'master'
    pod 'Firebase', :subspecs => ['Analytics', 'Crashlytics'],
      :configurations => ['Release']
    pod 'Keys', :api_key => 'k-123'
  end
end

if ENV['CI']
  pod 'SwiftLint'
end

post_install do |installer|
  installer.pods_project.targets.each do |t|
    t.build_configurations.each { |c| c.build_settings['API_TOKEN'] = 'abc123' }
  end
end
`;

test('a Podfile imports to a facts table and per target a pods table; the token is hidden, the hook shown and other Ruby listed, never run', () => {
  const { doc, notices } = fromPodfile(FILE, undefined, { title: 'Podfile' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'Podfile');
  const head = 'Pod | Constraint | Source | Subspecs | Note';
  assert.deepEqual(doc.blocks.map(short), [
    [
      'Field | Value',
      'Platform | ios 15.0',
      'Sources | https://(hidden)@git.example.com/acme/Specs.git, [https://cdn.cocoapods.org/](https://cdn.cocoapods.org/)',
      'Flags | use_frameworks! linkage: static, inhibit_all_warnings!',
    ],
    '## Abstract target Shared',
    [head, '`Alamofire` | ~> 5.8 |  |  | networking'],
    '### Target ShopApp',
    [head, '`Kingfisher` | >= 7.0, < 8.0 |  |  | Images.', '`ShopCore` |  | path ../ShopCore |  | '],
    '### Target ShopWidget',
    'Settings: platform ios 16.0',
    [
      head,
      '`Lottie` |  | git [https://github.com/airbnb/lottie-ios.git](https://github.com/airbnb/lottie-ios.git) (branch master) |  | ',
      '`Firebase` |  |  | Analytics, Crashlytics | configurations: Release',
      '`Keys` |  |  |  | api_key: (hidden)',
    ],
    '## post_install hook',
    'Shown as written; CocoaPods would run it, this import did not.',
    "post_install do |installer|\n  installer.pods_project.targets.each do |t|\n    t.build_configurations.each { |c| c.build_settings['API_TOKEN'] = '(hidden)' }\n  end\nend",
    '## Evaluated at runtime',
    'These lines use Ruby beyond the Podfile words. They were not run, so the pods they would add are not in the tables above.',
    ["`if ENV['CI']`", "`pod 'SwiftLint'`", '`end`'],
  ]);
  for (const secret of ['s3cretToken', 'bot:', 'k-123', 'abc123']) assert.ok(!JSON.stringify(doc).includes(secret), secret);
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[RUNTIME, 23]]);
  // *.podfile is taken by its ending; a file named Podfile by --from podfile, titled by its name.
  assert.equal(formatOf('ios/app.podfile', '')?.id, 'podfile');
  assert.equal(fileRow('podfile').read("pod 'A'", { name: 'ios/Podfile' }).doc.title, 'Podfile');
});

test('{ } < > in names, constraints, options, notes and targets stay text', () => {
  const { doc } = fromPodfile("target '<T>{x}' do\n  # Use <script>alert(1)</script> {{ x }}\n  pod '<b>{v}</b>', '< 2', :configurations => ['<i>']\nend\n");
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), ['## Target <T>{x}', ['Pod | Constraint | Source | Subspecs | Note', '`<b>{v}</b>` | < 2 |  |  | configurations: <i>; Use <script>alert(1)</script> {{ x }}']]);
  for (const b of doc.blocks) for (const n of JSON.stringify(b).match(/"type":"\w+"/g)) assert.ok(['"type":"text"', '"type":"code"', `"type":"${b.type}"`].includes(n), n);
});

test('100,000 pod lines, 20,000 nested target blocks, an unclosed do of 1 MB and a do with 1 MB of spaces end with the budget notice, each under 1 s', () => {
  const CASES = {
    pods: Array.from({ length: 100_000 }, (_, i) => `pod "P${i}", "~> 1.${i}"`).join('\n'),
    nested: `${Array.from({ length: 20_000 }, (_, i) => `target "T${i}" do`).join('\n')}\npod "x"\n${'end\n'.repeat(20_000)}`,
    unclosed: `target "A" do\n${'pod "y"\n'.repeat(131_072)}`,
    hook: `post_install do |i|\n${'  i.x\n'.repeat(174_763)}`,
    spaces: `target "A" do${' '.repeat(1_000_000)}x\n`.repeat(4),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromPodfile(text, { budget: 200_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this Podfile was not read: the import's work budget ran out.", name);
    // Under the default budget each ends too, still under 1 s.
    assert.ok(validate(underBudget(1000, () => fromPodfile(text)).doc).ok, name);
  }
});
