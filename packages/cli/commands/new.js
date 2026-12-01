// SPDX-License-Identifier: Apache-2.0
// `portable-doc new`: write a small starter doc to try the other commands on.

import fs from 'node:fs';
import { UsageError, jsonText, parseArgs, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 0.5;
export const synopsis = '[file] [--title T]';
export const summary = 'write a starter doc that passes validate';
export const usage = `Usage: portable-doc new [file] [--title T] [--force]

Writes a small doc, { "title": ..., "blocks": [...] }, with a heading, a paragraph, a list and a
callout, that passes validate. With no file (or "-") it prints the doc to stdout.
  --title <text>   the doc's title and its heading (default "Untitled")
  --force          overwrite the file when it exists
Exit: 0 written, 2 usage error, a file that exists (without --force) or cannot be written.`;

const flags = { '--title': 'title=', '--force': 'force' };

/** The starter doc, its title and first heading set to `title`. */
export const starter = (title) => ({
  title,
  blocks: [
    { type: 'heading', level: 1, text: title },
    { type: 'paragraph', text: 'A PortableDoc is JSON: a title and a list of blocks. Edit this file, then preview it.' },
    {
      type: 'list',
      ordered: false,
      items: [
        [{ type: 'text', value: 'validate checks it against the schema' }],
        [{ type: 'text', value: 'render prints it as html, markdown or text' }],
        [{ type: 'text', value: 'types lists the other blocks you can add' }],
      ],
    },
    { type: 'callout', tone: 'info', title: 'Next', content: [{ type: 'text', value: 'Replace these blocks with your own.' }] },
  ],
});

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('new takes one file');
  const text = jsonText(starter(opts.title ?? 'Untitled'));
  const file = files[0];
  if (file === undefined || file === '-') return io.stdout(text), 0;
  try {
    fs.writeFileSync(file, text, { flag: opts.force ? 'w' : 'wx' });
  } catch (error) {
    const said = error?.code === 'EEXIST' ? 'already exists; --force overwrites it' : `cannot write: ${writeWords(error)}`;
    return io.stderr(`${shown(file)}: ${said}\n`), 2;
  }
  io.stdout(`${shown(file)}: written\n`);
  return 0;
}

export const readme = `## New

\`\`\`console
$ npx portable-doc new notes.json --title "Harbour notes"
notes.json: written
$ npx portable-doc new > notes.json
\`\`\`

Writes a small starter doc, \`{ "title": ..., "blocks": [...] }\`, with a
heading, a paragraph, a list and a callout, as pretty JSON that \`validate\`
accepts. \`--title\` sets the doc's title and its heading (default
\`Untitled\`). With no file, or \`-\`, it prints the doc to stdout. A file that
already exists is left as it is and the exit is 2, naming it; \`--force\`
overwrites it. A file that cannot be written is exit 2 as well.`;
