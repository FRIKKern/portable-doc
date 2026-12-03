// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats`: how big a doc is: its blocks by type, words, headings, links, images and reading time.

import { budgetUse, peakOf } from '../budget.js';
import { limitsFor } from '../budget-paths.js';
import { docsAndNotes, isFolder } from '../check.js';
import { readConfig } from '../config.js';
import { csvRow } from '../csv.js';
import { byName, minutes, stats } from '../doc-stats.js';
import { readability } from '../readability.js';
import { sectionStats } from '../section-stats.js';
import { folderLines, folderSince, folderStats, folderTable } from '../stats-by-folder.js';
import { statsTable } from '../stats-markdown.js';
import { authorLines, authorRows, statsAuthors } from '../stats-authors.js';
import { sinceLines, sinceTable, statsSince } from '../stats-since.js';
import { UsageError, jsonText, load, number, parseArgs } from '../shared.js';
import { shown } from '../words.js';

// The counting lives in doc-stats.js, with no file access, so the playground bundles the same code.
export { stats };

export const order = 7.5;
export const synopsis = '[file...]';
export const summary = "count a doc's blocks by type, words, headings, links and reading time";
export const usage = `Usage: portable-doc stats [file...] [--sections] [--readability] [--top N] [--near percent] [--since ref [--all]] [--authors [--by-doc] [--emails]] [--by folder [--depth N]] [--no-config] [--json | --csv | --markdown]

One line per doc: its blocks by type (nested ones too), the words in its plain text,
its headings, links and images, and a reading time at 230 words a minute.
A folder stands for every .json doc and .md or .markdown note under it; more than one doc adds a total line.
A note is read as import reads it, so block paths in the output are its imported doc's.
  --sections   after each doc's line, one line per top-level section: words, minutes, blocks
  --readability  add the prose's sentences, words a sentence on average, the longest sentence
               (its words and block path) and a reading ease score: Flesch for English (meta.lang
               absent or en), else LIX; code, terminal, tables and equations are left out
  --near percent  only the docs at or over this percent (90 when no number follows) of the size
               budget in portable-doc.json, as check counts it, highest first: words, minutes and
               each section's; text or --json { near, docs: [{ file, percent, budget }] } only
  --no-config  leave portable-doc.json out: no budget percents
  --top N      only the N docs with the most words, most first (ties by file name):
               file, words, minutes and blocks, then the total line of every doc
  --since ref  each doc's words, headings, links and images at that git commit and now, with the
               difference, then a total line; a doc renamed since (git's rename detection) is compared
               under its new name; docs added and removed are named; --json { since, docs: [{ file,
               was, then, now, delta }], total }, --markdown a table for release notes (not with
               --csv, --sections, --readability, --top or --near; up to 10000 docs a side)
  --all        with --since, list the docs that did not change too
  --authors    who wrote how much: each doc's top-level blocks are blamed as blame blames them and each
               block's words go to its last commit's author (git's author name), so a reformat-only
               commit gives nothing; one line per author, most words first: words, blocks and the
               docs where they hold the most; --json [{ author, words, blocks, docs }]; a doc no
               commit holds is left out; over 2000 docs, 500 commits a doc or 32 MiB a version stops
  --by-doc     with --authors, then one line per doc: its top author and their words of the doc's;
               --json { authors, docs: [{ file, author, words, total }] }
  --emails     with --authors, each author's email addresses too, --json as emails: [...]
  --by folder  one line per folder instead of per doc: its docs, words, headings, links, images and
               minutes, most words first, then a total line; a doc counts under its folder --depth
               levels below the folder given that holds it (a doc higher up, under its own folder);
               --json { by, depth, folders: [{ folder, docs, words, minutes, headings, links, images }],
               total }, --markdown a table; with --since each folder's then, now and delta, --json
               folders: [{ folder, then, now, delta }]; with --authors each folder's top author by words,
               --json author: { name, words } (not with --csv, --sections, --readability, --top or --near)
  --depth N    with --by folder, how many folder levels under each folder given to group by (default 1)
  --json       print the same as JSON: one doc's object, or { docs, total }; with --top, { top, total }
  --csv        print a header row, then one row per doc: file, words, minutes, blocks, headings,
               links, images; a total row when more than one doc (not with --json or --sections)
  --markdown   print the same counts as a Markdown table, a bold Total row for more than one doc;
               with --sections, each doc's sections as indented rows under it (not with --json or --csv)
With a budget in portable-doc.json (as check reads it, paths folders included), each doc and section
shows the percent of its limits it uses (budget words 95%, minutes 41%), --json as budget: { words,
minutes, sections }, --csv as budget_words and budget_minutes; with no budget, nothing is added.
Exit: 0 counted, 2 usage error, unreadable file or bad JSON, or with --since or --authors not in a git repository or no such commit.`;

