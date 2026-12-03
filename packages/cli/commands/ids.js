// SPDX-License-Identifier: Apache-2.0
// `portable-doc ids`: write a doc with a stable id on every block that has none, or name those blocks.

import fs from 'node:fs';
import { toPlainText } from '@portable-doc/text';
import { slug } from '../anchors.js';
import { isFolder, jsonFiles } from '../check.js';
import { writeIds } from '../ids-write.js';
import { lossyAt } from '../json.js';
import { renameId } from '../rename-id.js';
import { UsageError, isRenderable, jsonText, load, parseArgs, parseDoc, read, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { eachBlock, isHeading } from './outline.js';

export const order = 9.5;
export const synopsis = '[file...] [-o out] [--check] [--write]';
export const summary = 'give every block without an id a stable one, or list those blocks';
export const usage = `Usage: portable-doc ids [file] [-o out]
       portable-doc ids [file...] --check
       portable-doc ids <file...> --write [--dedupe]
       portable-doc ids [file] --rename <old> <new> [-o out]
       portable-doc ids [file] --dedupe [-o out]

Writes the doc with an id on every block that has none, nested blocks too: a heading gets a slug
of its text (setup, setup-2), any other block its type and a number (list-1, paragraph-2). Each new
id is unique in the doc; ids already set are kept as they are. stderr lists each id it added.
  -o, --output <file>   write there instead of stdout ("-" is stdout); never the input file
  --check               name each block with no id, and change nothing
  --write               give the ids (with --dedupe: rename repeats) in place, naming each file
  --rename <old> <new>  give the block with id <old> the id <new> instead, and point each address
                        in the doc equal to #<old> at #<new>; stderr names the block and how many
                        links moved. Refused (exit 2, nothing written) when no block has <old>, or
                        <new> is empty or already used
  --dedupe              give each block whose id an earlier block has the first free -2, -3 suffix;
                        stderr names each rename. #links keep meaning the first block, as a browser
                        reads them. With --check: name each repeated id, change nothing, exit 1
A folder stands for every .json file under it, as validate reads it (with --check or --write).
Exit: 0 written (with --check: every block has an id, or with --dedupe no id repeats), 1 with
--check: some block has none (with --dedupe: some id repeats),
2 usage error, unreadable file, bad JSON, not a doc, an output that cannot be written, or a doc
whose repeated key or inexact number a rewrite would change (nothing is written).`;

export const flags = { '--output': 'output=', '-o': 'output=', '--check': 'check', '--write': 'write', '--rename': 'rename', '--dedupe': 'dedupe' };
const addedLine = (name, { path, id }) => `${name}: ${shown(path)}: id ${shown(id)}\n`;
const dedupedLine = (name, { path, from, to }) => `${name}: ${shown(path)}: id ${shown(from)} -> ${shown(to)}, ${shown(`#${from}`)} links still mean the first block\n`;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []);
const hasId = (b) => typeof b.id === 'string' && b.id.trim() !== '';

/** Each block under the doc, nested ones too, in document order: { block, path }. */
function blocks(doc) {
  const out = [];
  eachBlock(blocksOf(doc), (block, path) => out.push({ block, path }));
  return out;
}

export { slug };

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
  // Each type's next number to try: taken only grows, so every number below it stays taken.
  const next = new Map();
  for (const { block, path } of all) {
    if (hasId(block)) continue;
    const base = isHeading(block) ? slug(toPlainText([block]).trim()) : '';
    let id;
    if (base !== '') {
      id = base;
      for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    } else {
      const type = slug(block.type) || 'block';
      let n = next.get(type) ?? 1;
      for (id = `${type}-${n}`; taken.has(id); ) id = `${type}-${++n}`;
      next.set(type, n + 1);
    }
    taken.add(id);
    setId(block, id);
    added.push({ path, id });
  }
  return added;
}

/**
 * Give each block whose id an earlier block has the first -2, -3 suffix no block in the doc has, in place:
 * [{ path, from, to }]. Unlike merge's renameClashes it knows every id first, so a later a-2 is never renamed.
 */
export function dedupeIds(doc) {
  const all = blocks(doc).filter(({ block }) => typeof block.id === 'string' && block.id !== '');
  const taken = new Set(all.map(({ block }) => block.id));
  const seen = new Set();
  const renames = [];
  for (const { block, path } of all) {
    if (!seen.has(block.id)) {
      seen.add(block.id);
      continue;
    }
    let n = 2;
    while (taken.has(`${block.id}-${n}`)) n++;
    const to = `${block.id}-${n}`;
    renames.push({ path, from: block.id, to });
    taken.add(to);
    seen.add(to);
    block.id = to;
  }
  return renames;
}

/** --check: name each block with no id in each file (with `dedupe`, each repeated id); 1 when there is one. */
async function check(files, io, dedupe) {
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  let code = 0;
  for (const file of inputs) {
    const input = await load(file, io);
    if (input.failure) io.stderr(`${input.name}: ${input.failure.message}\n`), (code = 2);
    else if (!isRenderable(input.doc)) io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), (code = 2);
    else {
      const found = dedupe
        ? dedupeIds(input.doc).map(({ path, from }) => `${input.name}: ${shown(path)}: id ${shown(from)} repeats\n`)
        : blocks(input.doc).filter(({ block }) => !hasId(block)).map(({ path }) => `${input.name}: ${shown(path)}: no id\n`);
      io.stdout(found.join(''));
      if (found.length) code ||= 1;
    }
  }
  return code;
}

