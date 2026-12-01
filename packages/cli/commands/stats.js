// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats`: how big a doc is: its blocks by type, words, headings, links, images and reading time.

import { isFolder, jsonFiles } from '../check.js';
import { UsageError, jsonText, load, parseArgs } from '../shared.js';
import { shown } from '../words.js';
import { byName, minutes, stats } from '../stats-count.js';

// The counting lives in ../stats-count.js, free of Node, so the playground shows the same numbers.
export { markHref, stats } from '../stats-count.js';

export const order = 7.5;
export const synopsis = '[file...]';
export const summary = "count a doc's blocks by type, words, headings, links and reading time";
export const usage = `Usage: portable-doc stats [file...] [--json]

One line per doc: its blocks by type (nested ones too), the words in its plain text,
its headings, links and images, and a reading time at 230 words a minute.
A folder stands for every .json file under it; more than one doc adds a total line.
  --json   print the same as JSON: one doc's object, or { docs, total }
Exit: 0 counted, 2 usage error, unreadable file or bad JSON.`;

const flags = { '--json': 'json' };

/** The sum of `list`'s counts, with the number of docs. */
function total(list) {
  const types = Object.create(null); // no prototype: a block type may be named __proto__
  const sum = { docs: list.length, blocks: 0, types, words: 0, headings: 0, links: 0, images: 0 };
  for (const s of list) {
    for (const k of ['blocks', 'words', 'headings', 'links', 'images']) sum[k] += s[k];
    for (const [type, n] of Object.entries(s.types)) types[type] = (Object.hasOwn(types, type) ? types[type] : 0) + n;
  }
  return { ...sum, types: byName(types), minutes: minutes(sum.words) };
}

const counted = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const byType = (types) => {
  const list = Object.entries(types).map(([type, n]) => `${shown(type)} ${n}`);
  return list.length ? ` (${list.join(', ')})` : '';
};
const line = (name, s) =>
  `${name}: ${s.docs === undefined ? '' : `${counted(s.docs, 'doc')}, `}${counted(s.blocks, 'block')}${byType(s.types)}, ${counted(s.words, 'word')}, ${counted(s.headings, 'heading')}, ${counted(s.links, 'link')}, ${counted(s.images, 'image')}, ${s.minutes} min read\n`;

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
    } else docs.push({ file: input.name, ...stats(input.doc) });
  }
  const read = docs.filter((d) => !d.error);
  if (one) {
    if (failed) return 2;
    io.stdout(opts.json ? jsonText(docs[0]) : line(docs[0].file, docs[0]));
    return 0;
  }
  if (opts.json) io.stdout(jsonText({ docs, total: total(read) }));
  else io.stdout(read.map((d) => line(d.file, d)).join('') + line('total', total(read)));
  return failed ? 2 : 0;
}

export const readme = `## Stats

\`\`\`console
$ npx portable-doc stats notes.json
notes.json: 4 blocks (callout 1, heading 1, paragraph 2), 12 words, 1 heading, 1 link, 0 images, 1 min read
\`\`\`

How big a doc is: its blocks by type, nested ones too (in a section, a
callout's body, a tab), the words in its plain text as \`render --format text\`
prints it, its headings, links and image blocks, and a reading time at 230
words a minute, rounded up. Give a folder, or more than one file, and each
doc gets its line, then a \`total\` line. \`--json\` prints one doc as
\`{ file, blocks, types, words, headings, links, images, minutes }\`, and more
than one as \`{ docs, total }\`. An unreadable file or bad JSON exits 2.`;