export const flags = { '--csv': 'csv', '--json': 'json', '--markdown': 'markdown', '--readability': 'readability', '--sections': 'sections', '--top': 'top=', '--near': 'near=', '--no-config': 'noConfig', '--since': 'since=', '--all': 'all', '--authors': 'authors', '--by-doc': 'byDoc', '--emails': 'emails', '--by': 'by=', '--depth': 'depth=' };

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
/** A budget use ({ words, minutes }, percents) as words: 'words 95%, minutes 41%'; '' with neither. */
const percents = (b) => [b.words === null ? '' : `words ${b.words}%`, b.minutes === null ? '' : `minutes ${b.minutes}%`].filter(Boolean).join(', ');
const budgeted = (b) => (b && percents(b) ? `, budget ${percents(b)}` : '');
const line = (name, s) =>
  `${name}: ${s.docs === undefined ? '' : `${counted(s.docs, 'doc')}, `}${counted(s.blocks, 'block')}${byType(s.types)}, ${counted(s.words, 'word')}, ${counted(s.headings, 'heading')}, ${counted(s.links, 'link')}, ${counted(s.images, 'image')}, ${s.minutes} min read${readable(s.readability)}${budgeted(s.budget)}\n`;

const docBlocks = (doc) => (Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : []);
const headingOf = (s) => (s.heading === null ? '(intro)' : s.heading === '' ? '(no text)' : shown(s.heading));
// A section's budget percents, found by its path in its doc's budget.sections.
const sectionBudget = (d, s) => d.budget?.sections.find((b) => b.path === s.path);
const sectionLines = (d) =>
  (d.sections ?? []).map((s) => `  ${headingOf(s)}: ${counted(s.words, 'word')}, ${s.minutes} min read, ${counted(s.blocks, 'block')}${readable(s.readability)}${budgeted(sectionBudget(d, s))}\n`).join('');
const lines = (d) => line(d.file, d) + sectionLines(d);
const topLine = (d) =>
  `${d.file}: ${counted(d.words, 'word')}, ${d.minutes} min read, ${counted(d.blocks, 'block')}${readable(d.readability)}${budgeted(d.budget)}\n` + sectionLines(d);
/** A doc's highest budget percent: its own words and minutes and each section's; -1 with no budget. */
const peak = (d) => (d.budget ? (d.budget.sections ?? []).reduce((m, s) => Math.max(m, peakOf(s)), peakOf(d.budget)) : -1);
/** The docs at or over `near` percent of their budget, highest first (ties by file name). */
const nearList = (list, near) =>
  list.filter((d) => peak(d) >= near).sort((a, b) => peak(b) - peak(a) || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
// --near's text: the doc's highest percent and its own, then each section at or over `near`.
const nearLines = (d, near) =>
  `${d.file}: ${peak(d)}% of its budget${percents(d.budget) ? `: ${percents(d.budget)}` : ''}\n` +
  d.budget.sections.filter((b) => peakOf(b) >= near).map((b) => `  ${headingOf(b)} at ${b.path}: ${percents(b)}\n`).join('');
/** The `n` docs with the most words, most first; ties keep file-name order. */
const longest = (list, n) =>
  [...list].sort((a, b) => b.words - a.words || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0)).slice(0, n);
