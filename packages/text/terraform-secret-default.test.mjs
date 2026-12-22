// SPDX-License-Identifier: Apache-2.0
// fromTerraform shows a default that is secret as (hidden): a text that is not empty, where the variable says
// sensitive = true or has a secret name, or the field of an object has one. All else in a default stays as written.
// Synthetic values only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromTerraform } from './terraform-import.js';

const row = (name, body) => {
  const { doc } = fromTerraform(`variable "${name}" {\n${body}\n}`);
  assert.ok(validate(doc).ok, body);
  const [, type, value] = doc.blocks[1].rows[0].map((cell) => cell.map((node) => node.value).join(''));
  return { type, value };
};
const shown = (name, value, more = '') => row(name, `  default = ${value}${more}`).value;
const SECRET_NAMES = ['password', 'db_password', 'dbPassword', 'root_passwd', 'DB_PWD', 'client_secret', 'token', 'github-token', 'api_key', 'apiKey', 'aws_access_key', 'aws_secret_key', 'tls_private_key', 'secret-key'];
const PLAIN_NAMES = ['a', 'password_length', 'token_ttl', 'secret_name', 'kms_key', 'key', 'private_key_path', 'tokens_per_minute', 'secret_arn'];

test('a text is hidden by the name of its variable, or by sensitive = true', () => {
  for (const name of SECRET_NAMES) assert.equal(shown(name, '"Zz9pw"'), '(hidden)', name);
  for (const name of PLAIN_NAMES) {
    assert.equal(shown(name, '"Zz9pw"'), '"Zz9pw"', name);
    assert.equal(shown(name, '"Zz9pw"', '\n  sensitive = true'), '(hidden)', name);
    assert.equal(shown(name, '"Zz9pw"', '\n  sensitive = "true"'), '(hidden)', name);
    assert.equal(shown(name, '"Zz9pw"', '\n  sensitive = false'), '"Zz9pw"', name);
  }
  assert.equal(shown('token', '<<EOT\nZz9pw\n"x" = 1\nEOT'), '(hidden)');
  assert.equal(shown('token', '"a\\"Zz9pw${var.b}"'), '(hidden)');
  assert.equal(row('a', '  sensitive = true\n  default = "Zz9pw"').value, '(hidden)');
});

test('what holds no secret stays as written', () => {
  for (const name of ['db_password', 'a']) {
    for (const value of ['null', '""', 'true', 'false', '12', '-1.5', 'var.token', '"${var.token}"', '{}', '[]', '{ password = null }', '{ token = "", ttl = 5, on = true }']) {
      assert.equal(shown(name, value, '\n  sensitive = true'), value, value);
    }
  }
  const { doc } = fromTerraform('variable "token" {\n  type = "string"\n  description = "The token."\n}\n');
  assert.deepEqual(doc.blocks[1].rows[0].map((cell) => cell.map((node) => node.value).join('')), ['token', '"string"', 'required', '', '', 'The token.']);
});

test('each field of an object goes by its own name, at any depth', () => {
  for (const [value, want] of [
    ['{ user = "bob", password = "Zz9pw" }', '{ user = "bob", password = (hidden) }'],
    ['{ password = "Zz9pw", user = "bob" }', '{ password = (hidden), user = "bob" }'],
    ['{\n password = "Zz9pw"\n user = "bob"\n}', '{ password = (hidden) user = "bob" }'],
    ['{ "db-token" : "Zz9pw", "a" : "b" }', '{ "db-token" : (hidden), "a" : "b" }'],
    ['{ password = "Zz9pw" # note\n user = "bob" }', '{ password = (hidden) # note user = "bob" }'],
    ['{ password = /* a\n b */ "Zz9pw"\n user = "bob" }', '{ password = /* a b */ (hidden) user = "bob" }'],
    ['[{ name = "a", token = "Zz9pw" }, { name = "b", token = "Zz9pw" }]', '[{ name = "a", token = (hidden) }, { name = "b", token = (hidden) }]'],
    ['{ db = { api_key = "Zz9pw", host = "h" }, port = "1" }', '{ db = { api_key = (hidden), host = "h" }, port = "1" }'],
    ['{ token = { a = "Zz9pw", b = ["Zz9pw", 1] }, user = "bob" }', '{ token = { a = (hidden), b = [(hidden), 1] }, user = "bob" }'],
    ['{ token = true ? "Zz9pw" : "Zz9pw", user = "bob" }', '{ token = true ? (hidden) : (hidden), user = "bob" }'],
    ['{ password_length = "12", secret_name = "db" }', '{ password_length = "12", secret_name = "db" }'],
  ]) assert.equal(shown('settings', value), want);
  assert.equal(shown('settings', '{ user = "bob", port = 1 }', '\n  sensitive = true'), '{ user = (hidden), port = 1 }');
  assert.equal(shown('a', '["x", "y"]'), '["x", "y"]');
});

test('a comment over several lines between a name and its = or : is passed over', () => {
  for (const [value, want] of [
    ['{\n password /* prod\n now */ = "Zz9pw"\n user = "bob"\n}', '{ password /* prod now */ = (hidden) user = "bob" }'],
    ['{\n "db-token" /* a\n b */ /* c\n d */ : "Zz9pw", user : "bob"\n}', '{ "db-token" /* a b */ /* c d */ : (hidden), user : "bob" }'],
    ['{\n user /* a\n b */ = "bob"\n list = [\n "x",\n "y"\n ]\n}', '{ user /* a b */ = "bob" list = [ "x", "y" ] }'],
  ]) assert.equal(shown('settings', value), want);
  assert.equal(row('a', '  type = object({\n password /* prod\n now */ = optional(string, "Zz9pw")\n user = optional(string, "bob")\n })').type, 'object({ password /* prod now */ = optional(string, (hidden)) user = optional(string, "bob") })');
});

test('the default of an optional field in a type is one too', () => {
  assert.equal(row('a', '  type = object({ user = optional(string, "bob"), token = optional(string, "Zz9pw") })').type, 'object({ user = optional(string, "bob"), token = optional(string, (hidden)) })');
  assert.equal(row('a', '  type = object({ user = optional(string, "bob") })\n  sensitive = true').type, 'object({ user = optional(string, (hidden)) })');
});

test('brackets that do not match, and a file cut short, are read without a throw', () => {
  for (const value of ['{ token = "Zz9pw" ]', '[ token = "Zz9pw" }', '{ token = ( "Zz9pw"', '{ token = "Zz9pw"', ') token = "a"', '] = "a"']) {
    const { doc, notices } = fromTerraform(`variable "a" {\n  default = ${value}\n}\nvariable "b" { default = "c" }`);
    assert.ok(validate(doc).ok, value);
    assert.ok(!JSON.stringify({ doc, notices }).includes('Zz9pw'), value);
  }
});

test('a default of many fields, or of deep ones, is read in linear time', () => {
  for (const value of [`{ ${'token = "a", '.repeat(40_000)} }`, `{ ${'a = "b"\n'.repeat(40_000)} }`, `${'['.repeat(60_000)}"a"${']'.repeat(60_000)}`, `{ a ${'/*\n*/ '.repeat(60_000)}= "b" }`]) underBudget(500, () => fromTerraform(`variable "a" {\n  default = ${value}\n}`));
});
