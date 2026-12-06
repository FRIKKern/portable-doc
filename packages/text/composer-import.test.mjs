// SPDX-License-Identifier: Apache-2.0
// fromComposer reads a PHP composer.json (composer-import.js): the name as the title, the description, a facts
// table, platform packages apart from Require and Require-dev, autoload maps, scripts with @ references linked,
// repositories and extra/config keys; credentials hidden; a .json taken only by its root; text kept as text;
// and hostile inputs cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { composerRoot, fromComposer, hideSecrets } from './composer-import.js';
import { format } from './formats/composer.js';

// The doc's blocks in short: a heading as `## text`, a link as `[words](href)`, inline code as `` `x` ``, a
// table as its rows of cell words joined by ' | '.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : (n.value ?? words(n.children ?? [])))).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : words(b.content));
const read = (pkg) => fromComposer(JSON.stringify(pkg), undefined, { title: 'composer' });

const PKG = {
  name: 'acme/lights',
  description: 'Turns   the lights on.',
  type: 'library',
  license: ['MIT', 'GPL-3.0-or-later'],
  homepage: 'https://example.com/lights',
  'minimum-stability': 'dev',
  require: { php: '^8.2', 'ext-json': '*', 'guzzlehttp/guzzle': '^7.8', 'psr/log': '^3.0' },
  'require-dev': { 'phpunit/phpunit': '^11.0', 'ext-xdebug': '*' },
  autoload: { 'psr-4': { 'Acme\\Lights\\': 'src/', '': ['lib/', 'fallback/'] }, files: ['src/helpers.php'] },
  'autoload-dev': { 'psr-4': { 'Acme\\Lights\\Tests\\': 'tests/' }, classmap: ['legacy/'] },
  scripts: { test: 'phpunit', check: ['@test', '@php vendor/bin/phpstan analyse'], deploy: 'API_KEY=abc123 ./deploy https://bot:s3cret@example.com/hook?token=xyz&v=2', 'push-token': 'curl -H "x" https://example.com' },
  'scripts-descriptions': { test: 'Runs the tests.' },
  repositories: [{ type: 'vcs', url: 'https://oauth2:ghp_abc123@github.com/acme/private.git' }, { type: 'path', url: '../packages/*' }, { 'packagist.org': false }],
  extra: { laravel: { providers: ['Acme\\Lights\\Provider'] }, 'branch-alias': { 'dev-main': '1.x-dev' } },
  config: { 'sort-packages': true, 'github-oauth': { 'github.com': 'ghp_secret' } },
};

test('a composer.json with platform packages, require-dev, psr-4 and files autoload, scripts with an @ reference, a VCS repository with a token and extra imports to its tables, the token hidden', () => {
  const { doc, notices } = read(PKG);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'acme/lights');
  assert.deepEqual(doc.blocks.map(short), [
    'Turns the lights on.',
    ['Field | Value', 'type | library', 'license | MIT, GPL-3.0-or-later', 'homepage | [https://example.com/lights](https://example.com/lights)', 'minimum-stability | dev', 'php | `^8.2`'],
    '## Platform',
    ['Package | Version | In', '`php` | `^8.2` | require', '`ext-json` | `*` | require', '`ext-xdebug` | `*` | require-dev'],
    '## Require',
    ['Package | Version', '`guzzlehttp/guzzle` | `^7.8`', '`psr/log` | `^3.0`'],
    '## Require-dev',
    ['Package | Version', '`phpunit/phpunit` | `^11.0`'],
    '## Autoload',
    ['Kind | Namespace | Paths', 'psr-4 | `Acme\\Lights\\` | src/', 'psr-4 | (any) | lib/, fallback/', 'files |  | src/helpers.php'],
    '## Autoload-dev',
    ['Kind | Namespace | Paths', 'psr-4 | `Acme\\Lights\\Tests\\` | tests/', 'classmap |  | legacy/'],
    '## Scripts',
    [
      'Script | Runs | About',
      '`test` | `phpunit` | Runs the tests.',
      '`check` | [@test](#scripts), `@php vendor/bin/phpstan analyse` | ',
      '`deploy` | `API_KEY=(hidden) ./deploy https://(hidden)@example.com/hook?token=(hidden)&v=2` | ',
      '`push-token` | (hidden) | ',
    ],
    '## Repositories',
    ['Type | URL', 'vcs | https://(hidden)@github.com/acme/private.git', 'path | ../packages/*', 'packagist.org | (turned off)'],
    'Extra: laravel, branch-alias',
    'Config: sort-packages, github-oauth',
  ]);
  for (const secret of ['abc123', 's3cret', 'xyz', 'ghp_', 'Provider']) assert.ok(!JSON.stringify(doc).includes(secret), secret);
  // The same through import's table, by the .json's root.
  assert.deepEqual(importText('composer.json', JSON.stringify(PKG)), { doc, notices });
});

