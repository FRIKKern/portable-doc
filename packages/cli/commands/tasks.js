// SPDX-License-Identifier: Apache-2.0
// `portable-doc tasks`: the checklist items across a folder of docs, open ones by default, with the heading each sits under,
// the @owner and the due: date each item names.

import fs from 'node:fs';
import path from 'node:path';
import { toPlainText } from '@portable-doc/text';
import { eachBlock, isHeading } from '../block-walk.js';
import { isFolder, jsonFiles } from '../check.js';
import { pageUrl } from '../index-file.js';
import { PICK_FLAGS, PICK_USAGE } from '../pick.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, parseArgs, sameFile, writeWords } from '../shared.js';
import { gitDates, lastmodOf } from '../sitemap.js';
import { icsCalendar, icsUid } from '../tasks-ics.js';
import { feedRoot, titleOf } from './feed.js';
import { shown } from '../words.js';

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
  --ics       print an iCalendar file (RFC 5545) instead: one VTODO per open item with a due
              date, as Outlook, Google Calendar and Apple Calendar import it; with --all, the
              open items with no due date too. Its summary is the item's words, its due the
              date, its description the doc's title and heading, its categories the doc's
              meta.tags and X-OWNER the owner; its UID stays the same from run to run, and its
              stamp is the day the newest doc last changed (its last commit, else its file time)
  -o, --output <f>  with --ics, the .ics file to write (stdout when not given)
  --base-url <url>  with --ics, give each item the URL of its doc's page: its path under the
              folder, .json as .html, under this http or https address. Nothing is fetched
${PICK_USAGE}
Exit: 0 listed, 1 with --check: an item is open, 2 usage error, unreadable file, bad JSON, a
file that is not a doc or an output that cannot be written.`;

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

const itemText = (item) => collapse(toPlainText([{ type: 'paragraph', content: inlineOf(item) }]));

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

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (!files.length) throw new UsageError('give a file or folder to list the tasks of');
  if (files.includes('-')) throw new UsageError('tasks reads files and folders, not stdin');
  if (opts.markdown && (opts.json || opts.count)) throw new UsageError(`--markdown and --${opts.json ? 'json' : 'count'} do not go together`);
  if (opts.by !== undefined && opts.by !== 'owner') throw new UsageError(`--by takes owner, not ${shown(opts.by)}`);
  if (opts.by && opts.count) throw new UsageError('--by and --count do not go together');
  if (opts.today !== undefined && !isDay(opts.today)) throw new UsageError(`--today takes a date as YYYY-MM-DD, not ${shown(opts.today)}`);
  const owner = opts.owner?.replace(/^@/, '').toLowerCase();
  if (owner !== undefined && !/^[a-z0-9_-]+$/.test(owner)) throw new UsageError(`--owner takes a name of letters, digits, - and _, not ${shown(opts.owner)}`);
  if (opts.ics && (opts.json || opts.markdown || opts.count || opts.by)) throw new UsageError(`--ics and --${opts.json ? 'json' : opts.markdown ? 'markdown' : opts.count ? 'count' : 'by'} do not go together`);
  if (!opts.ics && (opts.output !== undefined || opts.baseUrl !== undefined)) throw new UsageError(`${opts.output !== undefined ? '-o' : '--base-url'} goes with --ics`);
  const root = opts.baseUrl === undefined ? null : feedRoot(opts.baseUrl);
  if (opts.baseUrl !== undefined && root === null) throw new UsageError(`--base-url takes an http or https address, not ${shown(opts.baseUrl)}`);
  const output = opts.output === undefined || opts.output === '-' ? null : opts.output;
  const today = opts.today ?? utcToday();
  const keep = (r) => (owner === undefined || r.owner?.toLowerCase() === owner) && (!opts.overdue || isOverdue(r, today));
  const rows = [];
  const counts = [];
  const calendar = []; // --ics: { uid, text, due, title, under, url, tags, owner } per open item
  const dates = new Map(); // --ics: gitDates per folder
  let stamp = null; // --ics: the day the newest doc last changed
  let failed = false;
  for (const [file, dir] of files.flatMap((f) => (isFolder(f) ? jsonFiles(f).map((j) => [j, f]) : [[f, path.dirname(f)]]))) {
    if (output !== null && sameFile(file, output)) continue;
    const input = await loadDoc(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    const blocks = Array.isArray(input.doc) ? input.doc : input.doc.blocks;
    const found = tasks(blocks, today).filter(keep);
    if (opts.ics) {
      if (!dates.has(dir)) dates.set(dir, gitDates(dir));
      const day = lastmodOf(file, dir, dates.get(dir));
      if (day !== null && (stamp === null || day > stamp)) stamp = day;
      const rel = path.relative(dir, file).split(path.sep).join('/');
      const meta = Array.isArray(input.doc) ? undefined : input.doc.meta;
      const tags = isMap(meta) && Array.isArray(meta.tags) ? meta.tags.filter((t) => typeof t === 'string' && t.trim()) : [];
      const lists = new Map();
      eachBlock(blocks, (b, at) => b.task === true && Array.isArray(b.items) && lists.set(at, b.items));
      for (const r of found.filter((x) => !x.checked && (opts.all || x.due !== undefined))) {
        const item = lists.get(r.path)?.[r.index];
        const key = isMap(item) && typeof item.id === 'string' && item.id ? item.id : `${r.path}/items/${r.index}`;
        calendar.push({ ...r, uid: icsUid(input.name, key), title: titleOf(input.doc, file), tags, ...(root === null ? {} : { url: pageUrl(rel, root, '.html') }) });
      }
    }
    if (found.length) counts.push({ file: input.name, open: found.filter((r) => !r.checked).length, done: found.filter((r) => r.checked).length });
    for (const r of found) if (opts.all || !r.checked) rows.push({ file: input.name, ...r });
  }
  const listed = opts.by ? byOwner(rows) : rows;
  if (opts.ics) {
    const text = icsCalendar(calendar, stamp ?? '1970-01-01');
    if (output === null) io.stdout(text);
    else {
      try {
        fs.writeFileSync(output, text);
      } catch (error) {
        return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
      }
      io.stderr(`${shown(output)}: ${calendar.length} ${calendar.length === 1 ? 'task' : 'tasks'}\n`);
    }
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

\`--ics\` puts the action items in people's calendars: it prints an iCalendar
file (RFC 5545), or writes it with \`-o tasks.ics\`, with one to-do per open item
that has a due date, for Outlook, Google Calendar or Apple Calendar to import.
Each to-do has the item's words as its summary, the due date, the doc's title
and heading as its description, the doc's \`meta.tags\` as categories and the
owner as \`X-OWNER\`; \`--owner ada\` keeps one owner's items and \`--all\` adds
the open items with no due date. Each UID comes from the doc's path and the
item's id (else its block path), and the stamp is the day the newest doc last
changed, so the same docs give the same file. \`--base-url\` adds each item's
page address; nothing is fetched or sent.`;
