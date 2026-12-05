// SPDX-License-Identifier: Apache-2.0
// `portable-doc types`: the block types with their tiers, one type's fields, or the types with a field, from the schema.
// The MCP blocks tool shows the same facts to agents; the wording here follows it.

import { blockSchema } from '@portable-doc/validate';
import { docsAndNotes, isFolder } from '../check.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, closest, jsonText, parseArgs } from '../shared.js';
import { example } from '../type-example.js';
import { allowed, fieldTypesTable, fieldsTable, typesTable } from '../types-out.js';
import { countUsage, unusedTypes, usageJson, usageText, whereKey } from '../types-usage.js';
import { shown } from '../words.js';

export const order = 8;
export const synopsis = '[type]';
export const summary = 'list the block types, or show one type\'s fields';
export const usage = `Usage: portable-doc types [type] [--tier element|widget|section] [--field name] [--json | --markdown] [--example]
  [--usage [folder] [--where <name>] [--unused] [--json]]

With no type, every block type with its tier, then the aliases and what they stand for.
With a type (or an alias such as h2), its fields: name, JSON type, required or optional, allowed values.
  --tier T    with no type, list only the types of tier T and the aliases of them
  --field F   with no type, list each block type that has field F, with its JSON type, required or optional,
              allowed values; an alias comes under its type, and --tier narrows the list
  --json      print the same as JSON
  --markdown  print the list, or the type's fields, as a Markdown table
  --example   with a type, print its smallest block as JSON, required fields only, that passes validate
  --usage     count each block type, inline mark and field (as table.spans) the docs under a folder use
              (default the current folder; nested blocks too), most used first, with the number of docs
              using each; an alias is counted under its current type with a note. With --json,
              { blocks, marks, fields }
  --where W   with --usage, list the file and block path of each use of W: a type, type.field or mark
  --unused    with --usage, list the spec's block types no doc uses
Exit: 0 listed, 1 no example can be built, no type has the field (with the closest field name) or no doc uses the --where name, 2 usage error, unknown tier or unknown type (with the closest name), or a doc that cannot be read.`;

export const flags = { '--json': 'json', '--example': 'example', '--markdown': 'markdown', '--tier': 'tier=', '--field': 'field=', '--usage': 'usage', '--where': 'where=', '--unused': 'unused' };
const TIERS = ['element', 'widget', 'section'];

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

/** listTypes() with only the types of one tier, and the aliases whose tier (or whose type's tier) it is. */
function tierTypes(tier) {
  const { blocks, aliases } = listTypes();
  const aliasTier = (a) => ALIASES[a.type]['x-tier'] ?? BLOCKS[a.aliasOf]?.['x-tier'];
  return { blocks: blocks.filter((b) => b.tier === tier), aliases: aliases.filter((a) => aliasTier(a) === tier) };
}

/** One type's tier and fields, or null when the schema has no such type or alias. */
export function typeDetail(type) {
  const alias = Object.hasOwn(ALIASES, type) ? ALIASES[type] : null;
  if (!alias && !Object.hasOwn(BLOCKS, type)) return null;
  const def = alias ?? BLOCKS[type];
  return { type, ...(alias ? { aliasOf: alias['x-alias-of'], sets: sets(alias) } : {}), tier: def['x-tier'] ?? null, fields: fieldsOf(def) };
}

const table = (rows) => {
  if (!rows.length) return '  none';
  const widths = rows[0].map((_, i) => rows.reduce((w, r) => Math.max(w, r[i].length), 0));
  return rows.map((r) => `  ${r.map((cell, i) => (i === r.length - 1 ? cell : cell.padEnd(widths[i]))).join('  ')}`.trimEnd()).join('\n');
};

export function detailText(d) {
  const head = `${d.type}: ${d.tier ?? 'block'}${d.aliasOf ? `, an alias of ${d.aliasOf}${Object.keys(d.sets).length ? ` with ${setWords(d.sets)}` : ''}` : ''}`;
  if (!d.fields.length) return `${head}\n  no fields of its own\n`;
  const rows = d.fields.map((f) => [f.name, f.type, ...fieldRow(f)]);
  return `${head}\n${table(rows)}\n`;
}

const fieldRow = (f) => [f.required ? 'required' : 'optional', [allowed(f), f.description ?? ''].filter(Boolean).join('; ')];

/** Each block type (of `tier`, when given) whose schema has field `name`: exit 0 with them, or 1 naming the closest field. */
function fieldList(name, { tier, json, markdown }, io) {
  const types = Object.keys(BLOCKS).sort().filter((t) => tier === undefined || BLOCKS[t]['x-tier'] === tier);
  const rows = types.flatMap((type) => fieldsOf(BLOCKS[type]).filter((f) => f.name === name).map((field) => ({ type, field })));
  if (!rows.length) {
    const known = new Set();
    for (const type of types) for (const f of fieldsOf(BLOCKS[type])) known.add(f.name);
    const near = closest(name, known);
    io.stderr(`portable-doc types: no ${tier ?? 'block'} type has ${shown(name)}${near === undefined ? '' : `; did you mean ${near}?`}\n`);
    return 1;
  }
  const text = () => `Block types with ${name}:\n${table(rows.map(({ type, field }) => [type, field.type, ...fieldRow(field)]))}\n`;
  return io.stdout(json ? jsonText(rows) : markdown ? fieldTypesTable(name, rows) : text()), 0;
}

