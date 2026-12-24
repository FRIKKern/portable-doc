// SPDX-License-Identifier: Apache-2.0
// A Terraform module's .tf file (HCL), read as text: terraform is never run and nothing is fetched. No other format ends in .tf, so it needs no root rule. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromTerraform } from '../terraform-import.js';
import { hides } from '../hides-keys.js';

export const format = {
  order: 264,
  id: 'terraform',
  name: 'Terraform module',
  ends: ['tf'],
  browser: true,
  read: hides((text, { name, limits } = {}) => fromTerraform(text, limits, { title: stem(name) })),
  help: `A Terraform module's .tf file (convert --from terraform) imports as a module reference doc, as terraform-docs
writes one, read as text: terraform is never run, no expression is evaluated and no module source is fetched.
Requirements (required_version and required_providers) as a table; variables A to Z as a table of name, type,
default (or "required"), sensitive, nullable and description; outputs A to Z with description and sensitive, never
their value; resources and data sources as a list of type.name; module calls as a list of name and source. locals,
provider and other blocks are left out with one notice for each kind. A text in a default that is secret by its
name or by sensitive = true shows as (hidden), and so does a number: any with sensitive = true, and one of three
digits or more by its name. So do passwords and keys in an address, a command or a note.`,
  sample: 'variable "name" {\n  type        = string\n  description = "The bucket name."\n}\n\noutput "arn" {\n  value = aws_s3_bucket.this.arn\n}\n\nresource "aws_s3_bucket" "this" {\n  bucket = var.name\n}\n',
};
