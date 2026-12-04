// SPDX-License-Identifier: Apache-2.0
// Writes the import formats table of packages/text/README.md, between its import-formats markers, from
// the format files (import-formats.js's table): each format's id, what it is, its endings, its file and
// whether the playground opens it. `node packages/cli/import-formats-readme.mjs` writes it. A pull
// request that adds a format file need not run it: the housekeeping job runs it on main, and
// import-formats-readme.test.mjs only fails when the table lists a format that has no file, or lists
// one other than its file says.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatFiles } from './import-format-files.js';
import { INPUT_FORMATS } from './import-formats.js';

export const FILE = new URL('../text/README.md', import.meta.url);
export const START = '<!-- import-formats:start -->';
export const END = '<!-- import-formats:end -->';
const NOTE = '<!-- Built from packages/text/formats/*.js and packages/cli/import-formats/*.js by `node packages/cli/import-formats-readme.mjs`; the housekeeping job keeps it current on main. -->';

const code = (s) => `\`${s}\``;
const text = fileURLToPath(new URL('../text/', import.meta.url));
// Each format's file, by id, as a path from packages/text (where the README is).
const FILES = new Map(formatFiles().map((url) => [path.basename(fileURLToPath(url), '.js'), path.relative(text, fileURLToPath(url)).split(path.sep).join('/')]));

/** A format's row of the table. */
export const row = (format) => {
  const ends = format.folder ? 'a folder' : format.ends.map((end) => code(`.${end}`)).join(', ');
  return `| ${code(format.id)} | ${format.name} | ${ends} | ${code(FILES.get(format.id) ?? `formats/${format.id}.js`)} | ${format.browser ? 'yes' : 'no'} |`;
};

/** The block for `rows`, markers included. */
export const block = (rows) => [START, NOTE, '', '| Id | Format | Endings | Its file | Playground opens it |', '|---|---|---|---|---|', ...rows.map(row), END].join('\n');

/** The README's text split around its block: { before, inside, after }. */
export function parts(text) {
  const count = (marker) => text.split(marker).length - 1;
  if (count(START) !== 1 || count(END) !== 1 || text.indexOf(START) > text.indexOf(END)) throw new Error(`packages/text/README.md needs one ${START} and, after it, one ${END}`);
  const a = text.indexOf(START);
  const z = text.indexOf(END) + END.length;
  return { before: text.slice(0, a), inside: text.slice(a, z), after: text.slice(z) };
}

/** The format ids a block's table lists, in order. */
export const listed = (inside) => [...inside.matchAll(/^\| `([a-z0-9-]+)` \|/gm)].map((m) => m[1]);

/** The README as the generator writes it today. */
export function readme(text = fs.readFileSync(FILE, 'utf8'), rows = INPUT_FORMATS) {
  const { before, after } = parts(text);
  return before + block(rows) + after;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  fs.writeFileSync(FILE, readme());
  console.log('wrote packages/text/README.md');
}
