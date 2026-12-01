// SPDX-License-Identifier: Apache-2.0
// The Markdown outputs of `portable-doc types --markdown`: the list of types, one type's fields,
// or the types with one field, as a table to paste into a CMS guide, a wiki or a PR.

// A table cell: one line, no column break.
const cell = (text) => String(text).replace(/\s+/g, ' ').replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
const row = (cells) => `| ${cells.map(cell).join(' | ')} |`;
const setWords = (set) => Object.entries(set ?? {}).map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(', ');
const standsFor = (a) => `${a.aliasOf}${Object.keys(a.sets ?? {}).length ? ` with ${setWords(a.sets)}` : ''}`;

/** A field's allowed values in words: `1 to 6`, or the enum values, or both. */
export function allowed(field) {
  const parts = [];
  if (Object.hasOwn(field, 'minimum') || Object.hasOwn(field, 'maximum')) parts.push(`${field.minimum ?? '…'} to ${field.maximum ?? '…'}`);
  if (field.enum) parts.push(field.enum.map((v) => JSON.stringify(v)).join(', '));
  return parts.join(', or ');
}

/** listTypes() as a Markdown table of the types and their tiers, then one of the aliases. */
export function typesTable({ blocks, aliases }) {
  const types = ['| Type | Tier |', '|---|---|', ...blocks.map((b) => row([b.type, b.tier ?? 'block']))];
  if (!aliases.length) return `${types.join('\n')}\n`;
  const rest = ['| Alias | Stands for |', '|---|---|', ...aliases.map((a) => row([a.type, standsFor(a)]))];
  return `${types.join('\n')}\n\n${rest.join('\n')}\n`;
}

/** typeDetail() as a Markdown table with one row per field, required yes or no. */
export function fieldsTable(detail) {
  const head = `\`${detail.type}\`: ${detail.tier ?? 'block'}${detail.aliasOf ? `, an alias of ${standsFor(detail)}` : ''}`;
  if (!detail.fields.length) return `${head}, no fields of its own\n`;
  const rows = detail.fields.map((f) => row([f.name, f.type, f.required ? 'yes' : 'no', [allowed(f), f.description ?? ''].filter(Boolean).join('; ')]));
  return [head, '', '| Field | Type | Required | Allowed values and notes |', '|---|---|---|---|', ...rows, ''].join('\n');
}

/** The block types that have one field, as a Markdown table with one row per type, required yes or no. */
export function fieldTypesTable(name, rows) {
  const lines = rows.map(({ type, field: f }) => row([type, f.type, f.required ? 'yes' : 'no', [allowed(f), f.description ?? ''].filter(Boolean).join('; ')]));
  return [`Block types with \`${name}\``, '', '| Type | Field type | Required | Allowed values and notes |', '|---|---|---|---|', ...lines, ''].join('\n');
}
