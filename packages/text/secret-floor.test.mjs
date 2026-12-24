// SPDX-License-Identifier: Apache-2.0
// Each settings import keeps to its own list of names (secret-floor.js): whatever a name on it is set to is hidden, however
// the name is written and whatever stands around its value, but for a value that is harmless by itself.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IMPORTS } from '../../scripts/fixtures/import-table.mjs';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { INPUT_FORMATS } from '../cli/import-formats.js';
import { hideText } from './masked-doc.js';
import { FLOOR, harmless, ruleFor } from './secret-floor.js';

test('only what is harmless by itself is shown under a name on a list', () => {
  for (const [name, value] of [
    ['API_KEY', ''], ['API_KEY', 'true'], ['DB_PASSWORD', 'null'], ['API_KEY', '${APP_KEY}'], ['DB_PASSWORD', '$(DB_PASSWORD)'], ['TOKEN_TTL', '15m'], ['TOKEN_TTL', '7200'], ['JWT_EXPIRES_IN', '7d'],
    ['PASSWORD_TIMEOUT', '30s'], ['KEY_FILE', '/run/keys/site.key'], ['TOKEN_PATH', './run/token'], ['KEY_DIR', './keys'], ['keyFile', '/run/keys/site.key'],
  ]) assert.ok(harmless(name, value), `${name}=${value}`);
  for (const [name, value] of [
    ['API_KEY', 'true;x9'], ['API_KEY', '${APP_KEY:-x9}'], ['API_KEY', '${APP_KEY}x9'], ['API_KEY', '$x9kveld'], ['API_KEY', '{{x9}}'], ['API_KEY', '<x9>'], ['API_KEY', '15m'], ['API_KEY', '7200'], ['API_KEY', '/run/keys/site.key'],
    ['MAX_TOKENS', '4096'], ['PASSWORD_TIMEOUT', '4711'], ['PIN_TTL', '4711'], ['SECRET_AGE', '4711'], ['TOKEN_TTL', '/Sommer2024'], ['TOKEN_TTL', '15m x9'], ['KEY_FILE', 'Sommer9x'], ['KEY_FILE', '/run/keys/site.key x9'], ['AUTH_URL', 'https://auth.example.com'], ['KEYCLOAK_REALM', 'shop'],
    ['PROFILE', '/run/a'], ['KEY_PROFILE', '/run/keys/site.key'],
  ]) assert.ok(!harmless(name, value), `${name}=${value}`);
});

const X = 'Sommer1x';
const VALUES = [X, `$${X}`, `/${X}`, `%${X}`, `~${X}`, `{{${X}}}`, `${X}.kveld`, `My.${X}`, `no;${X}`, '483920176'];
const rowOf = (id) => INPUT_FORMATS.find((row) => row.id === id) ?? INPUT_FORMATS.find((row) => row.id === id.replace(/-\w+$/, ''));
// A word that each list takes, and what may stand around it: a prefix or an ending that says something else changes nothing.
const wordFor = (list) => ['token', 'secret'].find((word) => list.test(word) && list.test(`x_${word}`));
const AROUND = [(w) => ['dotnet', w], ['ij', 'resharper', 'csharp', 'new', 'max', 'input', 'version', 'keyword', 'public'].map((a) => (w) => [a, w]), (w) => ['proxy', w, 'x'], (w) => [w, 'by', 'env'], (w) => [w, 'map'], (w) => [w, 'store'], (w) => [w, 'provider'], (w) => [w, 'hint'], (w) => ['a', w, 'reset', 'b']].flat();

for (const [id, entry] of Object.entries(IMPORTS)) {
  const list = FLOOR[entry.floor ?? id] ?? entry.own;
  if (!list || id === 'terraform') continue; // Terraform's list goes by how a name ends, below
  for (const [where, write] of Object.entries(entry.setting ?? {})) {
    test(`${id}, ${where}: a name on its list hides its value, whatever stands around the word`, () => {
      const word = wordFor(list);
      for (const around of AROUND) {
        for (const value of VALUES) {
          const all = JSON.stringify(rowOf(id).read(write(around(word), value), { name: entry.name }));
          assert.ok(!all.includes(value.includes(X) ? X : value), `${around(word).join('_')}=${value}\n${all}`);
        }
      }
    });
  }
}

const js = JSON.stringify;
const read = (id, text, name) => js(rowOf(id).read(text, { name }).doc);
const env = (text) => read('dotenv', `${text}\n`, 'a.env.example');

