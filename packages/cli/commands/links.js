// SPDX-License-Identifier: Apache-2.0
// `portable-doc links`: every address a doc holds, with its words and the block path it sits in.

import { isFolder, jsonFiles } from '../check.js';
import { UsageError, jsonText, load, parseArgs } from '../shared.js';
import { links } from '../walk.js';
import { shown } from '../words.js';

// links(blocks) is pure and lives in ../walk.js, so the playground imports it too.
export { links };

export const order = 8.5;
export const synopsis = '[file...]';
export const summary = 'list every link in a doc with its words and block path';
export const usage = `Usage: portable-doc links [file...] [--json]

Each address in a doc, nested blocks too: inline links (link marks and link nodes),
and the href, src, poster and url of blocks such as image, video and a card's action.
One line each: the address, its words and the block path it sits in.
A folder stands for every .json file under it; each doc's links are listed under its name.
  --json   print the links as a JSON list of { href, text, path }; more than one doc as a list of { file, links }
Exit: 0 listed (a doc without links says so), 2 usage error, unreadable file or bad JSON.`;

const flags = { '--json': 'json' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

const line = (indent) => (l) => `${indent}${l.href === '' ? '(no address)' : shown(l.href)}  ${l.text === '' ? '(no text)' : shown(l.text)}  ${shown(l.path)}\n`;
const listed = (d) => (d.links.length ? `${d.file}:\n${d.links.map(line('  ')).join('')}` : `${d.file}: no links\n`);

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const one = inputs.length === 1 && !files.some((f) => f !== '-' && isFolder(f));
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    const input = await load(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      docs.push({ file: input.name, error: input.failure });
      continue;
    }
    const doc = input.doc;
    docs.push({ file: input.name, links: links(Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []) });
  }
  if (one) {
    if (failed) return 2;
    const d = docs[0];
    io.stdout(opts.json ? jsonText(d.links) : d.links.length ? d.links.map(line('')).join('') : `${d.file}: no links\n`);
    return 0;
  }
  io.stdout(opts.json ? jsonText(docs) : docs.filter((d) => !d.error).map(listed).join(''));
  return failed ? 2 : 0;
}

export const readme = `## Links

\`\`\`console
$ npx portable-doc links notes.json
https://example.com/tides  tide tables  /blocks/1
/img/harbour.jpg  The harbour at dawn  /blocks/2
https://example.com/fuel  Fuel dock  /blocks/3/slots/body/0
\`\`\`

Every address a doc holds, nested blocks too (in a section, a callout's body,
a card), so you can check them before publishing: inline links, as a link
mark or a link node, and the \`href\`, \`src\`, \`poster\` and \`url\` of blocks
such as an image, a video or a card's action. Each line is the address, its
words (the link text, or an image's alt, an action's label) and the block path
it sits in. \`--json\` prints a list of \`{ href, text, path }\`. Give a folder,
or more than one file, and each doc's links are listed under its name (\`--json\`:
a list of \`{ file, links }\`). A doc without links prints \`<file>: no links\`
and exits 0; an unreadable file or bad JSON exits 2.`;
