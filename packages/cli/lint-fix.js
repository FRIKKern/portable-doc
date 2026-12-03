// SPDX-License-Identifier: Apache-2.0
// `portable-doc lint --fix`: reads, fixes and writes docs; the fix itself is fixDoc in
// lint-fix-core.js, which the playground bundles too.

import fs from 'node:fs';
import { asDoc, diffDocs } from './diff-core.js';
import { lossyAt } from './json.js';
import { fixDoc } from './lint-fix-core.js';
import { UsageError, isRenderable, jsonText, parseDoc, read, sameFile, writeWords } from './shared.js';
import { shown } from './words.js';

export { fixDoc };

// A bare --diff is --diff=text, as the parser's value flags always take a value; after -- it is a file.
export const bareDiff = (args) => args.map((a, k) => (a === '--diff' && !args.slice(0, k).includes('--') ? '--diff=text' : a));

/** --diff's value, or text under --dry-run; anything but text or json is a usage error. */
export function diffForm(opts) {
  if (opts.diff !== undefined && !['text', 'json'].includes(opts.diff)) throw new UsageError(`--diff takes =json or no value, not ${shown(opts.diff)}`);
  return opts.diff ?? (opts.dryRun ? 'text' : undefined);
}

/**
 * A doc before and after its fixes, through diff's own code: { equal, json, lines }, json as diff --json's
 * object and lines as diff's listing (none when nothing changed). names: [from, to].
 */
export async function fixDiff(before, after, names) {
  const { changeLines } = await import('./commands/diff.js');
  const result = diffDocs(asDoc(before), asDoc(after));
  const json = { equal: result.equal, from: names[0], to: names[1], summary: result.summary, changes: result.changes };
  return { equal: result.equal, json, lines: result.equal ? [] : changeLines(result, `${names[0]} → ${names[1]}`) };
}

/**
 * Where --fix puts each fixed doc: { dryRun } for --dry-run (nowhere), { write } for --write, else { output }
 * (null for stdout); each with diff, --diff's form or undefined. Throws UsageError.
 */
export function fixTarget(opts, files, one) {
  const diff = diffForm(opts);
  if (!opts.fix) {
    if (opts.write || opts.output !== undefined) throw new UsageError('-o and --write write the fixed doc, so they go with --fix');
    if (opts.dryRun || diff) throw new UsageError(`${opts.dryRun ? '--dry-run' : '--diff'} shows what --fix changes, so it goes with --fix`);
    return null;
  }
  if (diff && opts.json) throw new UsageError('--diff and --dry-run print the changes, so they cannot go with --json; give --diff=json');
  if (opts.dryRun) {
    if (opts.write || opts.output !== undefined) throw new UsageError('--dry-run writes nothing, so it cannot go with -o or --write');
    return { dryRun: true, diff };
  }
  if (diff && !opts.write && (opts.output === undefined || opts.output === '-')) throw new UsageError('--diff goes with --dry-run, -o or --write; without them the fixed doc is printed');
  if (opts.write && opts.output !== undefined) throw new UsageError('give -o or --write, not both');
  if (opts.write) {
    if (!files.length || files.includes('-')) throw new UsageError('--write rewrites files, so it needs files, not stdin');
    return { write: true, diff };
  }
  if (!one) throw new UsageError('--fix without --write fixes one doc; give one file, or --write');
  const output = opts.output === undefined || opts.output === '-' ? null : opts.output;
  if (output === null && opts.json) throw new UsageError('--fix prints the doc on stdout, so --json needs -o or --write');
  if (output !== null && sameFile(files[0] ?? '-', output)) throw new UsageError('-o would overwrite the input file (--write rewrites it)');
  return { output, diff };
}

/** Read, fix and write one input, naming each fix on stderr: { name, doc, before } or { name, failure }; before, the doc unfixed, only with a diff. */
export async function loadFixed(file, io, target, skip, terms, headingCase) {
  const raw = await read(file, io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return input;
  if (!isRenderable(input.doc)) return { name: input.name, failure: { kind: 'doc', message: 'not a doc: a blocks array or { "blocks": [...] }' } };
  // A doc whose keys or numbers JSON.parse would not keep as written is refused, as format refuses it.
  const lossy = lossyAt(raw.text);
  if (lossy) return { name: input.name, failure: { kind: 'lossy', message: shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`) } };
  if (target.diff) input.before = structuredClone(input.doc);
  const { fixes } = fixDoc(Array.isArray(input.doc) ? input.doc : input.doc.blocks, skip, terms, headingCase);
  io.stderr(fixes.map((f) => `${input.name}: ${target.dryRun ? 'would fix' : 'fixed'} ${f.rule} at ${shown(f.path)}: ${shown(f.message)}\n`).join(''));
  const output = target.dryRun ? null : target.write ? (fixes.length ? file : null) : target.output;
  if (output === null) {
    if (!target.write && !target.dryRun) io.stdout(jsonText(input.doc));
    return input;
  }
  try {
    fs.writeFileSync(output, jsonText(input.doc));
  } catch (error) {
    return { name: shown(output), failure: { kind: 'write', message: `cannot write: ${writeWords(error)}` } };
  }
  return input;
}
