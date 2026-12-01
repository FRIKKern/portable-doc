// SPDX-License-Identifier: Apache-2.0
// `portable-doc merge`: join several docs into one, renaming block ids that would clash.

import fs from 'node:fs';
import path from 'node:path';
import { slug } from '../anchors.js';
import { lossyAt } from '../json.js';
import { UsageError, isRenderable, jsonText, parseArgs, parseDoc, read, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { eachBlock } from './outline.js';

export const order = 9.8;
export const synopsis = '<file> <file>... [-o file]';
export const summary = 'join docs into one, renaming block ids that would clash';
export const usage = `Usage: portable-doc merge <file> <file>... [-o file] [--headings [--level n]]

Writes one doc whose blocks are each input's blocks in order; the first doc's title, meta and
other keys are kept. A block id (nested ones too) already used by an earlier block gets -2, -3,
and so on; each rename is one line on stderr: <file>: <path>: id <old> -> <new>.
  -o, --output <file>   write the doc to this file, not stdout; never one of the inputs
  --headings            put a heading above each input's blocks: its title, else its file name
                        without .json (none for stdin); the heading's id is a slug of its text
  --level <n>           the level of those headings, 1 to 6 (default 2)
Exit: 0 written, 2 usage error (fewer than two files, -o naming an input, a bad --level),
unreadable file, bad JSON, not a doc, a doc whose repeated key or inexact number a rewrite would
change, or a file that cannot be written (nothing is written).`;

const flags = { '--output': 'output=', '-o': 'output=', '--headings': 'headings', '--level': 'level=' };

/** The heading --headings puts above one input: its title, else its file name without .json; null for stdin. Its id is not `taken`. */
function headingFor(file, doc, level, taken) {
  const title = !Array.isArray(doc) && typeof doc.title === 'string' && doc.title.trim() !== '' ? doc.title.trim() : file === '-' ? '' : path.basename(file, '.json');
  if (title === '') return null;
  const content = [{ type: 'text', value: title }];
  const base = slug(title);
  if (base === '') return { type: 'heading', level, content };
  let id = base;
  for (let n = 2; taken(id); n++) id = `${base}-${n}`;
  return { type: 'heading', id, level, content };
}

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

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length < 2) throw new UsageError('merge takes two or more files');
  if (files.filter((f) => f === '-').length > 1) throw new UsageError('stdin (-) can be given once');
  if (files.includes('-') && io.stdinIsTTY) throw new UsageError('pipe a doc to stdin for -');
  const output = opts.output === undefined || opts.output === '-' ? null : opts.output;
  if (output !== null && files.some((f) => sameFile(f, output))) throw new UsageError('-o would overwrite an input file');
  if (opts.level !== undefined && !opts.headings) throw new UsageError('--level needs --headings');
  const level = opts.level === undefined ? 2 : /^[1-6]$/.test(opts.level) ? Number(opts.level) : null;
  if (level === null) throw new UsageError('--level takes a whole number from 1 to 6');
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
  // An added heading's id also avoids every id the inputs hold, so no id of theirs is renamed for it.
  const inputIds = new Set();
  if (opts.headings) for (const { doc } of docs) eachBlock(Array.isArray(doc) ? doc : doc.blocks, (b) => typeof b.id === 'string' && inputIds.add(b.id));
  const taken = (id) => used.has(id) || inputIds.has(id);
  for (const { name, doc, file } of docs) {
    const list = Array.isArray(doc) ? doc : doc.blocks;
    for (const r of renameClashes(list, used, name, Array.isArray(doc) ? '' : '/blocks')) renames.push(r);
    const heading = opts.headings ? headingFor(file, doc, level, taken) : null;
    if (heading) {
      if (heading.id !== undefined) used.add(heading.id);
      blocks.push(heading);
    }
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
line on stderr, so the merged doc validates when the inputs do. Without
\`-o\` the doc goes to stdout; \`-o\` never overwrites one of the inputs.
With \`--headings\` each input's blocks get a heading above them (level 2, or
\`--level n\`): the doc's title, else its file name without \`.json\`, so the
reader sees where one chapter ends; its id is a slug of that text, with \`-2\`
when taken. Exit 2 for a usage error, bad JSON, a file that is not a doc, or a
file that cannot be written.`;
