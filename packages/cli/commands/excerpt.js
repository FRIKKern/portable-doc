// SPDX-License-Identifier: Apache-2.0
// `portable-doc excerpt`: a doc's first words on one line, for meta descriptions, feeds and search snippets.

import fs from 'node:fs';
import path from 'node:path';
import { toExcerpt, toPlainText } from '@portable-doc/text';
import { anchors } from '../anchors.js';
import { isHeading } from '../block-walk.js';
import { docsAndNotes, isFolder } from '../check.js';
import { excerptIndex } from '../excerpt-index.js';
import { UsageError, closest, isRenderable, jsonText, load, parseArgs, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';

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
  --index <file>    for one folder, write (- prints) one JSON listing for a site's index and tag pages:
                    { items: [{ path, title, excerpt, date, updated, tags, words, minutes, draft }] },
                    newest first by meta.date or meta.published (undated last), then by path; no clock, so
                    two runs give the same bytes. At most 10000 docs; portable-doc.json's skips apply
  --drafts          with --index, keep docs whose meta.draft is true (left out by default)
  --by-tag          with --index, add tags: each meta.tags tag, sorted, to its docs' paths
Exit: 0 printed (a doc with no words prints an empty excerpt), 2 usage error, unreadable file,
bad JSON, not a doc, or a --section the doc has not (--index then writes nothing).`;

export const flags = { '--words': 'words=', '--chars': 'chars=', '--section': 'section=', '--json': 'json', '--index': 'index=', '--drafts': 'drafts', '--by-tag': 'byTag' };

/** The most docs --index lists. */
export const INDEX_LIMIT = 10000;

const whole = (v) => (v === undefined ? undefined : /^[0-9]+$/.test(v) ? Number(v) : NaN);

/** toExcerpt's options from the flags; its TypeError for a bad length is a usage error naming the flag. */
function options(opts) {
  const chars = whole(opts.chars);
  const words = whole(opts.words) ?? (chars === undefined ? 40 : undefined);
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

/** --index: one folder's listing as JSON, written to the file it names (- prints it); nothing is written when a doc fails. */
async function writeIndex(files, opts, want, io) {
  if (files.length !== 1 || files[0] === '-' || !isFolder(files[0])) throw new UsageError('--index reads one folder of docs');
  if (opts.section !== undefined) throw new UsageError('--index lists whole docs; leave out --section');
  if (opts.json) throw new UsageError('--index writes JSON already; leave out --json');
  const [folder] = files;
  const out = opts.index;
  // The listing written last time (--index site/index.json) is not a doc; read it as one and the next run fails.
  const found = docsAndNotes(folder).filter((f) => out === '-' || !sameFile(f, out));
  if (found.length > INDEX_LIMIT) throw new UsageError(`--index lists at most ${INDEX_LIMIT} docs; ${shown(folder)} has ${found.length}`);
  const docs = [];
  let failed = false;
  for (const file of found) {
    const input = await load(file, io, { markdown: true });
    const why = input.failure ? input.failure.message : isRenderable(input.doc) ? null : 'not a doc: a blocks array or { "blocks": [...] }';
    if (why) {
      failed = true;
      io.stderr(`${input.name}: ${why}\n`);
      continue;
    }
    docs.push({ path: path.relative(folder, file).split(path.sep).join('/'), doc: input.doc });
  }
  if (failed) return 2;
  const listing = excerptIndex(docs, { want, drafts: Boolean(opts.drafts), byTag: Boolean(opts.byTag) });
  if (out === '-') return io.stdout(jsonText(listing)), 0;
  try {
    fs.writeFileSync(out, jsonText(listing));
  } catch (error) {
    return io.stderr(`${shown(out)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stderr(`${shown(out)}: ${listing.items.length} ${listing.items.length === 1 ? 'doc' : 'docs'}\n`);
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

A static site's index page, tag pages and "recent docs" need every doc's
title, summary, date and tags. \`excerpt site/ --index site/index.json\`
writes one JSON listing of the folder (\`portable-doc.json\`'s skips apply,
and the listing itself is not read back): \`{ items }\`, one
\`{ path, title, excerpt, date, updated, tags, words, minutes, draft }\` per
doc, newest first by \`meta.date\` or \`meta.published\`, undated docs last,
ties by path. The title is \`title\` or the first heading, the counts are
\`stats\`' and the excerpt follows \`--words\` or \`--chars\`. A doc whose
\`meta.draft\` is true is left out unless \`--drafts\`; \`--by-tag\` adds
\`tags\`, each tag to its docs' paths. There is no clock in it, so it diffs
cleanly when committed. \`--index -\` prints it; a doc that cannot be read
exits 2 and writes nothing; more than 10000 docs is a usage error.`;