test('hideSecrets in code hides a Bearer, Basic or Digest value, a secret header or JSON key, a --password value, and keeps flags that only hold a word', () => {
  const c = (s) => hideSecrets(s, { code: true });
  assert.equal(c('curl -H "Authorization: Bearer eyJabc.def.ghi" https://h/x'), 'curl -H "Authorization: Bearer (hidden)" https://h/x');
  assert.equal(c("curl -H 'authorization:bearer abcdefgh123' https://h"), "curl -H 'authorization:bearer (hidden)' https://h");
  assert.equal(c("curl -H 'Authorization: Basic dXNlcjpwYXNz' https://h"), "curl -H 'Authorization: Basic (hidden)' https://h");
  assert.equal(c('curl -H \'Authorization: Digest username="a", response="deadbeef"\' https://h'), 'curl -H \'Authorization: Digest (hidden)\' https://h');
  assert.equal(c('curl -d "{\\"token\\":\\"abc\\",\\"name\\":\\"x\\"}" https://h'), 'curl -d "{\\"token\\":\\"(hidden)\\",\\"name\\":\\"x\\"}" https://h');
  assert.equal(c('login --password $(cat f) --no-password foo'), 'login --password (hidden) --no-password foo');
  assert.equal(c('echo key: done && docker run -v monkey:/app x'), 'echo key: done && docker run -v monkey:/app x');
  assert.equal(c('npm config set //host/:_authToken abc123 && curl -u user:pass123 https://h'), 'npm config set //host/:_authToken (hidden) && curl -u user:(hidden) https://h');
  assert.equal(c("mysql -h db -psecretpw app && mkdir -p out && curl -H 'Cookie: session=abc; id=2' x"), "mysql -h db -p(hidden) app && mkdir -p out && curl -H 'Cookie: (hidden)' x");
  assert.equal(c("curl -H 'X-Api-Key: abc123' -H 'PRIVATE-TOKEN: glpat-x' https://h"), "curl -H 'X-Api-Key: (hidden)' -H 'PRIVATE-TOKEN: (hidden)' https://h");
  assert.equal(c(`node -e '{"api_key":"abc","token":"t0k","name":"x"}'`), `node -e '{"api_key":"(hidden)","token":"(hidden)","name":"x"}'`);
  assert.equal(c('psql --password hunter2 -h db --port 5432'), 'psql --password (hidden) -h db --port 5432');
  assert.equal(c('deploy --api-key "a b" --verbose'), 'deploy --api-key (hidden) --verbose');
  assert.equal(c('jq --sort-keys . package.json && jest --monkey patch.js --tokenizer bert'), 'jq --sort-keys . package.json && jest --monkey patch.js --tokenizer bert');
  assert.equal(c('run --token-stdin --port 80 PORT=80'), 'run --token-stdin --port 80 PORT=80');
});

