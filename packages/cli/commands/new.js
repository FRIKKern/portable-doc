// SPDX-License-Identifier: Apache-2.0
// `portable-doc new`: write a small starter doc that validates, to try the other commands on.

import fs from 'node:fs';
import { UsageError, jsonText, parseArgs, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 0.5;
export const synopsis = '[file] [--title T]';
export const summary = 'write a starter doc that validates, to a file or stdout';
export const usage = `Usage: portable-doc new [file] [--title T] [--force]

Writes a small doc { title, blocks }: a heading, a paragraph, a list and a callout. It passes
validate. With no file, or a file of -, the doc goes to stdout; else the file's name is printed.
  --title <T>   the doc's title and its first heading (default "My first doc")
  --force       replace a file that is already there
Exit: 0 written, 2 usage error, a file already there (without --force; it is left as it was)
or a file that cannot be written.`;

const flags = { '--title': 'title=', '--force': 'force' };

/** The starter doc, titled `title`. */
export const starter = (title) => ({
  title,
  blocks: [
    { type: 'heading', level: 1, text: title },
    { type: 'paragraph', content: [{ type: 'text', value: 'A PortableDoc is JSON: a title and a list of blocks. Edit this one and run ' }, { type: 'text', value: 'portable-doc validate', marks: [{ type: 'code' }] }, { type: 'text', value: ' on it.' }] },
    {
      type: 'list',
      ordered: false,
      items: [
        [{ type: 'text', value: 'preview it in a browser as you edit' }],
        [{ type: 'text', value: 'render it as html, markdown or text' }],
        [{ type: 'text', value: 'list the block types to add more' }],
      ],
    },
    { type: 'callout', tone: 'info', title: 'Next', content: [{ type: 'text', value: 'portable-doc help lists every command.' }] },
  ],
});

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('new takes one file');
  const title = opts.title ?? 'My first doc';
  const text = jsonText(starter(title));
  const file = files[0];
  if (file === undefined || file === '-') return io.stdout(text), 0;
  try {
    fs.writeFileSync(file, text, { flag: opts.force ? 'w' : 'wx' });
  } catch (error) {
    if (error?.code === 'EEXIST') return io.stderr(`${shown(file)}: already there (--force replaces it)\n`), 2;
    return io.stderr(`${shown(file)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stdout(`${shown(file)}\n`);
  return 0;
}

export const readme = `## New

\`\`\`console
$ npx portable-doc new hello.json --title "Hello"
hello.json
$ npx portable-doc validate hello.json
hello.json: ok
\`\`\`

Writes a small starter doc to try the other commands on: \`{ title, blocks }\`
with a heading, a paragraph, a list and a callout, which passes \`validate\`.
\`--title\` sets the title and the first heading (default \`My first doc\`).
With no file, or \`-\`, the doc goes to stdout. A file already there is left
as it was and the run exits 2, naming it, unless \`--force\`. Exit 2 also for a
usage error or a file that cannot be written.`;
