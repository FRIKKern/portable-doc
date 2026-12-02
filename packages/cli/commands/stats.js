// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats`: how big a doc is: its blocks by type, words, headings, links, images and reading time.

import { docsAndNotes, isFolder } from '../check.js';
import { csvRow } from '../csv.js';
import { byName, minutes, stats } from '../doc-stats.js';
import { readability } from '../readability.js';
import { sectionStats } from '../section-stats.js';
import { statsTable } from '../stats-markdown.js';
import { UsageError, jsonText, load, parseArgs } from '../shared.js';
import { shown } from '../words.js';

// The counting lives in doc-stats.js, with no file access, so the playground bundles the same code.
export { stats };

export const order = 7.5;
export const synopsis = '[file...]';
export const summary = "count a doc's blocks by type, words, headings, links and reading time";
export const usage = `Usage: portable-doc stats [file...] [--sections] [--readability] [--top N] [--json | --csv | --markdown]

One line per doc: its blocks by type (nested ones too), the words in its plain text,
its headings, links and images, and a reading time at 230 words a minute.
A folder stands for every .json doc and .md or .markdown note under it; more than one doc adds a total line.
A note is read as import reads it, so block paths in the output are its imported doc's.
  --sections   after each doc's line, one line per top-level section: words, minutes, blocks
  --readability  add the prose's sentences, words a sentence on average, the longest sentence
               (its words and block path) and a reading ease score: Flesch for English (meta.lang
               absent or en), else LIX; code, terminal, tables and equations are left out
  --top N      only the N docs with the most words, most first (ties by file name):
               file, words, minutes and blocks, then the total line of every doc
  --json       print the same as JSON: one doc's object, or { docs, total }; with --top, { top, total }
  --csv        print a header row, then one row per doc: file, words, minutes, blocks, headings,
               links, images; a total row when more than one doc (not with --json or --sections)
  --markdown   print the same counts as a Markdown table, a bold Total row for more than one doc;
               with --sections, each doc's sections as indented rows under it (not with --json or --csv)
Exit: 0 counted, 2 usage error, unreadable file or bad JSON.`;

export const flags = { '--csv': 'csv', '--json': 'json', '--markdown': 'markdown', '--readability': 'readability', '--sections': 'sections', '--top': 'top=' };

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
/** A readability (from --readability) as words at the end of a line; '' without one. */
const readable = (r) =>
  !r
    ? ''
    : r.sentences === 0
      ? `, 0 sentences, no ${r.measure} score`
      : `, ${counted(r.sentences, 'sentence')}, ${r.averageWords} words a sentence, longest ${r.longestWords} at ${shown(r.longestPath)}, ${r.measure} ${r.score}`;
const byType = (types) => {
  const list = Object.entries(types).map(([type, n]) => `${shown(type)} ${n}`);
  return list.length ? ` (${list.join(', ')})` : '';
};
const line = (name, s) =>
  `${name}: ${s.docs === undefined ? '' : `${counted(s.docs, 'doc')}, `}${counted(s.blocks, 'block')}${byType(s.types)}, ${counted(s.words, 'word')}, ${counted(s.headings, 'heading')}, ${counted(s.links, 'link')}, ${counted(s.images, 'image')}, ${s.minutes} min read${readable(s.readability)}\n`;

const docBlocks = (doc) => (Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : []);
const sectionLine = (s) =>
  `  ${s.heading === null ? '(intro)' : s.heading === '' ? '(no text)' : shown(s.heading)}: ${counted(s.words, 'word')}, ${s.minutes} min read, ${counted(s.blocks, 'block')}${readable(s.readability)}\n`;
const lines = (d) => line(d.file, d) + (d.sections ? d.sections.map(sectionLine).join('') : '');
const topLine = (d) =>
  `${d.file}: ${counted(d.words, 'word')}, ${d.minutes} min read, ${counted(d.blocks, 'block')}${readable(d.readability)}\n` + (d.sections ? d.sections.map(sectionLine).join('') : '');
/** The `n` docs with the most words, most first; ties keep file-name order. */
const longest = (list, n) =>
  [...list].sort((a, b) => b.words - a.words || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0)).slice(0, n);
