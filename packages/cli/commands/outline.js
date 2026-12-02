// SPDX-License-Identifier: Apache-2.0
// `portable-doc outline`: a doc's headings as an indented tree, each with its block path.

import { toPlainText } from '@portable-doc/text';
import { eachBlock, isHeading, levelOf } from '../block-walk.js';
import { anchors } from '../anchors.js';
import { isFolder } from '../check.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, parseArgs } from '../shared.js';
import { shown } from '../words.js';
import { runFolder } from '../outline-folder.js';

export const order = 7;
export const synopsis = '[file or folder]';
export const summary = "list a doc's headings with their block paths";
export const usage = `Usage: portable-doc outline [file | folder] [--json | --markdown] [--numbered] [--depth N] [--anchors]

Each heading, nested ones too, indented by its level: level, text, block path and id when set.
A folder stands for every .json doc and .md or .markdown note under it; each doc's headings are listed under its name.
A note is read as import reads it, so block paths in the output are its imported doc's.
  --json       print the headings as a JSON list; a folder as a list of { file, headings }
  --markdown   print a table of contents: a nested list of links to the headings' anchors;
               a folder as one list, each doc a link to its page (a.json: a.html) with its headings beneath
  --numbered   put a section number before each heading: 1, 1.1, 1.2, 2, from the top level present
  --depth N    list headings down to N levels from the top one present (1 to 6; 1: top level only)
  --anchors    end each heading with its #anchor, the id links, get and render --heading-ids use; anchor in --json
Exit: 0 listed (a doc without headings says so), 2 usage error, unreadable file, bad JSON or not a doc.`;

