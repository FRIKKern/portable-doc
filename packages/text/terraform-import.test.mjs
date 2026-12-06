// SPDX-License-Identifier: Apache-2.0
// fromTerraform reads a Terraform module's .tf file (terraform-import.js): requirements, variables A to Z, outputs
// A to Z (never their value), resources and data sources, module calls; locals and provider blocks left out with one
// notice each; { } < > in the module's text kept as text; and hostile inputs cut by the import's one work meter in
// under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { LEFT_OUT, SYNTAX, fromTerraform } from './terraform-import.js';

const MODULE = `terraform {
  required_version = ">= 1.5"
  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 5.0" }
    random = "~> 3.0"
  }
}
/* The inputs. */
variable "region" {
  type        = string
  description = "Where it runs." # a comment
}
variable "tags" {
  type     = map(string)
  default  = {}
  nullable = false
}
variable "settings" {
  type = object({
    size = number
    name = optional(string, "x")
  })
  default     = { size = 2 }
  description = <<-EOT
    Many lines
      of text.
    EOT
}
variable "password" {
  type      = string
  sensitive = true
}
locals { name = "x-\${var.region}" }
provider "aws" { region = var.region }
resource "aws_s3_bucket" "this" {
  bucket = local.name
  lifecycle { prevent_destroy = true }
}
resource "aws_iam_role" "r" {}
data "aws_iam_policy_document" "doc" {
  statement { actions = ["s3:*"] }
}
module "vpc" {
  source  = "terraform-aws-modules/vpc/aws"
  version = "5.0.0"
}
module "net" { source = "https://example.com/net.zip" }
output "secret" {
  value     = "TOPSECRETVALUE"
  sensitive = true
}
output "arn" {
  value       = aws_s3_bucket.this.arn
  description = "The bucket's ARN."
}
`;

// The doc's blocks in short: a heading as `#.. text`, a table as its rows of cell words with code as `x` and links
// as [words](href), a list as its items.
const words = (nodes) => nodes.map((n) => (n.type === 'link' ? `[${words(n.children)}](${n.href})` : n.type === 'code' ? `\`${n.value}\`` : n.children ? words(n.children) : n.value)).join('');
const short = (b) =>
  b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : b.type === 'list' ? b.items.map((i) => `- ${words(i.content)}`) : words(b.content);

test('a module file imports to its requirements, variables, outputs, resources and module calls, no output value shown', () => {
  const { doc, notices } = fromTerraform(MODULE, undefined, { title: 'main' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'main');
  assert.deepEqual(doc.blocks.map(short), [
    '# Requirements',
    ['Name | Source | Version', 'terraform |  | `>= 1.5`', 'aws | `hashicorp/aws` | `~> 5.0`', 'random |  | `~> 3.0`'],
    '# Variables',
    [
      'Name | Type | Default | Sensitive | Nullable | Description',
      'password | `string` | required | yes |  | ',
      'region | `string` | required |  |  | Where it runs.',
      'settings | `object({ size = number name = optional(string, "x") })` | `{ size = 2 }` |  |  | Many lines of text.',
      'tags | `map(string)` | `{}` |  | no | ',
    ],
    '# Outputs',
    ['Name | Description | Sensitive', "arn | The bucket's ARN. | ", 'secret |  | yes'],
    '# Resources',
    ['- `aws_s3_bucket.this`', '- `aws_iam_role.r`', '- `data.aws_iam_policy_document.doc`'],
    '# Modules',
    ['- `vpc`: `terraform-aws-modules/vpc/aws`', '- `net`: [https://example.com/net.zip](https://example.com/net.zip)'],
  ]);
  assert.equal(JSON.stringify(doc).includes('TOPSECRETVALUE'), false);
  assert.equal(JSON.stringify(doc).includes('aws_s3_bucket.this.arn'), false);
  assert.deepEqual(notices.map((n) => [n.code, n.line, n.fix]), [
    [LEFT_OUT, 33, 'locals blocks are not part of a module reference: 1 left out'],
    [LEFT_OUT, 34, 'provider blocks are not part of a module reference: 1 left out'],
  ]);
  assert.equal(formatOf('main.tf', MODULE)?.id, 'terraform');
  assert.equal(formatOf('main.tf', MODULE).read(MODULE, { name: 'main.tf' }).doc.title, 'main');
});

test('{ } < > and ${…} in descriptions and sources stay text, an unsafe source is no link, and text the reader stops at gives a notice with what came before kept', () => {
  const text = 'variable "a" {\n  description = "Use <script>alert(1)</script> {{ x }} and ${var.b}"\n}\nmodule "m" { source = "javascript:alert(1)" }\nvariable "b" {\n  type = string\n  default = "never closed\n}\n';
  const { doc, notices } = fromTerraform(text);
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), ['# Variables', ['Name | Type | Default | Sensitive | Nullable | Description', 'a |  | required |  |  | Use <script>alert(1)</script> {{ x }} and ${var.b}', 'b | `string` | required |  |  | '], '# Modules', ['- `m`: `javascript:alert(1)`']]);
  for (const b of doc.blocks.filter((x) => x.type === 'table')) for (const row of b.rows) for (const c of row) assert.ok(c.every((n) => n.type === 'text' || n.type === 'code'));
  assert.deepEqual(notices.map((n) => [n.code, n.line]), [[SYNTAX, 7]]);
});

test('20,000 nested { } objects, an unclosed heredoc of 1 MB, 100,000 variable blocks and 50,000 nested ${ end with the budget notice, each under 1 s', () => {
  const CASES = {
    objects: `variable "x" {\n  default = ${'{'.repeat(20_000)}${'}'.repeat(20_000)}\n}\n`,
    heredoc: `variable "x" {\n  description = <<EOT\n${'x'.repeat(1_000_000)}`,
    variables: Array.from({ length: 100_000 }, (_, i) => `variable "v${i}" {\n  type = string\n}\n`).join(''),
    interpolations: `variable "x" {\n  default = "${'${"'.repeat(50_000)}a${'"}'.repeat(50_000)}"\n}\n`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromTerraform(text, { budget: 100_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this module was not read: the import's work budget ran out.", name);
  }
  // What was read before the cut is kept.
  assert.ok(fromTerraform(CASES.variables, { budget: 100_000 }).doc.blocks[1].rows.length > 100);
  // Under the default budget the deep ones still end in time, the 1 MB heredoc with a syntax notice.
  for (const name of ['objects', 'heredoc', 'interpolations']) assert.ok(validate(underBudget(1000, () => fromTerraform(CASES[name])).doc).ok, name);
  assert.deepEqual(fromTerraform(CASES.heredoc).notices.map((n) => n.code), [SYNTAX]);
});
