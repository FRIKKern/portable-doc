// SPDX-License-Identifier: Apache-2.0
// In an HCL template, $${ and %%{ are a literal ${ and %{: Terraform shows "$${a}" as ${a}. The import reads a
// description, a version and a source the same way, in a quoted string and in a heredoc, and a \ escape before
// them still reads first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromTerraform } from './terraform-import.js';

const cells = (doc, heading) => {
  const at = doc.blocks.findIndex((b) => b.type === 'heading' && b.content[0].value === heading);
  return doc.blocks[at + 1].rows.map((r) => r.map((c) => c.map((n) => n.value).join('')));
};

test('a quoted description reads $${ and %%{ as ${ and %{', () => {
  const { doc } = fromTerraform('variable "name" {\n  description = "Use $${var.prefix} or %%{ if x }"\n}\n');
  assert.equal(cells(doc, 'Variables')[0][5], 'Use ${var.prefix} or %{ if x }');
});

test('a heredoc description reads $${ as ${, and <<- does too', () => {
  const plain = fromTerraform('output "url" {\n  description = <<EOT\nThe $${host} address\nEOT\n}\n');
  assert.equal(cells(plain.doc, 'Outputs')[0][1], 'The ${host} address');
  const indented = fromTerraform('output "url" {\n  description = <<-EOT\n    The %%{host} address\n  EOT\n}\n');
  assert.equal(cells(indented.doc, 'Outputs')[0][1], 'The %{host} address');
});

test('a \\ escape reads before the template escape: \\\\$${ is \\ then ${', () => {
  const { doc } = fromTerraform('variable "a" {\n  description = "cost \\\\$${n}"\n}\n');
  assert.equal(cells(doc, 'Variables')[0][5], 'cost \\${n}');
});

test('a single $ or % before { is not an escape, and the escapes stay in a default shown as written', () => {
  const { doc } = fromTerraform('variable "b" {\n  default     = "$${x}"\n  description = "a $ and %{ b }"\n}\n');
  const [row] = cells(doc, 'Variables');
  assert.equal(row[2], '"$${x}"');
  assert.equal(row[5], 'a $ and %{ b }');
});

test('a module source and a provider version read the escape too', () => {
  const { doc } = fromTerraform('terraform {\n  required_providers {\n    x = { source = "a/x", version = "$${v}" }\n  }\n}\n');
  assert.deepEqual(cells(doc, 'Requirements')[0], ['x', 'a/x', '${v}']);
});
