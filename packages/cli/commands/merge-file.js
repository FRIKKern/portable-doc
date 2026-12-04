// SPDX-License-Identifier: Apache-2.0
// `portable-doc merge-file`: a three-way merge of one doc, block by block, in the form git calls a merge driver with.

import fs from 'node:fs';
import { validate } from '@portable-doc/validate';
import { eachBlock } from '../block-walk.js';
import { asDoc } from '../diff-core.js';
import { matchBlocks } from '../diff-match.js';
import { canon } from '../diff-shared.js';
import { UsageError, jsonText, number, parseArgs, parseDoc, read, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 9.81;
export const synopsis = '<base> <ours> <theirs> [-o file] [--marker-size n]';
export const summary = 'merge two edits of one doc block by block, as a git merge driver';
export const usage = `Usage: portable-doc merge-file <base> <ours> <theirs> [-o file] [--marker-size n]

Merges the edits ours and theirs made to base, block by block, and writes the result to ours, as
git's merge driver form (%O %A %B) wants. Blocks are matched across the three as diff matches them
(by id, else by content). A block changed on one side only takes that change; a block added on one
side keeps its place after its neighbour (ours first when both add there); a block removed on one
side and unchanged on the other is removed. A block changed on both sides, differently, becomes a
callout (tone warning) titled Merge conflict holding ours, then theirs. The doc's own keys (title,
meta) merge the same way; one changed differently on both sides keeps ours, with a line on stderr.
  -o, --output <file>   write the result there, not to ours
  --marker-size <n>     the conflict marker size git passes (%L); taken and not used, as a
                        conflict is a callout, not markers
Exit: 0 merged with no conflict, 1 a conflict (one line on stderr each), or a side that cannot be
read, is bad JSON or not a doc, or a result that would not validate or cannot be written (ours is left
as it was, so git shows a normal conflict), 2 usage error.`;

export const flags = { '--output': 'output=', '-o': 'output=', '--marker-size': 'markerSize=' };

const same = (a, b) => canon(a) === canon(b);
const text = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });

/** A copy of `b` with no id at any depth, so the callout's second version never repeats an id. */
function idless(b) {
  const copy = structuredClone(b);
  eachBlock([copy], (x) => void delete x.id);
  return copy;
}

/** The Merge conflict callout for one block: ours (null when ours removed it), then theirs (null likewise). */
const conflictBlock = (a, b) => ({
  type: 'callout',
  tone: 'warning',
  title: 'Merge conflict',
  slots: { body: [text('Ours:'), ...(a ? [a] : [text('(removed)')]), text('Theirs:'), ...(b ? [idless(b)] : [text('(removed)')])] },
});

/** The three-way result for one block or key: { value } (undefined for removed) or { conflict: true }. */
function pick(o, a, b) {
  if (same(a, b)) return { value: a };
  if (same(a, o)) return { value: b };
  if (same(b, o)) return { value: a };
  return { conflict: true };
}

/**
 * The merged doc of three { blocks, rest } docs: { blocks, rest, conflicts }, each conflict a line naming the block or key.
 * Ours sets the order; a block theirs adds goes after the block it follows in theirs, past what ours added there.
 */
export function mergeDocs(base, ours, theirs) {
  const conflicts = [];
  const rest = {};
  for (const key of new Set([...Object.keys(ours.rest), ...Object.keys(theirs.rest), ...Object.keys(base.rest)])) {
    const r = pick(base.rest[key], ours.rest[key], theirs.rest[key]);
    if (r.conflict) conflicts.push(`${shown(key)}: changed on both sides; ours kept`);
    const value = r.conflict ? ours.rest[key] : r.value;
    if (value !== undefined) rest[key] = value;
  }
  const toBase = (side) => new Map(matchBlocks(base.blocks, side.blocks).map(([i, j]) => [j, i]));
  const [fromOurs, fromTheirs] = [toBase(ours), toBase(theirs)];
  const inTheirs = new Map([...fromTheirs].map(([j, i]) => [i, j]));
  const inOurs = new Set(fromOurs.values());
  const where = (b) => (typeof b?.id === 'string' ? `block ${shown(b.id)}` : `a ${shown(String(b?.type))} block`);
  // Ours in order, each entry with the base block it came from (null for one ours added).
  const out = [];
  for (const [j, a] of ours.blocks.entries()) {
    const i = fromOurs.get(j);
    if (i === undefined) {
      out.push({ i: null, block: a });
      continue;
    }
    const k = inTheirs.get(i);
    const r = pick(base.blocks[i], a, k === undefined ? undefined : theirs.blocks[k]);
    if (r.conflict) conflicts.push(`${where(a)}: changed on both sides${k === undefined ? ', removed by theirs' : ''}`);
    out.push({ i, block: r.conflict ? conflictBlock(a, k === undefined ? null : theirs.blocks[k]) : r.value });
  }
  // Theirs' new blocks, and those it changed where ours removed them, after its nearest earlier base block ours kept
  // (-1: the start), past the blocks ours added there.
  const after = new Map();
  let anchor = -1;
  for (const [k, b] of theirs.blocks.entries()) {
    const i = fromTheirs.get(k);
    if (i !== undefined && inOurs.has(i)) anchor = i;
    if (i !== undefined && (inOurs.has(i) || same(base.blocks[i], b))) continue;
    if (i !== undefined) conflicts.push(`${where(b)}: changed by theirs, removed by ours`);
    if (!after.has(anchor)) after.set(anchor, []);
    after.get(anchor).push(i === undefined ? b : conflictBlock(null, b));
  }
  const blocks = [];
  let pending = after.get(-1) ?? [];
  for (const e of out) {
    if (e.i !== null) {
      for (const b of pending) blocks.push(b);
      pending = after.get(e.i) ?? [];
    }
    if (e.block !== undefined) blocks.push(e.block);
  }
  for (const b of pending) blocks.push(b);
  return { blocks, rest, conflicts };
}

