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

test('URLs with control characters or @ in passwords never become links and hide all userinfo, including target-level source', () => {
  const podfile = [
    'source "https://user\\t:tab_pass@git.example.com/acme/Specs.git"',
    "source 'https://user:p@ss_top@git.example.com/acme/Specs.git'",
    'source "ht\\ttps://cdn.cocoapods.org/"',
    "source 'https://example.com/pkg@1.0/Specs.git'",
    "target 'App' do",
    '  source "https://tuser\\t:tp@ss_tgt@git.example.com/target/Specs.git"',
    '  pod "TabGit", :git => "https://guser:gpass\\n@git.example.com/org/repo.git"',
    "  pod 'AtGit', :git => 'https://guser2:p@s@s_git@git.example.com/org/repo.git'",
    '  pod "SpecCtl", :podspec => "https://puser\\t:p@ss_spec@git.example.com/a.podspec?foo=@bar"',
    '  pod "CleanCtl", :git => "https://github.com/org/repo.git\\n"',
    'end',
  ].join('\n');
  const { doc } = fromPodfile(podfile);
  assert.ok(validate(doc).ok);
  const raw = JSON.stringify(doc);
  for (const leak of ['tab_pass', 'p@ss_top', 'ss_top', 'tuser', 'tp@ss_tgt', 'ss_tgt', 'guser', 'gpass', 'guser2', 's_git', 'puser', 'p@ss_spec', 'ss_spec']) {
    assert.ok(!raw.includes(leak), `leaked: ${leak}`);
  }
  const head = 'Pod | Constraint | Source | Subspecs | Note';
  assert.deepEqual(doc.blocks.map(short), [
    [
      'Field | Value',
      'Sources | https://(hidden)@git.example.com/acme/Specs.git, https://(hidden)@git.example.com/acme/Specs.git, https://cdn.cocoapods.org/, [https://example.com/pkg@1.0/Specs.git](https://example.com/pkg@1.0/Specs.git)',
    ],
    '## Target App',
    'Settings: source https://(hidden)@git.example.com/target/Specs.git',
    [
      head,
      '`TabGit` |  | git https://(hidden)@git.example.com/org/repo.git |  | ',
      '`AtGit` |  | git https://(hidden)@git.example.com/org/repo.git |  | ',
      '`SpecCtl` |  | podspec https://(hidden)@git.example.com/a.podspec?foo=@bar |  | ',
      '`CleanCtl` |  | git https://github.com/org/repo.git |  | ',
    ],
  ]);
  // Only the clean https://example.com/pkg@1.0/Specs.git URL is emitted as a link.
  const links = raw.match(/"type":"link"/g) ?? [];
  assert.equal(links.length, 1);
});

test('comments with apostrophes, multiple #, or trailing do do not misparse targets, pods, hooks, or runtime blocks', () => {
  const podfile = [
    "target 'App' do # don't touch",
    "  pod 'Alamofire', '~> 5.8' # don't do",
    "  pod 'Kingfisher' # first # don't do",
    "  target 'App#1' do # first # second",
    '    target "App\\"#2" do # don\'t',
    "      pod 'Nested'",
    '    end',
    '  end',
    'end',
    '',
    'post_install do |installer| # don\'t touch',
    '  # things to do',
    "  # another # comment to do",
    "  puts 'hi' # don't do",
    "  installer.pods_project.targets.each do |t| # don't touch # later",
    '    t.run',
    '  end',
    'end',
    '',
    "if ENV['CI'] # don't",
    '  # things to do',
    "  pod 'Skip' # don't do",
    "  items.each do |x| # don't touch # later",
    '    puts x',
    '  end',
    'end',
    '',
    "pod 'AfterAll'",
  ].join('\n');
  const { doc } = fromPodfile(podfile);
  assert.ok(validate(doc).ok);
  const head = 'Pod | Constraint | Source | Subspecs | Note';
  assert.deepEqual(doc.blocks.map(short), [
    '## Pods for every target',
    [head, '`AfterAll` |  |  |  | '],
    '## Target App',
    [head, "`Alamofire` | ~> 5.8 |  |  | don't do", "`Kingfisher` |  |  |  | first # don't do"],
    '### Target App#1',
    '#### Target App"#2',
    [head, '`Nested` |  |  |  | '],
    '## post_install hook',
    'Shown as written; CocoaPods would run it, this import did not.',
    [
      "post_install do |installer| # don't touch",
      '  # things to do',
      '  # another # comment to do',
      "  puts 'hi' # don't do",
      "  installer.pods_project.targets.each do |t| # don't touch # later",
      '    t.run',
      '  end',
      'end',
    ].join('\n'),
    '## Evaluated at runtime',
    'These lines use Ruby beyond the Podfile words. They were not run, so the pods they would add are not in the tables above.',
    [
      "`if ENV['CI'] # don't`",
      '`# things to do`',
      "`pod 'Skip' # don't do`",
      "`items.each do |x| # don't touch # later`",
      '`puts x`',
      '`end`',
      '`end`',
    ],
  ]);
});

test('quiet masks opposite and escaped quotes cleanly, and hash pod options mask SECRET-named keys', () => {
  const podfile = [
    "target 'App' do",
    "  pod 'Net', :headers => { :api_key => 'SUPER_SECRET_123', 'X-Auth-Token' => 'TOK_456', password: 'a, b_secret', :accept => 'application/json' }",
    "  pod 'Multi',",
    '    :headers => {',
    '      :client_secret => "MULTI_SECRET_789",',
    "      :env => 'prod'",
    '    }',
    'end',
    '',
    'API_TOKEN = "it\'s_super_secret"',
    'ACCESS_KEY = \'say "hi" single_secret\'',
    'SECRET_KEY = "esc\\"quoted_secret"',
    "DB_PASSWORD = 'esc\\'single_esc_secret'",
    "if ENV['CI']",
    "  pod 'Beta', :git => 'https://deploy:p@ss_rt@git.example.com/beta.git'",
    'end',
    '',
    'post_install do |installer|',
    '  c.build_settings[\'CLIENT_SECRET\'] = "it\'s_\\"escaped\\"_hook_secret"',
    'end',
  ].join('\n');
  const { doc } = fromPodfile(podfile);
  assert.ok(validate(doc).ok);
  const raw = JSON.stringify(doc);
  for (const leak of [
    'SUPER_SECRET_123',
    'TOK_456',
    'a, b_secret',
    'b_secret',
    'MULTI_SECRET_789',
    'super_secret',
    'single_secret',
    'quoted_secret',
    'single_esc_secret',
    'p@ss_rt',
    'ss_rt',
    'hook_secret',
  ]) {
    assert.ok(!raw.includes(leak), `leaked: ${leak}`);
  }
  const head = 'Pod | Constraint | Source | Subspecs | Note';
  assert.deepEqual(doc.blocks.map(short), [
    '## Target App',
    [
      head,
      '`Net` |  |  |  | headers: api_key: (hidden), X-Auth-Token: (hidden), password: (hidden), accept: application/json',
      '`Multi` |  |  |  | headers: client_secret: (hidden), env: prod',
    ],
    '## post_install hook',
    'Shown as written; CocoaPods would run it, this import did not.',
    'post_install do |installer|\n  c.build_settings[\'CLIENT_SECRET\'] = "(hidden)"\nend',
    '## Evaluated at runtime',
    'These lines use Ruby beyond the Podfile words. They were not run, so the pods they would add are not in the tables above.',
    [
      '`API_TOKEN = "(hidden)"`',
      "`ACCESS_KEY = '(hidden)'`",
      '`SECRET_KEY = "(hidden)"`',
      "`DB_PASSWORD = '(hidden)'`",
      "`if ENV['CI']`",
      "`pod 'Beta', :git => 'https://(hidden)@git.example.com/beta.git'`",
      '`end`',
    ],
  ]);
});

test('multiline pod fallback with blank lines does not emit empty runtime list items', () => {
  const { doc, notices } = fromPodfile("pod 'Foo',\n\n   \n  bar()\n");
  assert.ok(validate(doc).ok);
  const list = doc.blocks.find((b) => b.type === 'list');
  assert.ok(list);
  assert.deepEqual(short(list), ["`pod 'Foo',`", '`bar()`']);
  for (const item of list.items) assert.ok(item.content.length > 0);
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[RUNTIME, 1]]);
});

test('extra URL slashes, pod notes with @ passwords, and literal tab userinfo in runtime lines never leak credentials', () => {
  const podfile = [
    "source 'https:///bot:p@fixture_top@example.invalid/'",
    'source "https:/\\\\bot:p@fixture_bs@example.invalid/"',
    "target 'App' do",
    "  source 'https:///bot:p@fixture_tgt@example.invalid/'",
    '  # Mirror https://bot:p@fixture_lead@example.invalid/ for specs',
    "  pod 'LeadNote'",
    "  pod 'TrailNote' # See https://bot:p@fixture_trail@example.invalid/ and https:///bot:p@fixture_triple@example.invalid/",
    'end',
    "if ENV['CI']",
    "  pod 'TabQuoted', :git => \"https://bot\t:p@fixture_rt_tab@example.invalid/repo.git\"",
    "  # See https://bot\t:p@fixture_rt_note@example.invalid/docs",
    'end',
  ].join('\n');
  const { doc } = fromPodfile(podfile);
  assert.ok(validate(doc).ok);
  const raw = JSON.stringify(doc);
  for (const leak of ['fixture_top', 'fixture_bs', 'fixture_tgt', 'fixture_lead', 'fixture_trail', 'fixture_triple', 'fixture_rt_tab', 'fixture_rt_note', 'bot:']) {
    assert.ok(!raw.includes(leak), `leaked: ${leak}`);
  }
  assert.equal((raw.match(/"type":"link"/g) ?? []).length, 0);
  const head = 'Pod | Constraint | Source | Subspecs | Note';
  assert.deepEqual(doc.blocks.map(short), [
    ['Field | Value', 'Sources | https:///(hidden)@example.invalid/, https:/\\(hidden)@example.invalid/'],
    '## Target App',
    'Settings: source https:///(hidden)@example.invalid/',
    [
      head,
      '`LeadNote` |  |  |  | Mirror https://(hidden)@example.invalid/ for specs',
      '`TrailNote` |  |  |  | See https://(hidden)@example.invalid/ and https:///(hidden)@example.invalid/',
    ],
    '## Evaluated at runtime',
    'These lines use Ruby beyond the Podfile words. They were not run, so the pods they would add are not in the tables above.',
    [
      "`if ENV['CI']`",
      '`pod \'TabQuoted\', :git => "https://(hidden)@example.invalid/repo.git"`',
      '`# See https://(hidden)@example.invalid/docs`',
      '`end`',
    ],
  ]);
});

test('quiet masks >4096-char secrets, unterminated secrets, quoted hyphenated keys, and parenthesized pod fallbacks', () => {
  const longSecret = `${'a'.repeat(4090)}LONG_TAIL_LEAK`;
  assert.ok(longSecret.length > 4096);
  const podfile = [
    `API_TOKEN = "${longSecret}"`,
    'API_TOKEN = "unterminated_secret_tail',
    "settings['artifact-token-ios'] = 'fixture_bracket_tok'",
    "pod('MyPod', 'artifact-token-ios' => 'fixture_pod_arrow')",
    'pod("MyPod2", "artifact-token-ios": "fixture_pod_colon")',
    'API_TOKEN = %q(fixture_percent_tok)',
    "puts %q(don't touch); SECRET_KEY = 'fixture_after_pct'",
    "if line =~ /'/; ACCESS_KEY = 'fixture_after_regex'; end",
  ].join('\n');
  const { doc } = fromPodfile(podfile);
  assert.ok(validate(doc).ok);
  const raw = JSON.stringify(doc);
  for (const leak of [
    'LONG_TAIL_LEAK',
    'unterminated_secret_tail',
    'fixture_bracket_tok',
    'fixture_pod_arrow',
    'fixture_pod_colon',
    'fixture_percent_tok',
    'fixture_after_pct',
    'fixture_after_regex',
  ]) {
    assert.ok(!raw.includes(leak), `leaked: ${leak}`);
  }
  const list = doc.blocks.find((b) => b.type === 'list');
  assert.deepEqual(short(list), [
    '`API_TOKEN = "(hidden)"`',
    '`API_TOKEN = "(hidden)"`',
    "`settings['artifact-token-ios'] = '(hidden)'`",
    "`pod('MyPod', 'artifact-token-ios' => '(hidden)')`",
    '`pod("MyPod2", "artifact-token-ios": "(hidden)")`',
    '`API_TOKEN = "(hidden)"`',
    "`puts %q(don't touch); SECRET_KEY = '(hidden)'`",
    "`if line =~ /'/; ACCESS_KEY = '(hidden)'; end`",
  ]);
});

