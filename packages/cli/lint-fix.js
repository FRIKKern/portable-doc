// SPDX-License-Identifier: Apache-2.0
// `portable-doc lint --fix`: reads, fixes and writes docs; the fix itself is fixDoc in
// lint-fix-core.js, which the playground bundles too.

import path from 'node:path';
import { resolved } from './commands/links.js';
import { readInside, writeFileGiven } from './inside-folder.js';
import { pageKeys, relinkHeading } from './heading-relink.js';
import { lossyAt } from './json.js';
import { fixDoc } from './lint-fix-core.js';
import { fixTitleHeading, titleOf } from './lint-heading-title.js';
import { fixIdStyle, idRenames } from './lint-id-style.js';
import { docTitle, headingTitles } from './lint-link-vague.js';
import { fixTags } from './lint-tags.js';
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
 * linked-heading-id over a run of more than one doc: each of `files`' resolved path to the Map of #name to how
 * many links of all of them reach it, relative links resolved as links --check resolves them. Notes are read as
 * import reads them; stdin and a file that does not read as a doc add no links.
 */
export async function linkedByFile(files, io) {
  return anchorLinks([...(await blocksByFile(files, io))].map(([name, blocks]) => ({ name, blocks })), resolved);
}

/** Each of `files`' resolved path to its doc's blocks, notes read as import reads them; stdin and a file that does not read as a doc left out. */
export async function blocksByFile(files, io) {
  const out = new Map();
  for (const file of new Set(files)) {
    const loaded = file === '-' ? null : await load(file, io, { markdown: true });
    if (loaded && !loaded.failure && isRenderable(loaded.doc)) out.set(path.resolve(file), Array.isArray(loaded.doc) ? loaded.doc : loaded.doc.blocks);
  }
  return out;
}

/** link-target-mismatch over a run of more than one doc: for the doc at `file`, the blocks of the doc of `byFile` (blocksByFile) a relative link goes to, as links --check resolves it. */
export const targetDocOf = (byFile, file) => (file === '-' || !byFile ? undefined : (href) => byFile.get(resolved(path.resolve(file), href)));

/**
 * id-style over a run of more than one doc: each of `files`' resolved path to { renames: [{ from, to }], keys }, the ids
 * lint --fix gives lint.idStyle's (`style`) form there and the names a [[wikilink]] calls that doc by; docs with none left out.
 */
export async function idMoves(files, io, style) {
  const out = new Map();
  for (const file of new Set(files)) {
    const loaded = file === '-' ? null : await load(file, io, { markdown: true });
    if (!loaded || loaded.failure || !isRenderable(loaded.doc)) continue;
    const renames = [];
    for (const r of idRenames(Array.isArray(loaded.doc) ? loaded.doc : loaded.doc.blocks, style)) if (r.to !== null && !renames.some((x) => x.from === r.from)) renames.push({ from: r.from, to: r.to });
    if (renames.length) out.set(path.resolve(file), { renames, keys: pageKeys(file, loaded.doc.title) });
  }
  return out;
}

// In `doc`, read from `file`, each link to an id another doc's fix renames (`moves`, as idMoves gives) moved with it,
// with the edits anchors --rename and the lsp make (heading-relink.js): one fix row per id whose links moved.
function relinkIds(doc, file, moves, skip) {
  if (!moves?.size || file === '-' || skip.has('id-style')) return [];
  const self = path.resolve(file);
  const dir = path.dirname(self);
  const text = JSON.stringify(doc);
  const out = [];
  for (const [other, { renames, keys }] of moves) {
    if (other === self) continue;
    for (const { from, to } of renames) {
      if (!text.includes(JSON.stringify(`#${from}`).slice(1, -1))) continue;
      const n = relinkHeading(doc, dir, other, from, to, keys);
      if (n) out.push({ rule: 'id-style', path: Array.isArray(doc) ? '' : '/blocks', message: `${n === 1 ? 'a link' : `${n} links`} to ${path.relative(dir, other).split(path.sep).join('/')}#${from} -> #${to}` });
    }
  }
  return out;
}

/**
 * The title a relative link from `file` opens, for link-vague's fix: `name`'s heading in the doc `to` names,
 * else that doc's title; '' when it does not read as a doc. Only a .json doc inside the doc's folder by real
 * path is read (readInside: no ../, no symlink out, a plain file under the cap). Stdin has no folder, so it reads none.
 */