const COLUMNS = ['words', 'minutes', 'blocks', 'headings', 'links', 'images'];
const READABILITY = ['sentences', 'average_words', 'longest_words', 'longest_path', 'measure', 'score'];
// The readability cells of a CSV row: empty for the total row, which has none.
const readableCells = (r) => (r ? [r.sentences, r.averageWords, r.longestWords, r.longestPath ?? '', r.measure, r.score ?? ''] : READABILITY.map(() => ''));
const csvLine = (file, s, withReadability) => csvRow([file, ...COLUMNS.map((k) => s[k]), ...(withReadability ? readableCells(s.readability) : [])]);

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (opts.markdown && (opts.json || opts.csv)) throw new UsageError(`--markdown cannot be used with ${opts.json ? '--json' : '--csv'}`);
  if (opts.csv && (opts.json || opts.sections)) throw new UsageError(`--csv cannot be used with ${opts.json ? '--json' : '--sections'}`);
  if (opts.top !== undefined && !/^[1-9][0-9]*$/.test(opts.top)) throw new UsageError(`--top takes a whole number from 1, not ${shown(opts.top)}`);
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? docsAndNotes(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const one = inputs.length === 1 && !files.some((f) => f !== '-' && isFolder(f));
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    const input = await load(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      docs.push({ file: input.name, error: input.failure });
    } else {
      const doc = { file: input.name, ...stats(input.doc) };
      const lang = Array.isArray(input.doc) ? undefined : input.doc?.meta?.lang;
      if (opts.readability) doc.readability = readability(docBlocks(input.doc), lang);
      if (opts.sections) doc.sections = sectionStats(docBlocks(input.doc), opts.readability ? (blocks, at) => ({ readability: readability(blocks, lang, at) }) : undefined);
      docs.push(doc);
    }
  }
  const read = docs.filter((d) => !d.error);
  if (opts.markdown) {
    io.stdout(statsTable(opts.top === undefined ? read : longest(read, Number(opts.top)), docs.length > 1 ? total(read) : null, opts.readability));
    return failed ? 2 : 0;
  }
  if (opts.csv) {
    const rows = opts.top === undefined ? read : longest(read, Number(opts.top));
    let out = csvRow(['file', ...COLUMNS, ...(opts.readability ? READABILITY : [])]);
    for (const d of rows) out += csvLine(d.file, d, opts.readability);
    if (docs.length > 1) out += csvLine('total', total(read), opts.readability);
    io.stdout(out);
    return failed ? 2 : 0;
  }
  if (opts.top !== undefined) {
    const top = longest(read, Number(opts.top));
    io.stdout(opts.json ? jsonText({ top, total: total(read) }) : top.map(topLine).join('') + line('total', total(read)));
    return failed ? 2 : 0;
  }
  if (one) {
    if (failed) return 2;
    io.stdout(opts.json ? jsonText(docs[0]) : lines(docs[0]));
    return 0;
  }
  if (opts.json) io.stdout(jsonText({ docs, total: total(read) }));
  else io.stdout(read.map(lines).join('') + line('total', total(read)));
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
than one as \`{ docs, total }\`. \`--sections\` adds, under each doc's line, one
line per part cut at each top-level heading of the shallowest level present
(blocks before the first heading are the intro): the heading's text, its
words, reading minutes and blocks; in JSON each doc gains
\`sections: [{ heading, path, words, minutes, blocks }]\`, \`heading\` null
for the intro and \`path\` the part's first block, as \`/blocks/N\`.
\`--top N\` keeps only the N docs with the most words, most first, ties in
file-name order: one line each with its words, reading minutes and blocks
(its sections under it with \`--sections\`), then the \`total\` line of every
doc; in JSON, \`{ top, total }\`. N is a whole number from 1.
\`--csv\` prints, for a spreadsheet, a header row
\`file,words,minutes,blocks,headings,links,images\`, one row per doc in
file-name order (with \`--top\`, only the top docs) and, for more than one
doc, a \`total\` row of every doc; a file name holding a comma, quote or line
break is quoted as RFC 4180 says. It cannot go with \`--json\` or
\`--sections\`. \`--markdown\` prints the same rows as a Markdown table to paste
into a pull request or a wiki, under the header
\`| File | Words | Minutes | Blocks | Headings | Links | Images |\`, with a
bold \`**Total**\` row for more than one doc and, with \`--sections\`, each
doc's sections as indented rows under it; a \`|\` or line break in a file
name is escaped. It cannot go with \`--json\` or \`--csv\`.
\`--readability\` adds how hard the prose is to read: its sentences, the
words a sentence on average, the longest sentence in words with the path of
its block, and a reading ease score, Flesch for English (\`meta.lang\`
absent or \`en\`; higher is easier, syllables counted by vowel groups) and
LIX for any other language, which reads Norwegian, Swedish and Danish (lower
is easier). A sentence ends at \`.\`, \`!\`, \`?\` or \`…\` before a space, or at
a line break; headings are not sentences, and code, terminal, table and
equation blocks are left out. With \`--sections\` each section gets its own;
in JSON a doc and each section gain \`readability: { sentences, averageWords,
longestWords, longestPath, measure, score }\`, \`measure\` \`Flesch\` or
\`LIX\`, \`longestPath\` and \`score\` null with no sentence; \`--csv\` adds
the columns \`sentences,average_words,longest_words,longest_path,measure,score\`
and \`--markdown\` the columns Sentences, Words a sentence, Longest and Score.
An unreadable file or bad JSON exits 2 and gets no row.`;