test('Ruby percent literals and regex literals containing # do not move pods across hook or conditional boundaries', () => {
  const podfile = [
    'post_install do |installer|',
    '  puts %q(literal do # text)',
    '  puts %Q{nested {do # text}}',
    '  puts %w[a #b do]',
    '  x = a / b / c # don\'t do',
    'end',
    "pod 'AfterHook'",
    '',
    "if ENV['CI']",
    "  ['#'].grep(/#/) do |line|",
    '    puts line',
    '  end',
    "  ['#'].grep(%r(#)i) do |line|",
    '    puts line',
    '  end',
    "  pod 'ConditionalOnly'",
    'end',
    "pod 'AfterConditional'",
  ].join('\n');
  const { doc } = fromPodfile(podfile);
  assert.ok(validate(doc).ok);
  const head = 'Pod | Constraint | Source | Subspecs | Note';
  assert.deepEqual(doc.blocks.map(short), [
    '## Pods for every target',
    [head, '`AfterHook` |  |  |  | ', '`AfterConditional` |  |  |  | '],
    '## post_install hook',
    'Shown as written; CocoaPods would run it, this import did not.',
    [
      'post_install do |installer|',
      '  puts %q(literal do # text)',
      '  puts %Q{nested {do # text}}',
      '  puts %w[a #b do]',
      "  x = a / b / c # don't do",
      'end',
    ].join('\n'),
    '## Evaluated at runtime',
    'These lines use Ruby beyond the Podfile words. They were not run, so the pods they would add are not in the tables above.',
    [
      "`if ENV['CI']`",
      "`['#'].grep(/#/) do |line|`",
      '`puts line`',
      '`end`',
      "`['#'].grep(%r(#)i) do |line|`",
      '`puts line`',
      '`end`',
      "`pod 'ConditionalOnly'`",
      '`end`',
    ],
  ]);
});

test('Ruby carriage-return escapes make source and pod addresses plain text', () => {
  const input = String.raw`source "https://example.invalid/specs\r"
source "https://bot:fixture_root\r@example.invalid/specs"
target 'App' do
  source "https://bot:fixture_target\r@example.invalid/specs"
  pod 'Git', :git => "https://example.invalid/repo\r"
  pod 'Spec', :podspec => "https://example.invalid/lib.podspec\r"
end`;
  const { doc } = fromPodfile(input);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), [
    ['Field | Value', 'Sources | https://example.invalid/specs, https://(hidden)@example.invalid/specs'],
    '## Target App',
    'Settings: source https://(hidden)@example.invalid/specs',
    [
      'Pod | Constraint | Source | Subspecs | Note',
      '`Git` |  | git https://example.invalid/repo |  | ',
      '`Spec` |  | podspec https://example.invalid/lib.podspec |  | ',
    ],
  ]);
});

test('quoted # inside interpolation does not hide a block opener from a trailing comment', () => {
  const input = [
    'post_install do |installer|',
    '  items.grep("#{ENV.fetch("#example")}") do |item| # don\'t touch # later',
    '    puts item',
    '  end',
    "  pod 'HookOnly'",
    'end',
    "pod 'AfterHook'",
    "if ENV['CI']",
    '  items.grep("#{ENV.fetch("#example")}") do |item| # don\'t touch # later',
    '    puts item',
    '  end',
    "  pod 'ConditionalOnly'",
    'end',
    "pod 'AfterConditional'",
  ];
  const { doc } = fromPodfile(input.join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.find((block) => block.type === 'table').rows.map((row) => words(row[0])), [
    '`AfterHook`',
    '`AfterConditional`',
  ]);
  assert.equal(doc.blocks.find((block) => block.type === 'code').value, input.slice(0, 6).join('\n'));
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), input.slice(7, 13).map((line) => '`' + line.trim() + '`'));
});

test('secret assignments and hash values hide an entire interpolated string', () => {
  const input = [
    'API_TOKEN = "#{ENV.fetch("TOKEN", "fixture_assignment")}"; puts "visible"',
    'post_install do |installer|',
    '  settings[\'CLIENT_SECRET\'] = "#{ENV.fetch("CLIENT", "fixture_hook")}"',
    'end',
    'pod "Net", :headers => { :api_key => "#{values.fetch("key", "fixture_hash")}", :accept => "application/json" }',
  ].join('\n');
  const { doc } = fromPodfile(input);
  assert.ok(validate(doc).ok);
  assert.equal(doc.blocks.find((block) => block.type === 'code').value, [
    'post_install do |installer|',
    '  settings[\'CLIENT_SECRET\'] = "(hidden)"',
    'end',
  ].join('\n'));
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), [
    '`API_TOKEN = "(hidden)"; puts "visible"`',
    '`pod "Net", :headers => { :api_key => "(hidden)", :accept => "application/json" }`',
  ]);
});

test('symbol and identifier keys in bracket assignments hide quoted and percent values', () => {
  const { doc } = fromPodfile([
    'post_install do |installer|',
    '  c.build_settings[:API_TOKEN] = "fixture_build"; puts "visible"',
    '  opts[:client_secret ] ||= %q(fixture_default)',
    '  ENV[API_TOKEN_KEY] &&= "fixture_update"',
    'end',
    'ENV[API_TOKEN_KEY] = "fixture_runtime"',
  ].join('\n'));
  assert.ok(validate(doc).ok);
  assert.equal(doc.blocks.find((block) => block.type === 'code').value, [
    'post_install do |installer|',
    '  c.build_settings[:API_TOKEN] = "(hidden)"; puts "visible"',
    '  opts[:client_secret ] ||= "(hidden)"',
    '  ENV[API_TOKEN_KEY] &&= "(hidden)"',
    'end',
  ].join('\n'));
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), ['`ENV[API_TOKEN_KEY] = "(hidden)"`']);
});

test('every URL in a pod option or source hides userinfo with @ and control characters', () => {
  const input = [
    String.raw`source "https://cdn.example.com/specs\nhttps://bot:p@fixture_source@example.invalid/specs"`,
    'pod "Array", :mirrors => [',
    '  "https://cdn.example.com", "https://bot:p@fixture_array@example.invalid/specs.git",',
    '  "see https://bot:p@fixture_element@example.invalid/specs.git",',
    '  "//bot:p@fixture_relative@example.invalid/specs.git"',
    ']',
    'pod "Many", :info => "https://cdn.example.com/ https://bot:p@fixture_many@example.invalid/specs.git"',
    String.raw`pod "Newline", :info => "see https://bot:fixture_lf\n@example.invalid/specs.git"`,
    String.raw`pod "Return", :info => "see https://bot:fixture_cr\r@example.invalid/specs.git"`,
    '# see https://bot:fixture_comment\r@example.invalid/specs.git',
    'pod "Comment"',
    'puts "see https://bot:fixture_runtime\r@example.invalid/specs.git"',
  ].join('\n');
  const { doc } = fromPodfile(input);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), [
    ['Field | Value', 'Sources | https://cdn.example.com/specs https://(hidden)@example.invalid/specs'],
    '## Pods for every target',
    [
      'Pod | Constraint | Source | Subspecs | Note',
      '`Array` |  |  |  | mirrors: https://cdn.example.com, https://(hidden)@example.invalid/specs.git, see https://(hidden)@example.invalid/specs.git, //(hidden)@example.invalid/specs.git',
      '`Many` |  |  |  | info: https://cdn.example.com/ https://(hidden)@example.invalid/specs.git',
      '`Newline` |  |  |  | info: see https://(hidden)@example.invalid/specs.git',
      '`Return` |  |  |  | info: see https://(hidden)@example.invalid/specs.git',
      '`Comment` |  |  |  | see https://(hidden)@example.invalid/specs.git',
    ],
    '## Evaluated at runtime',
    'These lines use Ruby beyond the Podfile words. They were not run, so the pods they would add are not in the tables above.',
    ['`puts "see https://(hidden)@example.invalid/specs.git"`'],
  ]);
});

test('embedded HTTP URLs with one slash or backslash hide userinfo in options, notes and runtime strings', () => {
  const prefixes = [
    ['https:/', 'https:/'],
    ['http:/', 'http:/'],
    ['https:\\', 'https:\\'],
    ['http:\\', 'http:\\'],
    ['ht\ttps:/', 'https:/'],
    ['http\rs:\t/', 'https:/'],
  ];
  for (const [prefix, expected] of prefixes) {
    const url = `${prefix}bot:v@example.invalid/specs`;
    const safe = `${expected}(hidden)@example.invalid/specs`;
    const { doc } = fromPodfile([
      `# see ${url}`,
      `pod "A", :info => "see ${url.replaceAll('\\', '\\\\')}"`,
      `puts "see ${url}"`,
    ].join('\n'));
    assert.ok(validate(doc).ok);
    assert.equal(words(doc.blocks.find((block) => block.type === 'table').rows[0][4]), `info: see ${safe}; see ${safe}`, JSON.stringify(prefix));
    assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), [`\`puts "see ${safe}"\``], JSON.stringify(prefix));
  }
  const { doc } = fromPodfile(String.raw`pod "A", :info => "see ht\ntps:/bot:v@example.invalid/specs"`);
  assert.equal(words(doc.blocks.find((block) => block.type === 'table').rows[0][4]), 'info: see https:/(hidden)@example.invalid/specs');
});

test('Ruby interpolation skips nested regex and percent literals and masks the full assignment', () => {
  const literals = [
    '"#{x.sub(/}/, "fixture_regex")}"',
    '"#{x.sub(%q(}), "fixture_percent")}"',
    ...['Q', 'W', 'I', 'x', 'r', ''].map((kind) => `%${kind}(#{")"}_fixture_interpolation)`),
  ];
  const { doc } = fromPodfile(literals.map((literal) => `API_TOKEN = ${literal}; puts "visible"`).join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), literals.map(() => '`API_TOKEN = "(hidden)"; puts "visible"`'));
});

test('Ruby literals inside interpolation keep nested do/end pairs inside their hook', () => {
  for (const literal of ['"#{x.sub(/}/, "#")}"', '"#{x.sub(%q(}), "#")}"', '%Q(#{")"} #)']) {
    const hook = [
      'post_install do |installer|',
      `  items.grep(${literal}) do |item|`,
      '    puts item',
      '  end',
      '  pod "HookOnly"',
      'end',
    ].join('\n');
    const { doc } = fromPodfile(hook + '\npod "Outside"');
    assert.ok(validate(doc).ok);
    assert.equal(doc.blocks.find((block) => block.type === 'code').value, hook);
    assert.deepEqual(doc.blocks.find((block) => block.type === 'table').rows.map((row) => words(row[0])), ['`Outside`']);
  }
});

test('long URL control runs and deeply nested Ruby literals stay within the import work and CPU budgets', () => {
  const nested = '"#{'.repeat(30_000) + '%Q(#{/}/})' + '}"'.repeat(30_000);
  const url = 'https://bot:' + '\r'.repeat(150_000) + 'p@fixture_tail@example.invalid/specs';
  const almostUrl = 'http' + '\r'.repeat(150_000) + 'broken';
  const input = `API_TOKEN = ${nested}; puts "visible"\n# ${url}\n# ${almostUrl}\npod "App"`;
  const { doc, notices } = underBudget(1000, () => fromPodfile(input));
  assert.ok(validate(doc).ok);
  assert.deepEqual(notices.map((notice) => notice.code), [RUNTIME]);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), ['`API_TOKEN = "(hidden)"; puts "visible"`']);
  assert.equal(words(doc.blocks.find((block) => block.type === 'table').rows[0][4]), 'https://(hidden)@example.invalid/specs http broken');
  const cut = underBudget(1000, () => fromPodfile(input, { budget: 100_000 }));
  assert.deepEqual(cut.notices.map(({ code, line }) => [code, line]), [['import_work_spent', 1]]);
});

