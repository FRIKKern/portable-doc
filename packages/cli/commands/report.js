// SPDX-License-Identifier: Apache-2.0
// `portable-doc report <folder>`: one offline HTML page of a docs folder's health, for a CI artifact:
// each doc's problems (check's validate, lint and links), its size (stats) and links (graph), the dead links and orphans.

import fs from 'node:fs';
import path from 'node:path';
import { budgetUse } from '../budget.js';
import { changedFiles } from '../changed-docs.js';
import { md } from '../check-markdown.js';
import { limitsFor } from '../budget-paths.js';
import { isFolder, jsonFiles } from '../check.js';
import { readConfig } from '../config.js';
import { esc } from '../diff-html.js';
import { stats } from '../doc-stats.js';
import { orphansOf } from '../graph-map.js';
import { UsageError, jsonText, load, parseArgs, sameFile, standalonePage, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { CHECKS, RUN, lintOptionsOf } from './check.js';
import { edges } from './graph.js';

export const order = 8.82;
export const synopsis = '<folder or file...>';
export const summary = "write one HTML page of a docs folder's problems, sizes, links and orphans";
export const usage = `Usage: portable-doc report <folder|file...> [-o <file>] [--json | --markdown] [--since <ref>] [--fail-on problems] [--no-config]

Runs check's validate, lint and links over every .json doc under the folder (as check picks them,
portable-doc.json's lint choices and exclude globs included), counts each doc as stats does and links
the docs as graph does, then writes one standalone HTML page: a summary line (docs, problems per check,
orphans, dead links), a table of the docs (file, title, words, minutes, problems, links in and out)
sorted by a click on a column head, each row opening on its problems with their block paths, and the
lists of dead links and orphans. With a budget in portable-doc.json, each doc's row opens on the
percent of its size budget it uses, as stats shows it (JSON: budget { words, minutes, sections }). No script, no outside assets, render --standalone's
Content-Security-Policy, so it opens offline. At most 10,000 docs.
  -o, --output <file>    write the page (or the JSON) to this file, not stdout; never an input
  --json                 write the same data as JSON: { summary, docs, deadLinks, orphans }
  --markdown             write it as Markdown to paste into a pull request or wiki: the summary line,
                         a table of problems by check, the 20 docs with the most problems (file
                         linked, title, words, problems), dead links and orphans (50 of each at most)
  --since <ref>          list only the docs added, copied, modified or renamed since the merge base
                         of <ref> and HEAD, as check --since picks them; links and orphans still
                         count every doc under the folder
  --fail-on problems     exit 1 when any check lists a problem or a doc cannot be read
  --no-config            leave portable-doc.json out
Exit: 0 written (a report, whatever it holds), 1 --fail-on problems and one was found, 2 usage error,
an -o file it cannot write, or --since outside a git checkout or with an unknown ref.`;

export const flags = { '--output': 'output=', '-o': 'output=', '--json': 'json', '--markdown': 'markdown', '--since': 'since=', '--fail-on': 'failOn=', '--no-config': 'noConfig' };

/** The most docs one report reads. */
export const MAX_DOCS = 10000;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// The report runs check's checks but budget, which needs portable-doc.json's budget.
const REPORTED = CHECKS.filter((c) => c !== 'budget');

/**
 * The report's data for `docs` ([{ file, name, doc }]) and `unread` ([{ name, failure }]): { summary, docs, deadLinks, orphans }.
 * With `config` holding a budget, each read doc's row gains budget, its percents as stats --sections gives them.
 */
export function reportData(docs, unread, lintOptions, config = null) {
  const list = edges(docs);
  const rows = docs.map((d) => {
    const problems = REPORTED.flatMap((check) => RUN[check](d.file, d.doc, lintOptions).map((p) => ({ check, rule: p.rule, path: p.path, message: p.message })));
    const { words, minutes } = stats(d.doc);
    const title = isMap(d.doc) && typeof d.doc.title === 'string' ? d.doc.title.trim() : '';
    const row = { file: d.name, title, words, minutes, problems, in: list.filter((e) => e.to === d.file).length, out: list.filter((e) => e.from === d.file).length };
    const use = config?.budget ? budgetUse(d.doc, limitsFor(config.budget, config.dir, d.file)) : null;
    return use ? { ...row, budget: use } : row;
  });
  for (const u of unread) rows.push({ file: u.name, title: '', words: 0, minutes: 0, problems: [{ check: 'read', rule: u.failure.kind, path: '', message: u.failure.message }], in: 0, out: 0 });
  const all = rows.flatMap((r) => r.problems);
  const problems = Object.fromEntries(REPORTED.map((c) => [c, all.filter((p) => p.check === c).length]));
  if (unread.length) problems.read = unread.length;
  const nameOf = new Map(docs.map((d) => [d.file, d.name]));
  const orphans = orphansOf(docs.map((d) => d.file), list).map((f) => nameOf.get(f));
  const deadLinks = rows.flatMap((r) => r.problems.filter((p) => p.check === 'links').map((p) => ({ file: r.file, path: p.path, message: p.message })));
  return { summary: { docs: rows.length, problems, orphans: orphans.length, deadLinks: deadLinks.length }, docs: rows, deadLinks, orphans };
}

// The table's columns: [key, head, numeric]. Text sorts A to Z, numbers largest first.
const COLUMNS = [['file', 'File'], ['title', 'Title'], ['words', 'Words', true], ['minutes', 'Minutes', true], ['problems', 'Problems', true], ['in', 'In', true], ['out', 'Out', true]];
const cell = (row, key) => (key === 'problems' ? row.problems.length : row[key]);

// Each row's place when sorted by each column, set on the row as --by-<key> for CSS order: no script needed.
function ranks(rows) {
  return COLUMNS.map(([key, , numeric]) => {
    const order = rows.map((_, i) => i).sort((a, b) => {
      const [x, y] = [cell(rows[a], key), cell(rows[b], key)];
      return (numeric ? y - x : x < y ? -1 : x > y ? 1 : 0) || a - b;
    });
    const place = [];
    order.forEach((row, n) => (place[row] = n));
    return place;
  });
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const grid = 'display: grid; grid-template-columns: minmax(8rem, 2fr) minmax(8rem, 2fr) repeat(5, minmax(4rem, 1fr)); gap: 0 .75rem; padding: .25rem .5rem;';
const CSS = `body > main { max-width: 72rem; }
.sort { position: absolute; opacity: 0; pointer-events: none; }
.rows { display: flex; flex-direction: column; border: 1px solid GrayText; }
.head { order: -1; ${grid} font-weight: bold; border-bottom: 1px solid GrayText; }
.head label { cursor: pointer; text-decoration: underline dotted; }
.row > summary { ${grid} cursor: pointer; }
.row > summary > span { overflow-wrap: anywhere; }
.row.bad > summary { background: color-mix(in srgb, Mark 30%, transparent); }
.row ul { margin: .25rem 0 .5rem 2rem; }
code { font-size: .9em; }
${COLUMNS.map(([key]) => `#by-${key}:checked ~ .rows > .row { order: var(--by-${key}); }\n#by-${key}:checked ~ .rows label[for="by-${key}"] { text-decoration: underline; }`).join('\n')}`;

const percents = (b) => [b.words === null ? '' : `words ${b.words}%`, b.minutes === null ? '' : `minutes ${b.minutes}%`].filter(Boolean).join(', ');
// A row's budget use, as a line above its problems; '' without a budget.
const budgetLine = (b) => {
  if (!b) return '';
  const parts = [percents(b), ...b.sections.filter((s) => percents(s)).map((s) => `<code>${esc(s.path)}</code> ${percents(s)}`)].filter(Boolean);
  return parts.length ? `<p>Budget: ${parts.join('; ')}</p>` : '';
};
const problemItem = (p) => `<li><code>${esc(p.check)} ${esc(p.rule)}</code> at <code>${esc(p.path || '(root)')}</code>: ${esc(p.message)}</li>`;

/** The report as one standalone HTML page; `refresh` seconds, when given, add a meta refresh (watch --report-refresh). */
export function reportPage(data, { refresh = 0 } = {}) {
  const { summary: s, docs, deadLinks, orphans } = data;
  const counts = Object.entries(s.problems).map(([check, n]) => `${esc(check)} ${n}`).join(', ');
  const place = ranks(docs);
  const rows = docs.map((r, i) => {
    const style = COLUMNS.map(([key], c) => `--by-${key}: ${place[c][i]}`).join('; ');
    const cells = COLUMNS.map(([key]) => `<span>${esc(cell(r, key))}</span>`).join('');
    const body = budgetLine(r.budget) + (r.problems.length ? `<ul>${r.problems.map(problemItem).join('')}</ul>` : '<p>No problems.</p>');
    return `<details class="row${r.problems.length ? ' bad' : ''}" style="${style}"><summary>${cells}</summary>${body}</details>`;
  });
  const radios = COLUMNS.map(([key], c) => `<input class="sort" type="radio" name="sort" id="by-${key}"${c ? '' : ' checked'}>`).join('');
  const heads = COLUMNS.map(([key, head]) => `<label for="by-${key}">${head}</label>`).join('');
  const listOf = (items, none) => (items.length ? `<ul>\n${items.join('\n')}\n</ul>` : `<p>${none}</p>`);
  const body = `<h1>Docs report</h1>
<p class="summary">${plural(s.docs, 'doc')}; problems: ${counts}; ${plural(s.orphans, 'orphan')}; ${plural(s.deadLinks, 'dead link')}</p>
<div class="table">${radios}
<div class="rows"><div class="head">${heads}</div>
${rows.join('\n')}
</div></div>
<h2>Dead links</h2>
${listOf(deadLinks.map((d) => `<li><code>${esc(d.file)}</code> at <code>${esc(d.path || '(root)')}</code>: ${esc(d.message)}</li>`), 'No dead links.')}
<h2>Orphans</h2>
${listOf(orphans.map((f) => `<li><code>${esc(f)}</code></li>`), 'No orphans: every doc has a link to it.')}
`;
  return standalonePage({ title: 'Docs report', css: CSS, body, head: refresh ? `<meta http-equiv="refresh" content="${Number(refresh)}">` : '' });
}

/** `data` cut to the docs whose names `keep` holds, its summary counted again over them. */
export function onlyDocs(data, keep) {
  const docs = data.docs.filter((r) => keep.has(r.file));
  const all = docs.flatMap((r) => r.problems);
  const problems = Object.fromEntries(Object.keys(data.summary.problems).map((c) => [c, all.filter((p) => p.check === c).length]));
  const deadLinks = data.deadLinks.filter((d) => keep.has(d.file));
  const orphans = data.orphans.filter((f) => keep.has(f));
  return { summary: { docs: docs.length, problems, orphans: orphans.length, deadLinks: deadLinks.length }, docs, deadLinks, orphans };
}

/** The most rows the Markdown's worst-docs table holds, and the most items each of its lists holds. */
export const MARKDOWN_WORST = 20;
export const MARKDOWN_LIST = 50;

const capped = (items, line) => {
  const shownItems = items.slice(0, MARKDOWN_LIST).map(line);
  const more = items.length - shownItems.length;
  return `${shownItems.join('\n')}\n${more > 0 ? `- and ${more} more\n` : ''}`;
};

/**
 * The report as Markdown, every text from a doc or a path escaped as explain --markdown escapes it.
 * `href(name)` gives a doc's link target; `since`, when given, names the ref in the heading.
 */
export function reportMarkdown(data, { href = (name) => name, since } = {}) {
  const { summary: s, docs, deadLinks, orphans } = data;
  const counts = Object.entries(s.problems).map(([check, n]) => `${check} ${n}`).join(', ');
  const target = (name) => encodeURI(href(name)).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  // Most problems first; at a tie an invalid or unreadable doc first, then by name.
  const invalid = (r) => (r.problems.some((p) => p.check === 'validate' || p.check === 'read') ? 1 : 0);
  const worst = docs
    .filter((r) => r.problems.length)
    .sort((a, b) => b.problems.length - a.problems.length || invalid(b) - invalid(a) || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
    .slice(0, MARKDOWN_WORST);
  const out = [`# Docs report${since === undefined ? '' : ` since ${md(since)}`}\n`, `${md(`${plural(s.docs, 'doc')}; problems: ${counts}; ${plural(s.orphans, 'orphan')}; ${plural(s.deadLinks, 'dead link')}`)}\n`];
  out.push(`| Check | Problems |\n| --- | ---: |\n${Object.entries(s.problems).map(([check, n]) => `| ${md(check)} | ${n} |\n`).join('')}`);
  out.push(`## Docs with the most problems\n`);
  if (worst.length) {
    const rows = worst.map((r) => `| [${md(r.file)}](${target(r.file)}) | ${md(r.title)} | ${r.words} | ${r.problems.length} |\n`).join('');
    const left = docs.filter((r) => r.problems.length).length - worst.length;
    out.push(`| File | Title | Words | Problems |\n| --- | --- | ---: | ---: |\n${rows}${left > 0 ? `\nand ${left} more docs with problems\n` : ''}`);
  } else out.push('No problems.\n');
  out.push(`## Dead links\n`, deadLinks.length ? capped(deadLinks, (d) => `- ${md(d.file)} at ${md(d.path || '(root)')}: ${md(d.message)}`) : 'No dead links.\n');
  out.push(`## Orphans\n`, orphans.length ? capped(orphans, (f) => `- ${md(f)}`) : 'No orphans: every doc has a link to it.\n');
  return out.join('\n');
}

export async function run(args, io) {
  const { files: given, opts } = parseArgs(flags, args);
  if (!given.length || given.includes('-')) throw new UsageError('give a folder or files; report does not read stdin');
  if (opts.json && opts.markdown) throw new UsageError('--json and --markdown cannot be used together');
  if (opts.failOn !== undefined && opts.failOn !== 'problems') throw new UsageError(`--fail-on takes problems, not ${shown(opts.failOn)}`);
  const config = opts.noConfig ? null : readConfig();
  const lintOptions = lintOptionsOf({}, config);
  const inputs = [...new Set(given.flatMap((f) => (isFolder(f) ? jsonFiles(f, config) : [f])))];
  if (inputs.length > MAX_DOCS) throw new UsageError(`${inputs.length} docs is more than one report reads (${MAX_DOCS}); give a smaller folder`);
  const output = opts.output === undefined || opts.output === '-' ? null : opts.output;
  if (output !== null && inputs.some((f) => sameFile(f, output))) throw new UsageError('-o would overwrite an input');
  let changed = null; // under --since, the full paths of the docs changed since the ref
  if (opts.since !== undefined) {
    const got = changedFiles(opts.since, given);
    if (got.error) return io.stderr(`${got.error}\n`), 2;
    changed = new Set(got.files.map((f) => path.resolve(f.file)));
  }
  const docs = [];
  const unread = [];
  const fileOf = new Map(); // each doc's name, as rows give it, to its path
  for (const file of inputs) {
    const input = await load(file, io);
    fileOf.set(input.name, file);
    if (input.failure) unread.push(input);
    else docs.push({ file, name: input.name, doc: input.doc });
  }
  const whole = reportData(docs, unread, lintOptions, config);
  const data = changed ? onlyDocs(whole, new Set([...fileOf].filter(([, f]) => changed.has(path.resolve(f))).map(([name]) => name))) : whole;
  // Markdown links each doc from where the page lands: -o's folder, else the current one.
  const from = output === null ? process.cwd() : path.dirname(path.resolve(output));
  const href = (name) => path.relative(from, path.resolve(fileOf.get(name) ?? name)).split(path.sep).join('/');
  const out = opts.json ? jsonText(data) : opts.markdown ? reportMarkdown(data, { href, since: opts.since }) : reportPage(data);
  if (output === null) io.stdout(out);
  else {
    try {
      fs.writeFileSync(output, out);
    } catch (error) {
      return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
    }
  }
  return opts.failOn && data.docs.some((r) => r.problems.length) ? 1 : 0;
}

export const readme = `## Report

\`\`\`console
$ npx portable-doc report content/ -o report.html
$ npx portable-doc report content/ --json --fail-on problems
$ npx portable-doc report content/ --markdown -o health.md
\`\`\`

\`report\` writes one HTML page of a docs folder's health, to open after CI or
keep as its artifact. It runs \`check\`'s validate, lint and links over the
same docs \`check\` picks, counts each doc as \`stats\` does and links the docs
as \`graph\` does. The page holds a summary line (docs, problems per check,
orphans, dead links), a table of the docs (file, title, words, minutes,
problems, links in and out) that sorts by a click on a column head, each row
opening on its problems with their block paths, and the lists of dead links
and orphans. With a \`budget\` in \`portable-doc.json\`, each row opens on
the percent of its size budget the doc uses, as \`stats\` shows it, and in
JSON each doc gains \`budget: { words, minutes, sections }\`. It needs no
script and no outside file and carries the
Content-Security-Policy \`render --standalone\` uses, so it opens offline.
\`--json\` writes the same data as \`{ summary, docs, deadLinks, orphans }\`.
It exits 0 whatever the docs hold, as a report; \`--fail-on problems\` exits
1 when a check lists a problem or a doc cannot be read. At most 10,000 docs.

\`--markdown\` writes the same health as Markdown to paste into a pull
request comment or a wiki page: a heading, the summary line, a table of
problems by check, a table of the 20 docs with the most problems (the file
as a relative link, title, words, problems; an invalid doc first at a tie),
and the dead links and orphans, 50 of each at most with an \`and N more\`
line. Every text is escaped as
\`explain --markdown\` escapes it. \`--since <ref>\` lists only the docs
changed since the merge base of the ref and HEAD, as \`check --since\` picks
them, while links and orphans are still worked out over the whole folder.`;