const COLUMNS = ['words', 'minutes', 'blocks', 'headings', 'links', 'images'];
const READABILITY = ['sentences', 'average_words', 'longest_words', 'longest_path', 'measure', 'score'];
// The readability cells of a CSV row: empty for the total row, which has none.
const readableCells = (r) => (r ? [r.sentences, r.averageWords, r.longestWords, r.longestPath ?? '', r.measure, r.score ?? ''] : READABILITY.map(() => ''));
const csvLine = (file, s, withReadability, withBudget) =>
  csvRow([file, ...COLUMNS.map((k) => s[k]), ...(withReadability ? readableCells(s.readability) : []), ...(withBudget ? [s.budget?.words ?? '', s.budget?.minutes ?? ''] : [])]);

// --since: each doc then and now, as text, JSON or a Markdown table.
async function runSince(files, opts, io) {
  const other = ['csv', 'sections', 'readability', 'top', 'near'].find((k) => opts[k] !== undefined && opts[k] !== false);
  if (other) throw new UsageError(`--since cannot be used with --${other}`);
  if (!files.length || files.includes('-')) throw new UsageError('--since reads files and folders, not stdin: give one');
  const inputs = files.flatMap((f) => (isFolder(f) ? docsAndNotes(f) : [f]));
  const result = await statsSince(opts.since, files, inputs, io, opts.all);
  if (result.error) {
    io.stderr(`${result.error}\n`);
    return 2;
  }
  const { rows, total } = result;
  io.stdout(opts.json ? jsonText({ since: opts.since, docs: rows, total }) : opts.markdown ? sinceTable(result) : sinceLines(result, opts.since));
  return result.failed ? 2 : 0;
}

// --authors: the words of each block, summed to the author who last changed it.
function runAuthors(files, opts, io) {
  const other = ['csv', 'markdown', 'sections', 'readability', 'top', 'near', 'since'].find((k) => opts[k] !== undefined && opts[k] !== false);
  if (other) throw new UsageError(`--authors cannot be used with --${other}`);
  if (!files.length || files.includes('-')) throw new UsageError('--authors reads files and folders in a git repository, not stdin: give one');
  const result = statsAuthors(files, io);
  if (result.error) {
    io.stderr(`${result.error}\n`);
    return 2;
  }
  const rows = authorRows(result.authors, opts.emails);
  if (!opts.json) io.stdout(authorLines(result, opts));
  else io.stdout(jsonText(opts.byDoc ? { authors: rows, docs: result.docs } : rows));
  return 0;
}

// --by folder: the counts summed per folder, now, then and now (--since) or with each folder's top author (--authors).
async function runByFolder(files, opts, io) {
  if (opts.by !== 'folder') throw new UsageError(`--by takes folder, not "${shown(opts.by)}"`);
  const other = ['csv', 'sections', 'readability', 'top', 'near', 'all', 'byDoc', 'emails'].find((k) => opts[k] !== undefined && opts[k] !== false);
  if (other) throw new UsageError(`--by cannot be used with --${other === 'byDoc' ? 'by-doc' : other}`);
  if (opts.authors && opts.since !== undefined) throw new UsageError('--authors cannot be used with --since');
  if (!files.length || files.includes('-')) throw new UsageError('--by reads files and folders, not stdin: give one');
  const depth = number('--depth', opts.depth, { max: 20, fallback: 1 });
  const roots = files.filter((f) => isFolder(f));
  const inputs = files.flatMap((f) => (isFolder(f) ? docsAndNotes(f) : [f]));
  let result;
  if (opts.since !== undefined) {
    const since = await statsSince(opts.since, files, inputs, io, true);
    if (since.error) {
      io.stderr(`${since.error}\n`);
      return 2;
    }
    result = { ...folderSince(since, roots, depth), failed: since.failed };
  } else {
    let lists;
    if (opts.authors) {
      const authors = statsAuthors(files, io);
      if (authors.error) {
        io.stderr(`${authors.error}\n`);
        return 2;
      }
      lists = authors.lists;
    }
    const read = [];
    let failed = false;
    for (const file of inputs) {
      const input = await load(file, io, { markdown: true });
      if (input.failure) {
        failed = true;
        io.stderr(`${input.name}: ${input.failure.message}\n`);
      } else read.push({ file: input.name, ...stats(input.doc) });
    }
    result = { ...folderStats(read, roots, depth, lists), failed };
  }
  const { folders, total } = result;
  const since = opts.since !== undefined;
  io.stdout(opts.json ? jsonText({ ...(since ? { since: opts.since } : {}), by: 'folder', depth, folders, total }) : opts.markdown ? folderTable(result, since) : folderLines(result, since));
  return result.failed ? 2 : 0;
}