test('protocol-relative URL credentials use the last @ across Podfile output', () => {
  const input = [
    String.raw`source "https://cdn.example.com\n//bot:p@synth_rel_src@example.invalid/specs"`,
    'pod "Option", :info => "see //bot:p@synth_rel_opt@example.invalid/specs"',
    '# see //bot:p@synth_rel_note@example.invalid/specs',
    'pod "Note"',
    String.raw`pod "Tab", :info => "see //bot\t:synth_rel_tab@example.invalid/specs"`,
    'pod "Path", :path => "/foo//bar"',
    'puts "https://cdn.example.com/ //bot:p@synth_rt_multi@example.invalid/specs"',
    'u = %q(//bot:p@synth_rel_pct@example.invalid/specs)',
    'puts "https://bot:space synth_rt_space@example.invalid/specs"',
  ].join('\n');
  const { doc } = fromPodfile(input);
  assert.ok(validate(doc).ok);
  const [facts, pods] = doc.blocks.filter((block) => block.type === 'table');
  assert.equal(words(facts.rows[0][1]), 'https://cdn.example.com//(hidden)@example.invalid/specs');
  assert.deepEqual(pods.rows.map((row) => row.map(words).filter(Boolean).slice(1)), [
    ['info: see //(hidden)@example.invalid/specs'],
    ['see //(hidden)@example.invalid/specs'],
    ['info: see //(hidden)@example.invalid/specs'],
    ['path /foo//bar'],
  ]);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), [
    '`puts "https://cdn.example.com/ //(hidden)@example.invalid/specs"`',
    '`u = %q(//(hidden)@example.invalid/specs)`',
    '`puts "https://(hidden)@example.invalid/specs"`',
  ]);
});

test('secret keys hide values in chained index assignments, updates and arrays', () => {
  const input = [
    "c.build_settings['API_TOKEN'][0] = 'synth_index'",
    "c.build_settings[:API_TOKEN][:prod] = 'synth_symbol'",
    "c.build_settings[:API_TOKEN][mapping.fetch(']')][[0, 1]] += %q(synth_nested_index)",
    "c.build_settings[:API_TOKEN] += 'synth_update'",
    "c.build_settings[:API_TOKEN] = ['$(inherited)', 'synth_arr_val']; puts 'visible'",
    'pod "App", :headers => { :api_tokens => ["synth_arr_in_hash", ["synth_nested_arr"]], :accept => "visible" }',
    'pod "Multi", :headers => { :api_tokens => [',
    '  "synth_multiline", wrap(["synth_expression"]),',
    '], :accept => "visible" }',
    "puts 'visible' # API_TOKEN = 'synth_comment'",
  ];
  const { doc } = fromPodfile(input.join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), [
    "`c.build_settings['API_TOKEN'][0] = '(hidden)'`",
    "`c.build_settings[:API_TOKEN][:prod] = '(hidden)'`",
    '`c.build_settings[:API_TOKEN][mapping.fetch(\']\')][[0, 1]] += "(hidden)"`',
    "`c.build_settings[:API_TOKEN] += '(hidden)'`",
    "`c.build_settings[:API_TOKEN] = ['(hidden)', '(hidden)']; puts 'visible'`",
    '`pod "App", :headers => { :api_tokens => ["(hidden)", ["(hidden)"]], :accept => "visible" }`',
    '`pod "Multi", :headers => { :api_tokens => [`',
    '`"(hidden)", "(hidden)",`',
    '`], :accept => "visible" }`',
    "`puts 'visible' # API_TOKEN = '(hidden)'`",
  ]);
});

test('a colon after a secret identifier with whitespace or an indexer still works as a ternary separator', () => {
  const lines = [
    "x = flag ? c.build_settings[:API_TOKEN] : 'fallback'",
    "y = flag ? API_TOKEN : 'fallback'",
    "z = flag ? c.build_settings[:API_TOKEN]: 'fallback'",
    "opts = { api_token: 'synth_label', info: 'visible' }",
  ];
  const { doc } = fromPodfile(lines.join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), [
    ...lines.slice(0, 3).map((line) => '`' + line + '`'),
    "`opts = { api_token: '(hidden)', info: 'visible' }`",
  ]);
});

test('Ruby character literals leave later secret assignments aligned', () => {
  const chars = ["?'", '?"', '?#', String.raw`?\'`];
  const { doc } = fromPodfile(chars.map((char) => `c = ${char}; API_TOKEN = 'synth_after_char'; puts "visible"`).join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), chars.map((char) => `\`c = ${char}; API_TOKEN = '(hidden)'; puts "visible"\``));
});

test('division inside Ruby interpolation leaves following code and nested blocks aligned', () => {
  const hook = [
    'post_install do |installer|',
    '  items.grep("#{a /b}") do |x|',
    '    puts x',
    '  end',
    '  pod "HookOnly"',
    'end',
  ].join('\n');
  const input = [
    'puts "#{a /b}"; API_TOKEN = "synth_division"',
    `puts "#{a /b}"; if line =~ /'/; API_TOKEN = 'synth_later_regex'; end`,
    hook,
    'pod "Outside"',
  ];
  const { doc } = fromPodfile(input.join('\n'));
  assert.ok(validate(doc).ok);
  assert.equal(doc.blocks.find((block) => block.type === 'code').value, hook);
  assert.deepEqual(doc.blocks.find((block) => block.type === 'table').rows.map((row) => words(row[0])), ['`Outside`']);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), [
    '`puts "#{a /b}"; API_TOKEN = "(hidden)"`',
    "`puts \"#{a /b}\"; if line =~ /'/; API_TOKEN = '(hidden)'; end`",
  ]);
});

test('division inside interpolation recovers before trailing text and chained calls', () => {
  const lines = [
    `puts "#{a /b} items"; if line =~ /'/; API_TOKEN = 'synth_tail'; end`,
    `puts "#{a /b}".strip; if line =~ /'/; API_TOKEN = 'synth_chain'; end`,
    `puts "#{s =~ /}/}"; API_TOKEN = 'synth_after_brace'`,
    `puts "#{s =~ /'/}"; API_TOKEN = 'synth_after_quote'`,
    `puts "#{grep /} items/}"; API_TOKEN = 'synth_after_command_regex'`,
  ];
  const nested = [
    '  items.grep("#{a /b} tail") do |x| # a/b',
    '    puts x',
    '  end',
    '  pod "NestedOnly"',
  ];
  const hook = ['post_install do |installer|', ...nested, 'end'].join('\n');
  const conditional = ['if enabled', ...nested, 'end'];
  const { doc } = fromPodfile([...lines, hook, ...conditional, 'pod "Outside"'].join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), [
    ...lines.map((line) => '`' + line.replace(/'synth_[a-z_]+'/, "'(hidden)'") + '`'),
    ...conditional.map((line) => '`' + line.trim() + '`'),
  ]);
  assert.equal(doc.blocks.find((block) => block.type === 'code').value, hook);
  assert.deepEqual(doc.blocks.find((block) => block.type === 'table').rows.map((row) => words(row[0])), ['`Outside`']);
});

test('a slash after an interpolation brace leaves division and later literal regexes aligned', () => {
  const lines = [
    `puts "#{a /b}/path"; MY_KEY = 'val_1c'`,
    `puts "#{a /b} [x"; if line =~ /'/; MY_KEY = 'val_1b'; end`,
    `puts "#{a /b} #{c /d}"; if line =~ /'/; MY_KEY = 'val_1a'; end`,
    `puts "#{items.map { |a| a /b }}"; if line =~ /'/; MY_KEY = 'val_1d'; end`,
    `puts %Q~#{a /b}/path # still text~; MY_KEY = 'val_1e'`,
    `puts "#{items.map { |a| a /b } /d}"; if line =~ /'/; MY_KEY = 'val_1f'; end`,
  ];
  const hook = [
    'post_install do |installer|',
    '  items.grep("#{a /b}/path") do |x|',
    '    puts x',
    '  end',
    '  pod "HookOnly"',
    'end',
  ].join('\n');
  const { doc } = fromPodfile([...lines, hook, 'pod "Outside"'].join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), lines.map((line) => '`' + line.replace(/val_1[a-f]/, '(hidden)') + '`'));
  assert.equal(doc.blocks.find((block) => block.type === 'code').value, hook);
  assert.deepEqual(doc.blocks.find((block) => block.type === 'table').rows.map((row) => words(row[0])), ['`Outside`']);
});

test('a slash in outer string text preserves the hook and ignores its trailing comment', () => {
  const hook = [
    'post_install do |installer|',
    '  items.grep("#{a /b}/path") do |x| # " }',
    '    puts x',
    '  end',
    `  items.grep("#{a /b}/mix's") do |x| # ' }`,
    '    puts x',
    '  end',
    '  pod "HookOnly"',
    'end',
  ].join('\n');
  const { doc } = fromPodfile(`${hook}\npod "Outside"`);
  assert.ok(validate(doc).ok);
  assert.equal(doc.blocks.find((block) => block.type === 'code').value, hook);
  assert.deepEqual(doc.blocks.find((block) => block.type === 'table').rows.map((row) => words(row[0])), ['`Outside`']);
});

test('division recovery leaves later command regexes enabled on the same line', () => {
  const lines = [
    `puts "#{a /b}/path"; grep /'#name/`,
    `puts "#{a /b} [text"; grep /[}#']/`,
    `puts "#{a /b} #{grep /[}'#]#{pattern}/}"`,
    `puts "#{a /b} #{grep /} items/im}"`,
  ];
  const suffix = "; MY_KEY = ['synth_a', 'synth_b']";
  const { doc } = fromPodfile(lines.map((line) => line + suffix).join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), lines.map((line) => "`" + line + "; MY_KEY = ['(hidden)', '(hidden)']`"));
});

test('division inside interpolation leaves brace literals and punctuated string text aligned', () => {
  const literals = [
    ...['Q', '', 'W', 'I', 'x', 'r'].map((type) => `%${type}{#{a /b}/path}`),
    `"#{a /b}/mix-1's"`,
    `"#{a /b}/a/b's"`,
    '"#{a /b}/a-b`s"',
  ];
  const lines = literals.map((literal) => [`puts ${literal}; MY_KEY = 'synth_outer'`, `puts ${literal}; MY_KEY = '(hidden)'`]);
  lines.push(
    [`puts "#{a /b; MY_KEY = 'synth_inner'}/path}"`, `puts "#{a /b; MY_KEY = '(hidden)'}/path}"`],
    [`puts %Q{#{a /b; MY_KEY = 'synth_flag_path'}/im}`, `puts %Q{#{a /b; MY_KEY = '(hidden)'}/im}`],
    [`puts "outer #{%Q{#{a /b; MY_KEY = 'synth_nested_path'}/im}}"`, `puts "outer #{%Q{#{a /b; MY_KEY = '(hidden)'}/im}}"`],
    ['puts "https://bot:#{a /b}synth_url_div@example.invalid/path}"', 'puts "https://(hidden)#{a /b}@example.invalid/path}"'],
  );
  const hook = [
    'post_install do |installer|',
    ...literals.map((literal) => `  items.grep(${literal}) do |x| # }`).flatMap((line) => [line, '    puts x', '  end']),
    '  pod "HookOnly"',
    'end',
  ].join('\n');
  const { doc } = fromPodfile([...lines.map(([line]) => line), hook, 'pod "Outside"'].join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.find((block) => block.type === 'list').items.map((item) => item.content[0].value),
    lines.map(([, expected]) => expected));
  assert.equal(doc.blocks.find((block) => block.type === 'code').value, hook);
  assert.deepEqual(doc.blocks.find((block) => block.type === 'table').rows.map((row) => words(row[0])), ['`Outside`']);
});

