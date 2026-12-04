// SPDX-License-Identifier: Apache-2.0
// `portable-doc excerpt`: a doc's first words on one line, for meta descriptions, feeds and search snippets.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, toExcerpt, toPlainText } from '@portable-doc/text';
import { anchors } from '../anchors.js';
import { isHeading } from '../block-walk.js';
import { docsAndNotes, isFolder } from '../check.js';
import { varsFor } from '../config.js';
import { stats } from '../doc-stats.js';
import { MAX_STDIN_BYTES, UsageError, closest, isRenderable, jsonText, load, number, parseArgs, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { fillVars } from '../vars.js';
import { titleOf } from './feed.js';

/** The most docs one --index listing reads. */
export const MAX_DOCS = 10_000;

export const order = 7.66;
export const synopsis = '[file...]';
export const summary = "print a doc's first words on one line, for meta descriptions, feeds and search snippets";
export const usage = `Usage: portable-doc excerpt [file...] [--words N] [--chars N] [--section <name>] [--json] [--index <file>] [--drafts] [--by-tag]

The first 40 words of a doc's readable text on one line, ending in … when it cut. Code, tables,
the toc, images and dividers are left out; a link keeps its words, a list its items' words.
A folder stands for every .json doc and .md or .markdown note under it; more than one doc prints one "file: excerpt" line each.
A note is read as import reads it, so block paths in the output are its imported doc's.
  --words N         at most N words, 1 to 500 (40 when neither --words nor --chars is given)
  --chars N         at most N characters, … included, 20 to 1000, cut after a whole word and
                    never inside an emoji; given both, the shorter cut wins
  --section <name>  only the blocks under the top-level heading with that id or anchor (#anchor too)
  --json            print a JSON list of { file, excerpt }
  --index <file>    write one JSON listing of the docs instead, for a site's index and tag pages:
                    { docs: [{ path, title, excerpt, date, updated, tags, words, minutes, draft }] },
                    newest meta.date first (undated last), then by path; - prints it
  --drafts          with --index, keep the docs whose meta.draft is true (left out by default)
  --by-tag          with --index, add { tags: { tag: [paths] } }, tags sorted by name
Exit: 0 printed (a doc with no words prints an empty excerpt), 2 usage error, unreadable file,
bad JSON, not a doc, a --section the doc has not, over 10,000 docs or 32 MB a doc for --index,
or an --index file that cannot be written.`;

export const flags = { '--words': 'words=', '--chars': 'chars=', '--section': 'section=', '--json': 'json', '--index': 'index=', '--drafts': 'drafts', '--by-tag': 'byTag' };

/** toExcerpt's options from the flags; its TypeError for a bad length is a usage error naming the flag. */
function options(opts) {
  const chars = number('--chars', opts.chars, { min: 20, max: 1000 });
  const words = number('--words', opts.words, { max: 500, fallback: chars === undefined ? 40 : undefined });
  const out = { ...(words === undefined ? {} : { words }), ...(chars === undefined ? {} : { chars }), ...(opts.section === undefined ? {} : { section: opts.section }) };
  try {
    toExcerpt([], out);
  } catch (error) {
    if (error instanceof TypeError) throw new UsageError(error.message.replace(/^toExcerpt: (words|chars|section)/, '--$1'));
    throw error;
  }
  return out;
}

/** The section key as the doc names it (a leading # dropped), or { missing } naming the closest and every section. */
export function sectionKey(doc, name) {
  const heads = (Array.isArray(doc) ? doc : doc.blocks).filter((b) => b !== null && typeof b === 'object' && !Array.isArray(b) && typeof b.type === 'string' && isHeading(b));
  const ids = heads.map((b) => (typeof b.id === 'string' && b.id !== '' ? b.id : null)).filter(Boolean);
  const all = [...new Set([...ids, ...anchors(heads.map((b) => ({ id: b.id, text: toPlainText([b]).trim() })))])];
  const key = all.includes(name) ? name : name.replace(/^#/, '');
  if (all.includes(key)) return { key };
  const near = closest(key, all);
  const list = all.length ? `; sections: ${all.map((n) => `"${shown(n)}"`).join(', ')}` : '; the doc has no top-level headings';
  return { missing: `no section "${shown(name)}"${near === undefined ? '' : `, did you mean "${shown(near)}"?`}${list}` };
}

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const ISO = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?)?$/;

/** An ISO date or date-time as a time to sort by, a missing time or zone read as UTC; NaN for anything else. */
function when(date) {
  const m = date === null ? null : ISO.exec(date);
  return m ? Date.parse(`${m[1]}T${m[2] ?? '00:00'}${(m[3] ?? 'Z').replace(/^([+-]\d{2})(\d{2})$/, '$1:$2')}`) : NaN;
}

/**
 * One --index row for the doc at `rel` (its /-separated path): its title, its toExcerpt with `want`,
 * meta.date (else meta.published), meta.updated, meta.tags and meta.draft read as importMeta names
 * them, and stats' words and minutes.
 */
export function indexRow(doc, rel, want) {
  const read = isMap(doc) ? importMeta(doc) : {};
  const meta = isMap(read.meta) ? read.meta : {};
  const tags = Array.isArray(meta.tags) ? [...new Set(meta.tags.map(text).filter(Boolean))] : [];
  const { words, minutes } = stats(doc);
  return { path: rel, title: titleOf(doc, rel), excerpt: toExcerpt(doc, want), date: text(meta.date) ?? text(meta.published), updated: text(meta.updated), tags, words, minutes, draft: meta.draft === true };
}

const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/**
 * The --index listing of `rows` (from indexRow): { docs } newest date first, undated after the dated,
 * then by path; drafts left out unless `drafts`; with `byTag` a tags object of each tag's paths.
 * Nothing in it comes from the clock, so the same docs give the same bytes.
 */
export function indexListing(rows, { drafts = false, byTag = false } = {}) {
  const docs = rows.filter((r) => drafts || !r.draft).map((r) => ({ row: r, t: when(r.date) }));
  docs.sort((a, b) => (Number.isNaN(a.t) ? 1 : 0) - (Number.isNaN(b.t) ? 1 : 0) || (Number.isNaN(a.t) ? 0 : b.t - a.t) || byPath(a.row, b.row));
  const out = { docs: docs.map((d) => d.row) };
  if (!byTag) return out;
  const tags = new Map();
  for (const r of out.docs) for (const tag of r.tags) (tags.get(tag) ?? tags.set(tag, []).get(tag)).push(r.path);
  out.tags = Object.fromEntries([...tags].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return out;
}

/** excerpt --index: read every doc under `files` (portable-doc.json's skips applied) and write the listing. */
async function writeIndex(files, opts, want, io) {
  if (opts.json || opts.section !== undefined) throw new UsageError(`--index cannot go with ${opts.json ? '--json' : '--section'}`);
  if (!files.length || files.includes('-')) throw new UsageError('--index reads files and folders, not stdin; give a folder of docs');
  const output = opts.index === '-' ? null : opts.index;
  // The listing written last time (--index site/docs.json) is not a doc; read it as one and the next run fails.
  const docs = files
    .flatMap((f) => (isFolder(f) ? docsAndNotes(f).map((file) => ({ file, rel: path.relative(f, file) })) : [{ file: f, rel: f }]))
    .filter(({ file }) => output === null || !sameFile(file, output));
  if (docs.length > MAX_DOCS) return io.stderr(`${docs.length} docs to list, over the ${MAX_DOCS.toLocaleString('en')} --index reads; give a smaller folder\n`), 2;
  const rows = [];
  let failed = false;
  for (const { file, rel } of docs) {
    let big = false;
    try {
      big = fs.statSync(file).size > MAX_STDIN_BYTES;
    } catch {
      // load says why it cannot be read
    }
    const input = big ? { name: shown(file), failure: { message: 'over 32 MB, more than a doc may be' } } : await load(file, io, { markdown: true });
    const why = input.failure ? input.failure.message : isRenderable(input.doc) ? null : 'not a doc: a blocks array or { "blocks": [...] }';
    if (why) {
      failed = true;
      io.stderr(`${input.name}: ${why}\n`);
      continue;
    }
    rows.push(indexRow(fillVars(input.doc, varsFor(file)).doc, rel.split(path.sep).join('/'), want));
  }
  if (failed) return 2;
  const listing = indexListing(rows, { drafts: Boolean(opts.drafts), byTag: Boolean(opts.byTag) });
  if (output === null) return io.stdout(jsonText(listing)), 0;
  try {
    fs.writeFileSync(output, jsonText(listing));
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stderr(`${shown(output)}: ${listing.docs.length} ${listing.docs.length === 1 ? 'doc' : 'docs'}\n`);
  return 0;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const want = options(opts);
  if (opts.index !== undefined) return writeIndex(files, opts, want, io);
  if (opts.drafts || opts.byTag) throw new UsageError(`${opts.drafts ? '--drafts' : '--by-tag'} goes with --index <file>`);
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? docsAndNotes(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const one = inputs.length === 1 && !files.some((f) => f !== '-' && isFolder(f));
  const rows = [];
  let failed = false;
  for (const file of inputs) {
    const input = await load(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    // portable-doc.json's vars filled in the excerpt, never in the doc's file.
    input.doc = fillVars(input.doc, varsFor(file)).doc;
    const cut = isRenderable(input.doc) ? (want.section === undefined ? {} : sectionKey(input.doc, want.section)) : { missing: 'not a doc: a blocks array or { "blocks": [...] }' };
    if (cut.missing) {
      failed = true;
      io.stderr(`${input.name}: ${cut.missing}\n`);
      continue;
    }
    rows.push({ file: input.name, excerpt: toExcerpt(input.doc, cut.key === undefined ? want : { ...want, section: cut.key }) });
  }
  if (opts.json) io.stdout(jsonText(rows));
  else if (one) io.stdout(rows.map((r) => `${shown(r.excerpt)}\n`).join(''));
  else io.stdout(rows.map((r) => `${r.file}:${r.excerpt ? ` ${shown(r.excerpt)}` : ''}\n`).join(''));
  return failed ? 2 : 0;
}

export const readme = `## Excerpt

\`\`\`console
$ npx portable-doc excerpt guide.json --chars 60
Getting started Install the package, then open a terminal…
\`\`\`

A site's \`<meta name="description">\`, a feed item or a search result needs a
doc's first words as one line. \`excerpt\` prints the first 40 words of the
doc's readable text, ending in \`…\` when it cut, as \`toExcerpt\` from
\`@portable-doc/text\` writes it: code, tables, the toc, images and dividers
are left out, a link keeps its words and a list its items' words.
\`--words N\` (1 to 500) and \`--chars N\` (20 to 1000) set the length; the
characters count \`…\` and are graphemes, so the cut falls after a whole word
and never inside an emoji. Given both, the shorter cut wins; \`--chars\` alone
drops the 40-word default. \`--section install\` (or \`#install\`) excerpts
only the blocks under the top-level heading with that id or anchor; a name
the doc has not exits 2, naming the closest section and every one. Give a folder, or more
than one file, and each doc gets a \`file: excerpt\` line; \`--json\` prints a
list of \`{ file, excerpt }\`. A doc with no words prints an empty excerpt and
exits 0; a length out of range exits 2, as does an unreadable file, bad JSON
or a file that is not a doc.

\`--index site/docs.json\` writes what a static site's index page, tag pages and
"recent docs" need as one JSON file: \`{ docs }\`, a row per doc under the
folder (\`portable-doc.json\`'s skips applied) of \`{ path, title, excerpt,
date, updated, tags, words, minutes, draft }\`. The title is the doc's
\`title\`, else its first heading, else its file name; \`date\`, \`updated\` and
\`tags\` come from its meta as importers name them (\`keywords\` reads as tags);
the excerpt follows \`--words\` and \`--chars\`, and words and minutes are
\`stats\`' counts. Rows go newest \`date\` first, undated ones last, then by
path. A doc with \`meta.draft\` true is left out unless \`--drafts\`, and
\`--by-tag\` adds \`tags\`, each tag (sorted) with its docs' paths. Nothing comes
from the clock, so the file diffs cleanly when committed. At most 10,000 docs,
each under 32 MB; a doc that cannot be read exits 2 and writes nothing.`;
