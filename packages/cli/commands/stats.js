// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats`: how big a doc is: its blocks by type, words, headings, links, images and reading time.

import { toPlainText } from '@portable-doc/text';
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { isFolder, jsonFiles } from '../check.js';
import { UsageError, jsonText, load, parseArgs } from '../shared.js';
import { shown } from '../words.js';
import { eachBlock, isHeading } from './outline.js';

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

const WORDS_A_MINUTE = 230;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isLinkMark = (m) => m === 'link' || (isMap(m) && m.type === 'link');

/** A text leaf's link address ('' for a bare link mark), or null when no mark links it. */
export function markHref(n) {
  const m = Array.isArray(n.marks) ? n.marks.find(isLinkMark) : undefined;
  if (m === undefined) return null;
  const href = isMap(m) ? ((isMap(m.attrs) ? m.attrs.href : undefined) ?? m.href) : '';
  return typeof href === 'string' ? href : '';
}

/**
 * The links under `value`: each link node, and each run of neighbouring text leaves under one
 * link mark (one link, as the renderers draw it); a mark inside a link node adds none.
 */
function countLinks(value, inLink = false, depth = 0) {
  if (depth >= MAX_VALUE_DEPTH) return 0;
  if (Array.isArray(value)) {
    let n = 0;
    let previous = null;
    for (const x of value) {
      const href = isMap(x) && !inLink ? markHref(x) : null;
      if (href !== null && href !== previous) n++;
      previous = href;
      n += countLinks(x, inLink, depth + 1);
    }
    return n;
  }
  if (!isMap(value)) return 0;
  const link = value.type === 'link';
  let n = link && !inLink ? 1 : 0;
  for (const [k, v] of Object.entries(value)) if (k !== 'marks') n += countLinks(v, inLink || link, depth + 1);
  return n;
}

/** Words in `text`: runs between spaces that hold a letter or a digit, so a bullet or a dash is none. */
const wordCount = (text) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

const minutes = (words) => Math.ceil(words / WORDS_A_MINUTE);
const byName = (types) => Object.fromEntries(Object.entries(types).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** A doc's counts: { blocks, types, words, headings, links, images, minutes }; types sorted by name. */
export function stats(doc) {
  const blocks = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const types = Object.create(null); // no prototype: a block type may be named __proto__
  let count = 0;
  let headings = 0;
  let images = 0;
  eachBlock(blocks, (b) => {
    count++;
    types[b.type] = (Object.hasOwn(types, b.type) ? types[b.type] : 0) + 1;
    if (isHeading(b)) headings++;
    if (b.type === 'image') images++;
  });
  const words = wordCount(toPlainText(blocks));
  return { blocks: count, types: byName(types), words, headings, links: countLinks(blocks), images, minutes: minutes(words) };
}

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
