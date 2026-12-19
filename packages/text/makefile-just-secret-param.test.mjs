// SPDX-License-Identifier: Apache-2.0
// A just recipe parameter named for a token, key, secret or password has its default shown as (set),
// as a variable of that name does (makefile-import.js); other parameters are kept as written.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromMakefile } from './makefile-import.js';

const paramsOf = (doc) => doc.blocks.find((b) => b.type === 'table').rows[0][2].map((n) => n.value).join('');

test('a recipe parameter named for a secret shows its default as (set), not as written', () => {
  const src = "deploy api_token=\"s3cr3t\" +ARGS='x' $DB_PASSWORD='pw' *Secret_Key=\"k1\" env='prod' region:\n    echo\n";
  const { doc } = fromMakefile(src, undefined, { title: 'justfile', just: true });
  assert.ok(validate(doc).ok);
  const params = paramsOf(doc);
  assert.equal(params, "api_token=(set), +ARGS='x', $DB_PASSWORD=(set), *Secret_Key=(set), env='prod', region");
  for (const secret of ['s3cr3t', 'pw', 'k1']) assert.equal(JSON.stringify(doc).includes(secret), false, secret);
});

test('a recipe parameter named for a secret with no default is kept as its name', () => {
  const { doc } = fromMakefile('login token password:\n    echo\n', undefined, { title: 'justfile', just: true });
  assert.equal(paramsOf(doc), 'token, password');
});

test('a URL password in another parameter default is still hidden, and the , after it is kept', () => {
  const { doc } = fromMakefile("pull repo='https://alice:pw9@git.example/x' api_key='k' out:\n    echo\n", undefined, { title: 'justfile', just: true });
  assert.equal(paramsOf(doc), "repo='https://alice:(hidden)@git.example/x', api_key=(set), out");
});
