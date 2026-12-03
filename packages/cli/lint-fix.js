// SPDX-License-Identifier: Apache-2.0
// `portable-doc lint --fix`: reads, fixes and writes docs; the fix itself is fixDoc in
// lint-fix-core.js, which the playground bundles too.

import fs from 'node:fs';
import { lossyAt } from './json.js';
import { fixDoc } from './lint-fix-core.js';
import { UsageError, isRenderable, jsonText, parseDoc, read, sameFile, writeWords } from './shared.js';
import { shown } from './words.js';

export { fixDoc };

/** Where --fix puts each fixed doc: { write } for --write, { dryRun } for --dry-run, else { output } (null for stdout). Throws UsageError. */
export function fixTarget(opts, files, one) {
  if (!opts.fix) {
    if (opts.write || opts.output !== undefined) throw new UsageError('-o and --write write the fixed doc, so they go with --fix');
    return null;
  }
  if (opts.dryRun && (opts.write || opts.output !== undefined)) throw new UsageError('--dry-run writes nothing, so it cannot go with -o or --write');
  if (opts.dryRun) return { dryRun: true };
  if (opts.diff !== undefined && !opts.write && (opts.output === undefined || opts.output === '-')) throw new UsageError('--diff goes with --dry-run, -o or --write; without them the fixed doc is printed');
  if (opts.write && opts.output !== undefined) throw new UsageError('give -o or --write, not both');
  if (opts.write) {
    if (!files.length || files.includes('-')) throw new UsageError('--write rewrites files, so it needs files, not stdin');
    return { write: true };
  }
  if (!one) throw new UsageError('--fix without --write fixes one doc; give one file, or --write');
  const output = opts.output === undefined || opts.output === '-' ? null : opts.output;
  if (output === null && opts.json) throw new UsageError('--fix prints the doc on stdout, so --json needs -o or --write');
  if (output !== null && sameFile(files[0] ?? '-', output)) throw new UsageError('-o would overwrite the input file (--write rewrites it)');
  return { output };
}

/** Read, fix and write one input (with target.dryRun, write nothing), naming each fix on stderr: { name, doc, before } or { name, failure }. */
export async function loadFixed(file, io, target, skip, terms, headingCase) {
  const raw = await read(file, io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return input;
  if (!isRenderable(input.doc)) return { name: input.name, failure: { kind: 'doc', message: 'not a doc: a blocks array or { "blocks": [...] }' } };
  // A doc whose keys or numbers JSON.parse would not keep as written is refused, as format refuses it.
  const lossy = lossyAt(raw.text);
  if (lossy) return { name: input.name, failure: { kind: 'lossy', message: shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`) } };
  const before = structuredClone(input.doc);
  const { fixes } = fixDoc(Array.isArray(input.doc) ? input.doc : input.doc.blocks, skip, terms, headingCase);
  const done = { ...input, before };
  io.stderr(fixes.map((f) => `${input.name}: ${target.dryRun ? 'would fix' : 'fixed'} ${f.rule} at ${shown(f.path)}: ${shown(f.message)}\n`).join(''));
  if (target.dryRun) return done;
  const output = target.write ? (fixes.length ? file : null) : target.output;
  if (output === null) {
    if (!target.write) io.stdout(jsonText(input.doc));
    return done;
  }
  try {
    fs.writeFileSync(output, jsonText(input.doc));
  } catch (error) {
    return { name: shown(output), failure: { kind: 'write', message: `cannot write: ${writeWords(error)}` } };
  }
  return done;
}
