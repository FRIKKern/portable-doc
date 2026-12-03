// SPDX-License-Identifier: Apache-2.0
// `portable-doc apply`: run a file of edit ops on a doc, the same ops the MCP apply_ops tool takes, all or nothing.

import fs from 'node:fs';
import { validate } from '@portable-doc/validate';
import { asDoc, diffDocs } from '../diff-core.js';
import { lossyAt } from '../json.js';
import { UsageError, errorLine, isRenderable, jsonText, moreLine, parseArgs, parseDoc, read, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 7.85;
export const synopsis = '<file> [--ops <ops.json>]';
export const summary = 'apply a list of edit ops to a doc, the ops MCP apply_ops takes, all or nothing';
export const usage = `Usage: portable-doc apply <file> [--ops <ops.json>] [-o file | --write] [--dry-run] [--json]
       [--diff[=text|json|html] [--diff-out <page.html>]]

Applies each op in the list to the doc, in order, as the MCP apply_ops tool does: append-block,
insert-after, patch-block, replace-block, remove-block, move-block, patch-card-body, set-text,
set-link, add-item, check-item, remove-item, move-item, patch-table-cells,
patch-table-structure, insert-markdown and replace-section. The ops are a JSON array of op
objects, or an object with an ops array. Each import notice of a Markdown op is one line on
stderr: "op N (insert-markdown): code at path".
One refused op refuses the whole batch, naming the op's index (from 0) and why; so does a
result that would not validate, with its errors. Nothing is written then. Without -o or
--write it prints the changed doc.
  --ops <file>          the ops file ("-" reads stdin); without it the ops are read from stdin
  -o, --output <file>   write the doc to this file, not stdout; never the input
  --write               rewrite the file itself, laid out as format lays it out
  --dry-run             print one line per op with what it changed, and write nothing
  --json                print { ok, doc, changes, summary } (after writing, with -o or --write), with
                        imported for Markdown ops as apply_ops gives it, or
                        { ok: false, op, error } for a refused op
                        and { ok: false, errors } for a result that would not validate
  --diff[=<view>]       with --dry-run, -o or --write: print what the ops change, the doc before
                        against the doc after, as diff prints it: text (the default), the listing
                        diff prints, a changed block with its words marked [-old-]{+new+}, a moved
                        block with > ; json, diff --json's { equal, from, to, summary, changes };
                        html, diff --html's one page, written to --diff-out. The changes and
                        summary are the ones MCP apply_ops gives with diff: true. A refused batch
                        prints the refusal and no diff. Not with --json, which has the changes
  --diff-out <file>     where --diff=html writes its page; never the doc or its output
Exit: 0 applied, 1 an op refused or the result does not validate, 2 usage error, unreadable
file, bad JSON, not a doc, ops that are not a list, or a file that cannot be written.`;

export const flags = { '--ops': 'ops=', '--output': 'output=', '-o': 'output=', '--write': 'write', '--dry-run': 'dryRun', '--json': 'json', '--diff': 'diff=', '--diff-out': 'diffOut=' };
const DIFF_VIEWS = ['text', 'json', 'html'];

/** The ops in a parsed ops file: an array, or an object's ops array; else null. */
const opsOf = (value) => (Array.isArray(value) ? value : Array.isArray(value?.ops) ? value.ops : null);

/** One plain line for a refused op: its index, its name and why. */
export function refusedLine(index, op, error) {
  const name = typeof error?.op === 'string' ? error.op : typeof op?.op === 'string' ? op.op : 'op';
  const target = typeof error?.target === 'string' ? ` ${error.target}` : '';
  const reason = typeof error?.reason === 'string' ? `: ${error.reason}` : '';
  const near = typeof error?.near === 'string' ? `\nDid you mean ${shown(error.near)}?` : '';
  return `op ${index} (${shown(name)}) refused: ${shown(`${error?.code ?? 'refused'}${target}${reason}`)}${near}`;
}

/** What one op did, between the doc before it and after it: "changed paragraph intro, added list steps". */
function changedWords(before, after) {
  const { changes } = diffDocs(asDoc(before), asDoc(after));
  if (!changes.length) return 'no change';
  return changes.map((c) => (c.kind === 'doc' ? 'changed the doc' : [c.kind, c.type, c.id].filter((w) => typeof w === 'string').map(shown).join(' '))).join(', ');
}

/**
 * --diff: the doc before the ops against the doc after them, as portable-doc diff prints it (its own
 * writers, not a copy), the sides named by `names`. Resolves to 0, or 2 when the page cannot be written.
 */
async function showDiff(opts, names, before, after, io) {
  const { htmlPage, listingLines } = await import('./diff.js');
  const [a, b] = [asDoc(before), asDoc(after)];
  const result = diffDocs(a, b);
  if (opts.diff === 'json') return io.stdout(jsonText({ equal: result.equal, from: names[0], to: names[1], summary: result.summary, changes: result.changes })), 0;
  if (opts.diff === 'text') return io.stdout(`${listingLines(result, `${names[0]} → ${names[1]}`).join('\n')}\n`), 0;
  const { writePage } = await import('../diff-html.js');
  return writePage(htmlPage(result, a, b, names), opts.diffOut, io, 0);
}

export async function run(args, io) {
  // A bare --diff (before any --) is --diff=text.
  const end = args.indexOf('--');
  const { files, opts } = parseArgs(flags, args.map((a, k) => (a === '--diff' && (end < 0 || k < end) ? '--diff=text' : a)));
  if (files.length !== 1) throw new UsageError('give one doc file ("-" for stdin)');
  const [file] = files;
  const opsFile = opts.ops ?? '-';
  if (file === '-' && opsFile === '-') throw new UsageError('give the doc or the ops on stdin, not both; name the other with its file');
  if (opsFile === '-' && io.stdinIsTTY) throw new UsageError('give --ops <file>, or pipe the ops to stdin');
  if (file === '-' && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  if (opts.write && opts.output !== undefined) throw new UsageError('give -o or --write, not both');
  if (opts.write && file === '-') throw new UsageError('--write rewrites a file, so it needs a file, not stdin');
  const output = opts.dryRun ? null : opts.write ? file : opts.output === undefined || opts.output === '-' ? null : opts.output;
  if (!opts.write && output !== null && sameFile(file, output)) throw new UsageError('-o would overwrite the input file (--write rewrites it)');
  if (opts.diff !== undefined) {
    if (!DIFF_VIEWS.includes(opts.diff)) throw new UsageError(`--diff is text, json or html, not "${shown(opts.diff)}"`);
    if (opts.json) throw new UsageError('--diff cannot go with --json, which gives the changes already');
    if (!opts.dryRun && output === null) throw new UsageError('--diff goes with --dry-run, -o or --write; without them the changed doc is printed');
    if ((opts.diff === 'html') !== (opts.diffOut !== undefined)) throw new UsageError(opts.diffOut === undefined ? '--diff=html needs --diff-out <file>' : '--diff-out goes with --diff=html');
    if (opts.diffOut === '-') throw new UsageError('--diff-out takes a file, not stdout');
    if (opts.diffOut !== undefined && [file, output].some((f) => f !== null && f !== '-' && sameFile(f, opts.diffOut))) throw new UsageError('--diff-out would overwrite the doc or its output');
  } else if (opts.diffOut !== undefined) throw new UsageError('--diff-out goes with --diff=html');

  const rawOps = await read(opsFile, io);
  const opsInput = rawOps.failure ? rawOps : parseDoc(rawOps.name, rawOps.text);
  if (opsInput.failure) return io.stderr(`${opsInput.name}: ${opsInput.failure.message}\n`), 2;
  const ops = opsOf(opsInput.doc);
  if (!ops) return io.stderr(`${opsInput.name}: not a list of ops: give a JSON array of op objects, or { "ops": [...] }\n`), 2;

  const raw = await read(file, io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  if (!isRenderable(input.doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  // A doc whose keys or numbers JSON.parse would not keep as written is refused, as set refuses it.
  const lossy = lossyAt(raw.text);
  if (lossy) return io.stderr(`${input.name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`), 2;

  // Imported here, not at the top: the ops live in the MCP package, and only this command needs them.
  const { applyOps } = await import('../../mcp/ops/apply.js');
  const applied = applyOps(input.doc, ops);
  if (!applied.ok) {
    if (opts.json) return io.stdout(jsonText({ ok: false, op: applied.index, error: applied.error })), 1;
    io.stderr(`${opsInput.name}: ${refusedLine(applied.index, ops[applied.index], applied.error)}\n`);
    return io.stderr(`${input.name}: not changed, the batch was refused\n`), 1;
  }
  const doc = applied.value;
  const check = validate(doc);
  if (!check.ok) {
    if (opts.json) return io.stdout(jsonText({ ok: false, errors: check.errors })), 1;
    io.stderr(check.errors.map((e) => `${errorLine(input.name, e)}\n`).join('') + moreLine(input.name, check.more));
    return io.stderr(`${input.name}: not changed, the doc would not validate\n`), 1;
  }
  const imported = applied.imported ? { imported: applied.imported } : {};
  const printJson = () => {
    const { changes, summary } = diffDocs(asDoc(input.doc), asDoc(doc));
    io.stdout(jsonText({ ok: true, doc, changes, summary, ...imported }));
  };
  for (const { index, op, notices } of applied.imported ?? []) for (const n of notices) io.stderr(`${opsInput.name}: op ${index} (${op}): ${shown(`${n.code} at ${n.path}`)}\n`);
  // With -o or --write, --json writes the doc first, then prints { ok, doc, changes, summary }.
  if (opts.json && output === null) return printJson(), 0;
  if (opts.dryRun && opts.diff !== undefined && opts.diff !== 'html') return showDiff(opts, [input.name, `${input.name} + ${opsInput.name}`], input.doc, doc, io);
  if (opts.dryRun) {
    // Each op's own change: the doc after the ops up to it, against the doc after the ops before it.
    let before = input.doc;
    for (const [index, op] of ops.entries()) {
      const after = applyOps(input.doc, ops.slice(0, index + 1)).value;
      io.stdout(`op ${index} (${shown(typeof op?.op === 'string' ? op.op : 'op')}): ${changedWords(before, after)}\n`);
      before = after;
    }
    return opts.diff === 'html' ? showDiff(opts, [input.name, `${input.name} + ${opsInput.name}`], input.doc, doc, io) : 0;
  }
  if (output === null) return io.stdout(jsonText(doc)), 0;
  try {
    fs.writeFileSync(output, jsonText(doc));
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  if (opts.json) return printJson(), 0;
  if (opts.diff !== undefined && opts.diff !== 'html') return showDiff(opts, [input.name, shown(output)], input.doc, doc, io);
  if (opts.diff === 'html' && (await showDiff(opts, [input.name, shown(output)], input.doc, doc, io)) !== 0) return 2;
  io.stdout(`${shown(output)}: applied ${ops.length} ${ops.length === 1 ? 'op' : 'ops'}\n`);
  return 0;
}

export const readme = `## Apply

\`\`\`console
$ npx portable-doc apply guide.json --ops ops.json --write
guide.json: applied 2 ops
$ npx portable-doc apply guide.json --ops ops.json --dry-run
op 0 (set-text): changed paragraph intro
op 1 (remove-block): removed callout old-note
$ npx portable-doc apply guide.json --ops ops.json --dry-run --diff
guide.json → guide.json + ops.json: 0 added, 0 removed, 1 moved, 1 changed
> paragraph note: moved [2] → [0]
~ paragraph tide: content: The tide turns at [-noon.-]{+one.+}
$ npx portable-doc apply guide.json --ops bad.json
bad.json: op 1 (patch-block) refused: block_not_found intro-paragrap
Did you mean intro-paragraph?
guide.json: not changed, the batch was refused
\`\`\`

The edit ops the MCP \`apply_ops\` tool takes (\`insert-after\`,
\`remove-block\`, \`move-block\`, \`set-text\`, the link and list item ops
and the rest), from the command line: for a person or a script that has a list of
edits an agent drafted, or wants the same edits on many docs. The ops are a JSON
array, or an object with an \`ops\` array, in the file \`--ops\` names or on
stdin. They run in order, all or nothing: one refused op refuses the batch,
naming its index (from 0) and why, and a result that would not validate is
refused with its errors; nothing is written then and it exits 1. Without \`-o\`
or \`--write\` it prints the changed doc; \`--write\` rewrites the file, laid out
as \`format\` lays it out. \`--dry-run\` prints one line per op with what it
changed and writes nothing. \`--json\` prints \`{ ok, doc, changes, summary }\`,
the changes and summary as \`diff --json\` gives them, after writing the doc with \`-o\` or
\`--write\`, or \`{ ok: false, op, error }\` for a
refused op.

\`--diff\` shows what the ops change: with \`--dry-run\`, before anything
is written, it prints the doc before against the doc after, as
[\`diff\`](#diff) prints two docs (its own writer), a changed block with its
words marked and a moved block with \`>\`; with \`-o\` or \`--write\` it
prints that after writing. \`--diff=json\` prints \`diff --json\`'s
\`{ equal, from, to, summary, changes }\`, the same changes and summary MCP
\`apply_ops\` gives with \`diff: true\` for the same doc and ops;
\`--diff=html\` writes \`diff --html\`'s one page to the file
\`--diff-out\` names. A refused batch prints the refusal and no diff. It
cannot go with \`--json\`, which has the changes already. Exit 2 for a usage error, an unreadable file, bad JSON, a file that
is not a doc, ops that are not a list, or a file that cannot be written.`;
