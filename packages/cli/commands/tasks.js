// SPDX-License-Identifier: Apache-2.0
// `portable-doc tasks`: the checklist items across a folder of docs, open ones by default, with the heading each sits under,
// the @owner and the due: date each item names.

import fs from 'node:fs';
import path from 'node:path';
import { toPlainText } from '@portable-doc/text';
import { eachBlock, isHeading } from '../block-walk.js';
import { isFolder, jsonFiles } from '../check.js';
import { PICK_FLAGS, PICK_USAGE } from '../pick.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, parseArgs, sameFile, writeWords } from '../shared.js';
import { calendar, changedAt, checklists, itemKey, uidOf } from '../tasks-ics.js';
import { shown } from '../words.js';
import { feedRoot, titleOf } from './feed.js';

export const order = 7.62;
export const synopsis = '<file or folder...>';
export const summary = 'list the open checklist items across docs, with file, the heading above and block path';
export const usage = `Usage: portable-doc tasks <file | folder...> [--all] [--owner <name>] [--overdue] [--by owner] [--today <date>] [--json] [--markdown | --count] [--check]
       [--ics [-o file.ics] [--base-url <url>]]

Each item of a checklist (a list with task: true), at any depth: in a section, a callout
body, a tab or a nested list. Prints the open ones grouped by file: the file on its own line,
then one line per item: [ ], its words, (under <heading>) for the nearest heading before
it, and its block path as <list path>/items/<index>. A folder stands for every .json file
under it, with the same skips as check. An item that starts or ends with @name (letters,
digits, - and _) has that owner; one with due:YYYY-MM-DD, due:today or due:tomorrow has
that due date, and is overdue while open past it. The item's words stay as written.
  --all       list the done items too, as [x]
  --owner     list only the items of this owner (@ optional, any case)
  --overdue   list only the open items whose due date is before today; marked (overdue)
  --by        group by owner instead of file: --by owner, the unowned items last
  --today     the day due:today, due:tomorrow and --overdue count from, as YYYY-MM-DD;
              the current date in UTC when not given
  --json      print a JSON list of { file, path, index, checked, text, under }: path the
              list's block path, index the item's place in it, under the heading's text or
              null; owner (without @) and due (YYYY-MM-DD) too when the item names them
  --markdown  print one Markdown checklist of the items, to paste into an issue
  --count     print one line per file with items: the file, its open and its done count;
              with --json, a list of { file, open, done }
  --check     exit 1 when any listed item is open, as for a release checklist in CI;
              with --overdue, only when one is overdue
  --ics       print an iCalendar file (RFC 5545) for Outlook, Google or Apple Calendar: one
              VTODO per open item with a due date (with --all, the open ones without too),
              its words as SUMMARY, DUE the date, the doc's title and heading as DESCRIPTION,
              the doc's meta.tags as CATEGORIES, X-OWNER the owner, a UID kept across runs
              from the doc's path and the item's id or path, DTSTAMP the newest doc's last
              commit or file time; done items are left out and nothing is sent anywhere
  -o, --output <f>  with --ics: the file to write the calendar to (stdout when not given)
  --base-url <url>  with --ics: the http or https address the pages live under; each VTODO
              gets its doc's page there as URL, .json replaced by .html
${PICK_USAGE}
Exit: 0 listed, 1 with --check: an item is open, 2 usage error, unreadable file, bad JSON or a
file that is not a doc.`;

export const flags = {
  ...PICK_FLAGS,
  '--all': 'all',
  '--owner': 'owner=',
  '--overdue': 'overdue',
  '--by': 'by=',
  '--today': 'today=',
  '--json': 'json',
  '--markdown': 'markdown',
  '--count': 'count',
  '--check': 'check',
  '--ics': 'ics',
  '--output': 'output=',
  '-o': 'output=',
  '--base-url': 'baseUrl=',
};

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const collapse = (s) => s.replace(/\s+/g, ' ').trim();
const words = (value) => [{ type: 'text', value }];

