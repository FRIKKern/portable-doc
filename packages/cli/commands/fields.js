// SPDX-License-Identifier: Apache-2.0
// `portable-doc fields`: a doc's field blocks as a form: their values out, a JSON Schema of them, and
// answers from a JSON file filled back in, each checked against its field's type. The MCP fields tool
// calls the same fieldRows, fieldsSchema and fillFields.

import fs from 'node:fs';
import { validate } from '@portable-doc/validate';
import { slug } from '../anchors.js';
import { eachBlock } from '../block-walk.js';
import { lossyAt } from '../json.js';
import { UsageError, isRenderable, jsonText, parseArgs, parseDoc, read, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 7.79;
export const synopsis = '<file> [--schema]';
export const summary = "list a doc's field blocks with their values, give their JSON Schema, or fill them from a JSON file of answers";
export const usage = `Usage: portable-doc fields <file> [--json]
       portable-doc fields <file> --schema

Lists each field block (field-string, field-text, field-number, field-boolean, field-select,
field-datetime, field-color, field-slug, field-reference, field-image), nested ones too, in
document order: its id (else a slug of its label, else its type; -2, -3 for repeats), type,
label and value.
  --json                print a JSON list of { id, type, label, value, required, path }
  --schema              print a JSON Schema (draft 2020-12) of the answers: one property per
                        field, typed from its block type (a select's options as an enum, a
                        datetime as format date-time, a color as #rrggbb, a slug as its pattern),
                        its label as title, required when the block has required: true
  --set <answers.json>  fill the fields from a JSON object keyed by field id ("-" reads stdin);
                        a wrong type, an unknown key, a select value not among its options, a
                        locked field or a required one left empty is a problem naming the field,
                        and nothing is written; without -o or --write it prints the doc
  -o, --output <file>   with --set, write the filled doc to this file; never the input
  --write               with --set, rewrite the file itself
Exit: 0 listed or filled, 1 an answer is refused (each problem is listed), 2 usage error,
unreadable file, bad JSON, not a doc, answers that are not one JSON object, a doc whose repeated
key or inexact number a rewrite would change, or a file that cannot be written.`;

export const flags = { '--json': 'json', '--schema': 'schema', '--set': 'set=', '--output': 'output=', '-o': 'output=', '--write': 'write' };

export const FIELD_TYPES = ['field-string', 'field-text', 'field-number', 'field-boolean', 'field-select', 'field-datetime', 'field-color', 'field-slug', 'field-reference', 'field-image'];
const COLOR = /^#[0-9a-fA-F]{6}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// The editor writes 2026-10-10T09:30; seconds, a fraction and an offset may follow.
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?$/;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const kind = (v) => (v === null ? 'null' : Array.isArray(v) ? 'list' : typeof v);
const an = (t) => `${/^[aeiou]/.test(t) ? 'an' : 'a'} ${t}`;
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const optionValues = (b) => (Array.isArray(b.options) ? b.options.map((o) => (isMap(o) ? o.value : o)).filter((v) => typeof v === 'string' || typeof v === 'number') : []);
const bound = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Each field block of `doc` with its key: [{ id, type, label, value, required, path, block }], in document order. */
function fieldBlocks(doc) {
  const out = [];
  const seen = new Map();
  eachBlock(blocksOf(doc), (block, path) => {
    if (!FIELD_TYPES.includes(block.type)) return;
    const label = typeof block.label === 'string' ? block.label : '';
    const base = (typeof block.id === 'string' && block.id.trim()) || slug(label) || block.type;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const value = Object.hasOwn(block, 'value') ? block.value : null;
    out.push({ id: n === 1 ? base : `${base}-${n}`, type: block.type, label, value, required: block.required === true, path, block });
  });
  return out;
}

/** The field rows of `doc`: [{ id, type, label, value, required, path }]. */
export const fieldRows = (doc) => fieldBlocks(doc).map(({ block, ...row }) => row);

/** One field's JSON Schema property. */
function property({ type, label, block }) {
  const p = {
    'field-number': () => ({ type: 'number', ...(bound(block.min) === undefined ? {} : { minimum: block.min }), ...(bound(block.max) === undefined ? {} : { maximum: block.max }) }),
    'field-boolean': () => ({ type: 'boolean' }),
    'field-select': () => (optionValues(block).length ? { enum: optionValues(block) } : { type: ['string', 'number'] }),
    'field-datetime': () => ({ type: 'string', format: 'date-time' }),
    'field-color': () => ({ type: 'string', pattern: COLOR.source }),
    'field-slug': () => ({ type: 'string', pattern: SLUG.source }),
    'field-reference': () => ({ type: ['string', 'object'] }),
    'field-image': () => ({ type: ['string', 'object'] }),
  }[type]?.() ?? { type: 'string' };
  return { ...(label ? { title: label } : {}), ...p, ...(block.locked === true ? { readOnly: true } : {}) };
}

/** The JSON Schema (draft 2020-12) of `doc`'s answers: one property per field, keyed by its id. */
export function fieldsSchema(doc) {
  const fields = fieldBlocks(doc);
  const required = fields.filter((f) => f.required).map((f) => f.id);
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    type: 'object',
    ...(isMap(doc) && typeof doc.title === 'string' ? { title: doc.title } : {}),
    properties: Object.fromEntries(fields.map((f) => [f.id, property(f)])),
    ...(required.length ? { required } : {}),
    additionalProperties: false,
  };
}

