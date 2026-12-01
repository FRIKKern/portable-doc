// SPDX-License-Identifier: Apache-2.0
// `portable-doc new`: write a small starter doc, one of each common block, to try the other commands on,
// or with --template a starter shaped for one job (templates.js).

import fs from 'node:fs';
import { UsageError, closest, jsonText, parseArgs, writeWords } from '../shared.js';
import { TEMPLATES, templateList } from '../templates.js';
import { shown } from '../words.js';

export const order = 1.2;
export const synopsis = '[file] [--title T] [--force]';
export const summary = 'write a starter doc that validates, to try the other commands on';
export const usage = `Usage: portable-doc new [file] [--title T] [--template NAME] [--force]

Writes a small doc, { "title", "blocks" } with a heading, a paragraph, a list and a
callout, to the file, or to stdout for no file or "-". The doc passes validate.
  --title <T>          the doc's title and its heading (default "Untitled")
  --template <NAME>    a starter shaped for the job: guide, changelog or meeting;
                       "list" prints the names with one line each
  --force              overwrite the file when it exists
Exit: 0 written, 2 usage error, unknown template (with the closest name), the file
exists (without --force) or cannot be written.`;

const flags = { '--title': 'title=', '--template': 'template=', '--force': 'force' };

const text = (value) => [{ type: 'text', value }];

/** The starter doc, titled `title`. */
export function starter(title = 'Untitled') {
  return {
    title,
    blocks: [
      { type: 'heading', level: 1, content: text(title) },
      { type: 'paragraph', content: text('A PortableDoc is JSON: a title and a list of blocks. Edit this file, then preview it.') },
      { type: 'list', ordered: false, items: [text('validate checks it'), text('render prints it as html, markdown or text'), text('preview serves it and reloads as you save')] },
      { type: 'callout', tone: 'info', content: text('Run portable-doc types to see every block type.') },
    ],
  };
}

/** The template `name`, titled `title`, or a UsageError naming the closest template. */
function shaped(name, title = 'Untitled') {
  if (Object.hasOwn(TEMPLATES, name)) return TEMPLATES[name].make(title);
  const near = closest(name, Object.keys(TEMPLATES));
  throw new UsageError(`unknown template ${shown(name)}${near === undefined ? '' : `\nDid you mean ${near}?`}`);
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('new takes one file');
  if (opts.template === 'list') return io.stdout(templateList()), 0;
  const output = files[0] === '-' ? undefined : files[0];
  const doc = jsonText(opts.template === undefined ? starter(opts.title) : shaped(opts.template, opts.title));
  if (output === undefined) return io.stdout(doc), 0;
  try {
    fs.writeFileSync(output, doc, { flag: opts.force ? 'w' : 'wx' });
  } catch (error) {
    if (error?.code === 'EEXIST') return io.stderr(`${shown(output)}: already exists; give --force to overwrite it\n`), 2;
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  return 0;
}

export const readme = `## New

\`\`\`console
$ npx portable-doc new my-doc.json --title "My doc"
\`\`\`

Writes a small doc to start from: \`{ "title", "blocks" }\` with a heading, a
paragraph, a list and a callout. It passes \`validate\`. With no file, or \`-\`,
it prints the doc. It refuses a file that exists, naming it and exiting 2, unless
\`--force\` is given.

\`\`\`console
$ npx portable-doc new notes.json --template meeting --title "Weekly"
\`\`\`

\`--template\` writes a starter shaped for the job instead: \`guide\` (intro,
contents, two sections with steps and a code block), \`changelog\` (a heading per
version with added and fixed lists) or \`meeting\` (date, attendees, agenda,
decisions and actions to check off). \`--template list\` prints the names. An
unknown name exits 2 with the closest one.`;