test('a later command regex survives division recovery at root and inside interpolation', () => {
  const code = [
    `x = a /b; y = "["; grep /'#/`,
    `x = a /b; grep /'#name/`,
    `puts "#{a /b; grep /'bar/}"`,
    `puts %Q{#{grep /} items/im}}`,
    `puts "#{grep /} items/s; "visible"}"`,
    `foo("#{grep /} items/is.match("visible")}")`,
    `grep /'#name/i.match(line)`,
  ];
  const render = (prefix, value) => `${prefix}; MY_KEY = '${value}'`;
  const hook = (value) => [
    'post_install do |installer|',
    `  ${render(`x = a /b; grep /'#name/`, value)}`,
    `  ${render(`puts "#{a /b; grep /'bar/}"`, value)}`,
    `  items.grep("#{a /b; grep /'#name/}") do |x| # }`,
    '    puts x',
    '  end',
    '  pod "HookOnly"',
    'end',
  ].join('\n');
  const { doc } = fromPodfile([...code.map((line) => render(line, 'synth_later')), hook('synth_hook'), 'pod "Outside"'].join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), code.map((line) => '`' + render(line, '(hidden)') + '`'));
  assert.equal(doc.blocks.find((block) => block.type === 'code').value, hook('(hidden)'));
  assert.deepEqual(doc.blocks.find((block) => block.type === 'table').rows.map((row) => words(row[0])), ['`Outside`']);
});

test('division before slash-like string text preserves surrounding groups and statements', () => {
  const lines = [
    ...['im', 'i.txt', '-x'].map((tail) => `h = { path: %Q{#{a /b}/${tail}}, api_key: "val_x" }`),
    'foo(items.each { %Q(#{a /b}/im) }, api_key: "val_x")',
    'arr = [items.each { %Q[#{a /b}/im] }, MY_KEY = "val_x"]',
    'puts %Q{#{a /b}/im}; puts "}"; MY_KEY = "val_x"',
    'puts "#{a /b}/i.txt"; MY_KEY = "val_x"; puts "}"',
  ];
  const hook = [
    'post_install do |i|',
    '  items.each { |c| puts %Q{#{a /b}/im}; c.build_settings["MY_KEY"] = "val_x" }',
    '  items.grep(%Q{#{a /b}/im}) do |x| # }',
    '    puts x',
    '  end',
    '  pod "HookOnly"',
    'end',
  ].join('\n');
  const url = 'puts "https://bot:#{a /b}val@example.invalid/i.txt"; puts "}"';
  const { doc } = fromPodfile([...lines, url, hook, 'pod "Outside"'].join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.find((block) => block.type === 'list').items.map((item) => item.content[0].value), [
    ...lines.map((line) => line.replace('val_x', '(hidden)')),
    'puts "https://(hidden)#{a /b}@example.invalid/i.txt"; puts "}"',
  ]);
  assert.equal(doc.blocks.find((block) => block.type === 'code').value, hook.replace('val_x', '(hidden)'));
  assert.deepEqual(doc.blocks.find((block) => block.type === 'table').rows.map((row) => words(row[0])), ['`Outside`']);
});

test('mismatched closing delimiters disprove command regexes that crossed an interpolation brace', () => {
  const lines = [
    'h = { a: %Q{#{a /b}/im}, api_key: "val_x", b: %q(}) }',
    'foo(%Q{#{a /b}/im}, api_key: "val_x", b: %q(}))',
    'arr = [%Q{#{a /b}/im}, MY_KEY = "val_x", %q(})]',
    'puts %Q{#{a /b}/im}; MY_KEY = "val_x"; puts %q(})',
  ];
  const { doc } = fromPodfile(lines.join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')),
    lines.map((line) => '`' + line.replace('val_x', '(hidden)') + '`'));
});

test('query strings, path segments and spaces after slash-like text stay inside Ruby strings', () => {
  const urls = ['i.txt?a=1', 'i.txt/v2', 'im '].map((path) =>
    `puts "https://bot:#{a /b}val@example.invalid/${path}"; puts "}"`);
  const assignments = ['im ', 'i.txt?a=1'].map((tail) =>
    `puts "#{a /b}/${tail}"; MY_KEY = 'val_x'; puts "}"`);
  const hook = [
    'post_install do |i|',
    '  items.grep "#{a /b}/im " do |x| # " } "',
    '    puts x',
    '  end',
    '  pod "HookOnly"',
    'end',
  ].join('\n');
  const { doc } = fromPodfile([...urls, ...assignments, hook, 'pod "Outside"'].join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), [
    ...urls.map((line) => '`' + line.replace('bot:#{a /b}val', '(hidden)#{a /b}') + '`'),
    ...assignments.map((line) => '`' + line.replace('val_x', '(hidden)') + '`'),
  ]);
  assert.equal(doc.blocks.find((block) => block.type === 'code').value, hook);
  assert.deepEqual(doc.blocks.find((block) => block.type === 'table').rows.map((row) => words(row[0])), ['`Outside`']);
});

test('regex literals can follow a division operator', () => {
  const line = `x = 1 / /'/.source.length; MY_KEY = 'val_x'`;
  const hook = [
    'post_install do |i|',
    '  items.grep(1 / /#/.source.length) do |x|',
    '    puts x',
    '  end',
    '  pod "HookOnly"',
    'end',
  ].join('\n');
  const { doc } = fromPodfile([line, hook, 'pod "Outside"'].join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), ['`' + line.replace('val_x', '(hidden)') + '`']);
  assert.equal(doc.blocks.find((block) => block.type === 'code').value, hook);
  assert.deepEqual(doc.blocks.find((block) => block.type === 'table').rows.map((row) => words(row[0])), ['`Outside`']);
});

test('command regexes can interpolate after crossing a brace', () => {
  const lines = [
    `puts "#{grep /} #{pat}"/}"; MY_KEY = 'val_x'`,
    `h = { path: %Q{#{grep /b}/im}} }; MY_KEY = 'val_x'`,
  ];
  const { doc } = fromPodfile(lines.join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')),
    lines.map((line) => '`' + line.replace('val_x', '(hidden)') + '`'));
});

test('repeated division recovery leaves enough budget for a trailing command regex', () => {
  const prefix = 'h = { path: %Q{#{a /b}/im} }; '.repeat(5_000);
  const suffix = "grep /'#name/; MY_KEY = 'val_x'";
  const { doc, notices } = fromPodfile(prefix + suffix, { budget: 2_000_000 });
  assert.ok(validate(doc).ok);
  assert.deepEqual(notices.map(({ code }) => code), [RUNTIME]);
  const [line] = short(doc.blocks.find((block) => block.type === 'list'));
  assert.equal(line.endsWith(suffix.replace('val_x', '(hidden)') + '`'), true);
  assert.equal(line.startsWith('`' + prefix), true);
});

test('backtick assignment values keep their delimiters when redacted', () => {
  const input = 'MY_KEY = `echo synth_cmd`; API_CMD = `echo visible`; puts "#{MY_KEY = `echo synth_nested`}"; MY_KEYS = [`echo synth_array`]';
  const { doc } = fromPodfile(input);
  assert.ok(validate(doc).ok);
  assert.equal(doc.blocks.find((block) => block.type === 'list').items[0].content[0].value,
    'MY_KEY = `(hidden)`; API_CMD = `echo visible`; puts "#{MY_KEY = `(hidden)`}"; MY_KEYS = [`(hidden)`]');
});

test('multiline secret arrays stay masked across blank and comment lines', () => {
  const array = [
    'API_TOKENS = [',
    '  "synth_arr_1",',
    '',
    '  "synth_arr_2",',
    '  # Between elements',
    '  ["synth_arr_3"],',
    ']',
    'puts "visible"',
  ];
  const conditional = ['if enabled', ...array, 'end'];
  const hook = ['post_install do |installer|', ...array, 'end'];
  const maskElements = (line) => line.replace(/synth_arr_[1-3]/g, '(hidden)');
  const { doc } = fromPodfile([...array, ...conditional, ...hook, 'pod "Outside"'].join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), [
    ...array.filter((line) => !line.trimStart().startsWith('#')),
    ...conditional,
  ].filter(Boolean).map((line) => '`' + maskElements(line.trim()) + '`'));
  assert.equal(doc.blocks.find((block) => block.type === 'code').value, hook.map(maskElements).join('\n'));
  assert.deepEqual(doc.blocks.find((block) => block.type === 'table').rows.map((row) => words(row[0])), ['`Outside`']);
});

test('percent literal URLs hide entire userinfo and preserve the outer delimiters', () => {
  const literals = [
    ['%q~', '~', '//', 'bot:p@synth_tilde'],
    ['%q~', '~', '//', 'bot\t:synth_tab'],
    ['%q-', '-', '//', 'bot:p@synth_dash'],
    ['%q(', ')', '//', 'bot:space synth_relative'],
    ['%q(', ')', 'https://', 'bot:space synth_https'],
    ['%Q(', ')', '//', 'bot:(space synth_capital)'],
    ['%(', ')', 'https://', 'bot:space synth_untyped'],
  ];
  const render = ([open, close, scheme, userinfo], masked = false) =>
    `puts ${open}${scheme}${masked ? '(hidden)' : userinfo}@example.invalid/specs${close}; puts 'visible'`;
  const { doc } = fromPodfile(literals.map((literal) => render(literal)).join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), literals.map((literal) => '`' + render(literal, true) + '`'));
});

test('static URL chunks in interpolated and multiline Ruby literals hide the entire userinfo', () => {
  const lines = ['~', '-', '+', '*', '^'].flatMap((delimiter) =>
    ['Q', 'W', 'I', ''].flatMap((type) =>
      ['bot:a@b_3a', 'bot\t:v_3b'].map((userinfo) => `puts %${type}${delimiter}//${userinfo}@example.invalid/#{repo}${delimiter}`),
    ),
  );
  lines.push(
    'puts %q~//bot:a@b_uncl@example.invalid/specs',
    'continued~',
    'puts %Q(https://bot:space v_3g@example.invalid/#{repo})',
    'puts "https://bot:space v_3h@example.invalid/#{repo}"',
    'puts %Q~#{repo} //bot:space trailing@example.invalid/#{tag} https://bot:space final@example.invalid/specs~',
  );
  const expected = lines.map((line) => '`' + line.replace(/bot:[^\n]*?@(?=example\.invalid)|bot\t:v_3b@/g, '(hidden)@') + '`');
  const { doc } = fromPodfile([...lines, '# See %Q^//bot:a@b_note@example.invalid/#{repo}^', 'pod "Outside"'].join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), expected);
  assert.equal(words(doc.blocks.find((block) => block.type === 'table').rows[0][4]), 'See %Q^//(hidden)@example.invalid/#{repo}^');
});

test('URL userinfo across Ruby interpolations and in backticks is hidden without changing interpolation syntax', () => {
  const literals = [
    ['"https://bot:#{part}synth_tail@example.invalid/specs"', '"https://(hidden)#{part}@example.invalid/specs"'],
    ['"https://#{user}:synth_tail@example.invalid/#{repo}"', '"https://#{user}(hidden)@example.invalid/#{repo}"'],
    ['"https://#{user}@example.invalid/specs"', '"https://#{user}@example.invalid/specs"'],
    ['%Q~//bot:space #{part}synth_middle@#{suffix}synth_last@example.invalid~', '%Q~//(hidden)#{part}#{suffix}@example.invalid~'],
    ["%Q(see https://bot:#{MY_KEY = ['synth_inner']}synth_tail@example.invalid/#{repo})", "%Q(see https://(hidden)#{MY_KEY = ['(hidden)']}@example.invalid/#{repo})"],
    ['`curl https://bot:#{part}synth_tail@example.invalid/specs`', '`curl https://(hidden)#{part}@example.invalid/specs`'],
    ['`//bot:space synth_static@example.invalid`', '`//(hidden)@example.invalid`'],
    ['"https://example.invalid/#{path}/synth_visible@elsewhere.invalid"', '"https://example.invalid/#{path}/synth_visible@elsewhere.invalid"'],
  ];
  const { doc } = fromPodfile(literals.map(([literal]) => `puts ${literal}`).join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.find((block) => block.type === 'list').items.map((item) => item.content[0].value),
    literals.map(([, expected]) => `puts ${expected}`));
});

