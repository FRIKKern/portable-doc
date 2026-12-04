// SPDX-License-Identifier: Apache-2.0
// `portable-doc lint --fix`: reads, fixes and writes docs; the fix itself is fixDoc in
// lint-fix-core.js, which the playground bundles too.

import fs from 'node:fs';
import path from 'node:path';
import { resolved } from './commands/links.js';
import { lossyAt } from './json.js';
import { fixDoc } from './lint-fix-core.js';
import { docTitle, headingTitles } from './lint-link-vague.js';
import { fixTags } from './lint-tags.js';
import { headings } from './lint-core.js';
import { anchorLinks } from './lint-linked.js';
import { UsageError, isRenderable, jsonText, load, parseDoc, read, sameFile, writeWords } from './shared.js';
import { shown } from './words.js';

export { fixDoc };

/**
 * Where --fix puts each fixed doc: { write } for --write, else { output } (null for stdout); { dryRun } for
 * --dry-run, which writes nothing. `diff` is true when the doc before the fixes is kept to diff. Throws UsageError.
 */
export function fixTarget(opts, files, one) {
  if (!opts.fix) {
    if (opts.fixFootnotes) throw new UsageError('--fix-footnotes says what --fix may do with footnotes, so it goes with --fix');
    if (opts.write || opts.output !== undefined) throw new UsageError('-o and --write write the fixed doc, so they go with --fix');
    return null;
  }
  if (opts.write && opts.output !== undefined) throw new UsageError('give -o or --write, not both');
  if (opts.dryRun) {
    if (opts.write || opts.output !== undefined) throw new UsageError('--dry-run writes nothing, so it cannot go with -o or --write');
    return { dryRun: true, diff: true };
  }
  const diff = opts.diff !== undefined;
  if (diff && !opts.write && (opts.output === undefined || opts.output === '-')) throw new UsageError('--diff goes with --dry-run, -o or --write; without them the fixed doc is printed');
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

/**
 * linked-heading-id and link-target-mismatch over a run of more than one doc: { counts, headingsOf }, counts each of
 * `files`' resolved path to the Map of #name to how many links of all of them reach it, relative links resolved as
 * links --check resolves them, and headingsOf(file) the function giving the headings of the doc a relative link
 * of `file` goes to, when it is one of them. Notes are read as import reads them; stdin and a file that does not
 * read as a doc add no links and no headings.
 */
export async function linkedByFile(files, io) {
  const docs = [];
  for (const file of new Set(files)) {
    const loaded = file === '-' ? null : await load(file, io, { markdown: true });
    if (loaded && !loaded.failure && isRenderable(loaded.doc)) docs.push({ name: path.resolve(file), blocks: Array.isArray(loaded.doc) ? loaded.doc : loaded.doc.blocks });
  }
  const heads = new Map(docs.map((d) => [d.name, headings(d.blocks)]));
  return { counts: anchorLinks(docs, resolved), headingsOf: (file) => (href) => heads.get(resolved(path.resolve(file), href)) };
}

/**
 * The title a relative link from `file` opens, for link-vague's fix: `name`'s heading in the doc `to` names,
 * else that doc's title; '' when it does not read as a doc. Stdin has no folder, so it reads none.
 */
const titleFrom = (file) => (file === '-' ? undefined : (to, name) => {
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(path.resolve(path.dirname(file), to), 'utf8'));
  } catch {
    return '';
  }
  if (!isRenderable(doc)) return '';
  return name ? (headingTitles(Array.isArray(doc) ? doc : doc.blocks).get(name) ?? '') : docTitle(doc);
});

/**
 * Read, fix and write one input, naming each fix on stderr: { name, doc, before } or { name, failure }.
 * `before` is the doc as read when target.diff; under target.dryRun nothing is written or named.
 * `linkedAnchors` as fixDoc takes it; `tags` the allowed tags (lint.tags), each other one with a clear closest renamed to it;
 * `dateFormat` lint.dateFormat, each date that reads one way only written in it.
 */
export async function loadFixed(file, io, target, skip, terms, headingCase, footnotes = false, linkedAnchors = undefined, tags = undefined, dateFormat = undefined) {
  const raw = await read(file, io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return input;
  if (!isRenderable(input.doc)) return { name: input.name, failure: { kind: 'doc', message: 'not a doc: a blocks array or { "blocks": [...] }' } };
  // A doc whose keys or numbers JSON.parse would not keep as written is refused, as format refuses it.
  const lossy = lossyAt(raw.text);
  if (lossy) return { name: input.name, failure: { kind: 'lossy', message: shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`) } };
  const before = target.diff ? structuredClone(input.doc) : undefined;
  // Tags first: a rename moves no block, so both keep the paths of the doc as read.
  const fixes = fixTags(input.doc, tags, skip);
  const dates = { format: dateFormat, lang: Array.isArray(input.doc) ? undefined : input.doc.meta?.lang };
  const fixed = fixDoc(Array.isArray(input.doc) ? input.doc : input.doc.blocks, skip, terms, headingCase, footnotes, linkedAnchors, dates, titleFrom(file));
  for (const f of fixed.fixes) fixes.push(f);
  if (target.dryRun) return { ...input, before };
  io.stderr(fixes.map((f) => `${input.name}: fixed ${f.rule} at ${shown(f.path)}: ${shown(f.message)}\n`).join(''));
  // A problem the fix chose to leave (a code block whose language is unclear, an external vague link), with why.
  io.stderr(fixed.left.map((f) => `${input.name}: left ${f.rule} at ${shown(f.path)}: ${shown(f.message)}\n`).join(''));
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
