// SPDX-License-Identifier: Apache-2.0
// Writes the render formats table of packages/text/README.md, between its writers markers, from the
// writer files (formats.js's table): each format's name, what it is, its ending, its file, its playground
// tab and whether MCP render writes it. `node packages/cli/writers-readme.mjs` writes it. A pull request
// that adds a writer file need not run it: the housekeeping job runs it on main, and
// writers-readme.test.mjs only fails when the table lists a format that has no file, or lists one other
// than its file says.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FORMATS } from './formats.js';
import { writerFileUrls } from './writer-files.js';

export const FILE = new URL('../text/README.md', import.meta.url);
export const START = '<!-- writers:start -->';
export const END = '<!-- writers:end -->';
const NOTE = '<!-- Built from packages/text/writers/*.js and packages/cli/render-formats/*.js by `node packages/cli/writers-readme.mjs`; the housekeeping job keeps it current on main. -->';

const code = (s) => `\`${s}\``;
const text = fileURLToPath(new URL('../text/', import.meta.url));
// Each format's file, by name, as a path from packages/text (where the README is).
const FILES = new Map(writerFileUrls().map((url) => [path.basename(fileURLToPath(url), '.js'), path.relative(text, fileURLToPath(url)).split(path.sep).join('/')]));

/** A format's row of the table. */
export const row = (format) => {
  const ending = format.ending ?? format.file?.[0];
  return `| ${code(format.name)} | ${format.about.replace(/\|/g, '\\|')} | ${ending ? code(`.${ending}`) : ''} | ${code(FILES.get(format.name) ?? `writers/${format.name}.js`)} | ${format.label ?? 'no'} | ${format.mcp ? 'yes' : 'no'} |`;
};

/** The block for `rows`, markers included. */
export const block = (rows) => [START, NOTE, '', '| Format | What it writes | Ending | Its file | Playground tab | MCP render |', '|---|---|---|---|---|---|', ...rows.map(row), END].join('\n');

/** The README's text split around its block: { before, inside, after }. */
export function parts(text) {
  const count = (marker) => text.split(marker).length - 1;
  if (count(START) !== 1 || count(END) !== 1 || text.indexOf(START) > text.indexOf(END)) throw new Error(`packages/text/README.md needs one ${START} and, after it, one ${END}`);
  const a = text.indexOf(START);
  const z = text.indexOf(END) + END.length;
  return { before: text.slice(0, a), inside: text.slice(a, z), after: text.slice(z) };
}

/** The format names a block's table lists, in order. */
export const listed = (inside) => [...inside.matchAll(/^\| `([a-z0-9-]+)` \|/gm)].map((m) => m[1]);

/** The README as the generator writes it today. */
export function readme(text = fs.readFileSync(FILE, 'utf8'), rows = FORMATS) {
  const { before, after } = parts(text);
  return before + block(rows) + after;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  fs.writeFileSync(FILE, readme());
  console.log('wrote packages/text/README.md');
}
