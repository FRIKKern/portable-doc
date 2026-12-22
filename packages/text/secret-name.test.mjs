// SPDX-License-Identifier: Apache-2.0
// A setting whose name ends in PWD or PASS as a part of its own has its value hidden (secret-name.js) in the
// settings files that show values by name. Synthetic values only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromCsproj } from './csproj-import.js';
import { fromDotenv } from './dotenv-import.js';
import { fromMakefile } from './makefile-import.js';
import { fromPom } from './pom-import.js';
import { shortSecret } from './secret-name.js';

const SECRET = ['DB_PWD', 'db_pass', 'db.pwd', 'smtp.pass', 'db-pwd', 'dbPwd', 'DbPWD', 'StorePass', 'DB_PASS_2', 'DB_PWD2', 'S3Pass1', 'PASS', 'MY_OLD_PWD'];
const PLAIN = ['PWD', 'OLDPWD', 'pwd', 'COMPASS', 'Compass', 'BYPASS', 'BY_PASS', 'ByPass', 'FLAGS_TO_PASS', 'PASSES', 'PASSENGER', 'PWD_RESET_TTL', 'PASS_COUNT', 'SRC_DIR', 'dbpwdhost', ''];

test('a name is judged by its last part', () => {
  for (const name of SECRET) assert.ok(shortSecret(name, 'Zz9pw'), name);
  for (const name of PLAIN) assert.ok(!shortSecret(name, 'Zz9pw'), name);
  for (const value of ['', '$(OTHER)', '${db.other}']) assert.ok(!shortSecret('DB_PWD', value), value);
  for (const value of ['$ecret', '$(shell cat a)', '${a}Zz9pw', '$(a']) assert.ok(shortSecret('DB_PWD', value), value);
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
    for (const name of ['DB_PWD', 'db_pwd', 'db_pwd_2']) {
      const result = read(name, 'Zz9pw');
      const text = JSON.stringify(result);
      assert.ok(validate(result.doc).ok, file);
      assert.ok(!text.includes('Zz9pw'), `${file} ${name}`);
      assert.ok(text.includes(name) && text.includes('8080'), `${file} ${name}`);
    }
    for (const name of ['OLDPWD', 'PWD_TTL', 'CWD']) assert.ok(JSON.stringify(read(name, 'Zz9pw')).includes('Zz9pw'), `${file} ${name}`);
    // In a just file "$(OTHER)" is a text, not a reference.
    if (!file.startsWith('just')) assert.ok(JSON.stringify(read('DB_PWD', '$(OTHER)')).includes('$(OTHER)'), `${file} reference`);
  }
  assert.ok(JSON.stringify(fromMakefile('all $pwd="Zz9dir":\n  true\n', undefined, { just: true })).includes('Zz9dir'));
});

test('a long name is judged in linear time', () => {
  for (const name of ['PASS_', 'pwd1.', '_PWD', 'aPass1']) underBudget(100, () => shortSecret(`${name.repeat(200_000)}x`, 'a'));
});
