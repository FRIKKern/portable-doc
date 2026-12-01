// SPDX-License-Identifier: Apache-2.0
// `portable-doc ids`: write a doc with a stable id on every block that has none, or name those blocks.

import fs from 'node:fs';
import { toPlainText } from '@portable-doc/text';
import { isFolder, jsonFiles } from '../check.js';
import { lossyAt } from '../json.js';
import { UsageError, isRenderable, load, parseArgs, parseDoc, read, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { eachBlock, isHeading } from './outline.js';

export const order = 9.5;
export const synopsis = '[file...] [-o out] [--check]';
export const summary = 'give every block without an id a stable one, or list those blocks';
export const usage = `Usage: portable-doc ids [file] [-o out]
       portable-doc ids [file...] --check

Writes the doc with an id on every block that has none, nested blocks too: a heading gets a slug
of its text (setup, setup-2), any other block its type and a number (list-1, paragraph-2). Each new
id is unique in the doc; ids already set are kept as they are. stderr lists each id it added.
  -o, --output <file>   write there instead of stdout ("-" is stdout); never the input file
  --check               name each block with no id, and change nothing
A folder stands for every .json file under it, as validate reads it (with --check).
Exit: 0 written (with --check: every block has an id), 1 with --check: some block has none,
2 usage error, unreadable file, bad JSON, not a doc, an output that cannot be written, or a doc
whose repeated key or inexact number a rewrite would change (nothing is written).`;

const flags = { '--output': 'output=', '-o': 'output=', '--check': 'check' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []);
const hasId = (b) => typeof b.id === 'string' && b.id.trim() !== '';

/** Each block under the doc, nested ones too, in document order: { block, path }. */
function blocks(doc) {
  const out = [];
  eachBlock(blocksOf(doc), (block, path) => out.push({ block, path }));
  return out;
}

/** Letters and digits of any script, lowercased; every other run one dash, as rendered heading anchors read. */
export const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');

/** Put `id` on `b` right after its type, its other keys after in their order. */
function setId(b, id) {
  const entries = Object.entries(b).filter(([k]) => k !== 'id');
  for (const [k] of Object.entries(b)) delete b[k];
  const front = entries.filter(([k]) => k === 'type');
  for (const [k, v] of [...front, ['id', id], ...entries.filter(([k]) => k !== 'type')]) Object.defineProperty(b, k, { value: v, enumerable: true, writable: true, configurable: true });
}

/** Give every block without an id a unique one, in place: the list of { path, id } it added. */
export function fillIds(doc) {
  const all = blocks(doc);
  const taken = new Set(all.filter(({ block }) => hasId(block)).map(({ block }) => block.id));
  const added = [];
  for (const { block, path } of all) {
    if (hasId(block)) continue;
    const base = isHeading(block) ? slug(toPlainText([block]).trim()) : '';
    let id;
    if (base !== '') {
      id = base;
      for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    } else for (let n = 1; id === undefined || taken.has(id); n++) id = `${slug(block.type) || 'block'}-${n}`;
    taken.add(id);
    setId(block, id);
    added.push({ path, id });
  }
  return added;
}

/** --check: name each block with no id in each file; 1 when there is one. */
async function check(files, io) {
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  let code = 0;
  for (const file of inputs) {
    const input = await load(file, io);
    if (input.failure) io.stderr(`${input.name}: ${input.failure.message}\n`), (code = 2);
    else if (!isRenderable(input.doc)) io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), (code = 2);
    else {
      const missing = blocks(input.doc).filter(({ block }) => !hasId(block));
      io.stdout(missing.map(({ path }) => `${input.name}: ${shown(path)}: no id\n`).join(''));
      if (missing.length) code ||= 1;
    }
  }
  return code;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (opts.check) {
    if (opts.output !== undefined) throw new UsageError('--check changes nothing, so it takes no -o');
    return check(files, io);
  }
  if (files.length > 1) throw new UsageError('ids takes one file; give --check for more');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const output = opts.output === '-' ? undefined : opts.output;
  if (output !== undefined && sameFile(files[0] ?? '-', output)) throw new UsageError('-o would overwrite the input file');
  const raw = await read(files[0] ?? '-', io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  if (!isRenderable(input.doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  // A doc whose keys or numbers JSON.parse would not keep as written is refused, as format refuses it.
  const lossy = lossyAt(raw.text);
  if (lossy) return io.stderr(`${input.name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`), 2;
  const added = fillIds(input.doc);
  const text = `${JSON.stringify(input.doc, null, 2)}\n`;
  if (output === undefined) io.stdout(text);
  else {
    try {
      fs.writeFileSync(output, text);
    } catch (error) {
      return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
    }
  }
  io.stderr(added.length ? added.map(({ path, id }) => `${input.name}: ${shown(path)}: id ${shown(id)}\n`).join('') : `${input.name}: every block has an id\n`);
  return 0;
}

export const readme = `## Ids

\`\`\`console
$ npx portable-doc ids --check notes.json
notes.json: /blocks/0: no id
notes.json: /blocks/2: no id
$ npx portable-doc ids notes.json -o notes-ids.json
notes.json: /blocks/0: id setup
notes.json: /blocks/2: id list-1
\`\`\`

Writes the doc with an id on every block that has none, nested blocks too (in
a section, a callout's body, a tab), so tools and links can address a block by
its id and not by its place. A heading gets a slug of its text (letters and
digits lowercased, every other run one dash), any other block its type and a
number (\`list-1\`, \`paragraph-2\`), with \`-2\`, \`-3\` or the next number
when the id is taken. Each id is unique in the doc, and ids already set are
kept as they are. stderr lists each id it added. \`-o\` never replaces the
input file. A doc imported from Markdown has no ids; this gives it some.

\`--check\` names each block with no id and changes nothing, exiting 1, so a
CI step fails on a doc whose blocks cannot be addressed. A folder stands for
every \`.json\` file under it, as \`validate\` reads it. Exit 2 for bad JSON, a
file that is not a doc, or an output that cannot be written.`;
