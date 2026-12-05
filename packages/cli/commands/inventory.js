// SPDX-License-Identifier: Apache-2.0
// `portable-doc inventory <folder>`: one spreadsheet row per doc, for audits and content planning: its size
// as stats counts it, its links as links and graph count them, its problems as check counts them, and who
// changed it last and when, from git. CSV (RFC 4180, formulas neutralised, a BOM for Excel) or JSON.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { toExcerpt } from '@portable-doc/text';
import { isFolder, jsonFiles } from '../check.js';
import { CONFIG_FLAGS, CONFIG_HELP, configOf, kindsOf } from '../config.js';
import { csvRow } from '../csv.js';
import { stats } from '../doc-stats.js';
import { sectionStats } from '../section-stats.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, parseArgs, sameFile, writeWords } from '../shared.js';
import { tagsOf } from '../tags-core.js';
import { allLinks } from '../wikilinks.js';
import { shown } from '../words.js';
import { CHECK_NAMES, RUN, citeKeysOf, lintOptionsOf } from './check.js';
import { edges } from './graph.js';
import { MAX_DOCS } from './report.js';

/** The columns, in their default order. */
export const COLUMNS = ['path', 'title', 'words', 'minutes', 'sections', 'images', 'links_out', 'links_in', 'owner', 'tags', 'kind', 'last_change', 'last_author', 'problems', 'summary'];

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v) => (typeof v === 'string' ? v.trim() : '');
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** When `file` last changed and who changed it: its last commit's time and author, else (outside git) its file time and ''. */
export function lastChange(file) {
  const at = path.resolve(file);
  // git runs with no shell, the file's name as an argument after --.
  const log = spawnSync('git', ['-C', path.dirname(at), 'log', '-1', '--format=%cI%x00%an', '--', path.basename(at)], { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' });
  const [when, who] = log.status === 0 ? log.stdout.trim().split('\0') : [];
  if (when) return { last_change: when, last_author: who ?? '' };
  try {
    return { last_change: fs.statSync(at).mtime.toISOString(), last_author: '' };
  } catch {
    return { last_change: '', last_author: '' };
  }
}

/**
 * The sheet's rows for `docs` ([{ file, name, doc }]), each with every column; `config` is portable-doc.json's (null for none).
 * `git: false` leaves last_change and last_author out; `run` is check's RUN, or a table with some checks swapped (MCP's own links check).
 */
export function inventoryRows(docs, config, { git = true, run = RUN } = {}) {
  const options = { ...lintOptionsOf({}, config), budget: config?.budget ? { budget: config.budget, dir: config.dir } : null, kinds: kindsOf(config), vars: config?.vars ?? null, citeKeys: citeKeysOf(config) };
  const list = edges(docs);
  return docs.map(({ file, name, doc }) => {
    const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
    const s = stats(doc);
    const owner = Array.isArray(meta.owner) ? meta.owner.filter((o) => typeof o === 'string').join(', ') : text(meta.owner);
    return {
      path: name,
      title: isMap(doc) ? text(doc.title) : '',
      words: s.words,
      minutes: s.minutes,
      sections: sectionStats(blocksOf(doc)).filter((p) => p.heading !== null).length,
      images: s.images,
      links_out: allLinks(blocksOf(doc)).length,
      links_in: list.filter((e) => e.to === file).length,
      owner,
      tags: [...new Set(Array.from(tagsOf(doc), (t) => t.tag))],
      kind: text(meta.kind) || (options.kinds?.of(file) ?? ''),
      ...(git ? lastChange(file) : {}),
      // stubs is a note in check, never a problem, and has no RUN entry.
      problems: CHECK_NAMES.filter((c) => run[c]).reduce((n, check) => n + run[check](file, doc, options).length, 0),
      summary: text(meta.summary) || toExcerpt(doc, { words: 20 }),
    };
  });
}

/** `rows` as CSV: a BOM, a header row, then one row per doc; tags joined with ", ". */
export const inventoryCsv = (rows, columns = COLUMNS) => `\ufeff${csvRow(columns)}${rows.map((r) => csvRow(columns.map((c) => (Array.isArray(r[c]) ? r[c].join(', ') : r[c])))).join('')}`;

export const order = 8.83;
export const synopsis = '<folder or file...> [-o <file>] [--format csv or json] [--columns <list>]';
export const summary = 'write a spreadsheet of every doc: size, links, owner, tags, last change and problems, as CSV or JSON';
export const usage = `Usage: portable-doc inventory <folder|file...> [-o <file>] [--format csv|json] [--columns <list>] [--no-config]

One row per .json doc under the folder (portable-doc.json's exclude globs kept), for audits and planning:
  path, title, words, minutes, sections, images  as stats and stats --sections count them
  links_out                                      the addresses links lists in the doc
  links_in                                       the links from the other docs given to it, as graph finds them
  owner, tags, kind                              meta.owner, its tags (meta.tags and tag nodes), meta.kind or
                                                 the kind portable-doc.json's kinds match it to
  last_change, last_author                       its last commit's time and author, from git; outside git
                                                 the file's modified time and no author
  problems                                       how many problems check lists for it
  summary                                        meta.summary, else its first 20 words
CSV is RFC 4180 with a byte order mark so Excel reads it as UTF-8; a text cell starting with =, +, - or @
gets a leading ' so a spreadsheet shows it rather than running it. Tags are joined with ", ". At most
${MAX_DOCS.toLocaleString('en')} docs.
  -o, --output <file>  write the sheet to this file, not stdout; never an input. A .json file means --format json
  --format csv|json    csv (the default) or json, a list of objects with the same columns, tags a list
  --columns <list>     only these columns, in this order, comma-separated, such as path,title,words
  --no-config          leave portable-doc.json out
${CONFIG_HELP}
Exit: 0 written, 2 usage error, unreadable file, bad JSON, not a doc (the other docs still written),
or an -o file it cannot write.`;

export const flags = { '--output': 'output=', '-o': 'output=', '--format': 'format=', '--columns': 'columns=', ...CONFIG_FLAGS };

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (!files.length) throw new UsageError('give a folder or the docs to list');
  if (files.includes('-')) throw new UsageError('inventory reads files and folders, not stdin');
  const output = opts.output === undefined || opts.output === '-' ? null : opts.output;
  const format = opts.format ?? (output !== null && /\.json$/i.test(output) ? 'json' : 'csv');
  if (format !== 'csv' && format !== 'json') throw new UsageError(`--format takes csv or json, not ${shown(format)}`);
  const columns = opts.columns === undefined ? COLUMNS : opts.columns.split(',').map((c) => c.trim());
  const unknown = columns.find((c) => !COLUMNS.includes(c));
  if (unknown !== undefined) throw new UsageError(`--columns: no column ${shown(unknown)}; the columns: ${COLUMNS.join(', ')}`);
  const config = configOf(opts);
  const inputs = [...new Set(files.flatMap((f) => (isFolder(f) ? jsonFiles(f, config) : [f])))];
  if (inputs.length > MAX_DOCS) throw new UsageError(`${inputs.length} docs, more than ${MAX_DOCS}; give a smaller folder`);
  if (output !== null && inputs.some((f) => sameFile(f, output))) throw new UsageError('-o would overwrite an input');
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    const input = await loadDoc(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
    } else docs.push({ file, name: input.name, doc: input.doc });
  }
  const rows = inventoryRows(docs, config);
  const out = format === 'json' ? jsonText(rows.map((r) => Object.fromEntries(columns.map((c) => [c, r[c]])))) : inventoryCsv(rows, columns);
  if (output === null) io.stdout(out);
  else {
    try {
      fs.writeFileSync(output, out);
    } catch (error) {
      return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
    }
  }
  return failed ? 2 : 0;
}

