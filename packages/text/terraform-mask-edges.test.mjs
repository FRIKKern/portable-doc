// SPDX-License-Identifier: Apache-2.0
// Edges of what the Terraform import hides: a comment between a field's name and its value, $${…} (a text, not a
// reference), and an address in quotes that URL masking cannot finish, which refuses in every import that masks its
// finished doc (decision 0022). Synthetic values only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromCaddyfile } from './caddyfile-import.js';
import { fromGemfile } from './gemfile-import.js';
import { hideInText } from './masked-doc.js';
import { fromNginx } from './nginx-import.js';
import { fromTerraform } from './terraform-import.js';

/** The cells of the one variable in `text`, as strings: name, type, default, sensitive, nullable, description. */
const row = (text) => fromTerraform(text).doc.blocks[1].rows[0].map((cell) => cell.map((node) => node.value).join(''));

test('a comment over two lines between a name and its = or : is passed over', () => {
  assert.equal(row('variable "a" {\n  default = {\n    password /* prod\n      now */ = "Zz9pw"\n    user = "bob"\n  }\n}')[2], '{ password /* prod now */ = (hidden) user = "bob" }');
  assert.equal(row('variable "a" {\n  default = {\n    "db-token" /* a\n b */ /* c\n d */ : "Zz9pw", b : "c"\n  }\n}')[2], '{ "db-token" /* a b */ /* c d */ : (hidden), b : "c" }');
  assert.equal(row('variable "a" {\n  type = object({\n    password /* prod\n now */ = optional(string, "Zz9pw")\n    user = optional(string, "bob")\n  })\n}')[1], 'object({ password /* prod now */ = optional(string, (hidden)) user = optional(string, "bob") })');
  assert.equal(row('variable "a" {\n  default = {\n    user /* a\n b */ = "bob"\n    list = [\n      "x",\n      "y"\n    ]\n  }\n}')[2], '{ user /* a b */ = "bob" list = [ "x", "y" ] }');
});

test('$${…} is a text and ${…} a reference', () => {
  assert.equal(row('variable "db_password" { default = "$${Zz9pw}" }')[2], '(hidden)');
  assert.equal(row('variable "a" {\n  sensitive = true\n  default = "$${zzpw}"\n}')[2], '(hidden)');
  assert.equal(row('variable "db_password" {\n  default = <<EOT\n$${Zz9pw}\nEOT\n}')[2], '(hidden)');
  assert.equal(row('variable "db_password" { default = "${var.token}" }')[2], '"${var.token}"');
  assert.equal(row('variable "db_password" {\n  default = <<EOT\n${var.token}\nEOT\n}')[2], '<<EOT ${var.token} EOT');
  for (const word of ['Zz9pw', 'zzpw', 'ZZPW']) {
    assert.equal(row(`variable "a" { default = "https://bob:$\${${word}}@h.example.test/x" }`)[2], '"https://bob:(hidden)@h.example.test/x"');
    assert.equal(row(`variable "a" { description = "https://bob:$\${${word}}@h.example.test/x" }`)[5], 'https://bob:(hidden)@h.example.test/x');
    assert.equal(row(`variable "a" {\n  description = <<EOT\nsee https://bob:$\${${word}}@h.example.test/x\nEOT\n}`)[5], 'see https://bob:(hidden)@h.example.test/x');
  }
  const { doc } = fromTerraform('module "m" { source = "https://bob:$${Zz9pw}@h.example.test/x" }');
  assert.ok(!JSON.stringify(doc).includes('Zz9pw'));
  // An ordinary file with both reads as before.
  assert.deepEqual(row('variable "a" {\n  type = string\n  default = "a $${b} ${var.c} %%{d}"\n  description = "Use $${b} at https://$${host}/x and https://${var.user}:${var.token}@h.example.test/x."\n}'), ['a', 'string', '"a $${b} ${var.c} %%{d}"', '', '', 'Use ${b} at https://${host}/x and https://${var.user}:${var.token}@h.example.test/x.']);
});

test('an address in quotes that cannot be finished is refused, as one without quotes is', () => {
  const nested = (levels) => {
    let url = 'https://h0.example.test/x?token=Zz9pw';
    for (let i = 1; i < levels; i++) url = `https://h${i}.example.test/x?u=${encodeURIComponent(url)}`;
    return url;
  };
  const refused = { doc: null, notices: [], failure: { kind: 'usage', message: 'URL masking could not finish' } };
  const deep = nested(34);
  for (const value of [`"${deep}"`, `["${deep}"]`, `{ u = "${deep}" }`, `"${deep.replaceAll('/', '\\/')}"`]) assert.throws(() => hideInText(value), { name: 'MaskingRefused' }, value.slice(0, 40));
  for (const value of [`"${deep}"`, `["${deep}"]`, `{ u = "${deep}" }`]) assert.deepEqual(fromTerraform(`variable "a" {\n  default = ${value}\n}`), refused);
  assert.deepEqual(fromGemfile(`gem "a" # "${deep}"\n`), refused);
  assert.deepEqual(fromCaddyfile(`a.example {\n  respond \`["${deep}"]\`\n}\n`), refused);
  assert.deepEqual(fromNginx(`# "${deep}"\nserver { listen 80; }\n`), refused);
  // One that can be finished is not, and an ordinary long one stays as written.
  assert.ok(fromTerraform(`variable "a" {\n  default = "${nested(8)}"\n}`).doc);
  const long = `https://h.example.test/${'a/'.repeat(300)}x?page=1`;
  assert.equal(row(`variable "a" {\n  default = "${long}"\n}`)[2], `"${long}"`);
});

test('a gem in two groups keeps both, and an address there is masked whole', () => {
  const heading = (group) => fromGemfile(`gem "a", group: ${group}\n`).doc.blocks.find((block) => block.type === 'heading' && block.level === 2)?.content[0].value;
  assert.equal(heading('"https://bob:Zz9,pw@h.example.test/x"'), 'Groups https://bob:(hidden)@h.example.test/x'.replace('Groups', heading('"test"').split(' ')[0]));
  assert.ok(heading('[:test, :development]').endsWith('test, development'));
});

test('1 MB of quotes, comments or $${ is read in linear time', () => {
  for (const piece of ['"', '\\"', '"\\', `"https://h/${'a'.repeat(300)}?x=1" `]) underBudget(500, () => hideInText(`https://a:b@h/x?token=q ${piece.repeat(1_000_000 / piece.length)}`));
  for (const value of [`{ ${'a /*\n*/ = "b"\n'.repeat(60_000)} }`, `{ a ${'/*\n*/ '.repeat(100_000)} = "b" }`, `"${'$${a} '.repeat(150_000)}"`]) underBudget(1000, () => fromTerraform(`variable "a" {\n  default = ${value}\n}`));
});