export async function run(args, io) {
  // A bare --near (no number after it) is --near 90; after -- it is a file name.
  const end = args.includes('--') ? args.indexOf('--') : args.length;
  const given = args.map((a, i) => (i < end && a === '--near' && !/^[0-9]/.test(args[i + 1] ?? '') ? '--near=90' : a));
  const { files, opts } = parseArgs(flags, given);
  if (opts.markdown && (opts.json || opts.csv)) throw new UsageError(`--markdown cannot be used with ${opts.json ? '--json' : '--csv'}`);
  if (opts.csv && (opts.json || opts.sections)) throw new UsageError(`--csv cannot be used with ${opts.json ? '--json' : '--sections'}`);
  const top = number('--top', opts.top);
  if (opts.all && opts.since === undefined) throw new UsageError('--all goes with --since <ref>');
  if (opts.depth !== undefined && opts.by === undefined) throw new UsageError('--depth goes with --by folder');
  if (opts.by !== undefined) return runByFolder(files, opts, io);
  if ((opts.byDoc || opts.emails) && !opts.authors) throw new UsageError(`${opts.byDoc ? '--by-doc' : '--emails'} goes with --authors`);
  if (opts.authors) return runAuthors(files, opts, io);
  if (opts.since !== undefined) return runSince(files, opts, io);
  const config = opts.noConfig ? null : readConfig();
  const near = number('--near', opts.near);
  if (near !== undefined) {
    const other = ['csv', 'markdown', 'top'].find((k) => opts[k] !== undefined);
    if (other) throw new UsageError(`--near cannot be used with --${other}`);
    if (!config?.budget) throw new UsageError(`--near needs a budget in portable-doc.json${opts.noConfig ? ', which --no-config leaves out' : ''}`);
  }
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
      const use = config?.budget ? budgetUse(input.doc, limitsFor(config.budget, config.dir, file)) : null;
      if (use) doc.budget = { words: use.words, minutes: use.minutes, ...(opts.sections || near !== undefined ? { sections: use.sections } : {}) };
      docs.push(doc);
    }
  }
  const read = docs.filter((d) => !d.error);
  if (near !== undefined) {
    const list = nearList(read, near);
    if (opts.json) io.stdout(jsonText({ near, docs: list.map((d) => ({ file: d.file, percent: peak(d), budget: d.budget })) }));
    else io.stdout(list.length ? list.map((d) => nearLines(d, near)).join('') : `no doc is at or over ${near}% of its budget\n`);
    return failed ? 2 : 0;
  }
  if (opts.markdown) {
    io.stdout(statsTable(opts.top === undefined ? read : longest(read, top), docs.length > 1 ? total(read) : null, opts.readability));
    return failed ? 2 : 0;
  }
  if (opts.csv) {
    const rows = opts.top === undefined ? read : longest(read, top);
    const withBudget = Boolean(config?.budget);
    let out = csvRow(['file', ...COLUMNS, ...(opts.readability ? READABILITY : []), ...(withBudget ? ['budget_words', 'budget_minutes'] : [])]);
    for (const d of rows) out += csvLine(d.file, d, opts.readability, withBudget);
    if (docs.length > 1) out += csvLine('total', total(read), opts.readability, withBudget);
    io.stdout(out);
    return failed ? 2 : 0;
  }
  if (opts.top !== undefined) {
    const rows = longest(read, top);
    io.stdout(opts.json ? jsonText({ top: rows, total: total(read) }) : rows.map(topLine).join('') + line('total', total(read)));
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
With a \`budget\` in \`portable-doc.json\`, the one \`check\` reads (its
\`paths\` folders included), each doc's line ends with the share of its
limits it uses, \`budget words 95%, minutes 41%\` (rounded down; only the
limits set), and with \`--sections\` each section's line with its share of
\`sectionWords\` and \`sectionMinutes\`. In JSON a doc gains
\`budget: { words, minutes }\`, null where a limit is unset, with
\`sections: [{ heading, path, words, minutes }]\` under \`--sections\`;
\`--csv\` adds \`budget_words,budget_minutes\`. With no budget nothing is
added; \`--no-config\` leaves the file out. \`--near 90\` (90 when no number
follows) prints only the docs at or over that percent of any limit, the doc's
or a section's, highest first: one line each with its highest percent, then
each section at or over it, or \`no doc is at or over 90% of its budget\`; in
JSON \`{ near, docs: [{ file, percent, budget }] }\`. A CI step can warn with
it before \`check\` fails. It needs a budget and cannot go with \`--csv\`,
\`--markdown\` or \`--top\`.
\`--since <ref>\` says how much the docs changed since a git commit (a tag,
\`main\`, \`HEAD~1\`), for a release note: for each doc under the files and
folders given, its words, headings, links and images then and now with the
difference, \`words 120 → 160 (+40)\`, then a \`total\` line of every doc on
each side. A doc added since then is named \`added\`, one deleted
\`removed\`, and one moved with \`git mv\` (git's rename detection) is
compared under its new name, \`renamed from <old name>\`. Docs that did not
change are left out unless \`--all\`. Both sides are read as \`diff --rev\`
reads them, git run without a shell, up to 10000 docs a side, each under
32 MiB. \`--json\` prints \`{ since, docs: [{ file, was, then, now, delta }],
total: { then, now, delta } }\`, \`then\` null for an added doc and \`now\`
null for a removed one; \`--markdown\` prints a table to paste into release
notes, \`| File | Change | Words | Headings | Links | Images |\`, with a bold
\`**Total**\` row. It cannot go with \`--csv\`, \`--sections\`,
\`--readability\`, \`--top\` or \`--near\`, nor read stdin; outside a git
repository, or with a ref that is not a commit, it exits 2.
\`--by folder\` sums the docs per folder instead, to see which area of a
docs tree grows and which is left behind: a doc counts under its folder
\`--depth N\` levels (1 unless given, up to 20) below the folder given that
holds it, so \`stats docs --by folder\` gives one line for \`docs/guides\`
and one for \`docs/reference\`, a subfolder's docs in its area's; a doc
nearer the top counts under its own folder. Each line holds the folder's
docs, words, headings, links, images and reading minutes, most words first,
then a \`total\` line. \`--json\` prints \`{ by, depth, folders: [{ folder,
docs, words, minutes, headings, links, images }], total }\` and \`--markdown\`
a table with a bold \`**Total**\` row. With \`--since <ref>\` each folder
shows its docs, words, headings, links and images then and now with the
difference, \`folders: [{ folder, then, now, delta }]\` in JSON; with
\`--authors\` each folder gains its top author by words, blamed as
\`--authors\` blames them, \`author: { name, words }\` in JSON. It cannot go
with \`--csv\`, \`--sections\`, \`--readability\`, \`--top\` or \`--near\`.
An unreadable file or bad JSON exits 2 and gets no row.`;
