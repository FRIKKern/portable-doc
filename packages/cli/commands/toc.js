// SPDX-License-Identifier: Apache-2.0
// `portable-doc toc`: write or refresh a doc's toc block from its own headings.

import fs from 'node:fs';
import { validate } from '@portable-doc/validate';
import { anchors } from '../anchors.js';
import { eachBlock } from '../block-walk.js';
import { pickedFiles } from '../changed-docs.js';
import { isFolder } from '../check.js';
import { lossyAt } from '../json.js';
import { UsageError, errorLine, isRenderable, jsonText, moreLine, parseArgs, parseDoc, read, readWords, sameFile, utf8Text, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { tocMany } from '../toc-many.js';
import { outline } from './outline.js';

export const order = 7.1;
export const synopsis = '<file...> [--check] [--write] [--staged] [--since <ref>]';
export const summary = "write or refresh a doc's toc block from its headings";
export const usage = `Usage: portable-doc toc <file...> [--depth N] [--numbered] [-o file | --write | --check]
       portable-doc toc --check | --write --staged [-- pathspec...]
       portable-doc toc --check | --write --since <ref> [-- pathspec...]

Sets the items of the doc's toc block (the first block of type toc, nested ones too) to its
headings, each { text, level, anchor }, the anchor the heading's id or the one
render --format html --heading-ids gives it. A doc with no toc block gets one after its first
top-level heading, or at the top. The changed doc must validate, else nothing is written.
Without -o, --write or --check it prints the doc. --check and --write take many files and
folders; a folder's .json docs without a toc block are left alone.
  --depth N             set the block's depth: levels shown from the top one present (1 to 6)
  --numbered            set the block's numbered field, so it shows 1, 1.1, 2
  -o, --output <file>   write the doc to this file, not stdout; never the input
  --write               rewrite the file itself, laid out as format lays it out
  --check               write nothing; exit 1 when the toc block is missing or out of date
  --staged              only the staged .json docs with a toc block, as validate --staged picks them;
                        --check reads each from the git index, --write rewrites it in the working tree
  --since <ref>         only the .json docs with a toc block changed since the merge base of <ref> and
                        HEAD. Both take git pathspecs and --check or --write; nothing changed is exit 0
Exit: 0 written or up to date, 1 out of date (--check) or the changed doc does not validate,
2 usage error, --staged or --since outside a git checkout or an unknown ref, unreadable file, bad JSON, not a doc, a doc whose repeated key or inexact
number a rewrite would change, or a file that cannot be written.`;

export const flags = { '--depth': 'depth=', '--numbered': 'numbered', '--output': 'output=', '-o': 'output=', '--write': 'write', '--check': 'check', '--staged': 'staged', '--since': 'since=' };

/** The toc items for `blocks`: every heading, nested ones too, as { text, level, anchor }. */
export function tocItems(blocks) {
  const headings = outline(blocks);
  const ids = anchors(headings);
  return headings.map((h, i) => ({ text: h.text, level: h.level, anchor: ids[i] }));
}

/** The first toc block under `blocks`, nested ones too, and its path: { block, path }, or null. */
export function findToc(blocks) {
  let found = null;
  eachBlock(blocks, (b, path) => {
    if (!found && b.type === 'toc') found = { block: b, path };
  });
  return found;
}

const put = (block, field, value) => Object.defineProperty(block, field, { value, enumerable: true, writable: true, configurable: true });

/**
 * Write the toc into `blocks` in place: the first toc block's items (and depth, numbered when
 * given), or a new toc block after the first top-level heading, or at the top. Returns
 * { path, changed }.
 */
export function writeToc(blocks, { depth, numbered } = {}) {
  const items = tocItems(blocks);
  const found = findToc(blocks);
  if (!found) {
    const block = { type: 'toc' };
    if (depth !== undefined) block.depth = depth;
    if (numbered) block.numbered = true;
    block.items = items;
    let at = 0;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b && typeof b === 'object' && (b.type === 'heading' || /^h[1-6]$/.test(b.type))) {
        at = i + 1;
        break;
      }
    }
    blocks.splice(at, 0, block);
    return { path: `/blocks/${at}`, changed: true };
  }
  const { block } = found;
  const before = JSON.stringify([block.items, block.depth, block.numbered]);
  put(block, 'items', items);
  if (depth !== undefined) put(block, 'depth', depth);
  if (numbered) put(block, 'numbered', true);
  return { path: found.path, changed: JSON.stringify([block.items, block.depth, block.numbered]) !== before };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (opts.staged || opts.since !== undefined) return tocPicked(files, opts, io);
  if (!files.length) throw new UsageError('give one file ("-" for stdin)');
  if (opts.depth !== undefined && !/^[1-6]$/.test(opts.depth)) throw new UsageError(`--depth takes a whole number from 1 to 6, not ${shown(opts.depth)}`);
  if ([opts.write, opts.output !== undefined, opts.check].filter(Boolean).length > 1) throw new UsageError('give one of -o, --write and --check');
  if (files.length === 1 && (files[0] === '-' || !isFolder(files[0]))) return tocOne(files[0], opts, io, false);
  return tocMany(files, opts, io, (file, inFolder, many) => tocOne(file, opts, io, inFolder, many));
}

/**
 * toc --check or --write on the docs --staged or --since picks, each a doc with no toc block left alone,
 * as in a folder. --staged --check reads what git will commit, from the index; --write rewrites the working tree.
 * Nothing picked is exit 0, as validate --staged.
 */
