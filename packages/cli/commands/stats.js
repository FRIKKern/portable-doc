// SPDX-License-Identifier: Apache-2.0
// `portable-doc stats`: how big a doc is: its blocks by type, words, headings, links, images and reading time.

import { budgetUse, peakOf } from '../budget.js';
import { limitsFor } from '../budget-paths.js';
import { docsAndNotes, isFolder } from '../check.js';
import { PICK_FLAGS, PICK_USAGE } from '../pick.js';
import { kindsOf, readConfig } from '../config.js';
import { csvRow } from '../csv.js';
import { byName, minutes, stats } from '../doc-stats.js';
import { readability } from '../readability.js';
import { sectionStats } from '../section-stats.js';
import { statsTable } from '../stats-markdown.js';
import { authorLines, authorRows, statsAuthors } from '../stats-authors.js';
import { folderLines, folderOf, folderTable, grouped, sinceFolderLines, sinceFolderTable, sinceFolders } from '../stats-folders.js';
import { GROUP_BYS, groupsOf, overlapNote, overlaps } from '../stats-groups.js';
import { compareText, statsCompare } from '../stats-compare.js';
import { sinceLines, sinceTable, statsSince } from '../stats-since.js';
import { MAX_PERIODS, PERIODS, sinceDate, statsTrend, trendTable } from '../stats-trend.js';
import { UsageError, jsonText, load, number, parseArgs } from '../shared.js';
import { shown } from '../words.js';

// The counting lives in doc-stats.js, with no file access, so the playground bundles the same code.
export { stats };

export const order = 7.5;
export const synopsis = '[file...]';
export const summary = "count a doc's blocks by type, words, headings, links and reading time";
export const usage = `Usage: portable-doc stats [file...] [--sections] [--readability] [--top N] [--near percent] [--since ref [--all]] [--compare ref] [--by folder|tag|kind|owner [--depth N]] [--authors [--by-doc] [--emails]] [--trend week|month [--since date] [--problems]] [--no-config] [--json | --csv | --markdown]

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
${PICK_USAGE}
  --top N      only the N docs with the most words, most first (ties by file name):
               file, words, minutes and blocks, then the total line of every doc
  --since ref  each doc's words, headings, links and images at that git commit and now, with the
               difference, then a total line; a doc renamed since (git's rename detection) is compared
               under its new name; docs added and removed are named; --json { since, docs: [{ file,
               was, then, now, delta }], total }, --markdown a table for release notes (not with
               --csv, --sections, --readability, --top or --near; up to 10000 docs a side)
  --all        with --since, list the docs that did not change too
  --compare ref  the docs' totals at that git commit and now: docs, words, minutes, sections (top-level,
               titled), images and links, each before, after, change and percent; with --by folder a
               table per folder first; --json { before, after, diff } (with folders: [{ folder, before,
               after, diff }]); a doc git has not changed since is read once, now; a doc whose real path
               is outside the folder given (a link out) is refused (not with --csv, --markdown,
               --sections, --readability, --top, --near, --since, --authors or --by tag, kind or owner)
  --by folder  one line per folder instead of per doc, most words first: its docs, words, headings,
               links, images and minutes, then a total line; --json { by, depth, folders: [{ folder,
               docs, words, ... }], total }, --markdown a table; with --since each folder's then, now
               and delta (not with --csv, --sections, --readability, --top, --near or --authors)
  --by tag     the same per tag (meta.tags and #tags; a doc with several counts under each, and a note
               says the groups overlap), --by kind per doc kind (meta.kind, else the portable-doc.json kind
               whose match takes the doc) and --by owner per meta.owner; a doc with none goes under (none);
               --json { by, groups: [{ group, docs, words, ... }], total, overlap } (not with --since)
  --depth N    with --by folder, the folders N levels under each folder given (1 when not given);
               a doc nearer the top counts under the deepest folder it has
  --authors    who wrote how much: each doc's top-level blocks are blamed as blame blames them and each
               block's words go to its last commit's author (git's author name), so a reformat-only
               commit gives nothing; one line per author, most words first: words, blocks and the
               docs where they hold the most; --json [{ author, words, blocks, docs }]; a doc no
               commit holds is left out; over 2000 docs, 500 commits a doc or 32 MiB a version stops
  --by-doc     with --authors, then one line per doc: its top author and their words of the doc's;
               --json { authors, docs: [{ file, author, words, total }] }
  --emails     with --authors, each author's email addresses too, --json as emails: [...]
  --trend <week|month>  how the docs grew: at each period's end (UTC weeks from Monday, or months) the last
               commit before it is read from git and its docs under the files and folders given counted:
               one row per period from the first commit's to the newest's, the newest ${MAX_PERIODS} at most:
               docs, words and top-level sections; --json [{ period, docs, words, sections, problems }];
               with --trend, --since <date> (2026-01-31) leaves out the periods before it
  --problems   with --trend, each period's check problems by check (validate, lint, links), linted with
               portable-doc.json's lint choices; links are checked against the folder now
  --json       print the same as JSON: one doc's object, or { docs, total }; with --top, { top, total }
  --csv        print a header row, then one row per doc: file, words, minutes, blocks, headings,
               links, images; a total row when more than one doc (not with --json or --sections)
  --markdown   print the same counts as a Markdown table, a bold Total row for more than one doc;
               with --sections, each doc's sections as indented rows under it (not with --json or --csv)
With a budget in portable-doc.json (as check reads it, paths folders included), each doc and section
shows the percent of its limits it uses (budget words 95%, minutes 41%), --json as budget: { words,
minutes, sections }, --csv as budget_words and budget_minutes; with no budget, nothing is added.
Exit: 0 counted, 2 usage error, unreadable file or bad JSON, or with --since, --compare, --trend or --authors not in a git repository or no such commit.`;