/** `args` with --rename and the two ids after it taken out: { args, rename }, rename [old, new] or undefined. */
function takeRename(args) {
  const at = args.indexOf('--rename');
  const end = args.indexOf('--');
  if (at === -1 || (end !== -1 && end < at)) return { args };
  if (at + 2 >= (end === -1 ? args.length : end)) throw new UsageError('--rename needs the old id and the new one');
  return { args: [...args.slice(0, at), ...args.slice(at + 3)], rename: [args[at + 1], args[at + 2]] };
}

export async function run(args, io) {
  const taken = takeRename(args);
  const { files, opts } = parseArgs(flags, taken.args);
  if (opts.rename) throw new UsageError('--rename given twice');
  if (opts.write) {
    if (opts.check || opts.output !== undefined || taken.rename) throw new UsageError('--write rewrites each file in place, so it takes no --check, -o or --rename');
    return writeIds(files, io, opts.dedupe ? { fix: dedupeIds, line: dedupedLine, done: 'renamed' } : { fix: fillIds, line: addedLine, done: 'added' });
  }
  if (opts.check) {
    if (opts.output !== undefined) throw new UsageError('--check changes nothing, so it takes no -o');
    if (taken.rename) throw new UsageError('--check changes nothing, so it takes no --rename');
    return check(files, io, opts.dedupe);
  }
  if (opts.dedupe && taken.rename) throw new UsageError('give --dedupe or --rename, not both');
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
  const renamed = taken.rename ? renameId(input.doc, taken.rename[0], taken.rename[1]) : undefined;
  if (renamed?.refused) return io.stderr(`${input.name}: ${shown(renamed.refused)}; nothing written\n`), 2;
  const deduped = opts.dedupe ? dedupeIds(input.doc) : undefined;
  const added = renamed || deduped ? [] : fillIds(input.doc);
  const text = jsonText(input.doc);
  if (output === undefined) io.stdout(text);
  else {
    try {
      fs.writeFileSync(output, text);
    } catch (error) {
      return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
    }
  }
  if (deduped) io.stderr(deduped.length ? deduped.map((d) => dedupedLine(input.name, d)).join('') : `${input.name}: no id repeats\n`);
  else if (renamed) io.stderr(`${input.name}: ${shown(renamed.path)}: id ${shown(taken.rename[1])}, ${renamed.links} ${renamed.links === 1 ? 'link' : 'links'} moved\n`);
  else io.stderr(added.length ? added.map((a) => addedLine(input.name, a)).join('') : `${input.name}: every block has an id\n`);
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
$ npx portable-doc ids notes-ids.json --rename setup install -o notes-renamed.json
notes-ids.json: /blocks/0: id install, 2 links moved
$ npx portable-doc ids pasted.json --dedupe -o pasted-fixed.json
pasted.json: /blocks/4: id setup -> setup-2, #setup links still mean the first block
\`\`\`

Writes the doc with an id on every block that has none, nested blocks too (in
a section, a callout's body, a tab), so tools and links can address a block by
its id and not by its place. A heading gets a slug of its text (letters and
digits lowercased, every other run one dash), any other block its type and a
number (\`list-1\`, \`paragraph-2\`), with \`-2\`, \`-3\` or the next number
when the id is taken. Each id is unique in the doc, and ids already set are
kept as they are. stderr lists each id it added. \`-o\` never replaces the
input file. A doc imported from Markdown has no ids; this gives it some.

\`--rename <old> <new>\` gives the block with id \`<old>\` the id \`<new>\`
and points each address in the doc equal to \`#<old>\` (link marks, link
nodes, an action's \`href\`) at \`#<new>\`, so renaming a heading leaves no
dead \`#\` link behind; stderr names the block and how many links moved. It
refuses, writes nothing and exits 2 when no block has \`<old>\` (naming the
nearest id), or \`<new>\` is empty or already used.

\`--dedupe\` fixes the \`duplicate_block_id\` errors \`validate\` gives, as
in docs pasted together or copied block by block: each block whose id an
earlier block already has gets the first \`-2\`, \`-3\` suffix no block in the
doc has, so an id already set is never renamed. A \`#\` link keeps pointing at the first block, as a
browser reads it today, so no link changes meaning; stderr names each rename
and says so. With \`--check\` it names each repeated id, writes nothing and
exits 1 when one repeats.

\`--write\` gives the ids in place (with \`--dedupe\`, renames repeats): each
file or folder doc that changes is rewritten as \`format\` writes it and named
(\`docs/guide.json: 7 ids added\`); one that needs nothing is untouched, and
one whose repeated key or inexact number a rewrite would change is left, exit 2.

\`--check\` names each block with no id and changes nothing, exiting 1, so a
CI step fails on a doc whose blocks cannot be addressed. A folder stands for
every \`.json\` file under it, as \`validate\` reads it. Exit 2 for bad JSON, a
file that is not a doc, or an output that cannot be written.`;
