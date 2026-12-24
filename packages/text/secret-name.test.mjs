// SPDX-License-Identifier: Apache-2.0
// A setting whose name holds a secret's word has its value hidden (secret-name.js) in the settings files that show
// values by name, but for a few whole words that only look like one. Synthetic values only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromCsproj } from './csproj-import.js';
import { fromDotenv } from './dotenv-import.js';
import { fromMakefile } from './makefile-import.js';
import { fromPom } from './pom-import.js';
import { WORDS, secretKind, secretSetting } from './secret-name.js';

const SECRET = ['DB_PWD', 'db_pass', 'db.pwd', 'smtp.pass', 'db-pwd', 'dbPwd', 'DbPWD', 'DBPwd', 'SQLPass', 'StorePass', 'DB_PASS_2', 'DB_PWD2', 'S3Pass1', 'PASS', 'MY_OLD_PWD', 'måltoPass', 'MÅLTO_PASS'];
const PLAIN = ['COMPASS', 'Compass', 'BYPASS', 'Bypass', 'PASSENGER', 'SRC_DIR', ''];
const JOINED = [(a, b) => `${a}_${b}`, (a, b) => `${a}_${b}`.toUpperCase(), (a, b) => `${a}.${b}`, (a, b) => `${a}-${b}`, (a, b) => a + cap(b), (a, b) => cap(a) + cap(b), (a, b) => a.toUpperCase() + cap(b), (a, b) => `${cap(a)}_${cap(b)}`, (a, b) => `my_${a}_${b}_2`];
const cap = (word) => word[0].toUpperCase() + word.slice(1);
for (const join of JOINED) {
  for (const word of ['cognito', 'standby', 'derby', 'crypto', 'auto', 'magento', 'presto', 'ruby']) SECRET.push(join(word, 'pass'), join(word, 'pwd'));
  for (const word of ['to', 'by', 'proxy']) SECRET.push(join(word, 'pass'));
}
// Every word that names a secret, in one piece with others or not, and with a capital in an odd place.
for (const word of WORDS) for (const made of [word, `db_${word}`, `${word}_x`, `db${word}`, `${word}q`, `db${word}q`, `a_${word}q_b`, `${word.slice(0, 2)}${cap(word.slice(2))}`, `${word.slice(0, -1)}${word.at(-1).toUpperCase()}`]) SECRET.push(made, made.toUpperCase());

test('the words that name a secret are there', () => {
  // Each one an import of a settings file has looked for in a name, by a rule of its own.
  for (const word of ['key', 'token', 'secret', 'password', 'passwd', 'passphrase', 'pass', 'pwd', 'private', 'session', 'sessid', 'cookie', 'jwt', 'credential', 'auth', 'oauth', 'encrypted', 'bearer']) assert.ok(secretKind(word.toUpperCase()), word);
  for (const word of ['SID', 'PAT', 'SIG', 'SIGNATURE', 'APP_SID', 'GITHUB_PAT']) assert.equal(secretKind(word), 'secret', word);
});


test('a name with a word of a secret in it is one', () => {
  for (const name of SECRET) assert.ok(secretSetting(name, 'Zz9pw'), name);
  for (const name of PLAIN) assert.ok(!secretSetting(name, 'Zz9pw'), name);
  for (const value of ['', '$(OTHER)', '${db.other}']) assert.ok(!secretSetting('DB_PWD', value), value);
  for (const value of ['$ecret', '$(shell cat a)', '${a}Zz9pw', '$(a']) assert.ok(secretSetting('DB_PWD', value), value);
});

// What is no password by its look, and what looks nearly like it and may be one.
const ORDINARY = ['true', 'false', 'True', 'ok', 'OK', 'yes', 'no', '0', '1', '12', '/', '/workspace', '/home/user/my-app', './build', '../a', '.', '~', '~/work', 'C:\\work\\data', '$(CURDIR)', '$(CURDIR)/build', '${PROJECT_DIR}/out', '$PWD', '$HOME/work', '$(shell pwd)', '$(shell pwd)/build', '$(abspath ..)', '$(realpath $(TOP)/a)', '$(dir $(TOP))'];
const NEARLY = ['ok123', 'ok!', 'okay', 'true1', 'truex', 'nope', '123', '1234', '12345678', '1.2', '-1', '/S3cr3t', '/hunter2', '/seCret', '/a/B2', '/Ab3/dE9x', '/a b', '//ok', 'x/y', './S3cr3t', '~S3cr3t', '~secret', 'C:S3cr3t', '$SECRET', '$HOMEsecret', '$(CURDIR)/S3cr3t', '$(CURDIR)secret', '$(shell pwd)Zz9', '$(shell cat a)', '$(shell pwd; cat a)', '$(abspath S3cr3t)', '${VAR:-hunter}', '..x', 'pass', 'secret', '(true)'];

