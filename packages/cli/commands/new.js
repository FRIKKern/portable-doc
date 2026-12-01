// SPDX-License-Identifier: Apache-2.0
// `portable-doc new`: write a small starter doc that passes validate, to try the other commands on.

import fs from 'node:fs';
import { UsageError, parseArgs, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 10;
export const synopsis = '[file] [--title T] [--force]';
export const summary = 'write a starter doc that passes validate';
export const usage = `Usage: portable-doc new [file] [--title T] [--force]

Writes a small doc, { "title", "blocks" }, with a heading, a paragraph, a list and a callout.
It passes validate. With no file, or "-", it goes to stdout.
  --title <text>   the doc's title and its heading (default: Untitled)
  --force          replace a file that is already there
Exit: 0 written, 2 usage error, a file that is already there (without --force), or one that cannot be written.`;

const flags = { '--title': 'title=', '--force': 'force' };

const text = (value) => [{ type: 'text', value }];

/** The starter doc, titled `title`. */
export const starter = (title) => ({
  title,
  blocks: [
    { type: 'heading', level: 1, content: text(title) },
    { type: 'paragraph', content: text('A PortableDoc is JSON: a list of blocks, each with a type. Edit this file, then run portable-doc validate on it.') },
    { type: 'list', items: [text('Change this heading and paragraph.'), text('Add a block: portable-doc types lists them all.'), text('See it rendered: portable-doc preview.')] },
    { type: 'callout', tone: 'info', title: 'Tip', content: text('portable-doc help <command> explains any command.') },
  ],
});

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('new takes one file');
  const file = files[0] ?? '-';
  const doc = `${JSON.stringify(starter(opts.title ?? 'Untitled'), null, 2)}\n`;
  if (file === '-') return io.stdout(doc), 0;
  try {
    // "wx" fails when the file is there, so a check and a write cannot race.
    fs.writeFileSync(file, doc, { flag: opts.force ? 'w' : 'wx' });
  } catch (error) {
    if (error?.code === 'EEXIST') return io.stderr(`${shown(file)}: already there; --force replaces it\n`), 2;
    return io.stderr(`${shown(file)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stderr(`wrote ${shown(file)}\n`);
  return 0;
}

export const readme = `## New

\`\`\`console
$ npx portable-doc new notes.json --title "Trip notes"
wrote notes.json
$ npx portable-doc validate notes.json
notes.json: ok
\`\`\`

Writes a small starter doc, \`{ "title", "blocks" }\`, with a heading, a
paragraph, a list and a callout, so a first try of the other commands has a
doc to work on. It passes \`validate\`. \`--title\` sets the title and the
heading (default \`Untitled\`). With no file, or \`-\`, the doc goes to stdout.
A file that is already there is left as it is, with exit 2, unless
\`--force\` is given.`;