test('long interpolation retries, array trivia and percent literal credentials stay within the CPU budget', () => {
  const tail = 'x'.repeat(150_000);
  const trivia = '\n# Between elements\n'.repeat(7_500);
  const credential = 'x '.repeat(75_000) + 'synth_long_url';
  const retry = 'puts "#{a /b} tail"; ';
  const retries = retry.repeat(Math.floor(150_000 / retry.length));
  const bracket = 'a /b; y = "["; ';
  const openClasses = bracket.repeat(Math.floor(150_000 / bracket.length));
  const suffix = "if line =~ /'/; API_TOKEN = 'synth_long_retry'; end";
  const maskedSuffix = suffix.replace('synth_long_retry', '(hidden)');
  const inputs = [
    [
      `puts "#{a /b} ${tail}"; ${suffix}`,
      ['`puts "#{a /b} ' + tail + '"; ' + maskedSuffix + '`'],
    ],
    [retries + suffix, ['`' + retries + maskedSuffix + '`']],
    [openClasses + suffix, ['`' + openClasses + maskedSuffix + '`']],
    [
      `API_TOKENS = [${trivia}\n  'synth_long_array',\n]`,
      ['`API_TOKENS = [`', "`'(hidden)',`", '`]`'],
    ],
    [
      `puts %q~//bot:${credential}@example.invalid~`,
      ['`puts %q~//(hidden)@example.invalid~`'],
    ],
  ];
  for (const [input, expected] of inputs) {
    const { doc, notices } = underBudget(100, () => fromPodfile(input, { budget: 2_000_000 }));
    assert.ok(validate(doc).ok);
    assert.deepEqual(notices.map((notice) => notice.code), [RUNTIME]);
    assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), expected);
  }
});

test('assignments inside interpolated Ruby strings are hidden', () => {
  const literals = [
    ['"set #{c.build_settings[:API_TOKEN] = \'synth_interp\'}"', '"set #{c.build_settings[:API_TOKEN] = \'(hidden)\'}"'],
    ["%Q(set #{API_TOKEN = 'synth_percent_q'})", "%Q(set #{API_TOKEN = '(hidden)'})"],
    ["%(set #{API_TOKEN = 'synth_percent'})", "%(set #{API_TOKEN = '(hidden)'})"],
    ['"outer #{"inner #{API_TOKEN = \'synth_nested\'}"}"', '"outer #{"inner #{API_TOKEN = \'(hidden)\'}"}"'],
    [String.raw`"escaped \#{API_TOKEN = 'synth_escaped'}"`, String.raw`"escaped \#{API_TOKEN = '(hidden)'}"`],
    ["%q(set #{API_TOKEN = 'synth_literal'})", "%q(set #{API_TOKEN = '(hidden)'})"],
  ];
  const { doc } = fromPodfile(literals.map(([literal]) => 'puts ' + literal).join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), literals.map(([, expected]) => '`puts ' + expected + '`'));
});

test('large protocol-relative authorities, chained indexes, arrays and interpolations stay within the CPU budget', () => {
  const indexes = '[:API_TOKEN]'.repeat(12_500);
  const array = "'synth_element', ".repeat(10_000);
  const nested = '"#{'.repeat(30_000) + "API_TOKEN = 'synth_deep'" + '}"'.repeat(30_000);
  const url = '//bot:' + '\r'.repeat(150_000) + 'p@synth_tail@example.invalid/specs';
  const input = [
    `settings${indexes}; puts 'visible'`,
    `settings${indexes} = [${array}]; puts 'visible'`,
    `puts ${nested}`,
    `# ${url}`,
    'pod "App"',
  ].join('\n');
  const { doc, notices } = underBudget(1000, () => fromPodfile(input, { budget: 2_000_000 }));
  assert.ok(validate(doc).ok);
  assert.deepEqual(notices.map(({ code }) => code), [RUNTIME]);
  const [probe, assigned, interpolated] = doc.blocks.find((block) => block.type === 'list').items.map((item) => words(item.content));
  assert.equal(probe === `\`settings${indexes}; puts 'visible'\``, true);
  assert.equal(assigned.endsWith(`= [${"'(hidden)', ".repeat(10_000)}]; puts 'visible'\``), true);
  assert.equal(interpolated.includes("API_TOKEN = '(hidden)'"), true);
  assert.equal(words(doc.blocks.find((block) => block.type === 'table').rows[0][4]), '//(hidden)@example.invalid/specs');
});

test('division after slash-delimited literals leaves later secrets and hooks aligned', () => {
  const lines = [
    'x = /a/ / 2; MY_KEY = "val_x"',
    'x = %q/a/ / 2; MY_KEY = "val_x"',
    'x = %r/a/ / 2; MY_KEY = "val_x"',
    'x = /a//2; MY_KEY = "val_x"',
    "x = /a/ / /'/.source.length; MY_KEY = 'val_x'",
  ];
  const hook = [
    'post_install do |i|',
    '  items.grep(/a/ / 2) do |x|',
    '    puts x',
    '  end',
    '  pod "HookOnly"',
    'end',
  ].join('\n');
  const { doc } = fromPodfile([...lines, hook, 'pod "Outside"'].join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')),
    lines.map((line) => '`' + line.replace('val_x', '(hidden)') + '`'));
  assert.equal(doc.blocks.find((block) => block.type === 'code').value, hook);
  assert.deepEqual(doc.blocks.find((block) => block.type === 'table').rows.map((row) => words(row[0])), ['`Outside`']);
});

test('repeated percent-brace wrappers preserve trailing command regexes within the CPU budget', () => {
  const suffix = "grep /'#name/; MY_KEY = 'val_x'";
  const cases = [
    'a = [%Q{#{a /b}/im}]; '.repeat(10),
    'h = { :path => %Q{#{a /b}/im} }; '.repeat(4_500),
    'h = { x: 1, p: %Q{#{a /b}/im} }; '.repeat(4_500),
    'a = [%Q{#{a /b}/im}]; '.repeat(6_500),
    'foo(%Q{#{a /b}/im}); '.repeat(7_000),
    'puts %Q{#{a /b}/im}; '.repeat(7_000),
  ];
  for (const prefix of cases) {
    const { doc, notices } = underBudget(100, () => fromPodfile(prefix + suffix, { budget: 2_000_000 }));
    assert.ok(validate(doc).ok);
    assert.deepEqual(notices.map(({ code }) => code), [RUNTIME]);
    const [line] = short(doc.blocks.find((block) => block.type === 'list'));
    assert.equal(line.endsWith(suffix.replace('val_x', '(hidden)') + '`'), true);
    assert.equal(line.startsWith('`' + prefix), true);
  }
  const mixed = [
    `h = { a: %Q{#{a /b}/im} }; h2 = { b: %Q{#{grep /b}/im}} }; MY_KEY = 'val_x'`,
    `puts %Q{#{a /b}/im}; puts %Q{#{grep /b}/im}}; MY_KEY = 'val_x'`,
  ];
  const { doc } = fromPodfile(mixed.join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')),
    mixed.map((line) => '`' + line.replace('val_x', '(hidden)') + '`'));
});

test('non-Ruby tails after slash-flag text reject speculative regexes while valid Ruby followers stay accepted', () => {
  const lines = [
    ['puts "#{a /b}/im foo"; MY_KEY = "val_x"; puts "}"', 'puts "#{a /b}/im foo"; MY_KEY = "(hidden)"; puts "}"'],
    ['puts "https://bot:#{a /b}val@example.invalid/im foo"; puts "}"', 'puts "https://(hidden)#{a /b}@example.invalid/im foo"; puts "}"'],
    ['puts "https://bot:#{a /b}val@example.invalid/im:8080"; puts "}"', 'puts "https://(hidden)#{a /b}@example.invalid/im:8080"; puts "}"'],
    ['puts "https://bot:#{a /b}val@example.invalid/im%20x"; puts "}"', 'puts "https://(hidden)#{a /b}@example.invalid/im%20x"; puts "}"'],
    [`grep /'#name/im if flag; MY_KEY = 'val_x'`, `grep /'#name/im if flag; MY_KEY = '(hidden)'`],
  ];
  const { doc } = fromPodfile(lines.map(([line]) => line).join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.find((block) => block.type === 'list').items.map((item) => item.content[0].value),
    lines.map(([, expected]) => expected));
});

test('mismatched closing delimiters inside interpolation frames disprove speculative command regexes', () => {
  const lines = [
    'puts "#{ foo(%Q{#{a /b}/im}, api_key: "val_x", b: %q(})) }"',
    'puts "#{ [%Q{#{a /b}/im}, MY_KEY = "val_x", %q(})] }"',
    'puts "#{ "inner #{ foo(%Q{#{a /b}/im}, api_key: "val_x", b: %q(})) }" }"',
  ];
  const { doc } = fromPodfile(lines.join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.find((block) => block.type === 'list').items.map((item) => item.content[0].value),
    lines.map((line) => line.replace('val_x', '(hidden)')));
});

test('nested hashes, mixed containers and interpolation frames memoize speculative failures in linear time', () => {
  const suffix = "; grep /'#name/; MY_KEY = 'S3CRETVALZZ'";
  const nestedHash = (depth, wrappers) =>
    'a = b = 1; h = ' + '{ a: '.repeat(depth) + '{ ' + 'p: %Q{#{a /b}/im}, '.repeat(wrappers) + '}' + ' }'.repeat(depth) + suffix;
  const cases = [
    nestedHash(11, 13),
    nestedHash(20, 13),
    nestedHash(50, 13),
    nestedHash(50, 100),
    nestedHash(100, 100),
    nestedHash(20, 4_500),
    nestedHash(100, 4_500),
    'a = b = 1; x = ' + '[ '.repeat(50) + '%Q[#{a /b}/im}], '.repeat(50) + ' ]'.repeat(50) + suffix,
    'a = b = 1; x = ' + 'f('.repeat(50) + '%Q(#{a /b}/im}), '.repeat(50) + ')'.repeat(50) + suffix,
    'a = b = 1; x = ' + '{ a: [ f('.repeat(17) + 'p: %Q{#{a /b}/im}, '.repeat(50) + ') ] }'.repeat(17) + suffix,
    'a = b = 1; s = "#{ ' + '{ a: '.repeat(20) + '{ ' + 'p: %Q{#{a /b}/im}, '.repeat(13) + '}' + ' }'.repeat(20) + ' }"' + suffix,
    'a = b = 1; s = "#{ ' + 'h = { p: %Q{#{a /b}/im} }; '.repeat(100) + ' }"' + suffix,
    'a = b = 1; x = ' + '%Q{#{a /b}/im; '.repeat(100) + '}'.repeat(100) + suffix,
  ];
  for (const input of cases) {
    const { doc, notices } = underBudget(200, () => fromPodfile(input, { budget: 2_000_000 }));
    assert.ok(validate(doc).ok);
    assert.deepEqual(notices.map(({ code }) => code), [RUNTIME]);
    const [line] = short(doc.blocks.find((block) => block.type === 'list'));
    assert.equal(line.includes('S3CRETVALZZ'), false);
    assert.equal(line.endsWith(suffix.replace('S3CRETVALZZ', '(hidden)') + '`'), true);
  }
  // Valid command regexes inside nested containers must not be dropped by memoization.
  const valid = [
    `a = b = 1; h = { a: { p: %Q{#{a /b}/im}, q: %Q{#{grep /'b}/im}} } }; MY_KEY = 'val_x'`,
    `a = b = 1; h = { a: { b: [f(%Q{#{a /b}/im}, %Q{#{grep /'b}/im}})] } }; MY_KEY = 'val_x'`,
    `a = b = 1; s = "#{ { a: { p: %Q{#{a /b}/im}, q: %Q{#{grep /'b}/im}} } } }"; MY_KEY = 'val_x'`,
    'a = b = 1; h = ' + '{ a: '.repeat(20) + '{ ' + 'p: %Q{#{a /b}/im}, '.repeat(13) + "q: %Q{#{grep /'b}/im}} }" + ' }'.repeat(20) + "; MY_KEY = 'val_x'",
  ];
  const { doc } = fromPodfile(valid.join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')),
    valid.map((line) => '`' + line.replace('val_x', '(hidden)') + '`'));
});

