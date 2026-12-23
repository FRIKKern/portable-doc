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
const PLAIN_NAMES = ['a', 'kms_key', 'key'];
// About a secret: only a value that fits is shown.
const ABOUT_NAMES = [['password_length', '12'], ['token_ttl', '"3607s"'], ['private_key_path', '"/etc/ssl/site.key"'], ['tokens_per_minute', '600']];

test('a text is hidden by the name of its variable, or by sensitive = true', () => {
  for (const name of SECRET_NAMES) assert.equal(shown(name, '"Zz9pw"'), '(hidden)', name);
  for (const [name, value] of ABOUT_NAMES) {
    assert.equal(shown(name, value), value, name);
    assert.equal(shown(name, '"Zz9pw"'), '(hidden)', name);
  }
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
  // sensitive = true hides every number.
  for (const value of ['12', '-1.5', '4711']) assert.ok(!/\d/.test(shown('a', value, '\n  sensitive = true')), value);
  for (const value of ['12', '-1.5']) assert.equal(shown('db_password', value), value);
  for (const name of ['db_password', 'a']) {
    for (const value of ['null', '""', 'true', 'false', 'var.token', '"${var.token}"', '{}', '[]', '{ password = null }', '{ token = "", on = true }']) {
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
  assert.equal(shown('settings', '{ user = "bob", port = 1 }', '\n  sensitive = true'), '{ user = (hidden), port = (hidden) }');
  assert.equal(shown('a', '["x", "y"]'), '["x", "y"]');
});

test('escaped template sequences are read as text', () => {
  for (const text of ['"$${Zz9pw}"', '"$${zzpw}"', '<<EOT\n$${Zz9pw}\nEOT', '<<-EOT\n  $${Zz9pw}\n  EOT']) {
    assert.equal(shown('db_password', text), '(hidden)', text);
    assert.equal(shown('a', text, '\n  sensitive = true'), '(hidden)', text);
  }
  for (const text of ['"${var.token}"', '<<EOT\n${var.token}\nEOT']) assert.equal(shown('db_password', text), text.replaceAll('\n', ' '), text);
  const address = 'https://bob:§@h.example.test/x?a=1&token=§';
  const hidden = 'https://bob:(hidden)@h.example.test/x?a=1&token=(hidden)';
  const described = (value) => fromTerraform(`variable "a" {\n  description = ${value}\n}`).doc.blocks[1].rows[0][5][0].value;
  for (const word of ['$${Zz9pw}', '$${zzpw}', '$${ZZPW}']) {
    const written = address.replaceAll('§', () => word);
    assert.equal(shown('a', `"${written}"`), `"${hidden}"`);
    assert.equal(described(`"see ${written} there"`), `see ${hidden} there`);
    assert.equal(described(`<<EOT\nsee ${written} there\nEOT`), `see ${hidden} there`);
    assert.equal(described(`"Format: $\${name}\\n/a/b?token=${word}"`), 'Format: ${name} /a/b?token=(hidden)');
    assert.ok(!/zz9?pw/i.test(JSON.stringify(fromTerraform(`module "m" { source = "${written}" }`))), word);
  }
  // Ordinary templates stay as they were.
  assert.equal(shown('a', '"a $${b} ${var.c} %%{d}"'), '"a $${b} ${var.c} %%{d}"');
  assert.equal(described('"Use $${b} at https://$${host}/x and https://${var.user}:${var.token}@h.example.test/x, 5%% or %%{d}."'), 'Use ${b} at https://${host}/x and https://${var.user}:${var.token}@h.example.test/x, 5%% or %{d}.');
});

test('multiline comments in defaults and types', () => {
  for (const [value, want] of [
    ['{\n password /* prod\n now */ = "Zz9pw"\n user = "bob"\n}', '{ password /* prod now */ = (hidden) user = "bob" }'],
    ['{\n "db-token" /* a\n b */ /* c\n d */ : "Zz9pw", b : "c"\n}', '{ "db-token" /* a b */ /* c d */ : (hidden), b : "c" }'],
    ['{\n user /* a\n b */ = "bob"\n list = [\n "x",\n "y"\n ]\n}', '{ user /* a b */ = "bob" list = [ "x", "y" ] }'],
  ]) assert.equal(shown('settings', value), want);
  assert.equal(row('a', '  type = object({\n password /* prod\n now */ = optional(string, "Zz9pw")\n user = optional(string, "bob")\n })').type, 'object({ password /* prod now */ = optional(string, (hidden)) user = optional(string, "bob") })');
  for (const flag of ['sensitive /* a\n b */ = true', 'sensitive = /* a\n b */ true', 'sensitive /* a\n b */ = /*\n*/ true']) assert.equal(shown('a', '"Zz9pw"', `\n  ${flag}`), '(hidden)', flag);
  assert.equal(shown('a', '"north"', '\n  sensitive /* a\n b */ = /*\n*/ false'), '"north"');
});

test('each secret of a default is hidden beside the others', () => {
  for (const [value, want] of [
    ['{"db_password": "$${x}", "a": "https://h.example.test/x?token=Zz9pw"}', '{"db_password": (hidden), "a": "https://h.example.test/x?token=(hidden)"}'], ['["https://bob:$${Zz9pw}@h.example.test/x", {"a": "https://bob:Zz9pw@h.example.test/x"}]', '["https://bob:(hidden)@h.example.test/x", {"a": "https://bob:(hidden)@h.example.test/x"}]'],
  ]) assert.equal(shown('cfg', value), want);
  for (const value of ['(true ?\n "Zz9pw" /*\n */ : "other")', '[\n true ?\n "Zz9pw" /*\n */ : "Zz9pw"\n]', '{\n "Zz9pw" /*\n */ = "other"\n}', '{\n a /*\n */ = "Zz9pw"\n b = "Zz9pw"\n}']) assert.ok(!shown('cfg', value, '\n  sensitive /* a\n b */ = true').includes('Zz9pw'), value);
  assert.ok(!shown('cfg', '{"https://bob:Zz9pw@h.example.test/x": "b", "credential": "Zz9pw"}', '\n  sensitive /* a\n b */ = true').includes('Zz9pw'));
});

test('fields after a heredoc stay in their place', () => {
  const tight = (text) => text.replace(/\s/g, '');
  for (const [name, value] of [['password', 'Zz9pw'], ['password /* a\n b */', 'Zz9pw'], ['password', '$${Zz9pw}']]) {
    for (const after of ['', ' ', '\t ']) {
      const text = `{\n${` ${name} = <<EOT\n${value}\nEOT${after}\n`.repeat(8)} token /*\n */ = "Zz9pw"\n region = "north"\n}`;
      const want = `{${`${name} = (hidden)`.repeat(8)} token /* */ = (hidden) region = "north"}`;
      for (const written of [text, text.replaceAll('\n', '\r\n')]) assert.equal(tight(shown('cfg', written)), tight(want), JSON.stringify(written));
    }
  }
});

test('multiline comments inside a secret value', () => {
  for (const [value, want] of [
    ['{\n password /*\n */ = (true ?\n "Zz9pw" /*\n */ : "Zz9pw")\n}', '{ password /* */ = (true ? (hidden) /* */ : (hidden)) }'],
    ['{\n password /*\n */ = {\n "Zz9pw" /*\n */ = "Zz9pw"\n }\n user = "bob"\n}', '{ password /* */ = { (hidden) /* */ = (hidden) } user = "bob" }'],
    ['{\n password /*\n */ = true ? "Zz9pw" /*\n */ : "Zz9pw"\n user = "bob"\n}', '{ password /* */ = true ? (hidden) /* */ : (hidden) user = "bob" }'],
  ]) assert.equal(shown('cfg', value), want);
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
  for (const value of [`{ ${'token = "a", '.repeat(40_000)} }`, `{ ${'a = "b"\n'.repeat(40_000)} }`, `${'['.repeat(60_000)}"a"${']'.repeat(60_000)}`, `{ ${'a /*\n*/ = "b"\n'.repeat(40_000)} }`]) underBudget(500, () => fromTerraform(`variable "a" {\n  default = ${value}\n}`));
  // 1 MB of comments and templates, with blanks between them or none.
  for (const value of [`{ a ${'/*\n*/ '.repeat(170_000)} = "b" }`, `"${'$${a} '.repeat(170_000)}"`, `"${'https://a:$${b}@h/x '.repeat(50_000)}"`, `<<EOT\n${'$${a}  \n'.repeat(125_000)}EOT\n`, `"${'https://a:$${b}@h/x,'.repeat(50_000)}"`]) {
    for (const name of ['default', 'description']) underBudget(1500, () => fromTerraform(`variable "a" {\n  ${name} = ${value}\n}`));
  }
  for (const value of [`[${'"$${a}",'.repeat(125_000)}]`, `{\n${'token = <<E\nx\nE \n'.repeat(55_000)}}`, `{\n${'token /*\n*/ = (true ? "x" /*\n*/ : "y")\n'.repeat(26_000)}}`]) {
    underBudget(1500, () => fromTerraform(`variable "a" {\n  sensitive = true\n  default = ${value}\n}`));
  }
});