export const readme = `## Inventory

\`\`\`console
$ npx portable-doc inventory content/ --columns path,title,words,links_in,problems
path,title,words,links_in,problems
content/guide.json,Harbour guide,42,0,0
content/notes.json,Harbour notes,30,1,0
content/tides.json,Tides,6,1,0
$ npx portable-doc inventory content/ -o inventory.csv
\`\`\`

A docs audit or a content plan lives in a spreadsheet, and \`inventory\`
writes it: one row per doc with its path, title, words, reading minutes,
sections and images (as \`stats\` counts them), links out (as \`links\` lists
them) and in (from the other docs, as \`graph\` finds them), owner
(\`meta.owner\`), tags, kind, when it last changed and who changed it (from
\`git log\`; outside git the file's time), how many problems \`check\` lists
and \`meta.summary\` or its first 20 words. The counts come from the same
functions those commands use, so the sheet agrees with them. The CSV is
RFC 4180 with a byte order mark so Excel reads it as UTF-8, and a cell
starting with \`=\`, \`+\`, \`-\` or \`@\` gets a leading \`'\` so a spreadsheet
does not run it as a formula. \`--columns path,title,words\` picks and orders
the columns; \`--format json\` (or \`-o\` a \`.json\` file) writes the same rows
as a JSON list, tags as a list. Exit 0 written, 2 for a usage error or a doc
that cannot be read (the others are still written).`;