test('a group under a name that ends as one on Terraform\'s list is hidden whole', () => {
  const tf = (name, value) => read('terraform', `variable "a" {\n  default = { ${name} = { dev = "${value}" } }\n}\nvariable "${name}" {\n  default = { dev = "${value}" }\n}\n`, 'a.tf');
  for (const name of ['auth_token', 'session_secret', 'auth_password', 'cookie_secret', 'oauth_token', 'secrets_map', 'tokens_by_env', 'secret_environment_variables']) assert.ok(!/default.*Sommer1x/.test(tf(name, X)) || name.endsWith('s'), name);
  for (const name of ['secrets_map', 'tokens_by_env', 'secret_environment_variables']) assert.ok(!read('terraform', `variable "${name}" {\n  default = { DB = "${X}" }\n}\n`, 'a.tf').includes(X), name);
});

test('what two readings found stays hidden', () => {
  for (const text of [
    `Server=h;Uid=sa;Pwd=$${X};Database=x`, `CONF='{"pwd":"$${X}"}'`, `NEW_PASS=${X}`, `HTTP_PROXY_PASS=${X}.kveld`, `# password=My.${X}`, `# password=[${X}`, `# token==${X}`, `# password: My.${X}`, `A=https:\\/\\/ada:${X}@h.example.com`, `# [{"key":"DB_PASSWORD","value":"${X}"}]`,
    `CACHE=redis://a:${X}@a.example.com:1,redis://b:${X}@b.example.com:2`,
  ]) assert.ok(!env(text).includes(X), text);
  for (const text of ['NEW_PASS=483920176', 'MAX_PASS=483920176', 'INPUT_PASS=483920176', 'VERSION_PASSWORD=483920176', 'PASSWORD_PIN=483920176']) assert.ok(!env(text).includes('483920176'), text);
  assert.ok(!read('gemfile', "if x\n  gem 'a', git: 'https://a@b.example:Som/mer1x@h.example.com/x.git'\nend\n", 'a.gemfile').includes('mer1x'));
  assert.ok(!read('systemd', `[Service]\nExecStart=/usr/bin/env set a/pass=app -p ./${X} first\n`, 'a.service').includes(X));
  for (const line of [`/usr/bin/backup --engine pg_dump -p ${X}`, `/usr/bin/app --with psql -p ${X}`]) assert.ok(!read('systemd', `[Service]\nExecStart=${line}\n`, 'a.service').includes(X), line);
  for (const value of ['"10.20.30.40"', '"~/.ssh/kveldnatt"', '4711', '12', '1.5']) {
    const shown = read('terraform', `variable "db_host" {\n  default   = ${value}\n  sensitive = true\n}\n`, 'a.tf');
    assert.ok(!shown.includes(value.replaceAll('"', '')), shown);
  }
  const type = read('terraform', 'variable "a" {\n  type      = object({ host = optional(string, "10.20.30.41"), key = optional(string, "~/.ssh/kveldn") })\n  sensitive = true\n}\n', 'a.tf');
  assert.ok(!type.includes('10.20.30.41') && !type.includes('kveldn'), type);
  assert.ok(!read('gomod', "module a\n\nrequire b.example/c v1.0.0 // token='kvsbpf'kvtbpf7Q'\n", 'go.mod').includes('kvtbpf7Q'));
  assert.ok(!read('terraform', `variable "db_secret" {\n  default = { host = "10.20.30.40" }\n}\n`, 'a.tf').includes('10.20.30.40'));
  assert.ok(!read('terraform', `variable "a" {\n  default = { secret_env = { DB = "${X}" } }\n}\n`, 'a.tf').includes(X));
  const map = read('terraform', 'variable "a" {\n  default = { db_password = { path = "~/.ssh/zebra", v = "10.20.30.40", n = "true" } }\n}\n', 'a.tf');
  assert.ok(!map.includes('zebra') && !map.includes('10.20.30.40'), map);
  const scripts = read('composer', js({ name: 'a/b', require: { php: '^8' }, scripts: { 'auth-check': 'phpunit --filter Auth', 'make-token': 'phpunit x9' } }), 'composer.json');
  assert.ok(scripts.includes('phpunit --filter Auth') && !scripts.includes('phpunit x9'));
  assert.ok(!env(`# SetCredential=(hidden)${X}`).includes(X));
  assert.ok(!env('# DB_PASS=TOPSECRET').includes('TOPSECRET'));
  assert.ok(!read('systemd', `[Service]\nEnvironment="PWD=$${X}"\nExecStart=/usr/bin/app -p ${X}.json\n`, 'a.service').includes(X));
});

test('an OpenAPI server\'s address goes through the shared masking of addresses', () => {
  assert.ok(!read('openapi', js({ openapi: '3.0.0', info: { title: 'S', version: '1' }, paths: {}, servers: [{ url: `Server=h;Pwd=$${X};Database=x` }] }), 'openapi.json').includes(X));
});