async function tocPicked(pathspecs, opts, io) {
  if (opts.depth !== undefined && !/^[1-6]$/.test(opts.depth)) throw new UsageError(`--depth takes a whole number from 1 to 6, not ${shown(opts.depth)}`);
  if (opts.output !== undefined || opts.check === opts.write) throw new UsageError('--staged and --since go with --check or --write, one of them');
  const picked = pickedFiles(opts, pathspecs);
  if (picked.error) return io.stderr(`portable-doc toc: ${picked.error}\n`), 2;
  let code = 0;
  for (const f of picked.files) {
    let raw;
    if (opts.staged && opts.check) {
      try {
        raw = f.failure ? f : { name: f.name, text: utf8Text(f.bytes).replace(/^\uFEFF/, '') };
      } catch (error) {
        raw = { name: f.name, failure: { kind: 'read', message: readWords(error) } };
      }
    }
    code = Math.max(code, (await tocOne(f.file, opts, io, true, true, raw)) ?? 0);
  }
  return code;
}

/**
 * toc on one file: its exit code, or null for a doc from a folder that has no toc block (left alone).
 * --check names a stale doc on stdout, as format --check does; over many docs it is quiet about current ones.
 */
async function tocOne(file, opts, io, inFolder, many = false, given = undefined) {
  if (opts.write && file === '-') throw new UsageError('--write rewrites a file, so it needs a file, not stdin');
  if (file === '-' && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const output = opts.write ? file : opts.output === undefined || opts.output === '-' ? null : opts.output;
  if (!opts.write && output !== null && sameFile(file, output)) throw new UsageError('-o would overwrite the input file (--write rewrites it)');
  const raw = given ?? (await read(file, io));
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  const blocks = Array.isArray(input.doc) ? input.doc : input.doc?.blocks;
  if (inFolder && !(isRenderable(input.doc) && findToc(blocks))) return null;
  if (!isRenderable(input.doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  // A doc whose keys or numbers JSON.parse would not keep as written is refused, as merge refuses it.
  const lossy = lossyAt(raw.text);
  if (lossy) return io.stderr(`${input.name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`), 2;
  const { path, changed } = writeToc(blocks, { depth: opts.depth === undefined ? undefined : Number(opts.depth), numbered: Boolean(opts.numbered) });
  if (opts.check) {
    if (changed) return io.stdout(`${input.name}: toc out of date at ${shown(path)}; run portable-doc toc --write\n`), 1;
    return inFolder || many ? 0 : (io.stdout(`${input.name}: toc up to date\n`), 0);
  }
  const result = validate(input.doc);
  if (!result.ok) {
    io.stderr(result.errors.map((e) => `${errorLine(input.name, e)}\n`).join('') + moreLine(input.name, result.more));
    return io.stderr(`${input.name}: not changed, the doc would not validate\n`), 1;
  }
  if (output === null) return io.stdout(jsonText(input.doc)), 0;
  if (!changed && output === file) return io.stdout(`${shown(output)}: toc up to date\n`), 0;
  try {
    fs.writeFileSync(output, jsonText(input.doc));
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stdout(`${shown(output)}: wrote the toc at ${shown(path)}${opts.staged ? '; git add it to commit the change' : ''}\n`);
  return 0;
}

export const readme = `## Toc

\`\`\`console
$ npx portable-doc toc guide.json --write
guide.json: wrote the toc at /blocks/1
$ npx portable-doc toc guide.json --check
guide.json: toc up to date
$ npx portable-doc toc --check docs/
docs/notes.json: toc out of date at /blocks/2; run portable-doc toc --write
\`\`\`

Keeps a doc's \`toc\` block in step with its headings. The items of the first
block of type \`toc\` (nested ones too) become the doc's headings, nested ones
too, each \`{ text, level, anchor }\`; the anchor is the heading's \`id\`, else
the slug \`render --format html --heading-ids\` gives it (\`-2\`, \`-3\` for
repeats), so the rendered page's links land. A doc with no \`toc\` block gets
one after its first top-level heading, or at the top. \`--depth N\` (1 to 6)
and \`--numbered\` set the block's \`depth\` and \`numbered\` fields. The changed
doc must validate, else its errors are listed, nothing is written and it exits
1. Without \`-o\` or \`--write\` it prints the doc; \`--write\` rewrites the file,
laid out as \`format\` lays it out. \`--check\` writes nothing and exits 1 when
the block is missing or out of date, for CI. Both take many files and
folders (\`toc --check docs/\`): each doc out of date is named on stdout,
current ones are not, and a folder's docs with no \`toc\` block are left
alone. A doc whose repeated key or inexact number a rewrite would change is
refused (exit 2), as \`merge\` refuses it.

\`--staged\` and \`--since <ref>\` take only the docs that changed, picked as
\`validate --staged\` and \`validate --since\` pick them, with \`--check\` or
\`--write\`; the files given after \`--\` are git pathspecs, a doc with no
\`toc\` block is left alone, and nothing changed exits 0. \`--check --staged\`
reads each staged doc from the git index; \`--write --staged\` rewrites the
file in the working tree and says to \`git add\` it again. \`hook install
--format\` puts \`toc --check --staged\` in the pre-commit hook.

\`\`\`console
$ npx portable-doc toc --check --since origin/main
docs/guide.json: toc out of date at /blocks/1; run portable-doc toc --write
\`\`\``;