function listText(list) {
  const blocks = table(list.blocks.map((b) => [b.type, b.tier ?? 'block']));
  const aliases = table(list.aliases.map((a) => [a.type, `alias of ${a.aliasOf}${Object.keys(a.sets).length ? ` with ${setWords(a.sets)}` : ''}`]));
  return `Block types:\n${blocks}\n\nAliases:\n${aliases}\n`;
}

/** --usage: one pass over every doc under `folder` (or one file); the counts, the --where places or the unused types. */
async function usageRun(folder, opts, io) {
  if (opts.tier !== undefined || opts.field !== undefined || opts.example || opts.markdown) throw new UsageError('--usage cannot go with --tier, --field, --example or --markdown');
  if (opts.where !== undefined && opts.unused) throw new UsageError('--where and --unused are two lists; give one');
  if (opts.where === '') throw new UsageError('--where needs a type, type.field or mark');
  const docs = [];
  let failed = false;
  for (const file of isFolder(folder) ? docsAndNotes(folder) : [folder]) {
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    docs.push({ file: input.name, blocks: Array.isArray(input.doc) ? input.doc : input.doc.blocks });
  }
  const used = countUsage(docs, opts.where);
  if (opts.unused) {
    const types = unusedTypes(used);
    io.stdout(opts.json ? jsonText(types) : `Block types no doc uses:\n${types.length ? types.map((t) => `  ${t}\n`).join('') : '  none\n'}`);
  } else if (opts.where !== undefined) {
    if (!used.places.length) {
      io.stderr(`portable-doc types: no doc uses ${shown(whereKey(opts.where))}\n`);
      return failed ? 2 : 1;
    }
    io.stdout(opts.json ? jsonText(used.places) : used.places.map((p) => `${shown(p.file)}  ${shown(p.path)}\n`).join(''));
  } else io.stdout(opts.json ? jsonText(usageJson(used)) : usageText(used, docs.length));
  return failed ? 2 : 0;
}

export async function run(args, io) {
  const { files: names, opts } = parseArgs(flags, args);
  if ((opts.where !== undefined || opts.unused) && !opts.usage) throw new UsageError('--where and --unused go with --usage');
  if (opts.usage) {
    if (names.length > 1) throw new UsageError('--usage takes one folder');
    if (names[0] === '-') throw new UsageError('--usage reads a folder, not stdin');
    return usageRun(names[0] ?? '.', opts, io);
  }
  if (names.length > 1) throw new UsageError('types takes one type');
  if (opts.field !== undefined && (names.length || opts.example)) throw new UsageError('--field lists types, so it takes no type and no --example');
  if (opts.example && !names.length) throw new UsageError('--example needs a type');
  if (opts.markdown && (opts.json || opts.example)) throw new UsageError('--markdown cannot go with --json or --example');
  if (opts.tier !== undefined && names.length) throw new UsageError('--tier lists types, so it takes no type');
  if (opts.tier !== undefined && !TIERS.includes(opts.tier)) throw new UsageError(`unknown tier "${shown(opts.tier)}"; the tiers are ${TIERS.join(', ')}`);
  if (!names.length) {
    if (opts.field !== undefined) return fieldList(opts.field, opts, io);
    const list = opts.tier === undefined ? listTypes() : tierTypes(opts.tier);
    return io.stdout(opts.json ? jsonText(list) : opts.markdown ? typesTable(list) : listText(list)), 0;
  }
  const detail = typeDetail(names[0]);
  if (!detail) {
    const near = closest(names[0], [...Object.keys(BLOCKS), ...Object.keys(ALIASES)]);
    io.stderr(`portable-doc types: unknown block type "${shown(names[0])}"\n${near === undefined ? 'Run "portable-doc types" for the list.' : `Did you mean ${near}?`}\n`);
    return 2;
  }
  if (opts.example) {
    const built = example(names[0]);
    if (built.block) return io.stdout(jsonText(built.block)), 0;
    io.stderr(`portable-doc types: no example for ${shown(names[0])}: ${built.reason}\n`);
    return 1;
  }
  io.stdout(opts.json ? jsonText(detail) : opts.markdown ? fieldsTable(detail) : detailText(detail));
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
same for scripts. \`--tier element|widget|section\` lists only the types of one
tier and the aliases of them; another tier exits 2 and names the three.
\`--markdown\` prints the list, or a type's fields with required yes or no, as a
Markdown table to paste into a CMS guide, a wiki or a PR; it does not go with
\`--json\` or \`--example\`. \`--field caption\` turns the question round: each
block type that has a caption field, with its JSON type, required or optional
and allowed values, in the same table; an alias comes under its type and
\`--tier\` narrows the list. No type with that field exits 1 and names the
closest field name. With \`--example\`, the smallest block of that type
as JSON, its required fields filled with plain values, that \`validate\` passes;
an alias gives the type it stands for. A type with no such block exits 1. An
unknown type exits 2 and names the closest one.

\`--usage [folder]\` turns to the docs: in one pass over every doc under the
folder (the current one by default), nested blocks included, it counts each
block type, each inline mark and each field in use (such as \`table.spans\` or
\`image.darkSrc\`), most used first, with the number of docs using each, so a
team knows what its docs depend on before it changes a writer, a theme or the
spec. An alias such as \`h2\` is counted under its current type, with a note.
\`--where table.spans\` lists the file and block path of each use of a type,
field or mark, and exits 1 when no doc uses it; \`--unused\` lists the spec's
block types no doc uses. \`--json\` gives \`{ blocks, marks, fields }\`.`;
