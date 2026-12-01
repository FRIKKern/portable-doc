// SPDX-License-Identifier: Apache-2.0
// `portable-doc merge`: join several docs into one, renaming block ids that would clash.

import fs from 'node:fs';
import path from 'node:path';
import { lossyAt } from '../json.js';
import { UsageError, isRenderable, jsonText, parseArgs, parseDoc, read, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { slug } from './ids.js';
import { eachBlock } from './outline.js';

export const order = 9.8;
export const synopsis = '<file> <file>... [-o file]';
export const summary = 'join docs into one, renaming block ids that would clash';
export const usage = `Usage: portable-doc merge <file> <file>... [--headings [--level n]] [-o file]

Writes one doc whose blocks are each input's blocks in order; the first doc's title, meta and
other keys are kept. A block id (nested ones too) already used by an earlier block gets -2, -3,
and so on; each rename is one line on stderr: <file>: <path>: id <old> -> <new>.
  --headings            put a heading above each input's blocks: its title, else its file name
                        without .json (none for stdin); its id is a slug of that text, -2, -3
                        when a block already has it
  --level <n>           the level of those headings, 1 to 6 (default 2)
  -o, --output <file>   write the doc to this file, not stdout; never one of the inputs
Exit: 0 written, 2 usage error (fewer than two files, -o naming an input, --level not 1 to 6 or
without --headings), unreadable file, bad JSON, not a doc, a doc whose repeated key or inexact
number a rewrite would change, or a file that cannot be written (nothing is written).`;

const flags = { '--output': 'output=', '-o': 'output=', '--headings': 'headings', '--level': 'level=' };

/** Give each block id already used by an earlier block a free -2, -3 suffix: [{ input, path, from, to }]. `used` is shared across inputs. */
export function renameClashes(blocks, used, input, base = '/blocks') {
  const renames = [];
  eachBlock(blocks, (b, path) => {
    if (typeof b.id !== 'string' || b.id === '') return;
    if (used.has(b.id)) {
      let n = 2;
      while (used.has(`${b.id}-${n}`)) n++;
      const to = `${b.id}-${n}`;
      renames.push({ input, path: base + path.slice('/blocks'.length), from: b.id, to });
      b.id = to;
    }
    used.add(b.id);
  });
  return renames;
}

/** The heading --headings puts above one input: its title, else its file name without .json; null for stdin. */
export function titleHeading(file, doc, level, used) {
  const title = !Array.isArray(doc) && typeof doc.title === 'string' && doc.title.trim() !== '' ? doc.title : file === '-' ? null : path.basename(file).replace(/\.json$/i, '');
  if (title === null || title === '') return null;
  const base = slug(title);
  if (base === '') return { type: 'heading', level, text: title };
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  used.add(id);
  return { type: 'heading', id, level, text: title };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length < 2) throw new UsageError('merge takes two or more files');
  if (files.filter((f) => f === '-').length > 1) throw new UsageError('stdin (-) can be given once');
  if (files.includes('-') && io.stdinIsTTY) throw new UsageError('pipe a doc to stdin for -');
  const output = opts.output === undefined || opts.output === '-' ? null : opts.output;
  if (output !== null && files.some((f) => sameFile(f, output))) throw new UsageError('-o would overwrite an input file');
  if (opts.level !== undefined && !opts.headings) throw new UsageError('--level needs --headings');
  if (opts.level !== undefined && !/^[1-6]$/.test(opts.level)) throw new UsageError('--level takes 1 to 6');
  const level = opts.level === undefined ? 2 : Number(opts.level);
  const docs = [];
  for (const file of files) {
    const raw = await read(file, io);
    const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
    if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
    if (!isRenderable(input.doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
    // A doc whose keys or numbers JSON.parse would not keep as written is refused, as format refuses it.
    const lossy = lossyAt(raw.text);
    if (lossy) return io.stderr(`${input.name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`), 2;
    docs.push({ ...input, file });
  }
  const used = new Set();
  const renames = [];
  const blocks = [];
  for (const { name, doc, file } of docs) {
    const list = Array.isArray(doc) ? doc : doc.blocks;
    for (const r of renameClashes(list, used, name, Array.isArray(doc) ? '' : '/blocks')) renames.push(r);
    // The heading takes its id after the input's own ids, so no block of an input is renamed for it.
    const heading = opts.headings ? titleHeading(file, doc, level, used) : null;
    if (heading) blocks.push(heading);
    for (const b of list) blocks.push(b);
  }
  const first = docs[0].doc;
  const merged = Array.isArray(first) ? { blocks } : { ...first, blocks };
  const text = jsonText(merged);
  if (output === null) io.stdout(text);
  else {
    try {
      fs.writeFileSync(output, text);
    } catch (error) {
      return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
    }
  }
  if (renames.length) io.stderr(renames.map((r) => `${r.input}: ${shown(r.path)}: id ${shown(r.from)} -> ${shown(r.to)}\n`).join(''));
  return 0;
}

export const readme = `## Merge

\`\`\`console
$ npx portable-doc merge intro.json usage.json -o guide.json
usage.json: /blocks/2/blocks/0: id intro -> intro-2
\`\`\`

Joins chapters kept as separate docs into one: the blocks of each input, in
order, under the first doc's title, \`meta\` and other keys. Concatenating by
hand gives \`duplicate_block_id\`; here a block id (nested ones too) already
used by an earlier block gets \`-2\`, \`-3\` and so on, and each rename is one
line on stderr, so the merged doc validates when the inputs do.
\`--headings\` puts a heading (level 2, or \`--level n\`) above each input's
blocks: its title, else its file name without \`.json\`, so the reader sees
where one chapter ends; its id is a slug of that text, with \`-2\` when a
block already has it, and no input block is renamed for it. Without
\`-o\` the doc goes to stdout; \`-o\` never overwrites one of the inputs.
Exit 2 for a usage error, bad JSON, a file that is not a doc, or a file that
cannot be written.`;
