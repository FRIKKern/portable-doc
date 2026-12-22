// SPDX-License-Identifier: Apache-2.0
// Where an address can be written in each dependency and settings format (import-mask.test.mjs): a file per place,
// with § where the address goes. How it is written there is the format's `as`, unless the place says otherwise:
//   plain    as it is            json     in a JSON string        ruby   in a double-quoted Ruby string
//   hcl      in an HCL string    xml      as XML text             command  in a shell command, as it is
//   unit     in a systemd command, as it is
const at = (as, ...files) => files.map((file) => ({ as, file }));
const each = (as, line, places) => places.map((place) => ({ as, file: line(place) }));
const json = (...values) => values.map((value) => ({ as: 'json', file: JSON.stringify(value, null, 2) }));
const note = (after) => at('plain', `# see § there\n${after}`);

export const PLACES = {
  brewfile: [
    ...note('brew "a"'), ...at('plain', 'brew "a" # see § there', 'brew other(1) # §'),
    ...at('ruby', 'tap "a/b", "§"', 'brew "§"', 'brew "a", args: ["§"]', 'cask_args appdir: "§"\ncask "a"', 'cask "a", args: { appdir: "§" }', 'mas "§", id: 4', 'brew other("§")', 'if x?\n  brew "§"\nend'),
  ],
  gemfile: [
    ...note('gem "a"'), ...at('plain', 'gem "a" # see § there', 'gem "a",\n  "1" # see § there', 'if x\n  # see § there\nend'),
    ...at('ruby', 'source "§"', 'ruby "3", engine: "§"', 'gemspec path: "§"', 'gem "§"', 'gem "a", "§"', 'gem "a", git: "§", branch: "b"', 'gem "a", git: "https://h.example.test", ref: "§"', 'gem "a", github: "§"',
      'gem "a", path: "§"', 'gem "a", source: "§"', 'gem "a", require: "§"', 'gem "a", platforms: ["§"]', 'gem "a", glob: "§"', 'gem "a", group: "§"', 'group "§" do\n  gem "a"\nend', 'source "§" do\n  gem "a"\nend',
      'git "§", tag: "t" do\n  gem "a"\nend', 'platforms "§" do\n  gem "a"\nend', 'eval_gemfile "§"', 'if x("§")\n  gem "a"\nend'),
  ],
  podfile: [
    ...note('pod "a"'), ...at('plain', 'pod "a" # see § there', 'post_install do |i|\n  # see § there\nend'),
    ...at('ruby', 'platform :ios, "§"', 'source "§"', 'workspace "§"', 'project "§"', 'use_frameworks! :linkage => "§"', 'pod "§"', 'pod "a", "§"', 'pod "a", :git => "§", :branch => "b"', 'pod "a", :git => "https://h.example.test", :tag => "§"',
      'pod "a", :path => "§"', 'pod "a", :podspec => "§"', 'pod "a", :subspecs => ["§"]', 'pod "a", :x => { :y => "§" }', 'target "§" do\n  pod "a"\nend', 'target "a" do\n  source "§"\nend', 'post_install do |i|\n  puts "§"\nend', 'x = y("§")'),
  ],
  composer: json(
    { name: '§', require: {} }, { description: '§', require: {} }, { homepage: '§', require: {} }, { license: '§', require: {} }, { require: { '§': '1' } }, { require: { a: '§' } }, { 'require-dev': { a: '§' }, require: {} },
    { repositories: [{ type: 'vcs', url: '§' }], require: {} }, { scripts: { a: '§' }, require: {} }, { scripts: { a: ['b', 'c §'] }, require: {} }, { autoload: { 'psr-4': { 'A\\': '§' } }, require: {} },
  ),
  packagejson: json(
    { name: '§', version: '1' }, { name: 'a', description: '§' }, { name: 'a', homepage: '§' }, { name: 'a', repository: '§' }, { name: 'a', repository: { type: 'git', url: '§' } }, { name: 'a', license: '§' },
    { name: 'a', scripts: { b: '§' } }, { name: 'a', scripts: { b: 'curl § -o x' } }, { name: 'a', dependencies: { b: '§' } }, { name: 'a', dependencies: { '§': '1' } }, { name: 'a', devDependencies: { b: '§' } }, { name: 'a', engines: { node: '§' } }, { name: 'a', bin: { b: '§' } },
  ),
  turbo: json({ $schema: '§', tasks: { a: {} } }, { extends: ['§'], tasks: { a: {} } }, { globalDependencies: ['§'], tasks: { a: {} } }, { tasks: { '§': {} } }, { tasks: { a: { outputs: ['§'] } } }, { tasks: { a: { dependsOn: ['§'] } } }, { tasks: { a: { inputs: ['§'] } } }),
  tsconfig: [
    ...json({ extends: '§', compilerOptions: {} }, { compilerOptions: { outDir: '§' } }, { compilerOptions: { sourceRoot: '§' } }, { compilerOptions: { lib: ['§'] } }, { compilerOptions: { plugins: [{ name: 'x', url: '§' }] } }, { compilerOptions: { paths: { a: ['§'] } } },
      { compilerOptions: { paths: { '§': ['a'] } } }, { compilerOptions: {}, include: ['§'] }, { compilerOptions: {}, references: [{ path: '§' }] }),
    ...at('plain', '{\n  "compilerOptions": {\n    // see § there\n    "strict": true\n  }\n}'),
  ],
  renovate: json(
    { extends: ['§'] }, { extends: [], timezone: '§' }, { extends: [], labels: ['§'] }, { extends: [], packageRules: [{ matchPackageNames: ['§'], enabled: false }] },
    { extends: [], packageRules: [{ matchPackageNames: ['a'], groupName: '§' }] }, { extends: [], hostRules: [{ matchHost: '§', hostType: 'npm' }] }, { extends: [], schedule: ['§'] },
  ),
  prettierrc: json({ semi: true, parser: '§' }, { semi: true, plugins: ['§'] }, { semi: true, other: '§' }, { semi: true, overrides: [{ files: '§', options: { semi: false } }] }, { semi: true, overrides: [{ files: 'a', options: { parser: '§' } }] }),
  eslintrc: json({ extends: ['§'], rules: {} }, { parser: '§', rules: {} }, { plugins: ['§'], rules: {} }, { rules: { a: ['error', '§'] } }, { rules: { a: ['error', { b: '§' }] } }, { globals: { '§': 'readonly' }, rules: {} }, { overrides: [{ files: ['§'], rules: { a: 'off' } }], rules: {} }),
  vercel: json(
    { framework: '§' }, { buildCommand: '§' }, { outputDirectory: '§' }, { redirects: [{ source: '§', destination: '/' }] }, { redirects: [{ source: '/a', destination: '§' }] }, { redirects: [{ source: '/a', destination: '/', has: [{ type: 'host', value: '§' }] }] }, { rewrites: [{ source: '/a', destination: '§' }] },
    { headers: [{ source: '§', headers: [{ key: 'a', value: 'b' }] }] }, { headers: [{ source: '/a', headers: [{ key: 'Link', value: '§' }] }] }, { functions: { '§': { memory: 1 } } }, { crons: [{ path: '§', schedule: '* * * * *' }] }, { crons: [{ path: '/', schedule: '§ * * * *' }] }, { env: { '§': 'a' } },
  ),
  firebase: json(
    { hosting: { public: '§' } }, { hosting: { public: 'a', ignore: ['§'] } }, { hosting: { public: 'a', redirects: [{ source: '/a', destination: '§', type: 301 }] } }, { hosting: { public: 'a', redirects: [{ source: '§', destination: '/', type: 301 }] } }, { hosting: { public: 'a', rewrites: [{ source: '**', destination: '§' }] } },
    { hosting: { public: 'a', headers: [{ source: '/a', headers: [{ key: 'Link', value: '§' }] }] } }, { functions: { source: '§' } }, { functions: { source: 'a', predeploy: ['§'] } }, { firestore: { rules: '§' } }, { hosting: { site: '§', public: 'a' } },
  ),
  pom: each('xml', (place) => `<project><artifactId>a</artifactId>${place}</project>`, [
    '<name>§</name>', '<description>§</description>', '<description><![CDATA[see § there]]></description>', '<url>§</url>', '<version>§</version>', '<parent><groupId>g</groupId><artifactId>p</artifactId><version>§</version></parent>', '<properties><a.url>§</a.url></properties>', '<modules><module>§</module></modules>',
    '<dependencies><dependency><groupId>g</groupId><artifactId>§</artifactId><version>1</version></dependency></dependencies>', '<dependencies><dependency><groupId>g</groupId><artifactId>b</artifactId><version>§</version></dependency></dependencies>',
    '<repositories><repository><id>r</id><url>§</url></repository></repositories>', '<repositories><repository><id>§</id><url>a</url></repository></repositories>', '<build><plugins><plugin><groupId>g</groupId><artifactId>§</artifactId></plugin></plugins></build>',
  ]),
  csproj: each('xml', (place) => `<Project Sdk="Microsoft.NET.Sdk">${place}</Project>`, [
    '<PropertyGroup><Description>§</Description></PropertyGroup>', '<PropertyGroup><PackageProjectUrl>§</PackageProjectUrl></PropertyGroup>', '<PropertyGroup><RestoreSources>a;§;b</RestoreSources></PropertyGroup>',
    '<ItemGroup><PackageReference Include="§" Version="1" /></ItemGroup>', '<ItemGroup><PackageReference Include="a" Version="§" /></ItemGroup>', '<ItemGroup><ProjectReference Include="§" /></ItemGroup>',
  ]),
  pyrequirements: at('plain', '# see § there\na==1', 'a==1 # see § there', '--index-url §', '--extra-index-url §', '--find-links §', '-r §', 'a @ §', '-e §#egg=a', '§', 'a==1 ; python_version > "§"', '--other §', 'a==1\n    # via §'),
  redirects: at('plain', '# see § there\n/a /b', '/a §', '§ /b', '/a § 301', '/a id=:id § 302!', '/a /b 301 Country=§'),
  nginx: each('plain', (place) => `http { server { listen 80; server_name a; ${place} } }`, [
    'location / { proxy_pass §; }', 'location / { proxy_pass "§"; }', 'location § { root /a; }', 'root §;', 'return 301 §;', 'add_header Link §;', 'location / { proxy_set_header Origin §; proxy_pass http://a; }', '\n# see § there\nlocation / { root /a; }\n', 'location / { alias §; }',
  ]),
  caddyfile: at('plain', '§ {\n  respond ok\n}', 'a.example {\n  reverse_proxy §\n}', 'a.example {\n  reverse_proxy /a/* b:1 §\n}', 'a.example {\n  redir § 301\n}', 'a.example {\n  root * §\n}', 'a.example {\n  # see § there\n  file_server\n}', '# see § there\na.example {\n  file_server\n}',
    'a.example {\n  handle /a {\n    reverse_proxy §\n  }\n}', 'a.example {\n  reverse_proxy {\n    to §\n  }\n}', '{\n  acme_ca §\n}\na.example {\n  file_server\n}', 'a.example {\n  respond "§" 200\n}', 'a.example {\n  header Link "§"\n}'),
  terraform: at('hcl', 'module "a" {\n  source = "§"\n}', 'variable "a" {\n  description = "§"\n}', 'variable "a" {\n  default = "§"\n}', 'variable "a" {\n  default = ["b", "§"]\n}', 'output "a" {\n  description = "§"\n  value = 1\n}', 'terraform {\n  required_providers {\n    a = {\n      source = "§"\n    }\n  }\n}', 'module "§" {\n  source = "a"\n}'),
  editorconfig: at('plain', '# see § there\n[*]\nindent_size = 2', '[*]\n# see § there\nindent_size = 2', '[*]\nother = §', '[§]\nindent_size = 2', '[*]\nindent_size = 2 ; see § there'),
  codeowners: at('plain', '# see § there\n* @a', '* @a # see § there', '§ @a', '* §', '# # §\n* @a', '[§]\n* @a'),
  securitytxt: [
    ...each('plain', (name) => `Contact: mailto:a@b.example\nExpires: 2030-01-01T00:00:00Z\n${name}: §`, ['Contact', 'Encryption', 'Acknowledgments', 'Canonical', 'Policy', 'Hiring', 'Other']),
    ...at('plain', 'Contact: §'),
  ],
  dotenv: at('plain', '# see § there\nA=1', 'A=§', 'A="§"', "A='§'", 'export A=§', 'A=1 # see § there'),
  dockerfile: [
    ...at('plain', '# see § there\nFROM a', 'FROM §', 'FROM a AS §', 'FROM a\nARG B=§', 'FROM a\nENV B=§', 'FROM a\nENV B §', 'FROM a\nENV B="§" C=1', 'FROM a\nLABEL b=§', 'FROM a\nLABEL b="see § there"', 'FROM a\nWORKDIR §', 'FROM a\nUSER §', 'FROM a\nVOLUME §', 'FROM a\nEXPOSE §', '# syntax=§\nFROM a', 'FROM a\nENV §'),
    ...at('command', 'FROM a\nCMD curl § -o x', 'FROM a\nENTRYPOINT curl §', 'FROM a\nHEALTHCHECK CMD curl -f § || exit 1'), ...at('command', 'FROM a\nCMD curl \\\n  §'),
  ],
  makefile: at('plain', '# see § there\na:\n\tb', 'a: ## see § there\n\tb', 'A ?= § ## help\na: ## b\n\tc', 'include §', 'a: § ## b\n\tc', '##@ §\na: ## b\n\tc'),
  crontab: [...at('plain', '# see § there\n0 0 * * * a', 'A=§\n0 0 * * * a', 'A="§"\n0 0 * * * a', '§ * * * * a'), ...at('command', '0 0 * * * curl § -o x', '@daily curl §', '0 0 * * * A=§ b', '0 0 * * * sh -c "curl §"')],
  systemd: [
    ...at('plain', '[Unit]\nDescription=see § there', '[Service]\n# see § there\nUser=a', '[§]\nUser=a'),
    ...at('command', '[Unit]\nDocumentation=§', '[Unit]\nAfter=§', '[Service]\nWorkingDirectory=§', '[Service]\nEnvironmentFile=§', '[Service]\nUser=a §', '[Timer]\nOnCalendar=§', '[Service]\nProtectSystem=§'),
    ...at('unit', '[Service]\nExecStart=/usr/bin/app §', '[Service]\nExecStart=curl § -o x', '[Service]\nEnvironment=A=§', '[Service]\nEnvironment="A=see § there"', '[Socket]\nExecStartPre=/bin/a §'),
  ],
};
