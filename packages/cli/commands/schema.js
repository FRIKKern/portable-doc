// SPDX-License-Identifier: Apache-2.0
// `portable-doc schema`: a draft-07 JSON Schema for a whole doc, for an editor to complete
// and check against. Its blocks are the schema @portable-doc/validate compiles, inlined.

import fs from 'node:fs';
import { blockSchema } from '@portable-doc/validate';
import { configSchema } from '../config-schema.js';
import { blockDefinitions, makeDocSchema, retarget } from '../doc-schema.js';
import { tsFor } from '../schema-ts.js';
import { UsageError, closest, jsonText, parseArgs, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 8.1;
export const synopsis = '[--config] [-o file]';
export const summary = 'print a JSON Schema for a whole doc, for editor autocompletion';
export const usage = `Usage: portable-doc schema [--config] [-o file]

Prints a draft-07 JSON Schema for a whole doc: a blocks array, or an object with
blocks (title, meta and any other key beside it). Each block is the schema validate
checks, inlined, so the file stands alone. Give it to an editor to complete block
types and field names and flag unknown types.
  --type <type>         the schema for one block of that type instead, for a CMS
                        field or a form (an alias such as h2 gives its type)
  --ts                  TypeScript declarations instead (with --type, one interface)
  --config              the schema for portable-doc.json instead, built from the keys
                        the config reader takes
  -o, --output <file>   write there instead of stdout ("-" is stdout)
Exit: 0 printed or written, 2 usage error, unknown type or file cannot be written.`;

export const flags = { '--output': 'output=', '-o': 'output=', '--type': 'type=', '--ts': 'ts', '--config': 'config' };

/** The doc schema as a plain JSON value. */
export function docSchema() {
  return makeDocSchema(blockSchema);
}

const BLOCKS = blockSchema.definitions?.blocks ?? {};
const ALIASES = blockSchema.definitions?.aliases ?? {};

/**
 * A standalone schema for one block of a type, or of the type an alias stands for; null when
 * the schema has neither. Its nested blocks are any block, under definitions.block.
 */
export function blockTypeSchema(name) {
  const type = Object.hasOwn(ALIASES, name) ? ALIASES[name]['x-alias-of'] : name;
  if (!Object.hasOwn(BLOCKS, type)) return null;
  const { required = [], ...def } = retarget(BLOCKS[type]);
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: `PortableDoc ${type} block`,
    description: `One PortableDoc block of type ${type}, as validate checks it. A nested block is any block (definitions.block).`,
    ...def,
    required: required.includes('type') ? required : ['type', ...required],
    definitions: blockDefinitions(blockSchema),
  };
}

/** The block type `name` names, an alias resolved, or a UsageError naming the closest. */
function typeFor(name) {
  const type = Object.hasOwn(ALIASES, name) ? ALIASES[name]['x-alias-of'] : name;
  if (Object.hasOwn(BLOCKS, type)) return type;
  const near = closest(name, [...Object.keys(BLOCKS), ...Object.keys(ALIASES)]);
  throw new UsageError(`unknown block type "${shown(name)}"\n${near === undefined ? 'Run "portable-doc types" for the list.' : `Did you mean ${near}?`}`);
}

function textFor(opts) {
  if (opts.config) {
    if (opts.type !== undefined || opts.ts) throw new UsageError('--config prints the portable-doc.json schema; give it without --type or --ts');
    return jsonText(configSchema());
  }
  const type = opts.type === undefined ? undefined : typeFor(opts.type);
  if (opts.ts) return tsFor(blockDefinitions(blockSchema), type);
  return jsonText(type === undefined ? docSchema() : blockTypeSchema(type));
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length) throw new UsageError('schema takes no file; give -o to write one');
  const text = textFor(opts);
  const output = opts.output === '-' ? undefined : opts.output;
  if (output === undefined) return io.stdout(text), 0;
  try {
    fs.writeFileSync(output, text);
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  return 0;
}

export const readme = `## Schema

\`\`\`console
$ npx portable-doc schema -o portable-doc.schema.json
\`\`\`

Prints a draft-07 JSON Schema for a whole doc: a blocks array, or an object
with \`blocks\` and, beside it, \`title\`, \`meta\` or any other key. Each block is
the schema \`validate\` checks, inlined, so the file stands alone. An editor
given it completes block types and field names and flags an unknown type.
\`-o\` writes the same bytes to a file. In VS Code, map your docs to it in
\`settings.json\`:

\`\`\`json
{
  "json.schemas": [
    { "fileMatch": ["docs/**/*.json"], "url": "./portable-doc.schema.json" }
  ]
}
\`\`\`

Or name it in one doc with a \`"$schema": "./portable-doc.schema.json"\` key.

\`--type callout\` prints the schema for one block of that type instead, for a
CMS field or a form builder that edits just that block; an alias such as \`h2\`
gives the type it stands for, and an unknown type exits 2 naming the closest.

\`--ts -o portable-doc.d.ts\` writes TypeScript instead: \`PortableDoc\`, \`Inline\`
and \`Block\`, one interface per block type keyed by type, so a misspelt field or
an unknown type is a type error; with \`--type\` it prints that interface alone.

\`--config -o portable-doc.config.schema.json\` writes the schema for
\`portable-doc.json\` instead, built from the keys the config reader takes, so
an editor completes its keys, lint rules and values and flags a misspelt one.
Map it with \`{ "fileMatch": ["**/portable-doc.json"], "url": "./portable-doc.config.schema.json" }\`.`;
