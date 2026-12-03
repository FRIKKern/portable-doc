// SPDX-License-Identifier: Apache-2.0
// `portable-doc lint --fix`: reads, fixes and writes docs; the fix itself is fixDoc in
// lint-fix-core.js, which the playground bundles too.

import fs from 'node:fs';
import { diffMode } from './fix-diff.js';
import { lossyAt } from './json.js';
import { fixDoc } from './lint-fix-core.js';
import { UsageError, isRenderable, jsonText, parseDoc, read, sameFile, writeWords } from './shared.js';
import { shown } from './words.js';

export { fixDoc };

/**
 * Where --fix puts each fixed doc: { write } for --write, else { output } (null for stdout); { dryRun } for
 * --dry-run, which writes nothing. `diff` is --diff's form ('text' or 'json'), or undefined. Throws UsageError.
 */
export function fixTarget(opts, files, one) {
  const diff = diffMode(opts.diff);
  if (!opts.fix) {
    if (opts.write || opts.output !== undefined) throw new UsageError('-o and --write write the fixed doc, so they go with --fix');
    if (opts.dryRun || diff !== undefined) throw new UsageError('--dry-run and --diff show what --fix changes, so they go with --fix');
    return null;
  }
  if (opts.write && opts.output !== undefined) throw new UsageError('give -o or --write, not both');
  if (opts.dryRun) {
    if (opts.write || opts.output !== undefined) throw new UsageError('--dry-run writes nothing, so it cannot go with -o or --write');
    if (opts.json || opts.format !== undefined) throw new UsageError('--dry-run prints the fixes as a diff, so it cannot go with --json or --format; --diff=json prints them as JSON');
    return { dryRun: true, diff: diff ?? 'text' };
  }
  if (diff !== undefined && (opts.json || opts.format !== undefined)) throw new UsageError('--diff prints the changes on stdout, so it cannot go with --json or --format');
  if (opts.write) {
    if (!files.length || files.includes('-')) throw new UsageError('--write rewrites files, so it needs files, not stdin');
    return { write: true, diff };
  }
  if (!one) throw new UsageError('--fix without --write fixes one doc; give one file, or --write');
  const output = opts.output === undefined || opts.output === '-' ? null : opts.output;
  if (output === null && opts.json) throw new UsageError('--fix prints the doc on stdout, so --json needs -o or --write');
  if (output !== null && sameFile(files[0] ?? '-', output)) throw new UsageError('-o would overwrite the input file (--write rewrites it)');
  if (output === null && diff !== undefined) throw new UsageError('--diff goes with --dry-run, -o or --write; without them the fixed doc is printed');
  return { output, diff };
}

/**
 * Read, fix and write one input, naming each fix on stderr: { name, doc } or { name, failure }. With
 * --dry-run or --diff it holds the doc as read too, as `before`; --dry-run writes and names nothing.
 */
export async function loadFixed(file, io, target, skip, terms, headingCase) {
  const raw = await read(file, io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return input;
  if (!isRenderable(input.doc)) return { name: input.name, failure: { kind: 'doc', message: 'not a doc: a blocks array or { "blocks": [...] }' } };
  // A doc whose keys or numbers JSON.parse would not keep as written is refused, as format refuses it.
  const lossy = lossyAt(raw.text);
  if (lossy) return { name: input.name, failure: { kind: 'lossy', message: shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`) } };
  const before = target.dryRun || target.diff ? structuredClone(input.doc) : undefined;
  const { fixes } = fixDoc(Array.isArray(input.doc) ? input.doc : input.doc.blocks, skip, terms, headingCase);
  if (target.dryRun) return { ...input, before };
  io.stderr(fixes.map((f) => `${input.name}: fixed ${f.rule} at ${shown(f.path)}: ${shown(f.message)}\n`).join(''));
  const output = target.write ? (fixes.length ? file : null) : target.output;
  if (output === null) {
    if (!target.write) io.stdout(jsonText(input.doc));
    return { ...input, before };
  }
  try {
    fs.writeFileSync(output, jsonText(input.doc));
  } catch (error) {
    return { name: shown(output), failure: { kind: 'write', message: `cannot write: ${writeWords(error)}` } };
  }
  return { ...input, before };
}
