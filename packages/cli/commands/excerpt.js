// SPDX-License-Identifier: Apache-2.0
// `portable-doc excerpt`: a doc's first words on one line, for meta descriptions, feeds and search snippets.

import { toExcerpt, toPlainText } from '@portable-doc/text';
import { anchors } from '../anchors.js';
import { isHeading } from '../block-walk.js';
import { docsAndNotes, isFolder } from '../check.js';
import { UsageError, closest, isRenderable, jsonText, load, numberFlag, parseArgs } from '../shared.js';
import { shown } from '../words.js';

export const order = 7.66;
export const synopsis = '[file...]';
export const summary = "print a doc's first words on one line, for meta descriptions, feeds and search snippets";
export const usage = `Usage: portable-doc excerpt [file...] [--words N] [--chars N] [--section <name>] [--json]

The first 40 words of a doc's readable text on one line, ending in … when it cut. Code, tables,
the toc, images and dividers are left out; a link keeps its words, a list its items' words.
A folder stands for every .json doc and .md or .markdown note under it; more than one doc prints one "file: excerpt" line each.
A note is read as import reads it, so block paths in the output are its imported doc's.
  --words N         at most N words, 1 to 500 (40 when neither --words nor --chars is given)
  --chars N         at most N characters, … included, 20 to 1000, cut after a whole word and
                    never inside an emoji; given both, the shorter cut wins
  --section <name>  only the blocks under the top-level heading with that id or anchor (#anchor too)
  --json            print a JSON list of { file, excerpt }
Exit: 0 printed (a doc with no words prints an empty excerpt), 2 usage error, unreadable file,
bad JSON, not a doc, or a --section the doc has not.`;

export const flags = { '--words': 'words=', '--chars': 'chars=', '--section': 'section=', '--json': 'json' };

/** Each number flag's range, for numberFlag and number-flags.test.mjs. */
export const ranges = { '--words': { min: 1, max: 500, must: true }, '--chars': { min: 20, max: 1000, must: true } };

/** toExcerpt's options from the flags; its TypeError for a bad length is a usage error naming the flag. */
function options(opts) {
  const chars = numberFlag(ranges, '--chars', opts.chars);
  const words = numberFlag(ranges, '--words', opts.words) ?? (chars === undefined ? 40 : undefined);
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

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const want = options(opts);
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
or a file that is not a doc.`;
