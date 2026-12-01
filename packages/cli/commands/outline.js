// SPDX-License-Identifier: Apache-2.0
// `portable-doc outline`: a doc's headings as an indented tree, each with its block path.

import { toPlainText } from '@portable-doc/text';
import { eachBlock } from '../block-walk.js';
import { anchors } from '../anchors.js';
import { UsageError, jsonText, load, parseArgs } from '../shared.js';
import { shown } from '../words.js';

export const order = 7;
export const synopsis = '[file]';
export const summary = "list a doc's headings with their block paths";
export const usage = `Usage: portable-doc outline [file] [--json | --markdown]

Each heading, nested ones too, indented by its level: level, text, block path and id when set.
  --json       print the headings as a JSON list
  --markdown   print a table of contents: a nested list of links to the headings' anchors
Exit: 0 listed (a doc without headings says so), 2 usage error, unreadable file or bad JSON.`;

const flags = { '--json': 'json', '--markdown': 'markdown' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

// Each block under `blocks`, nested ones too; it lives in block-walk.js so the playground can bundle it.
export { eachBlock };

/** A heading's level: h1–h6 by name, else a whole number or digit string 1 to 6, else 2, as the text renderer reads it. */
export function levelOf(b) {
  const named = /^h([1-6])$/.exec(b.type);
  if (named) return Number(named[1]);
  const n = typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level;
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}

/** Is `b` a heading: type heading, or h1 to h6. */
export const isHeading = (b) => b.type === 'heading' || /^h[1-6]$/.test(b.type);

/** Every heading under `blocks`, in document order, nested ones too: { level, text, path, id }. */
export function outline(blocks) {
  const out = [];
  eachBlock(blocks, (b, path) => {
    if (isHeading(b)) out.push({ level: levelOf(b), text: toPlainText([b]).trim(), path, id: typeof b.id === 'string' && b.id !== '' ? b.id : null });
  });
  return out;
}

const line = (h) => `${'  '.repeat(h.level - 1)}h${h.level} ${h.text === '' ? '(no text)' : shown(h.text)}  ${shown(h.path)}${h.id === null ? '' : `  id ${shown(h.id)}`}\n`;

// Link text with Markdown's link brackets and backslash escaped, on one line.
const linkText = (text) => text.replace(/\s+/g, ' ').replace(/[\\[\]]/g, '\\$&');

// An anchor as a link target: spaces and parentheses, which would end it, percent-encoded.
const href = (id) => id.replace(/\s/g, encodeURIComponent).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'));

/** A table of contents: each heading a link to its headingIds anchor, two spaces deeper per level below the top one present. */
export function toc(headings) {
  const ids = anchors(headings);
  const top = headings.reduce((min, h) => Math.min(min, h.level), Infinity);
  return headings.map((h, i) => `${'  '.repeat(h.level - top)}- [${linkText(h.text) || ids[i]}](#${href(ids[i])})\n`).join('');
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (opts.json && opts.markdown) throw new UsageError('give --json or --markdown, not both');
  if (files.length > 1) throw new UsageError('outline takes one file');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const input = await load(files[0] ?? '-', io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  const doc = input.doc;
  const headings = outline(Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []);
  if (opts.json) return io.stdout(jsonText(headings)), 0;
  if (opts.markdown && headings.length) return io.stdout(toc(headings)), 0;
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

\`--markdown\` prints a table of contents to paste into a page: a nested list
of links, \`- [Install](#install)\`, two spaces deeper per level below the top
level present. Each anchor is the id \`render --format html --heading-ids\`
gives the heading: its own \`id\`, else a slug of its text, \`-2\`, \`-3\` for
repeats. A doc without headings prints
\`<file>: no headings\` and exits 0; bad JSON exits 2.`;
