// SPDX-License-Identifier: Apache-2.0
// fromTerraform shows a password in an address hidden, wherever the doc shows the address, and changes nothing else: the
// masking reads the finished doc only (masked-doc.js). A text of any size is read (decision 0026). Synthetic values only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromTerraform } from './terraform-import.js';
import { hideUrlPassword } from './url-secret.js';

// Each place an address can be written, with § where it goes.
const PLACES = [
  'module "a" {\n  source = "§"\n}', 'module "§" {\n  source = "a"\n}', 'variable "a" {\n  description = "see § there"\n}', 'variable "a" {\n  description = <<EOT\nsee §\nEOT\n}', 'variable "a" {\n  default = "§"\n}',
  'variable "a" {\n  default = ["b", "§"]\n}', 'variable "a" {\n  default = { b = "§" }\n}', 'variable "a" {\n  default = <<-EOT\n    § there\n  EOT\n}', 'variable "§" {\n  type = string\n}', 'output "a" {\n  description = "§"\n  value = 1\n}',
  'output "§" {\n  value = 1\n}', 'terraform {\n  required_providers {\n    a = {\n      source = "§"\n    }\n  }\n}', 'terraform {\n  required_version = "§"\n}', 'resource "a" "§" {\n  b = 1\n}',
];
const at = (place, address) => fromTerraform(place.replaceAll('§', () => address), undefined, { title: 'main.tf' });
const HALVES = ['Synth9pwQ', 'Zeta7kvRm'];
const [A, B] = HALVES;

test('a password in an address is hidden in every place, whatever sign it holds', () => {
  const addresses = [`https://ghp_${A}${B}@h.example.test/x`, `git::https://bob:${A}${B}@h.example.test/a.git?ref=v1`, `postgres://bob:${A}${B}@db:5432/x`, `https://john.doe:1234?${A}@h.example.test/x`, `https://bob:${A}\${var.b}@h.example.test`];
  for (const sign of ['', '/', '//', '?', '#', ',', '%', '@', ':', '{', '}', '$', '&', ';', '+', '=']) {
    for (const host of ['h.example.test/x', 'h.example.test:8443', '[::1]:8080/x']) addresses.push(`https://bob:${A}${sign}${B}@${host}`);
    if (!/[&;#]/.test(sign)) addresses.push(`https://h.example.test/x?token=${A}${sign}${B}&b=2`, `https://h.example.test/x?a=1&sig=${A}${sign}${B}`);
  }
  let tried = 0;
  for (const place of PLACES) {
    assert.ok(JSON.stringify(at(place, 'https://reach.example.test/x')).includes('reach.example.test'), `not reached: ${place}`);
    for (const address of addresses) {
      // What the shared masking does not find in the address alone is not this test's.
      if (HALVES.some((half) => hideUrlPassword(address).includes(half))) continue;
      tried++;
      const result = at(place, address);
      assert.ok(validate(result.doc).ok, `${place}\n${address}`);
      for (const half of HALVES) assert.ok(!JSON.stringify(result).includes(half), `${place}\n${address}`);
    }
  }
  assert.ok(tried > 60 * PLACES.length, `${tried} tried`);
});

test('a link and its target are hidden alike, and the words around an address stay', () => {
  const shown = 'https://bob:(hidden)@h.example.test/x';
  assert.deepEqual(at(PLACES[0], `https://bob:${A}@h.example.test/x`).doc.blocks[1].items[0].content, [{ type: 'code', value: 'a' }, { type: 'text', value: ': ' }, { type: 'link', href: shown, children: [{ type: 'text', value: shown }] }]);
  assert.deepEqual(at(PLACES[2], `https://bob:${A}@h.example.test/x`).doc.blocks[1].rows[0][5], [{ type: 'text', value: `see ${shown} there` }]);
  assert.deepEqual(at(PLACES[5], `https://h.example.test/x?token=${A}`).doc.blocks[1].rows[0][2], [{ type: 'code', value: '["b", "https://h.example.test/x?token=(hidden)"]' }]);
});

test('the notices and what the doc leaves out stay as they are beside an address with a password', () => {
  const file = (address) => `locals {\n  a = "${address}"\n}\nprovider "x" {\n  password = "VALUE"\n}\noutput "o" {\n  value = "VALUE"\n}\nmodule "m" {\n  source = "${address}"\n  token = "VALUE"\n}\nvariable "v" {\n  type = string\n}\nbroken "`;
  const [plain, masked] = [fromTerraform(file('https://h.example.test/x')), fromTerraform(file(`https://bob:${A}@h.example.test/x`))];
  assert.deepEqual(masked.notices, plain.notices);
  assert.equal(JSON.stringify(masked.doc).replaceAll('bob:(hidden)@', ''), JSON.stringify(plain.doc));
  assert.ok(!JSON.stringify(masked).includes('VALUE'));
});

test('common lines with no password are shown as written', () => {
  for (const text of [
    'https://h.example.test:8443/a?b=1&c=2#top', 'git::https://h.example.test/x.git//modules/a?ref=v1.2', 'git::ssh://git@h.example.test/x.git?ref=v1', 'git@h.example.test:a/b.git', 'hashicorp/aws', '~> 5.0', '>= 1.2, < 3',
    'https://${var.user}:${var.api_token2}@h.example.test/x', 'postgres://app:${urlencode(var.db_password)}@db:5432/x', 'https://h.example.test/x?token=${data.a_b.c[0].token}', 'http://[::1]:8080/@scope/name', 'alice@example.com', 'key=value',
  ]) {
    for (const place of PLACES) assert.ok(!JSON.stringify(at(place, text)).includes('(hidden)'), `${place}\n${text}`);
  }
});

test('a long address and many addresses are read in linear time', () => {
  for (const text of [`https://bob:${'x'.repeat(1_000_000)}@h.example.test`, 'https://a:b@h/x?token=q '.repeat(40_000), 'https://a:b@h/x?token=q|'.repeat(40_000)]) underBudget(500, () => at(PLACES[2], text));
});

test('a text longer than the shared masking takes is read, its password hidden (decision 0026)', () => {
  const result = at(PLACES[4], `https://a:b@h/${'a'.repeat(2_000_001)}`);
  assert.equal(result.failure, undefined);
  assert.ok(!JSON.stringify(result.doc).includes('a:b@') && JSON.stringify(result.doc).includes('(hidden)@h/'));
});