/** Why `value` does not fit field `f`, or null. */
function refusal(f, value) {
  const p = property(f);
  if (p.readOnly) return 'is locked';
  if (p.enum) return p.enum.includes(value) ? null : `takes one of ${p.enum.map((v) => JSON.stringify(v)).join(', ')}, not ${shown(JSON.stringify(value))}`;
  const types = [].concat(p.type);
  const is = kind(value);
  if (!types.includes(is) || (is === 'number' && !Number.isFinite(value))) return `takes ${types.map(an).join(' or ')}, not ${is === 'null' ? 'null' : an(is)}`;
  if (p.minimum !== undefined && value < p.minimum) return `takes ${p.minimum} or more, not ${value}`;
  if (p.maximum !== undefined && value > p.maximum) return `takes ${p.maximum} or less, not ${value}`;
  if (f.type === 'field-color' && !COLOR.test(value)) return `takes a #rrggbb color, not ${shown(JSON.stringify(value))}`;
  if (f.type === 'field-slug' && !SLUG.test(value)) return `takes a slug (lowercase letters and digits, single dashes between), not ${shown(JSON.stringify(value))}`;
  if (f.type === 'field-datetime' && !(DATETIME.test(value) && !Number.isNaN(Date.parse(value)))) return `takes a date and time such as 2026-10-10T09:30, not ${shown(JSON.stringify(value))}`;
  return null;
}

/**
 * `doc` with `answers` (an object keyed by field id) filled in, and the problems, [{ field, message }]: an unknown key,
 * a value its field refuses, a required field left empty, or (field null) a validation error of the filled doc.
 * The doc sent is not changed; `doc` is the filled copy when there is no problem, else null.
 */
export function fillFields(doc, answers) {
  const copy = structuredClone(doc);
  const fields = new Map(fieldBlocks(copy).map((f) => [f.id, f]));
  const problems = [];
  for (const [key, value] of Object.entries(answers)) {
    const f = fields.get(key);
    if (!f) problems.push({ field: key, message: 'matches no field id in the doc' });
    else {
      const why = refusal(f, value);
      if (why) problems.push({ field: key, message: why });
      else f.block.value = value;
    }
  }
  for (const f of fields.values()) {
    const value = f.block.value;
    if (f.required && (value === undefined || value === null || value === '') && !problems.some((p) => p.field === f.id)) problems.push({ field: f.id, message: 'is required and has no value' });
  }
  if (!problems.length) {
    const result = validate(copy);
    if (!result.ok) for (const e of result.errors) problems.push({ field: null, message: `${e.code} at ${e.path || '(root)'}: ${e.message}` });
  }
  return { doc: problems.length ? null : copy, problems };
}

const valueText = (v) => (v === null || v === undefined ? '(none)' : shown(typeof v === 'string' ? v : JSON.stringify(v)));

