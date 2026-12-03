// SPDX-License-Identifier: Apache-2.0
// `portable-doc get`: print the blocks, found by block path or id, as JSON, as CSV or in any text format render writes.

import { UsageError, closest, isRenderable, load, parseArgs } from '../shared.js';
import { isTabular } from '../csv-import.js';
import { getText } from '../get-many.js';
import { shown } from '../words.js';
import { eachBlock } from './outline.js';
import { anchorKeys, byAnchor } from '../anchor-key.js';
import { orList } from '../formats.js';
import { binaryRefusal, textFormats, wrappedList } from '../print-format.js';

export const order = 7.7;
export const synopsis = '<file> <path-or-id>';
export const summary = 'print one block, by its block path or id, as JSON or in any text format render writes';
// The formats get takes: JSON, every text format of the formats table, and CSV for a table.
const FORMATS = ['json', ...textFormats(), 'csv'];
const OTHERS = textFormats().filter((name) => !['markdown', 'text', 'html'].includes(name));
export const usage = `Usage: portable-doc get <file> <path-or-id>... [--format ${FORMATS.join('|')} | --path]

Prints the block at a block path, such as /blocks/3/blocks/1 as outline, links and diff print
them, or else the block whose id is the argument, or else the heading whose page anchor it is
(#install, as render --heading-ids links it). Nested blocks count. "-" reads stdin. Several keys print each
block in key order: JSON as a list, --path a line each, other formats apart by a blank line.
  --format <f>   json (the default), markdown, text, html (as render --format html writes it), csv (a
                 table or sheet), or the block as a doc of its own as render --format writes it:
                 ${wrappedList(OTHERS, 17)}
  --path         print only the block's path, such as /blocks/3/body/0, for a script to pass on
Exit: 0 printed, 1 a key names no block (the rest still print; names the nearest path, id or anchor),
2 usage error (--format docx among them: render writes it as a file), unreadable file, bad JSON,
not a doc, or html or slides asked for before @portable-doc/react is built.`;

export const flags = { '--format': 'format=', '--path': 'path' };

/** The block in `blocks` at block path `key`, else the first whose id is `key`: { block } or { near }, the closest path or id. */
export function getBlock(blocks, key) {
  const all = [];
  eachBlock(blocks, (block, path) => all.push({ block, path }));
  const hit = all.find((b) => b.path === key) ?? all.find((b) => typeof b.block.id === 'string' && b.block.id === key);
  if (hit) return { block: hit.block, path: hit.path };
  const names = key.startsWith('/') ? all.map((b) => b.path) : all.map((b) => b.block.id).filter((id) => typeof id === 'string' && id !== '');
  return { near: closest(key, names) };
}

/** The block `key` names: by path or id, else a heading by its page anchor; else { near }, the closest. */
export function findKey(blocks, key) {
  const found = getBlock(blocks, key);
  // After paths and ids, a heading's page anchor; set leaves anchors out, as they move when a heading's text does.
  if (found.block || key.startsWith('/')) return found;
  return byAnchor(blocks, key) ?? (key.startsWith('#') ? { near: closest(key, anchorKeys(blocks)) } : found);
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length < 2) throw new UsageError('give a file ("-" for stdin) and one or more block paths or ids');
  const [file, ...keys] = files;
  if (keys.includes('')) throw new UsageError('give a block path or id');
  if (opts.path && opts.format !== undefined) throw new UsageError('--path prints a path, so it takes no --format');
  const format = opts.format ?? 'json';
  const binary = binaryRefusal(format, 'get');
  if (binary) throw new UsageError(binary);
  if (!FORMATS.includes(format)) throw new UsageError(`--format must be json, markdown, text or html, csv for a table, or another format render prints: ${orList(OTHERS)}, not "${shown(format)}"`);
  if (file === '-' && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const input = await load(file, io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  if (!isRenderable(input.doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  const blocks = Array.isArray(input.doc) ? input.doc : input.doc.blocks;
  const found = [];
  for (const key of keys) {
    const hit = findKey(blocks, key);
    if (hit.block) { found.push(hit); continue; }
    const what = key.startsWith('/') ? 'no block at' : key.startsWith('#') ? 'no heading with anchor' : 'no block with id';
    io.stderr(`${input.name}: ${what} ${shown(key)}${hit.near === undefined ? '' : `\nDid you mean ${shown(hit.near)}?`}\n`);
  }
  if (found.length === 0) return 1;
  const flat = format === 'csv' && found.find((f) => !isTabular(f.block));
  if (flat) throw new UsageError(`--format csv prints a table or sheet, and ${flat.path} is ${flat.block?.type ?? 'not a block'}`);
  const out = await getText(found, { format, asPath: opts.path, several: keys.length > 1 });
  if (out.missing) return io.stderr(`portable-doc get: ${out.missing}\n`), 2;
  io.stdout(out.text);
  return found.length === keys.length ? 0 : 1;
}

export const readme = `## Get

\`\`\`console
$ npx portable-doc get guide.json /blocks/5/blocks/1 --format markdown
### On a Mac
$ npx portable-doc get guide.json instal
guide.json: no block with id instal
Did you mean install?
\`\`\`

One block, by the block path \`outline\`, \`find\`, \`links\` and \`diff\` print,
or by its id, nested blocks too: for a script or an agent that has the path
and wants the block without \`jq\`. Failing both, a heading by the page anchor
a link to it holds (\`#install\`, as \`render --heading-ids\` and
\`outline --markdown\` give it), for a person who has the page link. \`--format\` is \`json\` (the default, the
block as it is in the doc), \`markdown\`, \`text\` or \`html\`: the block as
\`render --format html\` writes a whole doc, React renderer, field and embed
blocks on, to paste into a page or a bug report; it needs
\`npm run react:build\` once, else exits 2 saying so. Exit 0 when the block is
there, 1 when it is not (naming the nearest path, id or anchor within two edits), 2 for
a usage error, an unreadable file, bad JSON or a file that is not a doc.
\`--path\` prints only the block's path and a newline (\`get guide.json '#install' --path\`), so a script
chains it into \`set\` or \`tree\` without parsing JSON; with \`--format\` it is a usage error.
Several keys (\`get guide.json intro '#setup' /blocks/4\`) print each block in key order, the doc read once:
JSON as a list, \`--path\` a line each, other formats apart by a blank line; a key that names nothing
is named on stderr with its nearest, the rest still print, and the exit is 1.
\`--format csv\` prints a table or sheet block as CSV (\`get report.json sales --format csv > sales.csv\`):
its head, then each row, CRLF line ends, a text cell starting with \`=\`, \`+\`, \`-\` or \`@\` given a
leading \`'\` so a spreadsheet shows it, not runs it; any other block is a usage error, exit 2.
Any other format \`render --format\` prints (\`latex\`, \`asciidoc\`, \`slack\`, \`chunks\` and the rest, the
list read from the same formats table) prints the block as a doc of its own, as \`render\` writes a doc
holding only that block (\`get guide.json '#install' --format latex\`). \`docx\` is a file, so it is a
usage error naming \`render ... -o\`.`;
