// SPDX-License-Identifier: Apache-2.0
// `portable-doc new`: write a small starter doc, so a first-time user has a doc to try the other commands on.

import fs from 'node:fs';
import { UsageError, jsonText, parseArgs, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 0.5;
export const synopsis = '[file] [--title T] [--force]';
export const summary = 'write a starter doc to try the other commands on';
export const usage = `Usage: portable-doc new [file] [--title T] [--force]

Writes a small valid doc { title, blocks }: a heading, a paragraph, a list and a callout.
No file, or "-", prints it to stdout.
  --title T   the doc's title and heading (default "My first doc")
  --force     overwrite a file that already exists
Exit: 0 written, 2 usage error, the file already exists (without --force) or cannot be written.`;

const flags = { '--title': 'title=', '--force': 'force' };

/** The starter doc, titled `title`. */
export const starter = (title = 'My first doc') => ({
  title,
  blocks: [
    { type: 'heading', level: 1, text: title },
    { type: 'paragraph', content: [{ type: 'text', value: 'This is a PortableDoc: blocks of content kept as JSON. Edit this file, then preview it.' }] },
    {
      type: 'list',
      ordered: false,
      items: [
        [{ type: 'text', value: 'validate checks it against the schema' }],
        [{ type: 'text', value: 'render prints it as html, markdown or text' }],
        [{ type: 'text', value: 'preview shows it in a browser as you edit' }],
      ],
    },
    { type: 'callout', tone: 'info', title: 'Next', content: [{ type: 'text', value: 'Run portable-doc types to see every block type you can add.' }] },
  ],
});

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('give one file at most');
  const text = jsonText(starter(opts.title));
  const file = files[0];
  if (file === undefined || file === '-') return io.stdout(text), 0;
  try {
    // "wx" refuses a file that exists, in the same step as the write.
    fs.writeFileSync(file, text, { flag: opts.force ? 'w' : 'wx' });
  } catch (error) {
    if (error?.code === 'EEXIST') return io.stderr(`${shown(file)}: already exists; --force overwrites it\n`), 2;
    return io.stderr(`${shown(file)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stdout(`wrote ${shown(file)}\n`);
  return 0;
}

export const readme = `## New

\`\`\`console
$ npx portable-doc new notes.json --title "Harbour notes"
wrote notes.json
$ npx portable-doc preview notes.json
\`\`\`

Writes a small doc that passes \`validate\`: \`{ title, blocks }\` with a
heading, a paragraph, a list and a callout. \`--title\` sets the title and the
heading (default "My first doc"). With no file, or \`-\`, it prints the doc to
stdout. A file that already exists is left as it is and exits 2, naming it;
\`--force\` overwrites it. A file that cannot be written exits 2.`;