test('cross-frame nested interpolations lift frame pops in linear time without exhausting retryBudget', () => {
  const cases = [
    'a = b = 1; s = ' + '"#{ '.repeat(70) + '{ ' + 'p: %Q{#{a /b}/im}, '.repeat(30) + '}' + ' }"'.repeat(70) + "; grep /'#name/; MY_KEY = 'S3CRET'",
    'a = b = 1; s = ' + '%Q{#{'.repeat(60) + '1' + '; %Q{#{a /b}/im}}}'.repeat(60) + "; grep /'#name/; MY_KEY = 'S3CRET'",
    'a = b = 1; s = ' + '"#{ f('.repeat(60) + '1' + '; %Q{#{a /b}/im})}"'.repeat(60) + "; grep /'#name/; MY_KEY = 'S3CRET'",
    'a = b = 1; s = ' + '%Q{ { #{'.repeat(60) + '1' + '; %Q{#{a /b}/im}}}}'.repeat(60) + "; grep /'#name/; MY_KEY = 'S3CRET'",
  ];
  for (const input of cases) {
    const { doc, notices } = underBudget(200, () => fromPodfile(input, { budget: 2_000_000 }));
    assert.ok(validate(doc).ok);
    assert.deepEqual(notices.map(({ code }) => code), [RUNTIME]);
    const [line] = short(doc.blocks.find((block) => block.type === 'list'));
    assert.equal(line.includes('S3CRET'), false);
    assert.equal(line.endsWith("; grep /'#name/; MY_KEY = '(hidden)'`"), true);
  }
  const hook = [
    'post_install do |i|',
    '  items.grep(' + '%Q{#{'.repeat(60) + '1' + '; %Q{#{a /b}/im}}}'.repeat(60) + '; grep /#name/) do |x|',
    '    puts x',
    '  end',
    "  pod 'HookOnly'",
    'end',
  ].join('\n');
  const { doc } = underBudget(200, () => fromPodfile(`${hook}\npod 'Outside'`, { budget: 2_000_000 }));
  assert.ok(validate(doc).ok);
  assert.equal(doc.blocks.find((block) => block.type === 'code').value, hook);
  assert.deepEqual(doc.blocks.find((block) => block.type === 'table').rows.map((row) => words(row[0])), ['`Outside`']);
});