test('hideSecrets hides an _authToken= or _auth= after a colon, a quoted or escaped SECRET=value and a $( ) or ${ } value, and leaves prose alone', () => {
  assert.equal(hideSecrets('npm config set //registry.npmjs.org/:_authToken=npm_abc123'), 'npm config set //registry.npmjs.org/:_authToken=(hidden)');
  assert.equal(hideSecrets('npm config set //h/:_auth=dXNlcjpwYXNz'), 'npm config set //h/:_auth=(hidden)');
  assert.equal(hideSecrets('env "API_SECRET=s3cr3t" node seed.js'), 'env "API_SECRET=(hidden)" node seed.js');
  assert.equal(hideSecrets("env 'DB_PASSWORD=x y' run"), "env 'DB_PASSWORD=(hidden)' run");
  assert.equal(hideSecrets('env "A_SECRET=a\\"b c" run'), 'env "A_SECRET=(hidden)" run');
  assert.equal(hideSecrets('A_SECRET="a\\"b c" run'), 'A_SECRET=(hidden) run');
  assert.equal(hideSecrets('TOKEN=$(echo sec ret) NPM_TOKEN=${X:-abc def} go'), 'TOKEN=(hidden) NPM_TOKEN=(hidden) go');
  assert.equal(hideSecrets('PRIVATE_KEY="-----BEGIN KEY-----\nabc\n-----END KEY-----" run'), 'PRIVATE_KEY=(hidden) run');
  assert.equal(hideSecrets('env "PRIVATE_KEY=-----BEGIN\nabc" run'), 'env "PRIVATE_KEY=(hidden)" run');
  assert.equal(hideSecrets('cross-env API_KEY=abc,run TOKEN=abc>out'), 'cross-env API_KEY=(hidden),run TOKEN=(hidden)>out');
  // Words, not code: a description about Bearer or Authorization keeps its words.
  assert.equal(hideSecrets('Supports Bearer authentication; Authorization: required for admin'), 'Supports Bearer authentication; Authorization: required for admin');
  // Words hold a credential too when it looks like one: a Bearer or Authorization value with a digit, a --password value.
  assert.equal(hideSecrets('Call it with Authorization: Bearer abc123def456 or --password hunter2'), 'Call it with Authorization: Bearer (hidden) or --password (hidden)');
  assert.equal(hideSecrets('Use the --token option'), 'Use the --token option');
});

test('hideSecrets reads hostile code in linear time: runs of letters and _, quotes, escapes and expansions', () => {
  for (const s of ['a_'.repeat(150_000), 'aB_-'.repeat(75_000), '"A_KEY=\\'.repeat(40_000), ' T=$('.repeat(60_000), '"'.repeat(300_000), 'X-Api-Key'.repeat(30_000)]) underBudget(1000, () => hideSecrets(s, { code: true }));
});

test('hideSecrets hides a bare JWT anywhere, in code and in words, in linear time', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl';
  assert.equal(hideSecrets(`./run ${jwt} --verbose`, { code: true }), './run (hidden) --verbose');
  assert.equal(hideSecrets(`Paste ${jwt} here`), 'Paste (hidden) here');
  assert.equal(hideSecrets('eyJ is how a JWT starts'), 'eyJ is how a JWT starts');
  const jwe = 'eyJhbGciOiJSU0EtT0FFUCJ9.a2V5.aXY.Y2lwaGVy.dGFn';
  assert.equal(hideSecrets(`decrypt ${jwe} and ${jwt}==`, { code: true }), 'decrypt (hidden) and (hidden)');
  const long = `eyJ${'a'.repeat(5000)}.eyJ${'b'.repeat(9000)}.${'c'.repeat(5000)}`;
  assert.equal(hideSecrets(`x ${long} y`), 'x (hidden) y');
  for (const s of ['eyJ'.repeat(100_000), 'eyJab.'.repeat(60_000), '-eyJ'.repeat(250_000), '.eyJ'.repeat(250_000), '/eyJa.eyJ'.repeat(100_000)]) underBudget(1000, () => hideSecrets(s, { code: true }));
});

test('hideSecrets hides a URL user, a secret-named query value and NAME=value word, and leaves the rest', () => {
  assert.equal(hideSecrets('git clone https://u:p@h/x.git --password=hunter2 DB_PASSWORD="x" PORT=80 ?a=1'), 'git clone https://(hidden)@h/x.git --password=(hidden) DB_PASSWORD=(hidden) PORT=80 ?a=1');
  assert.equal(hideSecrets('https://h/x?api_key=1&page=2'), 'https://h/x?api_key=(hidden)&page=2');
  assert.equal(
    hideSecrets(`curl -H 'Authorization: Basic dXA6cHc=' //r.example.com/:_auth=b64 "APP_SECRET=s1 x" FOO='API_KEY=s2' --api-token s3 --token --verbose`, { code: true }),
    `curl -H 'Authorization: Basic (hidden)' //r.example.com/:_auth=(hidden) "APP_SECRET=(hidden)" FOO='API_KEY=(hidden)' --api-token (hidden) --token --verbose`,
  );
});

