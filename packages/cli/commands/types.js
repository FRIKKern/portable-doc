// SPDX-License-Identifier: Apache-2.0
// `portable-doc types`: the block types with their tiers, or one type's fields, from the schema.
// The MCP blocks tool shows the same facts to agents; the wording here follows it.

import { blockSchema } from '@portable-doc/validate';
import { UsageError, closest, jsonText, parseArgs } from '../shared.js';
import { example } from '../type-example.js';
import { shown } from '../words.js';

export const order = 8;
export const synopsis = '[type]';
export const summary = 'list the block types, or show one type\'s fields';
export const usage = `Usage: portable-doc types [type] [--json | --example]

With no type, every block type with its tier, then the aliases and what they stand for.
With a type (or an alias such as h2), its fields: name, JSON type, required or optional, allowed values.
  --json      print the same as JSON
  --example   print the smallest block of that type that validate passes, as JSON:
              its required fields only, with plain values; an alias gives the type it stands for
Exit: 0 listed, 1 no such block can be built, 2 usage error or unknown type (with the closest name).`;

const flags = { '--json': 'json', '--example': 'example' };

const BLOCKS = blockSchema.definitions?.blocks ?? {};
const ALIASES = blockSchema.definitions?.aliases ?? {};
const MAX_NEST = 2;

const refName = (ref) => (ref === '#' ? 'block' : ref.split('/').pop());
const wrap = (t) => (t.includes(' | ') ? `(${t})` : t);

/** A schema node's JSON type in short words: string, inline[], { body: block[] }, integer | string. */
function typeOf(node, nest = 0) {
  if (node.$ref) return refName(node.$ref);
  if (Object.hasOwn(node, 'const')) return JSON.stringify(node.const);
  if (node.anyOf) return [...new Set(node.anyOf.map((n) => typeOf(n, nest)))].join(' | ');
  if (node.enum && !node.type) return [...new Set(node.enum.map((v) => (v === null ? 'null' : typeof v)))].join(' | ');
  const types = [].concat(node.type ?? 'any').map((t) => {
    if (t === 'array') return `${wrap(node.items ? typeOf(node.items, nest + 1) : 'any')}[]`;
    if (t !== 'object' || !node.properties || nest >= MAX_NEST) return t;
    return `{ ${Object.entries(node.properties).map(([k, v]) => `${k}: ${typeOf(v, nest + 1)}`).join(', ')} }`;
  });
  return types.join(' | ');
}

function limits(node) {
  const out = {};
  for (const branch of [node, ...(node.anyOf ?? [])]) {
    if (branch.enum) out.enum = [...(out.enum ?? []), ...branch.enum];
    for (const key of ['minimum', 'maximum']) if (Object.hasOwn(branch, key)) out[key] = branch[key];
  }
  return out;
}

const fieldsOf = (def) => {
  const required = new Set(def.required ?? []);
  return Object.entries(def.properties ?? {})
    .filter(([name]) => name !== 'type')
    .map(([name, node]) => ({ name, type: typeOf(node), required: required.has(name), ...limits(node), ...(node.description ? { description: node.description } : {}) }));
};

const sets = (alias) => alias['x-set'] ?? {};
const setWords = (set) => Object.entries(set).map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(', ');

/** Every block type with its tier, and every alias with the type it stands for. */
export function listTypes() {
  return {
    blocks: Object.keys(BLOCKS).sort().map((type) => ({ type, tier: BLOCKS[type]['x-tier'] ?? null })),
    aliases: Object.keys(ALIASES).sort().map((type) => ({ type, aliasOf: ALIASES[type]['x-alias-of'], sets: sets(ALIASES[type]) })),
  };
}

/** One type's tier and fields, or null when the schema has no such type or alias. */
export function typeDetail(type) {
  const alias = Object.hasOwn(ALIASES, type) ? ALIASES[type] : null;
  if (!alias && !Object.hasOwn(BLOCKS, type)) return null;
  const def = alias ?? BLOCKS[type];
  return { type, ...(alias ? { aliasOf: alias['x-alias-of'], sets: sets(alias) } : {}), tier: def['x-tier'] ?? null, fields: fieldsOf(def) };
}

