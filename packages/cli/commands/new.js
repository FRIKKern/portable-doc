// SPDX-License-Identifier: Apache-2.0
// `portable-doc new`: a small starter doc that passes validate, to try the other commands on.

import fs from 'node:fs';
import { UsageError, jsonText, parseArgs, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 0.5;
export const synopsis = '[file] [--title T] [--force]';
export const summary = 'write a starter doc that passes validate';
export const usage = `Usage: portable-doc new [file] [--title T] [--force]

Writes a small doc, { title, blocks }, with a heading, a paragraph, a list and a
callout. It passes validate. With no file (or "-") it prints the doc.
  --title <T>   the doc's title and its heading (default "Untitled")
  --force       overwrite the file when it exists
Exit: 0 written, 2 usage error, the file exists, or it cannot be written.`;

const flags = { '--title': 'title=', '--force': 'force' };

/** The starter doc, titled `title`. */
export const starter = (title = 'Untitled') => ({
  title,
  blocks: [
    { type: 'heading', level: 1, text: title },
    { type: 'paragraph', content: [{ type: 'text', value: 'A PortableDoc doc is JSON: a title and a list of blocks.' }] },
    {
      type: 'list',
      ordered: false,
      items: [
        [{ type: 'text', value: 'Check it with portable-doc validate.' }],
        [{ type: 'text', value: 'See it with portable-doc preview.' }],
      ],
    },
    { type: 'callout', tone: 'info', content: [{ type: 'text', value: 'Edit any block, then validate again.' }] },
  ],
});

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('new takes one file');
  const text = jsonText(starter(opts.title));
  const output = files[0] === '-' ? undefined : files[0];
  if (output === undefined) return io.stdout(text), 0;
  try {
    fs.writeFileSync(output, text, { flag: opts.force ? 'w' : 'wx' });
  } catch (error) {
    if (error?.code === 'EEXIST') return io.stderr(`${shown(output)}: exists; give --force to overwrite it\n`), 2;
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  return 0;
}

export const readme = `## New

\`\`\`console
$ npx portable-doc new notes.json --title "My notes"
\`\`\`

Writes a small doc, \`{ title, blocks }\`, with a heading, a paragraph, a list
and a callout, to try the other commands on. It passes \`validate\`. \`--title\`
sets the title and the heading (default \`Untitled\`). With no file, or \`-\`,
it prints the doc. It refuses a file that exists (exit 2, naming it) unless
\`--force\`.`;