/** A doc or answers file: { name, value, text } or { failure }, a line for stderr. */
async function readJson(file, io) {
  const raw = await read(file, io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return { failure: `${input.name}: ${input.failure.message}` };
  return { name: input.name, value: input.doc, text: raw.text };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 1) throw new UsageError('give one doc ("-" for stdin)');
  const [file] = files;
  const setting = opts.set !== undefined;
  if (opts.schema && (opts.json || setting)) throw new UsageError('--schema prints the schema alone, so it takes no --json or --set');
  if (opts.json && setting) throw new UsageError('--json lists the fields; --set prints or writes the filled doc');
  if (!setting && (opts.write || opts.output !== undefined)) throw new UsageError('-o and --write write the filled doc, so they need --set');
  if (opts.write && opts.output !== undefined) throw new UsageError('give -o or --write, not both');
  if (opts.write && file === '-') throw new UsageError('--write rewrites a file, so it needs a file, not stdin');
  if (file === '-' && opts.set === '-') throw new UsageError('give the doc or the answers on stdin, not both');
  if ((file === '-' || opts.set === '-') && io.stdinIsTTY) throw new UsageError('give a file, or pipe one to stdin');
  const output = opts.write ? file : opts.output === undefined || opts.output === '-' ? null : opts.output;
  if (!opts.write && output !== null && sameFile(file, output)) throw new UsageError('-o would overwrite the input file (--write rewrites it)');
  const input = await readJson(file, io);
  if (input.failure) return io.stderr(`${input.failure}\n`), 2;
  if (!isRenderable(input.value)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  const doc = input.value;
  if (opts.schema) return io.stdout(jsonText(fieldsSchema(doc))), 0;
  if (!setting) {
    const rows = fieldRows(doc);
    if (opts.json) return io.stdout(jsonText(rows)), 0;
    if (!rows.length) return io.stdout(`${input.name}: no field blocks\n`), 0;
    const width = (key) => rows.reduce((most, r) => Math.max(most, shown(r[key]).length), 0);
    io.stdout(rows.map((r) => `${shown(r.id).padEnd(width('id'))}  ${r.type.padEnd(width('type'))}  ${shown(r.label).padEnd(width('label'))}  ${valueText(r.value)}\n`).join(''));
    return 0;
  }
  const lossy = lossyAt(input.text);
  if (lossy) return io.stderr(`${input.name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`), 2;
  const answers = await readJson(opts.set, io);
  if (answers.failure) return io.stderr(`${answers.failure}\n`), 2;
  if (!isMap(answers.value)) return io.stderr(`${answers.name}: not answers: give one JSON object keyed by field id\n`), 2;
  const filled = fillFields(doc, answers.value);
  if (filled.problems.length) {
    io.stderr(filled.problems.map((p) => `${answers.name}: ${p.field === null ? 'the filled doc' : `field ${shown(JSON.stringify(p.field))}`} ${p.message}\n`).join(''));
    return io.stderr(`${input.name}: not changed\n`), 1;
  }
  if (output === null) return io.stdout(jsonText(filled.doc)), 0;
  try {
    fs.writeFileSync(output, jsonText(filled.doc));
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  const n = Object.keys(answers.value).length;
  io.stdout(`${shown(output)}: filled ${n} ${n === 1 ? 'field' : 'fields'}\n`);
  return 0;
}

export const readme = `## Fields

\`\`\`console
$ npx portable-doc fields intake.json
owner    field-string    Owner    Ann Example
boats    field-number    Boats    (none)
insured  field-boolean   Insured  false
status   field-select    Status   draft
arrives  field-datetime  Arrives  (none)
\`\`\`

Field blocks make a doc a form, a release checklist or an intake page someone
fills; \`fields\` gets the answers out and puts them in. It lists each field
block, nested ones too: its id (else a slug of its label, else its type, with
\`-2\`, \`-3\` for repeats), type, label and value; \`--json\` prints them as a list
of \`{ id, type, label, value, required, path }\`. \`--schema\` prints a JSON
Schema (draft 2020-12) of the answers, one property per field typed from its
block type: a string, a number (with the block's \`min\` and \`max\`), a boolean,
an enum of a select's options, a \`date-time\` format, a \`#rrggbb\` pattern for a
color, the slug pattern for a slug; its label is the title, and a block with
\`required: true\` is required.

\`--set answers.json\` fills the fields from a JSON object keyed by field id,
each answer checked against that schema: a wrong type, an unknown key, a select
value not among its options, a locked field or a required field left empty is a
problem naming the field, and nothing is written (exit 1). The filled doc must
still validate. As with \`set\`, it prints the doc, or writes it with \`-o\` or
\`--write\`.`;