/** One side read as { blocks, rest, array }, or { failure } naming the file. */
async function side(file, io) {
  const raw = await read(file, io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return { failure: `${input.name}: ${input.failure.message}` };
  const doc = asDoc(input.doc);
  return doc ? { ...doc, array: Array.isArray(input.doc) } : { failure: `${input.name}: not a doc: a blocks array or { "blocks": [...] }` };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 3) throw new UsageError('give three files: base, ours and theirs');
  if (files.includes('-')) throw new UsageError('merge-file reads files, not stdin');
  if (opts.markerSize !== undefined) number('--marker-size', opts.markerSize);
  const target = opts.output ?? files[1];
  const left = (why) => (io.stderr(`${why}; ${shown(files[1])} left as it was\n`), 1);
  const sides = [];
  for (const f of files) {
    const s = await side(f, io);
    if (s.failure) return left(s.failure);
    sides.push(s);
  }
  const { blocks, rest, conflicts } = mergeDocs(sides[0], sides[1], sides[2]);
  const merged = sides[1].array && !Object.keys(rest).length ? blocks : { ...rest, blocks };
  const check = validate(merged);
  if (!check.ok) return left(`the merged doc would not validate: ${check.errors[0].code} at ${check.errors[0].path}`);
  try {
    fs.writeFileSync(target, jsonText(merged));
  } catch (error) {
    return left(`${shown(target)}: cannot write: ${writeWords(error)}`);
  }
  for (const c of conflicts) io.stderr(`${shown(files[1])}: conflict: ${c}\n`);
  return conflicts.length ? 1 : 0;
}

export const readme = `## Merge-file

Two people who edit different sections of one doc on two branches get a git
conflict whenever their edits touch nearby JSON lines, and a conflict fixed by
hand often leaves JSON that does not parse. \`merge-file\` is a merge driver
that merges the doc by block instead. Tell git to use it for docs, in
\`.gitattributes\`:

\`\`\`text
*.json merge=portable-doc
\`\`\`

and in the repo's git config (\`npx portable-doc hook install --merge-driver\`
writes these two lines for you):

\`\`\`text
git config merge.portable-doc.name "portable-doc block merge"
git config merge.portable-doc.driver "npx portable-doc merge-file %O %A %B --marker-size %L"
\`\`\`

Blocks are matched across base, ours and theirs as \`diff\` matches them (by id,
else by content). A block changed on one side takes that change; a block added
on one side keeps its place after its neighbour, ours first when both sides add
at one place; a block removed on one side and unchanged on the other is
removed. A block both sides changed differently becomes a \`callout\` with tone
\`warning\`, titled \`Merge conflict\`, holding ours then theirs (its ids left
out, so none repeats), and merge-file exits 1 so git marks the file conflicted;
the doc still parses, and the callout is what to resolve. The doc's own keys
(\`title\`, \`meta\`) merge the same way; one changed differently on both sides
keeps ours, with a line on stderr. The result is validated before it is
written: a side that is not a doc, or a result that would not validate (both
sides adding a block with one id), exits 1 and leaves ours as it was, so git
shows its normal conflict. \`-o\` writes the result elsewhere instead of to
ours.`;