function allowed(field) {
  const parts = [];
  if (Object.hasOwn(field, 'minimum') || Object.hasOwn(field, 'maximum')) parts.push(`${field.minimum ?? '…'} to ${field.maximum ?? '…'}`);
  if (field.enum) parts.push(field.enum.map((v) => JSON.stringify(v)).join(', '));
  return parts.join(', or ');
}

const table = (rows) => {
  if (!rows.length) return '  none';
  const widths = rows[0].map((_, i) => rows.reduce((w, r) => Math.max(w, r[i].length), 0));
  return rows.map((r) => `  ${r.map((cell, i) => (i === r.length - 1 ? cell : cell.padEnd(widths[i]))).join('  ')}`.trimEnd()).join('\n');
};

function detailText(d) {
  const head = `${d.type}: ${d.tier ?? 'block'}${d.aliasOf ? `, an alias of ${d.aliasOf}${Object.keys(d.sets).length ? ` with ${setWords(d.sets)}` : ''}` : ''}`;
  if (!d.fields.length) return `${head}\n  no fields of its own\n`;
  const rows = d.fields.map((f) => [f.name, f.type, f.required ? 'required' : 'optional', [allowed(f), f.description ?? ''].filter(Boolean).join('; ')]);
  return `${head}\n${table(rows)}\n`;
}

function listText(list) {
  const blocks = table(list.blocks.map((b) => [b.type, b.tier ?? 'block']));
  const aliases = table(list.aliases.map((a) => [a.type, `alias of ${a.aliasOf}${Object.keys(a.sets).length ? ` with ${setWords(a.sets)}` : ''}`]));
  return `Block types:\n${blocks}\n\nAliases:\n${aliases}\n`;
}

export async function run(args, io) {
  const { files: names, opts } = parseArgs(flags, args);
  if (names.length > 1) throw new UsageError('types takes one type');
  if (opts.example && !names.length) throw new UsageError('--example needs a type');
  if (!names.length) {
    const list = listTypes();
    return io.stdout(opts.json ? jsonText(list) : listText(list)), 0;
  }
  const detail = typeDetail(names[0]);
  if (!detail) {
    const near = closest(names[0], [...Object.keys(BLOCKS), ...Object.keys(ALIASES)]);
    io.stderr(`portable-doc types: unknown block type "${shown(names[0])}"\n${near === undefined ? 'Run "portable-doc types" for the list.' : `Did you mean ${near}?`}\n`);
    return 2;
  }
  if (opts.example) {
    const block = example(names[0]);
    if (block) return io.stdout(jsonText(block)), 0;
    io.stderr(`portable-doc types: no example for ${detail.type}: its required fields cannot all be filled with plain values; see its fields with "portable-doc types ${detail.type}"\n`);
    return 1;
  }
  io.stdout(opts.json ? jsonText(detail) : detailText(detail));
  return 0;
}

export const readme = `## Types

\`\`\`console
$ npx portable-doc types callout
callout: widget
  collapsed    boolean            optional
  collapsible  boolean            optional
  content      inline[]           optional
  ...
  slots        { body: block[] }  optional
  ...
\`\`\`

With no type, every block type with its tier, then the aliases and the type
each stands for. With a type, or an alias such as \`h2\` (an alias of heading
with level 2), its fields: name, JSON type, required or optional, and the
allowed values where the schema names them. The facts come from the synced
schema, as the MCP \`blocks\` tool shows them to agents. \`--json\` prints the
same for scripts. An unknown type exits 2 and names the closest one.

\`--example\` prints the smallest block of a type that \`validate\` passes,
to paste into a doc: its required fields only, with plain values (the
field name for a string, the smallest number allowed, false, the first
allowed value, one item in an array). An alias gives the type it stands
for, so \`types h2 --example\` prints a heading with level 2. A type whose
fields cannot be filled that way says so and exits 1.`;