/** A list item's own words as inline content: a string or number, an inline array, or { content | text }. */
function inlineOf(item) {
  if (typeof item === 'string' || typeof item === 'number') return words(String(item));
  if (Array.isArray(item)) return item;
  if (!isMap(item)) return [];
  if (Array.isArray(item.content)) return item.content;
  return typeof item.text === 'string' ? words(item.text) : [];
}

/** A list item's own words, as plain text on one line. */
export const itemText = (item) => collapse(toPlainText([{ type: 'paragraph', content: inlineOf(item) }]));

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DUE = /(?:^|\s)due:(\d{4}-\d{2}-\d{2}|today|tomorrow)(?=\s|$)/i;
const LEADING = /^@([A-Za-z0-9_-]+)(?=\s|$)/;
const TRAILING = /(?:^|\s)@([A-Za-z0-9_-]+)$/;

/** True for a real calendar day written as YYYY-MM-DD. */
export const isDay = (s) => DAY.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
/** Today in UTC, as YYYY-MM-DD. */
export const utcToday = () => new Date().toISOString().slice(0, 10);
const nextDay = (day) => new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);

/**
 * The owner and due date an item's words name: one leading or trailing @name, and one
 * due:YYYY-MM-DD, due:today or due:tomorrow (counted from `today`). Either is absent when not named.
 */
export function ownerAndDue(text, today = utcToday()) {
  const out = {};
  const due = DUE.exec(text);
  const rest = due ? collapse(text.replace(DUE, ' ')) : text;
  const owner = LEADING.exec(rest) ?? TRAILING.exec(rest);
  if (owner) out.owner = owner[1];
  if (due) {
    const word = due[1].toLowerCase();
    const day = word === 'today' ? today : word === 'tomorrow' ? nextDay(today) : word;
    if (isDay(day)) out.due = day;
  }
  return out;
}

/**
 * Each checklist item under `blocks`, in document order: { path, index, checked, text, under },
 * with owner and due when the item names them (due:today and due:tomorrow counted from `today`).
 */
export function tasks(blocks, today = utcToday()) {
  const out = [];
  let under = null;
  eachBlock(blocks, (b, path) => {
    if (isHeading(b)) under = collapse(toPlainText([b])) || null;
    if (b.task !== true || !Array.isArray(b.items)) return;
    b.items.forEach((item, index) => {
      const text = itemText(item);
      out.push({ path, index, checked: isMap(item) && item.checked === true, text, under, ...ownerAndDue(text, today) });
    });
  });
  return out;
}

/** True for an open item whose due date is before `today`. */
export const isOverdue = (r, today) => !r.checked && typeof r.due === 'string' && r.due < today;

const box = (r) => (r.checked ? '[x]' : '[ ]');
const tail = (under) => (under === null ? '' : `  (under ${shown(under)})`);
const late = (r, today) => (isOverdue(r, today) ? '  (overdue)' : '');
const line = (r, today, file = '') => `  ${box(r)} ${shown(r.text)}${tail(r.under)}${late(r, today)}  ${file}${shown(`${r.path}/items/${r.index}`)}\n`;
const markdownLine = (r, today) =>
  `- ${box(r)} ${shown(r.text)} (${shown(r.file)}${r.under === null ? '' : `, under ${shown(r.under)}`}` +
  `${r.owner === undefined ? '' : `, owner @${shown(r.owner)}`}${r.due === undefined ? '' : `, due ${r.due}${isOverdue(r, today) ? ', overdue' : ''}`})\n`;
const NO_OWNER = '(no owner)';
const ownerKey = (r) => (r.owner === undefined ? NO_OWNER : `@${r.owner}`);
/** `rows` by owner: owners A to Z (any case), the unowned last; document order within each. */
const byOwner = (rows) =>
  rows
    .map((r, i) => [r, i])
    .sort(([a, i], [b, j]) => (a.owner === undefined) - (b.owner === undefined) || (a.owner ?? '').toLowerCase().localeCompare((b.owner ?? '').toLowerCase()) || i - j)
    .map(([r]) => r);