export const flags = { ...PICK_FLAGS, '--csv': 'csv', '--json': 'json', '--markdown': 'markdown', '--readability': 'readability', '--sections': 'sections', '--top': 'top=', '--near': 'near=', '--no-config': 'noConfig', '--since': 'since=', '--compare': 'compare=', '--all': 'all', '--authors': 'authors', '--by-doc': 'byDoc', '--emails': 'emails', '--by': 'by=', '--depth': 'depth=', '--trend': 'trend=', '--problems': 'problems' };

/** The sum of `list`'s counts, with the number of docs. */
export function total(list) {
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
export const longest = (list, n) =>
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
  const by = opts.by !== undefined;
  const result = await statsSince(opts.since, files, inputs, io, opts.all || by);
  if (result.error) {
    io.stderr(`${result.error}\n`);
    return 2;
  }
  const { rows, total } = result;
  if (by) {
    const folders = sinceFolders(rows, files.filter(isFolder), opts.levels);
    io.stdout(opts.json ? jsonText({ since: opts.since, by: 'folder', depth: opts.levels, folders, total }) : opts.markdown ? sinceFolderTable(folders, total) : sinceFolderLines(folders, total));
    return result.failed ? 2 : 0;
  }
  io.stdout(opts.json ? jsonText({ since: opts.since, docs: rows, total }) : opts.markdown ? sinceTable(result) : sinceLines(result, opts.since));
  return result.failed ? 2 : 0;
}

// --compare: the docs' totals at a git commit and now, overall and with --by folder per folder.
async function runCompare(files, opts, io) {
  const other = ['csv', 'markdown', 'sections', 'readability', 'top', 'near', 'since', 'all', 'authors'].find((k) => opts[k] !== undefined && opts[k] !== false);
  if (other) throw new UsageError(`--compare cannot be used with --${other}`);
  if (opts.by !== undefined && opts.by !== 'folder') throw new UsageError(`--compare cannot be used with --by ${opts.by}`);
  if (!files.length || files.includes('-')) throw new UsageError('--compare reads files and folders in a git repository, not stdin: give one');
  const inputs = files.flatMap((f) => (isFolder(f) ? docsAndNotes(f) : [f]));
  const result = await statsCompare(opts.compare, files, inputs, io, opts.by === 'folder' ? opts.levels : undefined);
  if (result.error) {
    io.stderr(`${result.error}\n`);
    return 2;
  }
  const { failed, ...counts } = result;
  io.stdout(opts.json ? jsonText(counts) : compareText(counts, opts.compare));
  return failed ? 2 : 0;
}