test('non-ASCII percent delimiters do not collide with paired delimiters in literal drop memoization', () => {
  const line = `s = %Q\u7b7d#{a /b}/; %Q{#{grep /'}/} #{x}\u7b7d; MY_KEY = 'S3CRET' # }`;
  const hook = [
    'post_install do |i|',
    `  items.grep(%Q\u7b7d#{a /b}/; %Q{#{grep /#}/} #{x}\u7b7d) do |x| # }`,
    '    puts x',
    '  end',
    "  pod 'HookOnly'",
    'end',
  ].join('\n');
  const { doc } = fromPodfile([line, hook, "pod 'Outside'"].join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')), ['`' + line.replace('S3CRET', '(hidden)') + '`']);
  assert.equal(doc.blocks.find((block) => block.type === 'code').value, hook);
  assert.deepEqual(doc.blocks.find((block) => block.type === 'table').rows.map((row) => words(row[0])), ['`Outside`']);
});

test('active outer speculation validates and recovers inner command slashes', () => {
  const lines = [
    `puts "#{grep /'b}/} #{a /b}/path"; MY_KEY = 'S3CRET'`,
    `puts "#{grep /b}/}", a /b, MY_KEY = 'S3CRET', c /d; puts "ok"`,
    `puts "#{grep /'b}/} #{%Q{#{a /b}/im}}"; MY_KEY = 'S3CRET'`,
    `foo("#{grep /'b}/}", %Q{#{a /b}/im}, MY_KEY = 'S3CRET')`,
    `puts "#{grep /'b}/} #{grep /'c}/}"; MY_KEY = 'S3CRET'`,
  ];
  const hook = [
    'post_install do |i|',
    `  items.grep("#{grep /#b}/} #{a /b}/path") do |x|`,
    '    puts x',
    '  end',
    "  pod 'HookOnly'",
    'end',
  ].join('\n');
  const { doc } = fromPodfile([...lines, hook, "pod 'Outside'"].join('\n'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(short(doc.blocks.find((block) => block.type === 'list')),
    lines.map((line) => '`' + line.replace('S3CRET', '(hidden)') + '`'));
  assert.equal(doc.blocks.find((block) => block.type === 'code').value, hook);
  assert.deepEqual(doc.blocks.find((block) => block.type === 'table').rows.map((row) => words(row[0])), ['`Outside`']);
});

test('RFC 3986 path/query suffixes and interpolated URL authorities reject speculative regexes', () => {
  const tails = ['im?a=1,2', 'im?user=foo@bar', 'im,v2', 'im?a=1 ok', 'im + 1'];
  const lines = [
    ...tails.map((tail) => `puts "https://bot:#{a /b}S3CRET@example.invalid/${tail}"; puts "}"`),
    'puts "see https://bot:#{a /b}S3CRET@example.invalid/im + 1"; puts "}"',
    'puts "https://bot:#{x}#{a /b}S3CRET@example.invalid/im + 1"; puts "}"',
    'puts %Q{https://bot:#{a /b}S3CRET@example.invalid/im + 1}; puts "}"',
  ];
  const { doc } = fromPodfile(lines.join('\n'));
  assert.ok(validate(doc).ok);
  const items = doc.blocks.find((block) => block.type === 'list').items.map((item) => item.content[0].value);
  for (const item of items) assert.equal(item.includes('S3CRET'), false, item);
  assert.deepEqual(items, lines.map((line) => line.replace(/bot:(#\{x\})?#\{a \/b\}S3CRET/, '(hidden)$1#{a /b}')));
});

test('backslash-escaped whitespace before // in raw double-quoted Ruby strings hides full password', () => {
  const lines = [
    String.raw`puts "https:\t//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\n//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\r//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "see https:\t//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:/\t/bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\t//bot:p@#{part}S3CRET@example.invalid/specs"`,
    String.raw`puts "/\t/bot:p@S3CRET@example.invalid/specs"`,
  ];
  const { doc } = fromPodfile(lines.join('\n'));
  assert.ok(validate(doc).ok);
  const items = doc.blocks.find((block) => block.type === 'list').items.map((item) => item.content[0].value);
  for (const item of items) assert.equal(item.includes('S3CRET'), false, item);
  assert.deepEqual(items, lines.map((line) =>
    line.replace('bot:p@#{part}S3CRET', '(hidden)#{part}').replace('bot:p@S3CRET', '(hidden)')));
});

test('SCHEME_SEP and PATH_SUFFIX stay strictly linear on 80k-char ReDoS payloads', () => {
  const cases = [
    `source '${'\\t'.repeat(80_000)}x'`,
    `puts "${'\\t'.repeat(80_000)}x@h"`,
    `puts "#{a /b}x/im?${' '.repeat(80_000)}}"`,
    `source '${'\\x09'.repeat(80_000)}x'`,
    `puts "${'\\u0009'.repeat(80_000)}x@h"`,
    `puts "${'\\u{9}'.repeat(80_000)}x@h"`,
    `puts "${'\\011'.repeat(80_000)}x@h"`,
    `puts "see ssh://u:${'\\'.repeat(80_000)}@h"`,
  ];
  for (const input of cases) {
    const { doc } = underBudget(200, () => fromPodfile(input, { budget: 2_000_000 }));
    assert.ok(validate(doc).ok);
  }
});

test('innerStack rollback clears nested specStack entries and dead confirmedSlashes', () => {
  const lines = [
    `puts "#{grep /'a}/}", (foo /"#{bar /x}a/im.foo"), MY_KEY = 'S3CRET'`,
    `puts "#{grep /'a}/}", (foo /"#{bar /x}a/im.foo"); MY_KEY = 'S3CRET'`,
    `puts "#{grep /'a}/}", (foo /"x[https://u:]#{bar /x}S3CRET@example.invalid/im + 1")`,
    `puts "#{grep /'a}/}", foo /"#{bar /x}a/im.foo", MY_KEY = 'S3CRET'`,
    `puts "#{grep /'a}/}", foo /)"#{bar /x}a/im.foo", MY_KEY = 'S3CRET'`,
    `puts("#{grep /'a}/}", (foo /"#{bar /x}a/im.foo"), MY_KEY = 'S3CRET')`,
    `puts "#{grep /'a}/}" + (foo /"#{bar /x}a/im.foo"); MY_KEY = 'S3CRET'`,
    `puts "#{grep /'a}/}" + (foo /"x[https://u:]#{bar /x}S3CRET@example.invalid/im + 1")`,
    `(foo /"#{bar /x}a/im.foo"); MY_KEY = 'S3CRET'`,
  ];
  const { doc } = fromPodfile(lines.join('\n'));
  assert.ok(validate(doc).ok);
  const items = doc.blocks.find((block) => block.type === 'list').items.map((item) => item.content[0].value);
  for (const item of items) assert.equal(item.includes('S3CRET'), false, item);
});

test('inAuthority check skips balanced secondary interpolations before @', () => {
  const lines = [
    'puts "https://bot:#{a /b}S3CRET#{x}@example.invalid/im + 1"; puts "}"',
    'puts "see https://bot:#{a /b}S3CRET#{x}@example.invalid/im + 1"; puts "}"',
    'puts %Q{https://bot:#{a /b}S3CRET#{x}@example.invalid/im + 1}; puts %q{}}',
    'puts `https://bot:#{a /b}S3CRET#{x}@example.invalid/im + 1`; puts `}`',
    'puts "https://bot:#{a /b}S3CRET#{x ? 1 : 2}@example.invalid/im + 1"; puts "}"',
    'puts "https://bot:#{a /b}S3CRET#{x + 1}@example.invalid/im + 1"; puts "}"',
    'puts "see https://bot:#{a /b}S3CRET#{x + 1}@example.invalid/im + 1"; puts "}"',
    'puts "https://bot:#{a /b}S3CRET#{x || "}"}@example.invalid/im + 1"; puts "}"',
  ];
  const { doc } = fromPodfile(lines.join('\n'));
  assert.ok(validate(doc).ok);
  const items = doc.blocks.find((block) => block.type === 'list').items.map((item) => item.content[0].value);
  for (const item of items) assert.equal(item.includes('S3CRET'), false, item);
});

test('groupDrop and frameDrop memoization isolate expression stringClose and inAuthority', () => {
  const lines = [
    `(foo /"#{ "#{real /'x}/}"; grep /}a/im.foo"); puts "}"; MY_KEY = 'S3CRET'`,
    `"#{"#{(foo /"#{ "#{real /'x}/}"; grep /}a/im.foo")}"}"; MY_KEY = 'S3CRET'`,
  ];
  const { doc } = fromPodfile(lines.join('\n'));
  assert.ok(validate(doc).ok);
  const items = doc.blocks.find((block) => block.type === 'list').items.map((item) => item.content[0].value);
  for (const item of items) assert.equal(item.includes('S3CRET'), false, item);
});

test('root-level multiline Ruby calls memoize in O(W) and preserve post_install hooks and secrets', () => {
  const hookLines = [
    `${'foo("#{a /b}x/im}a") + '.repeat(50)}grep /'#${'a'.repeat(70)}/, MY_KEY = 'S3CRET') do |x|`,
    `${'%Q{#{a /b}/im} + %Q{}}, '.repeat(50)}grep /'#${'a'.repeat(70)}/, MY_KEY = 'S3CRET') do |x|`,
  ];
  for (const closing of hookLines) {
    const podfile = [
      'post_install do |i|',
      '  items.grep(',
      `    ${closing}`,
      '    puts x',
      '  end',
      "  pod 'HookOnly'",
      'end',
      "pod 'Outside'",
    ].join('\n');
    const { doc } = underBudget(500, () => fromPodfile(podfile, { budget: 2_000_000 }));
    assert.ok(validate(doc).ok);
    assert.equal(JSON.stringify(doc).includes('S3CRET'), false);
    const tables = doc.blocks.filter((b) => b.type === 'table');
    assert.equal(tables.length, 1);
    assert.deepEqual(tables[0].rows.map((row) => words(row[0])), ['`Outside`']);
    assert.equal(doc.blocks.find((b) => b.type === 'code').value.includes("pod 'HookOnly'"), true);
  }

  // Stress tests: D=2000 nested groups, W=1000 root-level multiline repetitions, and combined D=2000 W=1000 stay under 500 ms.
  const deepInput = 'a = b = 1; h = ' + '{ a: '.repeat(2_000) + 'p: %Q{#{a /b}/im}' + ' }'.repeat(2_000) + "; MY_KEY = 'S3CRET'";
  const wideInput = '    ' + 'foo("#{a /b}x/im}a") + '.repeat(1_000) + `grep /'#${'a'.repeat(70)}/, MY_KEY = 'S3CRET')`;
  const combinedInput = 'a = b = 1; h = ' + '{ a: '.repeat(2_000) + '{ ' + 'p: %Q{#{a /b}/im}, '.repeat(1_000) + '}' + ' }'.repeat(2_000) + "; grep /'#name/; MY_KEY = 'S3CRET'";
  for (const stress of [deepInput, wideInput, combinedInput]) {
    const res = underBudget(500, () => fromPodfile(stress, { budget: 2_000_000 }));
    assert.ok(validate(res.doc).ok);
    assert.equal(JSON.stringify(res.doc).includes('S3CRET'), false);
  }
});

test('bounded-probe regex flag truncation never poisons frameDrop cache', () => {
  const deep = '"#{'.repeat(4) + '1' + '}"'.repeat(4) + '; ';
  const exhaust = 'a /['.repeat(25) + ' '.repeat(500) + ']/z; ';
  const payload = `foo /"#{ bar /'#{ y = /#{1}${'a'.repeat(39)}/in /1 }/ }"; MY_KEY = 'S3CRET'`;
  const { doc } = fromPodfile(deep + exhaust + payload, { budget: 2_000_000 });
  assert.ok(validate(doc).ok);
  assert.equal(JSON.stringify(doc).includes('S3CRET'), false);
});

test('Ruby double-quoted C0/whitespace escapes and non-HTTP TEXT_URL userinfo redact secrets cleanly', () => {
  const lines = [
    String.raw`source "https:\x09//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`source "https:\u0009//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`source "https:\u{9}//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`source "https:\011//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`source "https:\v//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`source "https:\f//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`source "https:\s//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`source "https:\0//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\x09//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\x20//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\u0009//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\u0020//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\u{9}//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\u{0009 20}//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\011//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\040//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\0//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\v//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\f//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\s//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "see ssh://user:S3CRET\t\\\\q@example.invalid/specs"`,
    String.raw`puts "see ssh://user:p@S3CRET\t\\q@example.invalid/specs"`,
    'puts "see ssh://user:S3CRET\t\\\\\\\\q@example.invalid/specs"',
    'puts "see ssh://user:p@S3CRET\t\\\\q@example.invalid/specs"',
  ];
  const { doc } = fromPodfile(lines.join('\n'));
  assert.ok(validate(doc).ok);
  assert.equal(JSON.stringify(doc).includes('S3CRET'), false, JSON.stringify(doc));
  // Sources with C0/whitespace escapes must not become clickable links.
  assert.equal(JSON.stringify(doc).includes('"type":"link"'), false);
});

test('memo skips in groupDrop, literalDrop and frameDrop replay confirmedSlashes on commit', () => {
  const cases = [
    `x = (a /"b") + c / +2 + "#{grep /'g}/}" + (; grep /'x/); MY_KEY = 'S3CRET'`,
    `x = (a /"b") + c / +2 + "#{grep /'g}/}" + "#{1}#{grep /'x/}"; MY_KEY = 'S3CRET'`,
    `"#{"#{"#{"#{1}"}"}"}"; x = (a /"b") + c / +2 + "#{grep /'g}/}" + "#{1}#{grep /'x/}"; MY_KEY = 'S3CRET'`,
  ];
  for (const line of cases) {
    const { doc } = fromPodfile(line);
    assert.ok(validate(doc).ok, line);
    assert.equal(JSON.stringify(doc).includes('S3CRET'), false, line);
  }
});

test('hasQuote candidates never commit prematurely at root delimiters or under bounded probe', () => {
  const secretCases = [
    `puts dir /"a", MY_KEY = 'S3CRET', other = "c/i, d"`,
    `puts dir /"a"; MY_KEY = 'S3CRET'; other = "c/i; d"`,
    `puts dir /"a", MY_KEY = 'S3CRET' # "c/i"`,
    `${'a /['.repeat(25)}${' '.repeat(500)}]/z; dir /"a", MY_KEY = 'S3CRET', b = "c/i + x"`,
  ];
  for (const line of secretCases) {
    const { doc } = fromPodfile(line, { budget: 2_000_000 });
    assert.ok(validate(doc).ok, line);
    assert.equal(JSON.stringify(doc).includes('S3CRET'), false, line);
  }
  const hook = [
    'post_install do |i|',
    '  items.grep dir /"a", other = "c/i, # " do |x|',
    '    puts x',
    '  end',
    "  pod 'HookOnly'",
    'end',
    "pod 'Outside'",
  ].join('\n');
  const { doc } = fromPodfile(hook);
  assert.ok(validate(doc).ok);
  const tables = doc.blocks.filter((b) => b.type === 'table');
  assert.equal(tables.length, 1);
  assert.deepEqual(tables[0].rows.map((row) => words(row[0])), ['`Outside`']);
  assert.equal(doc.blocks.find((b) => b.type === 'code').value.includes("pod 'HookOnly'"), true);
});

test('active outer speculation fails closed when inner checkpoints cannot be pushed', () => {
  const secretCases = [
    `puts "#{grep /'a}/}" + (foo(%Q{#{a /b}/im}, MY_KEY = 'S3CRET'))`,
    `puts "#{grep /'a}/}" + %Q{#{a /b}/im} + %Q{#{a /b}/im} + %Q{#{a /b}/im}; MY_KEY = 'S3CRET'`,
    `puts %Q{ { #{grep /'a}/} #{a /b}/im } }; MY_KEY = 'S3CRET'`,
  ];
  for (const line of secretCases) {
    const { doc } = fromPodfile(line);
    assert.ok(validate(doc).ok, line);
    assert.equal(JSON.stringify(doc).includes('S3CRET'), false, line);
  }
  const hookLines = [
    `puts "#{grep /#a}/}" + (foo(%Q{#{a /b}/im}, 1)) do |x|`,
    `puts "#{grep /#a}/}" + %Q{#{a /b}/im} + %Q{#{a /b}/im} + %Q{#{a /b}/im} do |x|`,
    `puts %Q{ { #{grep /#a}/} #{a /b}/im } } do |x|`,
  ];
  for (const callLine of hookLines) {
    const podfile = ['post_install do |i|', `  ${callLine}`, '    puts x', '  end', "  pod 'HookOnly'", 'end', "pod 'Outside'"].join('\n');
    const { doc } = fromPodfile(podfile);
    assert.ok(validate(doc).ok, callLine);
    const tables = doc.blocks.filter((b) => b.type === 'table');
    assert.equal(tables.length, 1, callLine);
    assert.deepEqual(tables[0].rows.map((row) => words(row[0])), ['`Outside`'], callLine);
    assert.equal(doc.blocks.find((b) => b.type === 'code').value.includes("pod 'HookOnly'"), true, callLine);
  }
});

test('Ruby control/bell/backspace/escape/octal-wrap/spaced-unicode escapes, decoded 0x20 and escaped quotes in TEXT_URL redact secrets', () => {
  const lines = [
    String.raw`source "https:\cI//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`source "https:\C-i//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\cI//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\C-i//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\411//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\u{ 9 }//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\a//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\b//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`puts "https:\e//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`source "https:/\s/bot:p@S3CRET@example.invalid/specs"`,
    String.raw`source "https:\x20//bot:space S3CRET@example.invalid/specs"`,
    String.raw`puts "see ssh://user:\"p@S3CRET@example.invalid/specs"`,
    String.raw`source "https:\c\\//bot:p@S3CRET@example.invalid/specs"`,
    String.raw`source "/\s/bot:p@S3CRET@example.invalid/specs"`,
    String.raw`source "ssh:\x20//bot:p@S3CRET@example.invalid/specs"`,
  ];
  const { doc } = fromPodfile(lines.join('\n'));
  assert.ok(validate(doc).ok);
  assert.equal(JSON.stringify(doc).includes('S3CRET'), false, JSON.stringify(doc));
  assert.equal(JSON.stringify(doc).includes('"type":"link"'), false);
});

test('hasAuthorityAt skips Ruby percent, char and regex literals inside interpolations and rejects bogus afterBrace tails', () => {
  const cases = [
    `puts "https://bot:#{a /b}S3CRET#{%q(")}@example.invalid/im + 1"; puts "}"`,
    `puts "https://bot:#{a /b}S3CRET#{%q({)}@example.invalid/im + 1"; puts "}"`,
    `puts "https://bot:#{a /b}S3CRET#{?"}@example.invalid/im + 1"; puts "}"`,
    `puts "https://bot:#{a /b}S3CRET#{/{/}@example.invalid/im + 1"; puts "}"`,
    `a = 10; b = 2; puts "#{a /b}/im + 1"; MY_KEY = 'S3CRET'; puts "}"`,
    `puts "https://bot:#{a /b}S3CRET#{%Q(") + %w(}) + %i[}] + %r{}} + %x<}> + %s(})}@example.invalid/im + 1"; puts "}"`,
    `puts "https://bot:#{a /b}S3CRET#{?{}@example.invalid/im + 1"; puts "}"`,
    `puts "https://bot:#{a /b}S3CRET#{/[}]/}@example.invalid/im + 1"; puts "}"`,
    `a = 10; b = 2; puts "#{a /b}/im == 1"; MY_KEY = 'S3CRET'; puts "}"`,
    `a = 10; b = 2; puts "#{a /b}/im - 1"; MY_KEY = 'S3CRET'; puts "}"`,
  ];
  for (const line of cases) {
    const { doc } = fromPodfile(line);
    assert.ok(validate(doc).ok, line);
    assert.equal(JSON.stringify(doc).includes('S3CRET'), false, line);
  }
});

test('hasAuthorityAt and PATH_SUFFIX memoize and charge rescans in linear time under 250 ms', () => {
  const W = 1224;
  const M = 500_000;
  const authPayload = `puts "https://bot:S3CRET#{ ${'a /['.repeat(W)}] }#{;${'{'.repeat(M / 2)}${'}'.repeat(M / 2)}}@/im + 1"; puts "}"`;
  const pathPayload = `puts "#{ ${'a /['.repeat(W)}] }/im?${'a'.repeat(M)}"; MY_KEY = 'S3CRET'`;
  for (const payload of [authPayload, pathPayload]) {
    const { doc } = underBudget(250, () => fromPodfile(payload, { budget: 2_000_000 }));
    assert.ok(validate(doc).ok);
    assert.equal(JSON.stringify(doc).includes('S3CRET'), false);
  }
});

test('nested innerStack speculations, drop confirmation ranges, and char-class scans stay linear in time and heap', () => {
  // Finding 1: repeated and nested #{a /b} inside a double-quoted string with trailing /"
  for (const n of [22, 30, 500, 5_000]) {
    const repeated = `a = 1; b = 1; x = "${'#{a /b}'.repeat(n)}/"`;
    const nested = `a = 1; b = 1; x = "${'#{a /'.repeat(n)}${'b}'.repeat(n)}/"`;
    for (const payload of [repeated, nested]) {
      const { doc } = underBudget(100, () => fromPodfile(payload, { budget: 2_000_000 }));
      assert.ok(validate(doc).ok);
    }
  }
  // Finding 2: O(1) confirmed-range descriptors avoid O(N^2) time and >2 GB heap blowup
  const n2 = 12_000;
  const f2Cases = [
    `foo /"a"/ ; ${'"#{a; '.repeat(n2)}${'b /x/; '.repeat(n2)}${'}"'.repeat(n2)} ;`,
    `foo /"a"/ ; %Q(${'(#{1}'.repeat(n2)}#{${'b /x/; '.repeat(n2)}}${')'.repeat(n2)}) ;`,
  ];
  for (const payload of f2Cases) {
    // The heap is read inside the timed work, so a second reading does not add the first one's.
    const { doc, hDelta } = underBudget(150, () => {
      const h0 = process.memoryUsage().heapUsed;
      const read = fromPodfile(payload, { budget: 2_000_000 });
      return { doc: read.doc, hDelta: process.memoryUsage().heapUsed - h0 };
    });
    assert.ok(validate(doc).ok);
    assert.ok(hDelta < 60 * 1024 * 1024, `heap grew ${(hDelta / 1048576).toFixed(1)} MB`);
  }
  // Finding 3: limit-bounded char-class scan stays linear on repeated open classes
  for (const payload of [`${'a /[ '.repeat(40_000)}]`, `${'a /[ '.repeat(40_000)}] /'`]) {
    const { doc } = underBudget(100, () => fromPodfile(payload, { budget: 2_000_000 }));
    assert.ok(validate(doc).ok);
  }
});

test('Ruby control/meta escapes, nested URL control escapes, and WHATWG special schemes stay aligned and hide secrets', () => {
  // Finding 4: control/meta escapes in strings, char literals, percent literals, pod options, and hooks
  const f4Lines = [
    String.raw`x = "\c\"" ; API_TOKEN = "SECRET_F4A"`,
    String.raw`x = "\c"" ; API_TOKEN = "SECRET_F4A2"`,
    String.raw`x = "\C-\"" ; API_TOKEN = "SECRET_F4B"`,
    String.raw`x = "\C-"" ; API_TOKEN = "SECRET_F4B2"`,
    String.raw`x = "\M-\"" ; API_TOKEN = "SECRET_F4C"`,
    String.raw`x = "\M-"" ; API_TOKEN = "SECRET_F4C2"`,
    String.raw`x = "\c#{" ; API_TOKEN = "SECRET_F4D"`,
    String.raw`x = "\M-#{" ; API_TOKEN = "SECRET_F4D2"`,
    String.raw`x = ?\c" ; API_TOKEN = "SECRET_F4E"`,
    String.raw`x = ?\M-" ; API_TOKEN = "SECRET_F4E2"`,
    String.raw`x = ?\C-\M-" ; API_TOKEN = "SECRET_F4E3"`,
    String.raw`x = %Q(\c() ; API_TOKEN = "SECRET_F4F"`,
    String.raw`x = %Q(\M-() ; API_TOKEN = "SECRET_F4F2"`,
    String.raw`pod "Foo", :note => "\M-\"", :api_key => "SECRET_F4G"`,
    String.raw`pod "Foo", :note => "\M-"", :api_key => "SECRET_F4G2"`,
  ];
  for (const line of f4Lines) {
    const { doc } = fromPodfile(line);
    assert.ok(validate(doc).ok, line);
    assert.equal(JSON.stringify(doc).includes('SECRET_F4'), false, line);
  }
  for (const body of [String.raw`x = "\M-""`, String.raw`x = "\c" ; end"`]) {
    const hook = ['post_install do |i|', `  ${body}`, '  pod "EscapedPod"', 'end', 'pod "Outside"'].join('\n');
    const { doc } = fromPodfile(hook);
    assert.ok(validate(doc).ok, body);
    const tables = doc.blocks.filter((b) => b.type === 'table');
    assert.equal(tables.length, 1, body);
    assert.deepEqual(tables[0].rows.map((row) => words(row[0])), ['`Outside`'], body);
    assert.equal(doc.blocks.find((b) => b.type === 'code').value.includes('pod "EscapedPod"'), true, body);
  }
  // Finding 5: nested control escapes in ESC_WS_BODY and single-backslash WHATWG special schemes
  const f5Lines = [
    String.raw`puts "https:/\c\x49/bot:SECRET_F5A@example.invalid/specs"`,
    String.raw`puts "https:/\C-\x49/bot:SECRET_F5B@example.invalid/specs"`,
    String.raw`puts "https:/\c\111/bot:SECRET_F5C@example.invalid/specs"`,
    `puts "https:/\\c\t/bot:SECRET_F5D@example.invalid/specs"`,
    `puts "https:\\c\t/bot:SECRET_F5D2@example.invalid/specs"`,
    String.raw`puts "https:\c-/bot:SECRET_F5D3@example.invalid/specs"`,
    String.raw`source "ftp:\\bot:SECRET_F5E1@example.invalid/specs"`,
    String.raw`puts 'ftp:\bot:SECRET_F5E2@example.invalid/specs'`,
    String.raw`puts 'ws:\bot:SECRET_F5E3@example.invalid/specs'`,
    String.raw`puts 'wss:\bot:SECRET_F5E4@example.invalid/specs'`,
    String.raw`puts 'see wss:\bot:SECRET_F5E5@example.invalid/specs'`,
    String.raw`puts 'FTP:\bot:SECRET_F5E6@example.invalid/specs'`,
  ];
  for (const line of f5Lines) {
    const { doc } = fromPodfile(line);
    assert.ok(validate(doc).ok, line);
    assert.equal(JSON.stringify(doc).includes('SECRET_F5'), false, line);
    assert.equal(JSON.stringify(doc).includes('"type":"link"'), false, line);
  }
  // Nested control escapes stay linear (no ReDoS)
  for (const payload of [
    `puts "https://${'\\c\\x49'.repeat(15_000)}@"`,
    `puts "https://${'\\C-\\x49'.repeat(15_000)}@"`,
    `puts "see https://${'\\M-"'.repeat(15_000)}@"`,
  ]) {
    underBudget(100, () => fromPodfile(payload, { budget: 2_000_000 }));
  }
});

test('memo soundness preserves noQuote, fail-closed isolation, inAuthority, root commits, and command regex boundaries', () => {
  const pad = 'x'.repeat(40);
  const cases = [
    // Finding 6: frame.noQuote included in memo context and replayed accurately
    `a = 1; a /"/ ; %%" ; b /"/ ; %[c]"d" ; API_TOKEN = "SECRET_F6"`,
    // Finding 7A: specStack>=2 and post-sp1-rollback fail-closed results never poison clean literalDrop
    `a = 1; f(a /"b", %q(c/), (bar /'/ ; %Q(#{1}${pad}#{grep /}[)]/}))) ; API_TOKEN = 'SECRET_F7A'`,
    `a = 1; f("#{a /"a"}!" + "1 /, 0" + (bar /'/ ; " }" + "#{p /"x"/}" + "#{q /"y"/}" + %Q(#{1}${pad}#{grep /}[)]/}))) ; API_TOKEN = 'SECRET_F7A2'`,
    // Finding 7B: litKey includes frame.inAuthority
    `a = 1; x = "https://bot:#{a /"a"}!" ; d = "1 /, 0; "; bar /'/ ; y = "}#{1}${pad}#{grep /}@"/}" ; API_TOKEN = 'SECRET_F7B'`,
    // Finding 8: root commit handles trailing comment quotes and regexes containing #
    `g /'/ ; API_TOKEN = "SECRET_F8A" # don't`,
    `g /"#/ ; API_TOKEN = 'SECRET_F8B' # ok`,
    // Finding 9: command regex containing } followed by quote or semicolon speculates cleanly
    `x = "#{c /a}"b/}" ; API_TOKEN = 'SECRET_F9' # "`,
    `x = "#{c /a}"; b/}" ; API_TOKEN = 'SECRET_F9B' # "`,
    // Finding 10: scanAuthInterp command regexes, escapes, backslash percent literals, globals, and escaped quotes in hasAuthorityAt/authorityTails
    `puts "https://bot:#{foo /}/}SECRET_F10A@example.invalid/"`,
    String.raw`puts "https://bot:#{"\M-""}SECRET_F10B@example.invalid/"`,
    String.raw`a = 1; b = 1; puts "see https://bot:#{a /b}\"SECRET_F10C@example.invalid/ ; }"`,
    String.raw`a = 1; b = 1; puts "see https://bot:#{a /b}\M-\"SECRET_F10C2@example.invalid/ ; }"`,
    String.raw`a = 1; b = 1; puts "see https://bot:#{a /b}\M-"SECRET_F10C3@example.invalid/ ; }"`,
    String.raw`puts "see https://bot:\M-"SECRET_F10C4@example.invalid/"`,
    String.raw`puts "https://bot:#{%q\}\}SECRET_F10D@example.invalid/"`,
    `puts "https://bot:#{$" ; 1}SECRET_F10E@example.invalid/"`,
    // Finding 11: afterBrace follower allowlist rejects binary/ternary/keyword operators with identifier RHS
    `a = 1; b = 1; x = "#{a /b}/ == x" ; API_TOKEN = "S3CRET_EQ"`,
    `a = 1; b = 1; x = "#{a /b}/ != x" ; API_TOKEN = "S3CRET_NE"`,
    `a = 1; b = 1; x = "#{a /b}/ =~ x" ; API_TOKEN = "S3CRET_MATCH"`,
    `a = 1; b = 1; x = "#{a /b}/ !~ x" ; API_TOKEN = "S3CRET_NMATCH"`,
    `a = 1; b = 1; x = "#{a /b}/ && x" ; API_TOKEN = "S3CRET_AND"`,
    `a = 1; b = 1; x = "#{a /b}/ || x" ; API_TOKEN = "S3CRET_OR"`,
    `a = 1; b = 1; x = "#{a /b}/ ? x : y" ; API_TOKEN = "S3CRET_TERN"`,
    `a = 1; b = 1; x = "#{a /b}/ and x" ; API_TOKEN = "S3CRET_KW_AND"`,
    `a = 1; b = 1; x = "#{a /b}/ if x" ; API_TOKEN = "S3CRET_KW_IF"`,
  ];
  for (const line of cases) {
    const { doc } = fromPodfile(line);
    assert.ok(validate(doc).ok, line);
    assert.equal(JSON.stringify(doc).includes('SECRET_F'), false, line);
    assert.equal(JSON.stringify(doc).includes('S3CRET_'), false, line);
  }
});

test('Ruby punctuation globals, backslash-delimited percent literals, and degraded fallback quiet never leak secrets', () => {
  // Finding 12: punctuation globals and backslash-delimited percent literals
  const f12Lines = [
    `x = $" ; API_TOKEN = "SECRET_F12A"`,
    `x = $' ; API_TOKEN = "SECRET_F12B"`,
    'x = $` ; API_TOKEN = "SECRET_F12C"',
    `x = $$?"a":"b" ; API_TOKEN = "SECRET_F12D"`,
    String.raw`x = %q\a\ ; API_TOKEN = "SECRET_F12E"`,
    String.raw`x = %Q\a\ ; API_TOKEN = "SECRET_F12E2"`,
    String.raw`x = %r\a\ ; API_TOKEN = "SECRET_F12E3"`,
    `$API_TOKEN = "SECRET_F12G"`,
  ];
  for (const line of f12Lines) {
    const { doc } = fromPodfile(line);
    assert.ok(validate(doc).ok, line);
    assert.equal(JSON.stringify(doc).includes('SECRET_F12'), false, line);
  }
  const hook = ['post_install do |i|', '  x = $"', '  if true', '  end', '  pod "EscapedGlobalPod"', 'end', 'pod "Outside"'].join('\n');
  const { doc: hookDoc } = fromPodfile(hook);
  assert.ok(validate(hookDoc).ok);
  const tables = hookDoc.blocks.filter((b) => b.type === 'table');
  assert.equal(tables.length, 1);
  assert.deepEqual(tables[0].rows.map((row) => words(row[0])), ['`Outside`']);
  assert.equal(hookDoc.blocks.find((b) => b.type === 'code').value.includes('pod "EscapedGlobalPod"'), true);

  // Defense-in-depth fallbackQuiet on degraded/unclosed lines
  const degradedCases = [
    `x = "unclosed ; API_TOKEN = 'SECRET_DID1'`,
    `x = "unclosed https://bot:SECRET_DID2@example.invalid/specs`,
  ];
  for (const line of degradedCases) {
    const { doc } = fromPodfile(line);
    assert.ok(validate(doc).ok, line);
    assert.equal(JSON.stringify(doc).includes('SECRET_DID'), false, line);
  }
});

test('a secret assignment whose value is on the next line still hides the value', () => {
  const input = [
    'API_TOKEN =',
    "  'synth_value'",
    'ACCESS_KEY =',
    '  # value follows',
    '',
    '  %q(synth_percent)',
    'post_install do |installer|',
    '  c.build_settings[:CLIENT_SECRET] =',
    '    "synth_hook"',
    'end',
    'pod "App"',
  ].join('\n');
  const { doc } = fromPodfile(input);
  assert.ok(validate(doc).ok);
  const raw = JSON.stringify(doc);
  for (const leak of ['synth_value', 'synth_percent', 'synth_hook']) assert.ok(!raw.includes(leak), `leaked: ${leak}`);
  assert.ok(raw.includes("'(hidden)'"));
});

test('an early @ before many interpolated segments of a URL stays linear', () => {
  const input = `pod "X", :info => "@ https://${'#{x}a'.repeat(60_000)}"`;
  const { doc } = underBudget(250, () => fromPodfile(input));
  assert.ok(validate(doc).ok);
});