test('a .json is taken only when its root has a vendor/package name and a require or autoload key', () => {
  const NOT = [
    JSON.stringify({ title: 'Doc', blocks: [] }),
    JSON.stringify({ name: '@acme/lights', version: '1.0.0', scripts: { build: 'tsc' }, dependencies: { zod: '^3.0.0' } }),
    JSON.stringify({ name: 'lights', require: { php: '^8' } }),
    JSON.stringify({ name: 'acme/lights', description: 'no require' }),
    JSON.stringify({ meta: { name: 'acme/lights', require: {} } }),
    JSON.stringify([{ name: 'acme/lights', require: {} }]),
    JSON.stringify({ openapi: '3.1.0', info: { title: 'Pets', version: '1.0' }, paths: {} }),
  ];
  for (const text of NOT) {
    assert.equal(composerRoot(text), false, text);
    assert.notEqual(formatOf('a.json', text)?.id, 'composer', text);
  }
  assert.equal(formatOf('doc.json', NOT[0]), undefined);
  assert.equal(formatOf('composer.json', JSON.stringify(PKG))?.id, 'composer');
  assert.equal(formatOf('composer.json', JSON.stringify({ name: 'acme/x', autoload: {} }))?.id, 'composer');
  assert.match(fromComposer('not json').failure.message, /not JSON/);
  assert.match(fromComposer('[1]').failure.message, /not a composer\.json/);
});

test('{ } < > in the text stay text, as written', () => {
  const { doc, notices } = read({ name: 'a/<b>{x}</b>', description: 'Use {{ name }} or <script>', require: { '{a}/<b>': '<2 || >3' }, scripts: { '<s>': 'echo "{}" > out.txt < in.txt' } });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'a/<b>{x}</b>');
  assert.deepEqual(doc.blocks.map(short), ['Use {{ name }} or <script>', '## Require', ['Package | Version', '`{a}/<b>` | `<2 || >3`'], '## Scripts', ['Script | Runs', '`<s>` | `echo "{}" > out.txt < in.txt`']]);
});

test('a 10,000-deep extra object, 100,000 requires and 5 MB script commands end with the budget notice, each under 1 s', () => {
  const n = 10_000;
  const require = Object.fromEntries(Array.from({ length: 100_000 }, (_, i) => [`acme/dep-${i}`, `^${i}.0`]));
  const long = 'x'.repeat(5_000_000);
  const CASES = {
    deep: JSON.stringify({ name: 'acme/deep', extra: 'DEEP', require }).replace('"DEEP"', `${'{"a":'.repeat(n)}1${'}'.repeat(n)}`),
    requires: JSON.stringify({ name: 'acme/many', require }),
    long: JSON.stringify({ name: 'acme/long', scripts: { a: long, b: long, c: long } }),
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromComposer(text));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this composer.json was not read: the import's work budget ran out.", name);
  }
  // One 5 MB command within the budget is read whole, its secrets hidden in linear time.
  const one = underBudget(1000, () => fromComposer(JSON.stringify({ name: 'acme/one', scripts: { a: '//a?b-c --k-'.repeat(400_000) } })));
  assert.deepEqual(one.notices, []);
  assert.equal(one.doc.blocks.at(-1).rows[0][1][0].value.length, 4_800_000);
});

test('the format file reads its sample as import, convert, MCP and the playground do', () => {
  const { doc, notices } = format.read(format.sample, { name: 'composer.json' });
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'acme/lights');
  assert.deepEqual(doc.blocks.map(short), [
    'Turns the lights on.',
    ['Field | Value', 'type | library', 'license | MIT', 'php | `^8.2`'],
    '## Platform',
    ['Package | Version | In', '`php` | `^8.2` | require', '`ext-json` | `*` | require'],
    '## Require',
    ['Package | Version', '`guzzlehttp/guzzle` | `^7.8`'],
    '## Autoload',
    ['Kind | Namespace | Paths', 'psr-4 | `Acme\\Lights\\` | src/'],
    '## Scripts',
    ['Script | Runs', '`test` | `phpunit`', '`check` | [@test](#scripts), `phpstan analyse`'],
  ]);
  // Its own ending first, as convert --from and the MCP import tool name their file by it; a .json only by its root.
  assert.deepEqual(format.ends, ['composer', 'json']);
  assert.equal(format.root(format.sample, 'json'), true);
  assert.equal(formatOf('doc.composer', '{}')?.id, 'composer');
  assert.equal(formatOf('doc.json', JSON.stringify({ title: 'Doc', blocks: [] })), undefined);
});
