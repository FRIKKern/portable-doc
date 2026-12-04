// SPDX-License-Identifier: Apache-2.0
// `portable-doc merge-file`: a three-way merge of one doc by block, the form git calls a merge driver with
// (%O %A %B), so two branches that edit different blocks merge cleanly and a real clash is a callout, never broken JSON.

import fs from 'node:fs';
import path from 'node:path';
import { MAX_VALUE_DEPTH, validate, walkDepth } from '@portable-doc/validate';
import { eachBlock } from '../block-walk.js';
import { asDoc, canon } from '../diff-core.js';
import { matchBlocks } from '../diff-match.js';
import { lossyAt } from '../json.js';
import { UsageError, errorLine, jsonText, number, parseArgs, parseDoc, read, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 9.81;
export const synopsis = '<base> <ours> <theirs> [-o file]';
export const summary = 'merge two edits of one doc by block, as a git merge driver';
export const usage = `Usage: portable-doc merge-file <base> <ours> <theirs> [-o <file>] [--marker-size <n>]

Merges ours and theirs, two edits of base, block by block, and writes the result to ours (as git's
merge driver %A expects) or to -o. Blocks are matched as diff matches them (by id, else by content). A
block changed on one side only takes that change; a block added on one side keeps its place next to its
neighbours (both sides' added blocks: ours, then theirs); a block removed on one side and unchanged on
the other is removed. A block changed on both sides, differently, becomes a callout (tone warning,
titled Merge conflict) holding ours, then theirs; theirs loses its ids there. The doc's own keys
(title, meta) merge the same way. The result is validated before it is written.
  -o, --output <file>   write the result there, not to ours; never base or theirs
  --marker-size <n>     the conflict marker size git passes (%L), 1 to 100; taken and not used
Exit: 0 merged with no conflict, 1 merged with conflict callouts, or nothing written (a side that
cannot be read, bad JSON, not a doc, a doc key changed on both sides, a result that would not
validate, or a file that cannot be written) so git shows its own conflict, 2 usage error.`;

export const flags = { '--output': 'output=', '-o': 'output=', '--marker-size': 'markerSize=' };

const ABSENT = Symbol('absent');
const key = (v) => (v === ABSENT ? '' : canon(v));

/** One value merged three ways (ABSENT for a side without it): { value }, or null when both sides changed it differently. */
function pick(o, a, b) {
  if (key(a) === key(b) || key(o) === key(b)) return { value: a };
  if (key(o) === key(a)) return { value: b };
  return null;
}

/** The callout a clash becomes: ours, then theirs, a removed side said in words; theirs without ids when ours is there. */
function clash(a, b) {
  const said = (words) => ({ type: 'paragraph', content: [{ type: 'text', value: words }] });
  const theirs = b === ABSENT ? said('Theirs removed this block.') : structuredClone(b);
  if (a !== ABSENT && b !== ABSENT) eachBlock([theirs], (x) => void delete x.id);
  const body = [a === ABSENT ? said('Ours removed this block.') : a, theirs];
  return { type: 'callout', tone: 'warning', title: 'Merge conflict', content: [{ type: 'text', value: 'Both sides changed this block: ours, then theirs.' }], slots: { body } };
}

/**
 * Three docs ({ blocks, rest }) merged by block: { blocks, rest, conflicts, clashedKeys }. Ours sets the order; each
 * block only theirs has goes after its nearest earlier neighbour both sides kept, past the blocks ours added there.
 */
export function mergeDocs(base, ours, theirs) {
  const pairs = (side) => matchBlocks(base.blocks, side.blocks);
  const [toA, toB] = [new Map(pairs(ours)), new Map(pairs(theirs))];
  const fromA = new Map([...toA].map(([o, a]) => [a, o]));
  const fromB = new Map([...toB].map(([o, b]) => [b, o]));
  const out = [];
  const byBase = new Map();
  const added = new Set();
  let conflicts = 0;
  ours.blocks.forEach((a, i) => {
    const o = fromA.get(i);
    if (o === undefined) return out.push({ block: a, ours: true }), added.add(canon(a));
    const j = toB.get(o);
    const m = pick(base.blocks[o], a, j === undefined ? ABSENT : theirs.blocks[j]);
    if (!m) conflicts++;
    const entry = { block: m ? m.value : clash(a, theirs.blocks[j] ?? ABSENT) };
    byBase.set(o, entry);
    out.push(entry);
  });
  let after = null;
  const insert = (block) => {
    let at = after ? out.indexOf(after) + 1 : 0;
    if (!after?.theirs) while (at < out.length && out[at].ours) at++;
    after = { block, theirs: true };
    out.splice(at, 0, after);
  };
  theirs.blocks.forEach((b, j) => {
    const o = fromB.get(j);
    if (o !== undefined && byBase.has(o)) after = byBase.get(o);
    else if (o === undefined) added.has(canon(b)) || insert(b);
    else if (key(base.blocks[o]) !== key(b)) conflicts++, insert(clash(ABSENT, b));
  });
  const rest = {};
  const clashedKeys = [];
  for (const k of new Set([...Object.keys(ours.rest), ...Object.keys(theirs.rest), ...Object.keys(base.rest)])) {
    const side = (r) => (Object.hasOwn(r, k) ? r[k] : ABSENT);
    const m = pick(side(base.rest), side(ours.rest), side(theirs.rest));
    if (!m) clashedKeys.push(k);
    else if (m.value !== ABSENT) rest[k] = m.value;
  }
  return { blocks: out.map((e) => e.block).filter((b) => b !== ABSENT), rest, conflicts, clashedKeys };
}

/** One side read as a doc: { doc, array } or { failure } with a line naming the file. */
async function side(file, io) {
  const raw = await read(file, io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return { failure: `${input.name}: ${input.failure.message}` };
  const lossy = lossyAt(raw.text);
  if (lossy) return { failure: `${input.name}: ${shown(`a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}` };
  if (walkDepth(input.doc) > MAX_VALUE_DEPTH) return { failure: `${input.name}: nested deeper than ${MAX_VALUE_DEPTH} levels` };
  const doc = asDoc(input.doc);
  return doc ? { doc, array: Array.isArray(input.doc) } : { failure: `${input.name}: not a doc: a blocks array or { "blocks": [...] }` };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 3) throw new UsageError('give three files: base, ours and theirs');
  if (files.includes('-')) throw new UsageError('merge-file reads files, not stdin');
  number('--marker-size', opts.markerSize, { max: 100 });
  if (opts.output !== undefined && [files[0], files[2]].some((f) => sameFile(f, opts.output))) throw new UsageError('-o would overwrite base or theirs');
  const target = opts.output ?? files[1];
  const left = `${shown(target)} left as it is`;
  const sides = [];
  for (const file of files) {
    const s = await side(file, io);
    if (s.failure) return io.stderr(`${s.failure}; ${left}\n`), 1;
    sides.push(s);
  }
  const [base, ours, theirs] = sides.map((s) => s.doc);
  const merged = mergeDocs(base, ours, theirs);
  if (merged.clashedKeys.length) return io.stderr(`${shown(files[1])}: ${merged.clashedKeys.map(shown).join(', ')} changed on both sides; ${left}\n`), 1;
  const doc = sides[1].array && !Object.keys(merged.rest).length ? merged.blocks : { ...merged.rest, blocks: merged.blocks };
  const result = validate(doc);
  if (!result.ok) return io.stderr(`${shown(files[1])}: the merge would not validate; ${left}\n${errorLine(shown(files[1]), result.errors[0])}\n`), 1;
  try {
    if (opts.output !== undefined) fs.mkdirSync(path.dirname(path.resolve(target)), { recursive: true });
    fs.writeFileSync(target, jsonText(doc));
  } catch (error) {
    return io.stderr(`${shown(target)}: ${writeWords(error)}\n`), 1;
  }
  if (!merged.conflicts) return 0;
  io.stderr(`${shown(files[1])}: ${merged.conflicts} merge ${merged.conflicts === 1 ? 'conflict' : 'conflicts'}, each a Merge conflict callout\n`);
  return 1;
}

export const readme = `## Merge file

\`portable-doc merge-file <base> <ours> <theirs>\` is a git merge driver for
docs. Two branches that edit different blocks of one doc merge cleanly, even
when their edits sit on nearby JSON lines, and the result is always a valid
doc. Blocks are matched as \`diff\` matches them (by id, else by content); a
block changed on one side takes that change, a block added on one side keeps
its place, and a block removed on one side and unchanged on the other goes. A
block both sides changed differently becomes a \`Merge conflict\` callout (tone
\`warning\`) holding ours, then theirs, and the driver exits 1 so git marks the
file as conflicted: edit the callout down to one version and commit. Title and
meta merge the same way. When a side is not a doc, the same doc key changed
on both sides, or the result would not validate, ours is left as it is and the
driver exits 1, so git shows its own conflict.

Set it up once per clone, then name the files it merges in \`.gitattributes\`:

\`\`\`console
$ npx portable-doc hook install --merge-driver
installed: merge driver portable-doc in .git/config
\`\`\`

\`--merge-driver\` writes these two lines of git config, which can be set by hand
instead:

\`\`\`sh
git config merge.portable-doc.name "portable-doc merge by block"
git config merge.portable-doc.driver "npx portable-doc merge-file %O %A %B --marker-size %L"
\`\`\`

And \`.gitattributes\`, committed, sends the docs to it:

\`\`\`text
*.json merge=portable-doc
\`\`\``;