export const flags = { '--json': 'json', '--markdown': 'markdown', '--numbered': 'numbered', '--depth': 'depth=', '--anchors': 'anchors' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

// Each block under `blocks`, nested ones too, whether a block is a heading and its level; they
// live in block-walk.js so the playground can bundle them.
export { eachBlock, isHeading, levelOf };

/** Every heading under `blocks`, in document order, nested ones too: { level, text, path, id }. */
export function outline(blocks) {
  const out = [];
  eachBlock(blocks, (b, path) => {
    if (isHeading(b)) out.push({ level: levelOf(b), text: toPlainText([b]).trim(), path, id: typeof b.id === 'string' && b.id !== '' ? b.id : null });
  });
  return out;
}

/** Each heading's section number, counted from the top level present: 1, 1.1, 1.2, 1.2.1, 2; a skipped level counts 0. */
export function numbers(headings) {
  const top = headings.reduce((min, h) => Math.min(min, h.level), Infinity);
  const counts = [];
  return headings.map((h) => {
    const at = h.level - top;
    while (counts.length < at) counts.push(0);
    counts.length = at + 1;
    counts[at] = (counts[at] ?? 0) + 1;
    return counts.join('.');
  });
}

const num = (h) => (h.number === undefined ? '' : `${h.number} `);

export const line = (h) => `${'  '.repeat(h.level - 1)}h${h.level} ${num(h)}${h.text === '' ? '(no text)' : shown(h.text)}  ${shown(h.path)}${h.id === null ? '' : `  id ${shown(h.id)}`}${h.anchor === undefined ? '' : `  #${shown(h.anchor)}`}\n`;

// Link text with Markdown's link brackets and backslash escaped, on one line.
export const linkText = (text) => text.replace(/\s+/g, ' ').replace(/[\\[\]]/g, '\\$&');

// An anchor as a link target: spaces and parentheses, which would end it, percent-encoded.
const href = (id) => id.replace(/\s/g, encodeURIComponent).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'));

/**
 * A table of contents: each heading a link to its headingIds anchor, two spaces deeper per level below the top one present,
 * its number first when set. `ids` are the anchors of the whole doc's headings, when `headings` leaves some out.
 */
export function toc(headings, ids = anchors(headings)) {
  const top = headings.reduce((min, h) => Math.min(min, h.level), Infinity);
  return headings.map((h, i) => `${'  '.repeat(h.level - top)}- [${num(h)}${linkText(h.text) || ids[i]}](#${href(ids[i])})\n`).join('');
}

/**
 * The headings --depth keeps, numbered when --numbered, each with its anchor when --anchors, and their anchors.
 * Numbers and anchors come from every heading, so a shallower list keeps the ones the full doc gives.
 */
export function pick(all, opts = {}) {
  const nums = opts.numbered ? numbers(all) : null;
  const ids = anchors(all);
  const top = all.reduce((min, h) => Math.min(min, h.level), Infinity);
  const max = opts.depth === undefined ? Infinity : Number(opts.depth);
  const kept = [];
  for (let i = 0; i < all.length; i++) if (all[i].level - top < max) kept.push(i);
  const at = (i) => ({ ...all[i], ...(nums && { number: nums[i] }), ...(opts.anchors && { anchor: ids[i] }) });
  return { headings: kept.map(at), ids: kept.map((i) => ids[i]) };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (opts.json && opts.markdown) throw new UsageError('give --json or --markdown, not both');
  if (opts.anchors && opts.markdown) throw new UsageError('--markdown already links each anchor; give --anchors or --markdown, not both');
  if (files.length > 1) throw new UsageError('outline takes one file or folder');
  if (opts.depth !== undefined && !/^[1-6]$/.test(opts.depth)) throw new UsageError(`--depth takes a whole number from 1 to 6, not ${shown(opts.depth)}`);
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  if (files.length && files[0] !== '-' && isFolder(files[0])) return runFolder(files[0], opts, io);
  const input = await loadDoc(files[0] ?? '-', io, { markdown: true });
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  const doc = input.doc;
  const { headings, ids } = pick(outline(Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []), opts);
  if (opts.json) return io.stdout(jsonText(headings)), 0;
  if (opts.markdown && headings.length) return io.stdout(toc(headings, ids)), 0;
  io.stdout(headings.length ? headings.map(line).join('') : `${input.name}: no headings\n`);
  return 0;
}

export const readme = `## Outline

\`\`\`console
$ npx portable-doc outline guide.json
h1 Guide  /blocks/0  id guide
  h2 Install  /blocks/3
    h3 On a Mac  /blocks/5/blocks/1
\`\`\`

Every heading, nested ones too (in a section, a callout's body, a tab), in
document order, indented by its level, with the block path to edit it at and
its id when set. \`h1\` to \`h6\` count as headings, and the text reads old
field names as \`render --format text\` does. \`--json\` prints the same as a
list of \`{ level, text, path, id }\`.

\`--numbered\` puts a section number before each heading, counted from the top
level present: \`1\`, \`1.1\`, \`1.2\`, \`1.2.1\`, \`2\` (a skipped level counts
0), in the list, in the table of contents (\`- [1.2 Install](#install)\`) and
as \`number\` in each \`--json\` row. \`--depth N\` (1 to 6) lists headings down
to N levels, the top one present counting as 1; \`--depth 1\` lists only the
top level. Numbers and anchors stay those of the whole doc.

\`--anchors\` ends each heading with its anchor, \`h2 Install  /blocks/3  #install\`,
the \`#name\` that \`links\`, \`get\` and \`render --heading-ids\` use, so it can be
copied into a link; \`--json\` rows gain \`anchor\`. It does not go with \`--markdown\`.

\`--markdown\` prints a table of contents to paste into a page: a nested list
of links, \`- [Install](#install)\`, two spaces deeper per level below the top
level present. Each anchor is the id \`render --format html --heading-ids\`
gives the heading: its own \`id\`, else a slug of its text, \`-2\`, \`-3\` for
repeats. A doc without headings prints
\`<file>: no headings\` and exits 0; bad JSON or a file that is not a doc exits 2.

Give a folder and each .json doc under it is listed under its name;
\`--json\` gives \`[{ file, headings }]\`, and \`--markdown\` one contents list for
the site: each doc a link to its page by title, \`guide.json\` to
\`guide.html\`, its headings beneath linking \`guide.html#install\`.`;
