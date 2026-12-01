// SPDX-License-Identifier: Apache-2.0
// `portable-doc get`: print one block, found by its block path or its id, as JSON, Markdown, text or HTML.

import { toMarkdown, toPlainText } from '@portable-doc/text';
import { UsageError, closest, isRenderable, jsonText, load, parseArgs, renderHtml } from '../shared.js';
import { shown } from '../words.js';
import { eachBlock } from './outline.js';
import { anchorKeys, byAnchor } from '../anchor-key.js';

export const order = 7.7;
export const synopsis = '<file> <path-or-id>';
export const summary = 'print one block, by its block path or id, as JSON, Markdown, text or HTML';
export const usage = `Usage: portable-doc get <file> <path-or-id> [--format json|markdown|text|html | --path]

Prints the block at a block path, such as /blocks/3/blocks/1 as outline, links and diff print
them, or else the block whose id is the argument, or else the heading whose page anchor it is
(#install, as render --heading-ids links it). Nested blocks count. "-" reads stdin.
  --format <f>   json (the default), markdown, text or html (as render --format html writes it)
  --path         print only the block's path, such as /blocks/3/body/0, for a script to pass on
Exit: 0 printed, 1 no such block (names the nearest path, id or anchor), 2 usage error, unreadable file,
bad JSON, not a doc, or html asked for before @portable-doc/react is built.`;

const flags = { '--format': 'format=', '--path': 'path' };
const FORMATS = ['json', 'markdown', 'text', 'html'];

/** The block in `blocks` at block path `key`, else the first whose id is `key`: { block } or { near }, the closest path or id. */
export function getBlock(blocks, key) {
  const all = [];
  eachBlock(blocks, (block, path) => all.push({ block, path }));
  const hit = all.find((b) => b.path === key) ?? all.find((b) => typeof b.block.id === 'string' && b.block.id === key);
  if (hit) return { block: hit.block, path: hit.path };
  const names = key.startsWith('/') ? all.map((b) => b.path) : all.map((b) => b.block.id).filter((id) => typeof id === 'string' && id !== '');
  return { near: closest(key, names) };
}

const ended = (text) => (text.endsWith('\n') ? text : `${text}\n`);

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 2) throw new UsageError('give a file ("-" for stdin) and a block path or id');
  const [file, key] = files;
  if (key === '') throw new UsageError('give a block path or id');
  if (opts.path && opts.format !== undefined) throw new UsageError('--path prints a path, so it takes no --format');
  const format = opts.format ?? 'json';
  if (!FORMATS.includes(format)) throw new UsageError(`--format must be json, markdown, text or html, not "${shown(format)}"`);
  if (file === '-' && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const input = await load(file, io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  if (!isRenderable(input.doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  const blocks = Array.isArray(input.doc) ? input.doc : input.doc.blocks;
  let found = getBlock(blocks, key);
  // After paths and ids, a heading's page anchor; set leaves anchors out, as they move when a heading's text does.
  if (!found.block && !key.startsWith('/')) found = byAnchor(blocks, key) ?? (key.startsWith('#') ? { near: closest(key, anchorKeys(blocks)) } : found);
  if (!found.block) {
    const what = key.startsWith('/') ? 'no block at' : key.startsWith('#') ? 'no heading with anchor' : 'no block with id';
    return io.stderr(`${input.name}: ${what} ${shown(key)}${found.near === undefined ? '' : `\nDid you mean ${shown(found.near)}?`}\n`), 1;
  }
  if (opts.path) io.stdout(`${found.path}\n`);
  else if (format === 'html') {
    const r = await renderHtml([found.block]);
    if (r.missing) return io.stderr(`portable-doc get: ${r.missing}\n`), 2;
    io.stdout(r.html);
  } else if (format === 'json') io.stdout(jsonText(found.block));
  else io.stdout(ended(format === 'markdown' ? toMarkdown([found.block]) : toPlainText([found.block])));
  return 0;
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
chains it into \`set\` or \`tree\` without parsing JSON; with \`--format\` it is a usage error.`;