test('a signed token right after a written line end is hidden, whatever its length', () => {
  for (const middle of [4, 206, 2000]) {
    const signed = `eyJhbGciOiJIUzI1NiIs.eyJ${'Zx9aQ'.repeat(middle)}.${'sIg9x'.repeat(8)}`;
    for (const [id, name, text] of [['dotenv', 'a.env.example', `APP_THING="a\\n${signed}"\n`], ['dockerfile', 'a.Dockerfile', `FROM a\nENV APP_THING="-----${signed}"\n`]]) {
      const out = read(id, text, name);
      assert.ok(!out.includes('sIg9x') && !out.includes('Zx9aQ'), `${id} ${middle}`);
    }
  }
});

test('a token right after what another shape begins with is hidden whole', () => {
  const token = `eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhZGEifQaa.${X}${X}`;
  for (const before of ['https://hooks.slack.com/services/T0/', `SG.${'a1'.repeat(10)}.`, 'eyJaaaaaaaaa.b.', 'https://discord.com/api/webhooks/123456789012345678/', '']) {
    for (const text of [`# see ${before}${token} there\nA=1`, `A="x\\n${before}${token}"`]) {
      const out = env(text);
      assert.ok(!out.includes(X) && !out.includes('eyJzdWIi'), `${text}\n${out}`);
    }
  }
});

test('a second login in one address of a Ruby file\'s runtime line is hidden', () => {
  for (const address of [`https://localhost@x?p=${X}@h.example.com`, `postgres://a@b!?p=${X}@h.example.com/x`, `redis://b@$c?a$${X}@h.example.com`]) {
    assert.ok(!read('gemfile', `if x\n  gem 'a', git: '${address}'\nend\n`, 'a.gemfile').includes(X), address);
  }
});

test('an address is read in several places of a Brewfile, a package.json and a composer.json', () => {
  const brew = read('brewfile', [`tap "acme/tools", "https://ada:${X}@git.example.com/acme/tools.git"`, `puts "https://ada:${X}@host.example.com/x"`, `ENV["THING"] = "https://host.example.com/y?token=${X}"`, `brew "https://ada:${X}@files.example.com/lake.rb"`, `cask "https://files.example.com/lake.rb?token=${X}"`, `cask "lake", args: { token: "${X}", appdir: "/Applications" }`].join('\n'), 'a.brewfile');
  assert.ok(!brew.includes(X), brew);
  for (const kept of ['git.example.com/acme/tools.git', 'host.example.com/x', 'host.example.com/y', 'files.example.com/lake.rb', '"lake"', 'appdir: /Applications']) assert.ok(brew.includes(kept), `${kept}\n${brew}`);
  for (const field of ['X-Amz-Signature', 'X-Amz-Credential', 'sig', 'pass', 'token']) {
    const url = `https://files.example.com/a.tgz?${field}=${X}&page=2`;
    for (const [id, name, file] of [
      ['packagejson', 'package.json', { name: 'lake', version: '1.0.0', dependencies: { a: url } }], ['packagejson', 'package.json', { name: 'lake', version: '1.0.0', repository: url }],
      ['packagejson', 'package.json', { name: 'lake', version: '1.0.0', repository: { type: 'git', url } }], ['packagejson', 'package.json', { name: 'lake', version: '1.0.0', homepage: url }],
      ['composer', 'composer.json', { name: 'acme/lake', require: { php: '^8' }, repositories: [{ type: 'vcs', url }] }],
    ]) {
      const out = read(id, js(file), name);
      assert.ok(!out.includes(X) && out.includes('files.example.com/a.tgz') && out.includes('page=2'), `${id} ${field}\n${out}`);
    }
  }
  const url = `https://ada:${X}@git.example.com/lake.git`;
  for (const [id, name, file] of [
    ...[{ repository: url }, { repository: { type: 'git', url } }, { homepage: url }].map((more) => ['packagejson', 'package.json', { name: 'lake', version: '1.0.0', ...more }]),
    ['composer', 'composer.json', { name: 'acme/lake', require: { php: '^8' }, repositories: [{ type: 'vcs', url }] }],
  ]) {
    const out = read(id, js(file), name);
    assert.ok(!out.includes(X) && out.includes('git.example.com/lake.git'), `${id} ${js(file)}\n${out}`);
  }
});

test('a note in a go.mod goes through the import\'s own steps as it is written', () => {
  const note = (words) => read('gomod', `module a\n\nrequire b.example/c v1.0.0 // ${words}\n`, 'go.mod');
  for (const words of [`db_password: secret,db_password: id'${X}"`, `host pat = db_password: key'token;${X},`, `pat = key|https&h.example.com: ${X}"https:host"`, `https:/${X}=x9;token=b-c:d:$host@\${A}:`, `**Password:** ${X}`]) assert.ok(!note(words).includes(X), words);
  assert.ok(note('see the wiki, page 12, for the token').includes('see the wiki, page 12, for the token'));
});