// --trend: the docs' size (and with --problems their problems) at the end of each week or month, from git.
async function runTrend(files, opts, io) {
  if (!PERIODS.includes(opts.trend)) throw new UsageError(`--trend takes week or month, not "${shown(opts.trend)}"`);
  const other = ['csv', 'markdown', 'sections', 'readability', 'top', 'near', 'authors', 'by', 'all', 'compare'].find((k) => opts[k] !== undefined && opts[k] !== false);
  if (other) throw new UsageError(`--trend cannot be used with --${other}`);
  if (!files.length || files.includes('-')) throw new UsageError('--trend reads files and folders in a git repository, not stdin: give one');
  const since = opts.since === undefined ? undefined : sinceDate(opts.since);
  const lint = opts.problems ? (await import('./check.js')).lintOptionsOf({}, opts.noConfig ? null : readConfig()) : null;
  const result = await statsTrend(files, { period: opts.trend, since, lint });
  if (result.error) {
    io.stderr(`${result.error}\n`);
    return 2;
  }
  io.stdout(opts.json ? jsonText(result.rows) : trendTable(result.rows));
  return 0;
}

// --by folder: what goes with it, and how deep it cuts (opts.levels).
function checkBy(files, opts) {
  if (opts.by !== 'folder' && !GROUP_BYS.includes(opts.by)) throw new UsageError(`--by takes folder, ${GROUP_BYS.join(', ')}, not "${shown(opts.by)}"`);
  if (opts.by !== 'folder' && opts.depth !== undefined) throw new UsageError('--depth goes with --by folder');
  opts.levels = number('--depth', opts.depth, { fallback: 1 });
  const other = ['csv', 'sections', 'readability', 'top', 'near', 'authors', ...(opts.by === 'folder' ? [] : ['since'])].find((k) => opts[k] !== undefined && opts[k] !== false);
  if (other) throw new UsageError(`--by ${opts.by} cannot be used with --${other}`);
  if (!files.length || files.includes('-')) throw new UsageError(`--by ${opts.by} reads files and folders, not stdin: give one`);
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

export async function run(args, io) {
  // A bare --near (no number after it) is --near 90; after -- it is a file name.
  const end = args.includes('--') ? args.indexOf('--') : args.length;
  const given = args.map((a, i) => (i < end && a === '--near' && !/^[0-9]/.test(args[i + 1] ?? '') ? '--near=90' : a));
  const { files, opts } = parseArgs(flags, given);
  if (opts.markdown && (opts.json || opts.csv)) throw new UsageError(`--markdown cannot be used with ${opts.json ? '--json' : '--csv'}`);
  if (opts.csv && (opts.json || opts.sections)) throw new UsageError(`--csv cannot be used with ${opts.json ? '--json' : '--sections'}`);
  const top = number('--top', opts.top);
  if (opts.problems && opts.trend === undefined) throw new UsageError('--problems goes with --trend <week|month>');
  if (opts.trend !== undefined) return runTrend(files, opts, io);
  if (opts.all && opts.since === undefined) throw new UsageError('--all goes with --since <ref>');
  if ((opts.byDoc || opts.emails) && !opts.authors) throw new UsageError(`${opts.byDoc ? '--by-doc' : '--emails'} goes with --authors`);
  if (opts.by !== undefined) checkBy(files, opts);
  else if (opts.depth !== undefined) throw new UsageError('--depth goes with --by folder');
  if (opts.compare !== undefined) return runCompare(files, opts, io);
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
  const paths = new Map(); // each doc read, to the path it was read from (--by folder)
  const groups = new Map(); // each doc read, to its groups (--by tag, kind or owner)
  const kinds = opts.by === 'kind' ? kindsOf(config) : null;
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
      paths.set(doc, file);
      if (GROUP_BYS.includes(opts.by)) groups.set(doc, groupsOf(opts.by, input.doc, file, kinds?.of));
    }
  }
  const read = docs.filter((d) => !d.error);
  if (opts.by !== undefined) {
    const roots = files.filter(isFolder);
    // A doc in several groups (tags) is an item in each; grouped() keys on .folder either way.
    const items = read.flatMap((d) => (opts.by === 'folder' ? [folderOf(paths.get(d), roots, opts.levels)] : groups.get(d)).map((folder) => ({ ...d, folder })));
    const rows = grouped(items, (list) => list.reduce((n, d) => n + d.words, 0)).map(([folder, list]) => {
      const { docs: n, words, headings, links, images, minutes: m } = total(list);
      return { folder, docs: n, words, headings, links, images, minutes: m };
    });
    const sum = total(read);
    if (opts.by === 'folder') io.stdout(opts.json ? jsonText({ by: 'folder', depth: opts.levels, folders: rows, total: sum }) : opts.markdown ? folderTable(rows, sum) : folderLines(rows, sum));
    else if (opts.json) io.stdout(jsonText({ by: opts.by, groups: rows.map(({ folder, ...r }) => ({ group: folder, ...r })), total: sum, overlap: overlaps(rows, sum) }));
    else io.stdout((opts.markdown ? folderTable(rows, sum, opts.by[0].toUpperCase() + opts.by.slice(1)) : folderLines(rows, sum)) + overlapNote(opts.by, rows, sum));
    return failed ? 2 : 0;
  }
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
\`--by folder\` sums the docs per folder of a docs tree organised by area
(\`guides/\`, \`reference/\`), to see where the writing is: one line per
folder, most words first (ties by name), with its docs, words, headings,
links, images and reading minutes, then the \`total\` line. A folder is cut
\`--depth N\` levels under each folder given (1 when not given), so at depth
1 \`docs/reference/api/keys.json\` counts under \`docs/reference\`; a doc
nearer the top counts under the deepest folder it has, and a file given on
its own under its folder. \`--json\` prints \`{ by, depth, folders: [{ folder,
docs, words, headings, links, images, minutes }], total }\` and
\`--markdown\` a table with a bold \`**Total**\` row, under the header
\`| Folder | Docs | Words | Headings | Links | Images | Minutes |\`. With \`--since <ref>\` each
folder's docs, words, headings, links and images are given then and now with
the difference, \`--json\` as \`folders: [{ folder, then, now, delta }]\`
beside \`since\` and \`total\`. It cannot go with \`--csv\`, \`--sections\`,
\`--readability\`, \`--top\`, \`--near\` or \`--authors\`, nor read stdin.
\`--by tag\`, \`--by kind\` and \`--by owner\` print the same lines per tag
(\`meta.tags\` and \`#tags\`), doc kind (\`meta.kind\`, else the
\`portable-doc.json\` kind whose \`match\` takes the doc) or owner
(\`meta.owner\`), counted as stats counts each doc; a doc with none goes
under \`(none)\`, and one with several tags counts under each, with a note
that the groups add up to more than the total. \`--json\` prints \`{ by,
groups: [{ group, docs, words, headings, links, images, minutes }], total,
overlap }\` and \`--markdown\` heads the first column Tag, Kind or Owner.
They take no \`--depth\` and no \`--since\`.
\`--compare <ref>\` puts the docs' totals at a git commit (a tag, a branch)
beside the totals now, for a release note: docs, words, reading minutes,
top-level titled sections, images and links, each with its value before and
after, the change and the change in percent (\`new\` from nothing). With
\`--by folder\` (and \`--depth N\`) each folder gets its own table first,
then the total's. \`--json\` prints \`{ before, after, diff }\`, each
\`{ docs, words, minutes, sections, images, links }\`, with
\`folders: [{ folder, before, after, diff }]\` under \`--by folder\`. A doc
git has not changed since the commit is counted once, from the file now; a
changed one is read at the commit with git, run without a shell, under its
old name when git's rename detection says it moved. Each doc now is read
only when its real path is inside the folder given (a link that leads out
is refused), at most 32 MiB; outside a git repository it exits 2.

\`--trend week\` (or \`month\`) says whether the docs are growing, shrinking
or rotting: at the end of each week (UTC, from Monday) or month it reads the
last commit before that end from git, git run without a shell, and counts the
docs under the files and folders given there as \`stats\` counts them: one
row per period, from the first commit's to the newest's, with its docs, words
and top-level sections. \`--since 2026-01-31\` leaves out the periods before
the date, and only the newest 104 periods are kept. \`--problems\` adds each
period's \`check\` problems by check (validate, lint and links, lint with
\`portable-doc.json\`'s choices; links are checked against the folder now).
Each version is read once, up to 32 MiB, as \`history\` reads it.
\`--json\` prints \`[{ period, docs, words, sections, problems }]\`,
\`problems\` null without \`--problems\`. Outside a git repository it exits 2.
\`report --trend\` draws the same series on the report page.
An unreadable file or bad JSON exits 2 and gets no row.`;