const titleFrom = (file) => (file === '-' ? undefined : (to, name) => {
  const unread = { why: `${to} is not a .json doc inside this doc's folder, so it is not read` };
  if (!/\.json$/i.test(to)) return unread;
  let doc;
  try {
    doc = JSON.parse(readInside(path.dirname(path.resolve(file)), to, { encoding: 'utf8' }));
  } catch (error) {
    return ['EOUTSIDE', 'ENOTFILE', 'ETOOBIG'].includes(error?.code) ? unread : '';
  }
  if (!isRenderable(doc)) return '';
  return name ? (headingTitles(Array.isArray(doc) ? doc : doc.blocks).get(name) ?? '') : docTitle(doc);
});

/**
 * Read, fix and write one input, naming each fix on stderr: { name, doc, before } or { name, failure }.
 * `before` is the doc as read when target.diff; under target.dryRun nothing is written or named.
 * `linkedAnchors` as fixDoc takes it; `tags` the allowed tags (lint.tags), each other one with a clear closest renamed to it;
 * `dateFormat` lint.dateFormat, each date that reads one way only written in it; `ids` { style, moves }, lint.idStyle, each id
 * it names a form for renamed with the doc's links to it, and over a folder (`moves`, as idMoves gives) the links to other docs' ids moved;
 * `quotes` and `dash` lint.quotes and lint.dash (typography); `listSequence` lint.listSequence (list-sequence); `headingRepeatsTitle` lint.headingRepeatsTitle, a first heading that
 * only repeats the title removed unless `titleLinked` (the links of its folder), else `linkedAnchors`, else the doc's own #name links reach it; `futureTense` lint.futureTense (future-tense);
 * `latinAbbreviations` and `latinKeep` latin-abbreviations' keys; `contractions` lint.contractions (contractions).
 */
export async function loadFixed(file, io, target, skip, terms, headingCase, footnotes = false, linkedAnchors = undefined, tags = undefined, dateFormat = undefined, { quotes, dash, listSequence, headingRepeatsTitle, titleLinked, futureTense, latinAbbreviations, latinKeep, contractions, altRedundant, altRedundantAdd, altRedundantRemove } = {}, ids = {}) {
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
  // Ids next: a rename moves no block either, and linked-heading-id below then pins the links' anchors as they are.
  for (const f of fixIdStyle(Array.isArray(input.doc) ? input.doc : input.doc.blocks, ids.style, skip).fixes) fixes.push(f);
  for (const f of relinkIds(input.doc, file, ids.moves, skip)) fixes.push(f);
  const dates = { format: dateFormat, lang: Array.isArray(input.doc) ? undefined : input.doc.meta?.lang, quotes, dash, futureTense, latinAbbreviations, latinKeep, listSequence, contractions, kind: Array.isArray(input.doc) ? undefined : input.doc.meta?.kind, altRedundant, altRedundantAdd, altRedundantRemove };
  const fixed = fixDoc(Array.isArray(input.doc) ? input.doc : input.doc.blocks, skip, terms, headingCase, footnotes, linkedAnchors, dates, titleFrom(file));
  for (const f of fixed.fixes) fixes.push(f);
  // After fixDoc, so its path is the doc's as given: the heading it removes is the first block.
  const title = fixTitleHeading(Array.isArray(input.doc) ? input.doc : input.doc.blocks, { on: headingRepeatsTitle, title: titleOf(input.doc), linked: titleLinked ?? linkedAnchors }, skip);
  for (const f of title.fixes) fixes.push(f);
  if (target.dryRun) return { ...input, before };
  io.stderr(fixes.map((f) => `${input.name}: fixed ${f.rule} at ${shown(f.path)}: ${shown(f.message)}\n`).join(''));
  // A problem the fix chose to leave (a code block whose language is unclear, an external vague link), with why.
  io.stderr([...fixed.left, ...title.left].map((f) => `${input.name}: left ${f.rule} at ${shown(f.path)}: ${shown(f.message)}\n`).join(''));
  const output = target.write ? (fixes.length ? file : null) : target.output;
  if (output === null) {
    if (!target.write) io.stdout(jsonText(input.doc));
    return { ...input, before };
  }
  try {
    writeFileGiven(output, jsonText(input.doc));
  } catch (error) {
    return { name: shown(output), failure: { kind: 'write', message: `cannot write: ${writeWords(error)}` } };
  }
  return { ...input, before };
}