test('what is never closed takes nothing after it along', () => {
  // The first line of a key or a certificate in a .env, with no last line: each setting after it is in the table.
  for (const [what, name, rest] of [['PRIVATE KEY', 'PRIVATE_KEY', ''], ['PRIVATE KEY', 'PRIVATE_KEY', '...'], ['PRIVATE KEY', 'PRIVATE_KEY', ' # paste yours'], ['CERTIFICATE', 'TLS_CERT', ''], ['PUBLIC KEY', 'PUBLIC_KEY', '']]) {
    for (const body of ['', `MIIabc${X}+/9\n`]) {
      const file = `${name}=-----BEGIN ${what}-----${rest}\n${body}PORT=8080\nHOST=localhost\nDEBUG=true\nAPP_NAME=shop\n`;
      const out = read('dotenv', file, 'a.env.example');
      for (const kept of ['PORT', '8080', 'HOST', 'localhost', 'DEBUG', 'true', 'APP_NAME', 'shop']) assert.ok(out.includes(`"${kept}"`), `${kept}\n${file}`);
      assert.ok(!out.includes(X), file);
    }
  }
  const closed = env(`PRIVATE_KEY=-----BEGIN ${'PRIVATE'} KEY-----\nMIIabc${X}\nLast==\n-----END ${'PRIVATE'} KEY-----\nPORT=8080`);
  assert.ok(!closed.includes('Last') && !closed.includes(X) && closed.includes('"PORT"') && closed.includes('"8080"'));
  // A quote with no other, or with one in a later paragraph: the rest of its line, and not the lines after it.
  for (const quote of ['"', "'", '`', '\\"']) for (const end of ['The end.', `It${quote}s the end.`]) for (const between of ['\n\n', '\n## ']) {
    const text = `password: ${quote}${X} b\nuser: Ada Berg\nport: 8080${between}${end}`;
    const out = hideText(text);
    assert.ok(!out.includes(X) && out.includes('Ada Berg') && out.includes('8080') && out.includes(end), `${text}\n${out}`);
  }
  assert.equal(hideText(`\${DB_PASS:-${X} b\n\nThe next {a} chapter }`), '${DB_PASS:-(hidden) b\n\nThe next {a} chapter }');
});

test('a user that reads as a host and a query is hidden in the imports that hide it whole', () => {
  for (const [id, name, write] of [['terraform', 'a.tf', (u) => `variable "a" {\n  description = "${u}"\n}\n`], ['gemfile', 'a.gemfile', (u) => `gem 'a' # see ${u}\n`]]) assert.ok(!read(id, write(`https://ada.${X}?package=@h.example.com`), name).includes(X), id);
  // The others keep it: it is an address of a package.
  const address = 'https://h.example.com?package=@babel/core';
  assert.ok(read('packagejson', js({ name: 'a', version: '1.0.0', scripts: { a: `open ${address}` } }), 'package.json').includes(address));
});

test('a long command in a crontab is cut where its masked addresses put the cut', () => {
  const address = (password) => `https://ada:${password}@h.example.com/x `;
  for (const password of ['ab', X, X.repeat(8)]) {
    const [cell] = /run https[^"]*/.exec(read('crontab', `0 1 * * * run ${address(password).repeat(3)}${'Q7 '.repeat(90)}\n`, 'a.crontab'));
    assert.equal(cell, `${`run ${address('(hidden)').repeat(3)}${'Q7 '.repeat(90)}`.slice(0, 200)}…`, password);
  }
});

test('a long word with many names or colons is read in time that grows evenly', () => {
  for (const [id, name, write] of [
    ['gemfile', 'a.gemfile', (n) => `if a\n  x = 'http://b@${':a'.repeat(n / 2)}'\nend\n`], ['brewfile', 'a.brewfile', (n) => `if a\n  x = 'http://b@${':a'.repeat(n / 2)}@h'\nend\n`], ['dotenv', 'a.env.example', (n) => `# ${'name:a,value:'.repeat(n / 13)}\nA=1\n`],
    ['gomod', 'go.mod', (n) => `module a\n\nrequire b.example/c v1.0.0 // ${'name:a,value:'.repeat(n / 13)}\n`],
    ['dotenv', 'a.env.example', (n) => `A="${'-----eyJaaaaaaaa'.repeat(n / 16)}"\n`], ['dotenv', 'a.env.example', (n) => `A="${'\\neyJaaaaaaaa.eyJaaaaaaaa'.repeat(n / 24)}"\n`],
  ]) underBudget(4000, () => rowOf(id).read(write(2_000_000), { name }));
});

test('a list has no name that is not asked for, and an unknown one is refused', () => {
  assert.throws(() => ruleFor('no-such-format'), /no names for/);
  for (const id in FLOOR) assert.ok(FLOOR[id] instanceof RegExp, id);
});
