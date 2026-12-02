// SPDX-License-Identifier: Apache-2.0
// `portable-doc apply`: run a file of edit ops on a doc, the ops an agent sends to the MCP apply_ops tool.

import fs from 'node:fs';
import { validate } from '@portable-doc/validate';
import { lossyAt } from '../json.js';
import { UsageError, errorLine, isRenderable, jsonText, moreLine, parseArgs, parseDoc, read, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 7.85;
export const synopsis = '<file> [--ops <ops.json>]';
export const summary = 'run a list of edit ops on a doc, the ops MCP apply_ops takes, all or none';
export const usage = `Usage: portable-doc apply <file> [--ops <ops.json>] [-o file | --write] [--dry-run] [--json]

Runs the ops in order, as the MCP apply_ops tool runs them: insert-after, append-block,
patch-block, replace-block, remove-block, move-block, set-text, set-link, add-item,
check-item, remove-item, move-item and the table and card ops. The ops are a JSON array in
the --ops file, else on stdin. When one op is refused, or the doc they give does not
validate, none is applied: it names the op by its index and the reason, and writes nothing.
Without -o or --write it prints the new doc.
  --ops <file>          the ops, a JSON array ("-" reads stdin, the default)
  -o, --output <file>   write the doc to this file, not stdout; never the input
  --write               rewrite the file itself, laid out as format lays it out
  --dry-run             print one line per op, with the blocks it added, removed, changed
                        or moved, and write nothing
  --json                print { ok, doc, changes }, or { ok: false, op, error }
Exit: 0 applied, 1 an op refused or the result does not validate, 2 usage error, unreadable
file, bad JSON, not a doc, ops that are not an array, or a file that cannot be written.`;

const flags = { '--ops': 'ops=', '--output': 'output=', '-o': 'output=', '--write': 'write', '--dry-run': 'dry', '--json': 'json' };

const keyOf = (block, i) => (block && typeof block.id === 'string' && block.id !== '' ? block.id : `/blocks/${i}`);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

/** What one op did to the top-level blocks: { added, removed, changed, moved }, each a list of ids or block paths. */
export function changeOf(before, after) {
  const map = (doc) => new Map(blocksOf(doc).map((b, i) => [keyOf(b, i), JSON.stringify(b)]));
  const [a, b] = [map(before), map(after)];
  const added = [...b.keys()].filter((k) => !a.has(k));
  const removed = [...a.keys()].filter((k) => !b.has(k));
  const changed = [...b.keys()].filter((k) => a.has(k) && a.get(k) !== b.get(k));
  // A block kept by both whose place among the kept ones differs has moved.
  const [was, now] = [[...a.keys()].filter((k) => b.has(k)), [...b.keys()].filter((k) => a.has(k))];
  const moved = now.filter((k, i) => was[i] !== k);
  return { added, removed, changed, moved };
}

const changeLine = ({ index, op, target, added, removed, changed, moved }) => {
  const parts = Object.entries({ added, removed, changed, moved })
    .filter(([, ids]) => ids.length > 0)
    .map(([word, ids]) => `${word} ${ids.map(shown).join(', ')}`);
  return `op ${index} (${shown(op)}${target === null ? '' : ` ${shown(target)}`}): ${parts.join('; ') || 'no change'}\n`;
};

const reasonOf = (error) => `${shown(error?.code ?? 'refused')}${typeof error?.target === 'string' ? ` ${shown(error.target)}` : ''}${error?.near === undefined ? '' : `\nDid you mean ${shown(error.near)}?`}`;

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 1) throw new UsageError('give one doc file ("-" for stdin)');
  const [file] = files;
  const opsFile = opts.ops ?? '-';
  if (opts.write && opts.output !== undefined) throw new UsageError('give -o or --write, not both');
  if (opts.dry && (opts.write || opts.output !== undefined)) throw new UsageError('--dry-run writes nothing, so it takes no -o or --write');
  if (opts.write && file === '-') throw new UsageError('--write rewrites a file, so it needs a file, not stdin');
  if (file === '-' && opsFile === '-') throw new UsageError('give the doc or the ops on stdin, not both: name the ops with --ops');
  if (file === '-' && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  if (opsFile === '-' && io.stdinIsTTY) throw new UsageError('give the ops with --ops, or pipe them to stdin');
  const output = opts.write ? file : opts.output === undefined || opts.output === '-' ? null : opts.output;
  if (!opts.write && output !== null && sameFile(file, output)) throw new UsageError('-o would overwrite the input file (--write rewrites it)');

  const rawOps = await read(opsFile, io);
  const opsInput = rawOps.failure ? rawOps : parseDoc(rawOps.name, rawOps.text);
  if (opsInput.failure) return io.stderr(`${opsInput.name}: ${opsInput.failure.message}\n`), 2;
  if (!Array.isArray(opsInput.doc)) return io.stderr(`${opsInput.name}: not ops: give a JSON array of ops\n`), 2;
  if (opsInput.doc.length === 0) return io.stderr(`${opsInput.name}: holds no ops\n`), 2;
  const ops = opsInput.doc;

  const raw = await read(file, io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  if (!isRenderable(input.doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  const lossy = lossyAt(raw.text);
  if (lossy) return io.stderr(`${input.name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`), 2;

  // Loaded here, not at the top, so --help works in a copy of this package alone.
  const { applyOps } = await import('../../mcp/ops/apply.js');
  const refuse = (op, error, lines) => (opts.json ? io.stdout(jsonText({ ok: false, op, error })) : io.stderr(lines), 1);
  const applied = applyOps(input.doc, ops);
  if (!applied.ok) return refuse(applied.index, applied.error, `${input.name}: op ${applied.index}: ${reasonOf(applied.error)}\n${input.name}: not changed, no op applied\n`);
  const doc = applied.value;
  const checked = validate(doc);
  if (!checked.ok) {
    const lines = checked.errors.map((e) => `${errorLine(input.name, e)}\n`).join('') + moreLine(input.name, checked.more);
    return refuse(null, { code: 'invalid_result', errors: checked.errors }, `${lines}${input.name}: not changed, the doc would not validate\n`);
  }

  // Each op's change, from the doc after the ops before it; a step that only stands with a later op shows none.
  let before = input.doc;
  const changes = ops.map((op, index) => {
    const step = index === ops.length - 1 ? applied : applyOps(input.doc, ops.slice(0, index + 1));
    const after = step.ok ? step.value : before;
    const target = [op?.id, op?.afterId, op?.block?.id].find((v) => typeof v === 'string') ?? null;
    const change = { index, op: String(op?.op), target, ...changeOf(before, after) };
    before = after;
    return change;
  });

  if (opts.json) io.stdout(jsonText({ ok: true, doc, changes }));
  else if (opts.dry) io.stdout(changes.map(changeLine).join(''));
  if (opts.dry) return 0;
  if (output === null) return opts.json ? 0 : (io.stdout(jsonText(doc)), 0);
  try {
    fs.writeFileSync(output, jsonText(doc));
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  if (!opts.json) io.stdout(`${shown(output)}: applied ${ops.length} ${ops.length === 1 ? 'op' : 'ops'}\n`);
  return 0;
}

export const readme = `## Apply

\`\`\`console
$ cat ops.json
[{ "op": "set-text", "id": "intro", "text": "Start here." },
 { "op": "remove-block", "id": "old-note" }]
$ npx portable-doc apply guide.json --ops ops.json --dry-run
op 0 (set-text intro): changed intro
op 1 (remove-block old-note): removed old-note
$ npx portable-doc apply guide.json --ops ops.json --write
guide.json: applied 2 ops
\`\`\`

The edit ops an agent sends to the MCP \`apply_ops\` tool, from the command line:
\`insert-after\`, \`append-block\`, \`patch-block\`, \`replace-block\`,
\`remove-block\`, \`move-block\`, \`set-text\`, \`set-link\`, the list item ops and
the table and card ops. The ops are a JSON array in the \`--ops\` file, else on
stdin, and run in order. It is all or none: when one op is refused, or the doc
they give does not validate, nothing is applied or written and it exits 1,
naming the op by its index and the reason (\`op 1: block_not_found intor\`,
with the nearest id). Without \`-o\` or \`--write\` it prints the new doc;
\`--write\` rewrites the file, laid out as \`format\` lays it out.
\`--dry-run\` prints one line per op, with the blocks it added, removed, changed
or moved, and writes nothing. \`--json\` prints \`{ ok, doc, changes }\`, or
\`{ ok: false, op, error }\` when refused. Exit 2 for a usage error, an
unreadable file, bad JSON, ops that are not an array, or a file that cannot be
written.`;