test('a value that is no password by its look is shown, and one that only looks nearly like it is not', () => {
  for (const value of ORDINARY) for (const text of [value, `"${value}"`, `'${value}'`]) assert.ok(!secretSetting('DB_PWD', text), text);
  for (const value of NEARLY) for (const text of [value, `"${value}"`, `'${value}'`, `"${value}`]) assert.ok(secretSetting('DB_PWD', text), text);
});

test('each file shows an ordinary value and hides one that is nearly like it', () => {
  for (const [file, read] of Object.entries(FILES)) {
    for (const value of ['ok', '1', 'true', '/workspace', './build']) assert.deepEqual(read('WORK_PWD', value), JSON.parse(JSON.stringify(read('WORK_DIR', value)).replaceAll('WORK_DIR', 'WORK_PWD')), `${file} ${value}`);
    for (const value of ['ok123', '12345678', '/S3cr3t']) assert.ok(!JSON.stringify(read('WORK_PWD', value)).includes(value), `${file} ${value}`);
  }
  assert.match(JSON.stringify(fromMakefile('WORK_PWD := $(shell pwd)\nFIRST_PWD = 1\nall:\n\ttrue\n')), /shell pwd.*FIRST_PWD.*"1"/);
  assert.match(JSON.stringify(fromCsproj('<Project Sdk="a"><PropertyGroup><MultiPass>true</MultiPass></PropertyGroup></Project>')), /MultiPass.*true/);
});

const FILES = {
  dotenv: (name, value) => fromDotenv(`# What it is.\n${name}=${value}\nPORT=8080\n`),
  Makefile: (name, value) => fromMakefile(`${name} ?= ${value} # What it is\nPORT = 8080\nall:\n\ttrue\n`),
  'just variable': (name, value) => fromMakefile(`${name} := "${value}"\nPORT := "8080"\nall:\n  true\n`, undefined, { just: true }),
  'just parameter': (name, value) => fromMakefile(`PORT := "8080"\nall ${name}="${value}" *more_${name}="${value}":\n  true\n`, undefined, { just: true }),
  csproj: (name, value) => fromCsproj(`<Project Sdk="a"><PropertyGroup><${name}>${value}</${name}><Port>8080</Port></PropertyGroup></Project>`),
  pom: (name, value) => fromPom(`<project><artifactId>a</artifactId><properties><${name}>${value}</${name}><port>8080</port></properties></project>`),
};

test('its value is hidden in each file, and nothing else changes', () => {
  for (const [file, read] of Object.entries(FILES)) {
    for (const name of ['DB_PWD', 'db_pwd', 'db_pwd_2', 'COGNITO_PASS', 'derby_pass', 'StandbyPass']) {
      const result = read(name, 'Zz9pw');
      const text = JSON.stringify(result);
      assert.ok(validate(result.doc).ok, file);
      assert.ok(!text.includes('Zz9pw'), `${file} ${name}`);
      assert.ok(text.includes(name) && text.includes('8080'), `${file} ${name}`);
    }
    assert.ok(JSON.stringify(read('PWD_TTL', '3607s')).includes('3607s') && !JSON.stringify(read('PWD_TTL', 'Zz9pw')).includes('Zz9pw'), `${file} PWD_TTL`);
    for (const name of ['CWD']) assert.ok(JSON.stringify(read(name, 'Zz9pw')).includes('Zz9pw'), `${file} ${name}`);
    // A folder is shown, and what is none under the same name is not.
    for (const name of ['PWD', 'OLDPWD']) assert.ok(JSON.stringify(read(name, '/Zz9pw')).includes('/Zz9pw') && !JSON.stringify(read(name, 'Zz9pw')).includes('Zz9pw'), `${file} ${name}`);
    // A dotenv file's own list hides any name that holds PASS.
    if (file !== 'dotenv') for (const name of ['BYPASS', 'COMPASS']) assert.ok(JSON.stringify(read(name, 'Zz9pw')).includes('Zz9pw'), `${file} ${name}`);
    // In a just file "$(OTHER)" is a text, not a reference.
    if (!file.startsWith('just')) assert.ok(JSON.stringify(read('DB_PWD', '$(OTHER)')).includes('$(OTHER)'), `${file} reference`);
  }
  assert.ok(JSON.stringify(fromMakefile('all $PWD="/Zz9dir":\n  true\n', undefined, { just: true })).includes('/Zz9dir'));
});

test('a long name and a long value are judged in linear time', () => {
  for (const name of ['PASS_', 'pwd1.', '_PWD', 'aPass1']) underBudget(100, () => secretSetting(`${name.repeat(200_000)}x`, 'a'));
  for (const piece of ['/a', 'a', '.a', '..', '/..', 'a-', '/', '$(A)', '\\', '"', '1']) for (const start of ['', '/', '$(abspath ', '$(', '${']) underBudget(100, () => secretSetting('DB_PWD', `${start}${piece.repeat(1_000_000 / piece.length)}!`));
});