/** --ics: the calendar of `found` ([{ row, file, rel, doc, lists }]) to stdout or --output; the exit code. */
function writeIcs(found, opts, root, io) {
  const todos = [];
  let at = 0;
  for (const { row: r, file, rel, doc, lists } of found) {
    if (r.checked || (r.due === undefined && !opts.all)) continue;
    const tags = Array.isArray(doc) || !isMap(doc.meta) || !Array.isArray(doc.meta.tags) ? [] : doc.meta.tags.filter((t) => typeof t === 'string');
    const url = root === null ? undefined : new URL(rel.split('/').map(encodeURIComponent).join('/').replace(/\.json$/i, '.html'), root).href;
    const docPath = path.relative('.', file).split(path.sep).join('/');
    todos.push({ uid: uidOf(docPath, itemKey(lists, r)), text: r.text, due: r.due, title: titleOf(doc, file), under: r.under, url, tags, owner: r.owner, file });
  }
  for (const file of new Set(todos.map((t) => t.file))) at = Math.max(at, changedAt(file) ?? 0);
  const text = calendar(todos, at);
  if (opts.output === undefined || opts.output === '-') return io.stdout(text), 0;
  try {
    fs.mkdirSync(path.dirname(opts.output), { recursive: true });
    fs.writeFileSync(opts.output, text);
  } catch (error) {
    return io.stderr(`${shown(opts.output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stderr(`${shown(opts.output)}: ${todos.length} ${todos.length === 1 ? 'task' : 'tasks'}\n`);
  return 0;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (!files.length) throw new UsageError('give a file or folder to list the tasks of');
  if (files.includes('-')) throw new UsageError('tasks reads files and folders, not stdin');
  if (opts.markdown && (opts.json || opts.count)) throw new UsageError(`--markdown and --${opts.json ? 'json' : 'count'} do not go together`);
  if (opts.by !== undefined && opts.by !== 'owner') throw new UsageError(`--by takes owner, not ${shown(opts.by)}`);
  if (opts.by && opts.count) throw new UsageError('--by and --count do not go together');
  if (opts.today !== undefined && !isDay(opts.today)) throw new UsageError(`--today takes a date as YYYY-MM-DD, not ${shown(opts.today)}`);
  if (opts.ics && (opts.json || opts.markdown || opts.count || opts.by)) throw new UsageError(`--ics and --${opts.json ? 'json' : opts.markdown ? 'markdown' : opts.count ? 'count' : 'by'} do not go together`);
  if (!opts.ics && (opts.output !== undefined || opts.baseUrl !== undefined)) throw new UsageError(`--${opts.output !== undefined ? 'output' : 'base-url'} goes with --ics`);
  const root = opts.baseUrl === undefined ? null : feedRoot(opts.baseUrl);
  if (opts.baseUrl !== undefined && !root) throw new UsageError(`--base-url must be an http or https address, not ${shown(opts.baseUrl)}`);
  const owner = opts.owner?.replace(/^@/, '').toLowerCase();
  if (owner !== undefined && !/^[a-z0-9_-]+$/.test(owner)) throw new UsageError(`--owner takes a name of letters, digits, - and _, not ${shown(opts.owner)}`);
  const today = opts.today ?? utcToday();
  const keep = (r) => (owner === undefined || r.owner?.toLowerCase() === owner) && (!opts.overdue || isOverdue(r, today));
  const rows = [];
  const counts = [];
  const ics = [];
  let failed = false;
  for (const [file, rel] of files.flatMap((f) => (isFolder(f) ? jsonFiles(f).map((x) => [x, path.relative(f, x).split(path.sep).join('/')]) : [[f, path.basename(f)]]))) {
    if (opts.ics && opts.output !== undefined && opts.output !== '-' && sameFile(file, opts.output)) continue;
    const input = await loadDoc(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    const blocks = Array.isArray(input.doc) ? input.doc : input.doc.blocks;
    const found = tasks(blocks, today).filter(keep);
    if (opts.ics && found.length) {
      const lists = checklists(blocks);
      for (const row of found) ics.push({ row, file, rel, doc: input.doc, lists });
    }
    if (found.length) counts.push({ file: input.name, open: found.filter((r) => !r.checked).length, done: found.filter((r) => r.checked).length });
    for (const r of found) if (opts.all || !r.checked) rows.push({ file: input.name, ...r });
  }
  const listed = opts.by ? byOwner(rows) : rows;
  if (opts.ics) {
    const status = writeIcs(ics, opts, root, io);
    if (status !== 0) return status;
  } else if (opts.count) io.stdout(opts.json ? jsonText(counts) : counts.map((c) => `${shown(c.file)}  ${c.open} open  ${c.done} done\n`).join(''));
  else if (opts.json) io.stdout(jsonText(listed));
  else if (opts.markdown) io.stdout(listed.map((r) => markdownLine(r, today)).join(''));
  else {
    let text = '';
    let last;
    for (const r of listed) {
      const group = opts.by ? ownerKey(r) : shown(r.file);
      if (group !== last) text += `${group}\n`;
      last = group;
      text += opts.by ? line(r, today, `${shown(r.file)}  `) : line(r, today);
    }
    io.stdout(text);
  }
  if (failed) return 2;
  return opts.check && counts.some((c) => c.open > 0) ? 1 : 0;
}

export const readme = `## Tasks

\`\`\`console
$ npx portable-doc tasks notes
notes/standup.json
  [ ] Book the room  (under Actions)  /blocks/3/items/0
  [ ] Send the agenda  (under Actions)  /blocks/3/items/0/children/0/items/1
\`\`\`

The checklist items still open across a folder of docs, so no doc has to be
opened to see what is left. A checklist is a list with \`task: true\`; its items
are found at any depth: in a section, a callout body, a tab or a nested list.
Each line is the item's box, its words, \`(under <heading>)\` for the nearest
heading before it and its block path, grouped by file. A folder stands for
every \`.json\` file under it, with the same \`portable-doc.json\` skips as
\`check\`; a doc with no checklist prints nothing. \`--all\` lists the done items
too, as \`[x]\`. \`--json\` prints a list of \`{ file, path, index, checked,
text, under }\`: \`path\` the list's block path and \`index\` the item's place in
it. \`--markdown\` prints one checklist to paste into an issue, each item with its
file and heading. \`--count\` prints each file's open and done count, as JSON
with \`--json\`. Exit 0; with \`--check\` exit 1 while any item is open, for a
release checklist in CI. Exit 2 for an unreadable file, bad JSON or a file that
is not a doc.

\`\`\`console
$ npx portable-doc tasks docs --by owner --today 2026-12-03
@ada
  [ ] @ada send the draft due:2026-12-01  (under Actions)  (overdue)  docs/monday.json  /blocks/2/items/0
@bo
  [ ] @bo review  (under Actions)  docs/monday.json  /blocks/2/items/1
(no owner)
  [ ] Book the room  (under Actions)  docs/monday.json  /blocks/2/items/2
\`\`\`

Meeting notes become an action list: an item that starts or ends with
\`@name\` (letters, digits, \`-\` and \`_\`) has that owner, and one with
\`due:YYYY-MM-DD\`, \`due:today\` or \`due:tomorrow\` has that due date; the
item's words stay as written. \`--owner ada\` lists one owner's items,
\`--overdue\` only the open items due before today, marked \`(overdue)\`, and
\`--by owner\` groups by owner instead of file, the unowned last. \`--today\`
sets the day those count from, the current date in UTC by default. \`--json\`
rows carry \`owner\` and \`due\` when the item names them, and \`--markdown\`
names them after the file. \`--check --overdue\` exits 1 only while an item is
overdue.

\`--ics\` prints the open items with a due date as an iCalendar file (RFC 5545)
that Outlook, Google Calendar or Apple Calendar can import, or writes it with
\`-o tasks.ics\`: one VTODO per item, its words as the summary, \`DUE\` the
date, the doc's title and heading as the description, its \`meta.tags\` as
categories and \`X-OWNER\` the owner. \`--all\` adds the open items with no
due date; done items are always left out. \`--base-url\` gives each item its
doc's page as \`URL\`. Each UID comes from the doc's path and the item's id or
path, and \`DTSTAMP\` from the newest doc's last commit or file time, so the
same docs give the same file; nothing is sent anywhere.`;
