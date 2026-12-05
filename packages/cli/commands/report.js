// SPDX-License-Identifier: Apache-2.0
// `portable-doc report <folder>`: one offline HTML page of a docs folder's health, for a CI artifact:
// each doc's problems (check's validate, lint and links), its size (stats) and links (graph), the dead links and orphans.

import fs from 'node:fs';
import path from 'node:path';
import { budgetUse } from '../budget.js';
import { limitsFor } from '../budget-paths.js';
import { applyBaseline, readBaseline } from '../check-baseline.js';
import { fingerprints } from '../check-gitlab.js';
import { isFolder, jsonFiles } from '../check.js';
import { PICK_FLAGS, PICK_USAGE } from '../pick.js';
import { CONFIG_FLAGS, CONFIG_HELP, configOf } from '../config.js';
import { esc } from '../diff-html.js';
import { changedFiles } from '../changed-docs.js';
import { stats } from '../doc-stats.js';
import { orphansOf } from '../graph-map.js';
import { UsageError, jsonText, load, parseArgs, readWords, sameFile, standalonePage, writeWords } from '../shared.js';
import { newLine, reportMarkdown } from '../report-markdown.js';
import { changesHtml, changesMarkdown, compareReports, readSaved, savedReport } from '../report-compare.js';
import { PERIODS, statsTrend, trendSection } from '../stats-trend.js';
import { shown } from '../words.js';
import { CHECKS, RUN, lintOptionsOf, problemsAt } from './check.js';
import { accessibilityOf } from './accessibility.js';
import { edges } from './graph.js';
import { isStub } from '../links-create-missing.js';

export const order = 8.82;
export const synopsis = '<folder or file...>';
export const summary = "write one HTML page of a docs folder's problems, sizes, links and orphans";
export const usage = `Usage: portable-doc report <folder|file...> [-o <file>] [--json | --markdown [--since <ref>]] [--fail-on problems]
                       [--new-since <ref>] [--trend week|month] [--save <file>] [--compare <file>] [--no-config] [--config <file>] [--config-profile <profile>] [--baseline <file> [--show-baselined]]

Runs check's validate, lint and links over every .json doc under the folder (as check picks them,
portable-doc.json's lint choices and exclude globs included), counts each doc as stats does and links
the docs as graph does, then writes one standalone HTML page: a summary line (docs, problems per check,
orphans, dead links), a table of the docs (file, title, words, minutes, problems, accessibility, links
in and out) sorted by a click on a column head, each row opening on its problems with their block paths, and the
lists of dead links and orphans, and of stubs (docs links --create-missing wrote, meta.stub true; JSON: stubs)
when there are any. With a budget in portable-doc.json, each doc's row opens on the
percent of its size budget it uses, as stats shows it (JSON: budget { words, minutes, sections }). No script, no outside assets, render --standalone's
Content-Security-Policy, so it opens offline. At most 10,000 docs.
  -o, --output <file>    write the page (or the JSON) to this file, not stdout; never an input
  --json                 write the same data as JSON: { summary, docs, deadLinks, orphans }
  --markdown             write it as Markdown to paste into a pull request or wiki: the totals, a table of
                         problems by check, the 20 docs with the most problems (file linked, title, words,
                         problems), and the dead links and orphans, 50 of each at most; all text escaped
  --since <ref>          with --markdown, list only the docs added or changed since the merge base of <ref>
                         and HEAD, as check --since picks them; the totals still count every doc
  --new-since <ref>      list only the docs changed since the merge base of <ref> and HEAD, each with only the
                         problems check --new-since calls new (its fingerprints, against the doc at the ref),
                         and the folder's problem totals at the ref and now; --markdown leads with
                         "N new problems in M docs" (JSON: summary since, new { problems, docs }, totals { then, now })
  --trend <week|month>   add a Growth section: an SVG line chart of the docs' words and count per week or month,
                         read from git as stats --trend reads them, with a table of the same numbers and each
                         period's problems by check beside it (JSON: trend [{ period, docs, words, sections,
                         problems }]); not with --markdown
  --save <file>          also write the report's data as JSON to this file, to --compare against later
  --compare <file>       add a Changes section against a report --save wrote: docs added and removed, problems
                         new and fixed (matched by doc, check, rule and message), dead links gained and fixed, and
                         words then and now per doc, largest change first (JSON: changes); not with --new-since
  --fail-on problems     exit 1 when any check lists a problem or a doc cannot be read
  --baseline <file>      check --baseline's file (default: portable-doc.json's baseline): its problems are left
                         out of the lists and counted apart, per doc and in the summary (JSON: baselined)
  --show-baselined       with a baseline, also list them in their own collapsed section (JSON: a baselined list)
  --no-config            leave portable-doc.json out, its baseline too
${PICK_USAGE}
${CONFIG_HELP}
Exit: 0 written (a report, whatever it holds), 1 --fail-on problems and a new one was found, 2 usage error,
an -o file it cannot write, a baseline or --compare file it cannot read, a --compare file
that is not a saved report, a --save file it cannot write, or --since, --new-since or --trend outside a git checkout or with an unknown ref.`;

export const flags = { ...PICK_FLAGS, '--output': 'output=', '-o': 'output=', '--json': 'json', '--fail-on': 'failOn=', ...CONFIG_FLAGS, '--baseline': 'baseline=', '--show-baselined': 'showBaselined', '--markdown': 'markdown', '--since': 'since=', '--new-since': 'newSince=', '--trend': 'trend=', '--save': 'save=', '--compare': 'compare=' };

/** The most docs one report reads. */
export const MAX_DOCS = 10000;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// The report runs check's checks but budget, which needs portable-doc.json's budget.
const REPORTED = CHECKS.filter((c) => c !== 'budget');

/**
 * The baseline report reads: { file, entries } from --baseline (`given`), else from portable-doc.json's baseline;
 * null with none; { error } in plain words when it cannot be read.
 */
export function baselineFor(given, config) {
  const file = given ?? (config?.baseline ? path.join(config.dir, config.baseline) : undefined);
  if (file === undefined) return null;
  const read = readBaseline(file);
  return read.error ? read : { file, entries: read.entries };
}

/**
 * `rows`' problems held against baseline `entries` as check --baseline holds them: each row keeps its new problems
 * and gains baselined, how many it lost; returns those lost, each as { file, check, rule, path, message }.
 * Each doc's path is taken from the working folder, as check's, or from `folder` when given (lsp's rule).
 */
function holdBack(rows, docs, entries, folder) {
  const flat = rows.flatMap((r) => r.problems.map((p) => ({ file: r.file, ...p })));
  const { kept } = applyBaseline(flat, fingerprints(flat, new Map(docs.map((d) => [d.name, folder ? path.relative(folder, d.file) : d.file]))), entries, new Set(), REPORTED);
  const fresh = new Set(kept);
  const old = [];
  let i = 0;
  for (const r of rows) {
    const mine = flat.slice(i, (i += r.problems.length));
    r.problems = mine.filter((p) => fresh.has(p)).map(({ file, ...p }) => p);
    r.baselined = mine.length - r.problems.length;
    for (const p of mine) if (!fresh.has(p)) old.push(p);
  }
  return old;
}

/**
 * The report's data for `docs` ([{ file, name, doc }]) and `unread` ([{ name, failure }]): { summary, docs, deadLinks, orphans }.
 * With `config` holding a budget, each read doc's row gains budget, its percents as stats --sections gives them.
 * With `baseline` ({ entries, show, folder? }), its problems leave the rows, counted as baselined in each row and the summary;
 * with show, the data gains baselined, the list of them.
 */
export function reportData(docs, unread, lintOptions, config = null, baseline = null) {
  const list = edges(docs);
  const rows = docs.map((d) => {
    const problems = REPORTED.flatMap((check) => RUN[check](d.file, d.doc, lintOptions).map((p) => ({ check, rule: p.rule, path: p.path, message: p.message })));
    const { words, minutes } = stats(d.doc);
    const title = isMap(d.doc) && typeof d.doc.title === 'string' ? d.doc.title.trim() : '';
    const row = { file: d.name, title, words, minutes, problems, accessibility: accessibilityOf(d.doc).score, in: list.filter((e) => e.to === d.file).length, out: list.filter((e) => e.from === d.file).length };
    const use = config?.budget ? budgetUse(d.doc, limitsFor(config.budget, config.dir, d.file)) : null;
    return use ? { ...row, budget: use } : row;
  });
  const old = baseline ? holdBack(rows, docs, baseline.entries, baseline.folder) : null;
  for (const u of unread) rows.push({ file: u.name, title: '', words: 0, minutes: 0, problems: [{ check: 'read', rule: u.failure.kind, path: '', message: u.failure.message }], accessibility: null, in: 0, out: 0, ...(old ? { baselined: 0 } : {}) });
  const all = rows.flatMap((r) => r.problems);
  const problems = Object.fromEntries(REPORTED.map((c) => [c, all.filter((p) => p.check === c).length]));
  if (unread.length) problems.read = unread.length;
  const nameOf = new Map(docs.map((d) => [d.file, d.name]));
  const orphans = orphansOf(docs.map((d) => d.file), list).map((f) => nameOf.get(f));
  const deadLinks = rows.flatMap((r) => r.problems.filter((p) => p.check === 'links').map((p) => ({ file: r.file, path: p.path, message: p.message })));
  const summary = { docs: rows.length, problems, ...(old ? { baselined: old.length } : {}), orphans: orphans.length, deadLinks: deadLinks.length };
  const stubs = docs.filter((d) => isStub(d.doc)).map((d) => d.name);
  return { summary, docs: rows, deadLinks, orphans, ...(stubs.length ? { stubs } : {}), ...(old && baseline.show ? { baselined: old } : {}) };
}

/**
 * --new-since: `data` (reportData's for `docs`) narrowed to the docs named in `changed`, each keeping only the problems
 * check --new-since calls new: their fingerprints not among the doc's at commit `base`; a doc unread now keeps its read problem.
 * The summary counts those and gains since (`ref`), new { problems, docs } and totals { then, now }, the folder's problems.
 */
export function newSinceData(data, docs, changed, base, ref, lintOptions) {
  const count = (rows) => rows.reduce((n, r) => n + r.problems.length, 0);
  const now = count(data.docs);
  const sources = new Map(docs.map((d) => [d.name, d.file]));
  const then = problemsAt(base, docs.filter((d) => changed.has(d.name)), REPORTED, lintOptions);
  const before = new Set(fingerprints(then, sources));
  const rows = data.docs.filter((r) => changed.has(r.file));
  // At the ref, the docs unchanged since had the problems they have now.
  const atRef = now - count(rows) + then.length;
  for (const r of rows) {
    const prints = fingerprints(r.problems.map((p) => ({ file: r.file, ...p })), sources);
    r.problems = r.problems.filter((p, i) => p.check === 'read' || !before.has(prints[i]));
  }
  const all = rows.flatMap((r) => r.problems);
  const problems = Object.fromEntries(Object.keys(data.summary.problems).map((c) => [c, all.filter((p) => p.check === c).length]));
  const deadLinks = rows.flatMap((r) => r.problems.filter((p) => p.check === 'links').map((p) => ({ file: r.file, path: p.path, message: p.message })));
  const orphans = data.orphans.filter((name) => changed.has(name));
  const fresh = { problems: all.length, docs: rows.filter((r) => r.problems.length).length };
  return { summary: { docs: rows.length, problems, since: ref, new: fresh, totals: { then: atRef, now }, orphans: orphans.length, deadLinks: deadLinks.length }, docs: rows, deadLinks, orphans };
}

// The table's columns: [key, head, numeric]. Text sorts A to Z, numbers largest first.
const COLUMNS = [['file', 'File'], ['title', 'Title'], ['words', 'Words', true], ['minutes', 'Minutes', true], ['problems', 'Problems', true], ['accessibility', 'Accessibility', true], ['in', 'In', true], ['out', 'Out', true]];
const cell = (row, key) => (key === 'problems' ? row.problems.length : row[key] ?? '');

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
const grid = 'display: grid; grid-template-columns: minmax(8rem, 2fr) minmax(8rem, 2fr) repeat(6, minmax(4rem, 1fr)); gap: 0 .75rem; padding: .25rem .5rem;';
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
.growth { display: flex; flex-wrap: wrap; gap: 1rem; align-items: flex-start; }
.growth svg { max-width: 100%; height: auto; }
.trend-table td { text-align: right; padding: 0 .5rem; }
${COLUMNS.map(([key]) => `#by-${key}:checked ~ .rows > .row { order: var(--by-${key}); }\n#by-${key}:checked ~ .rows label[for="by-${key}"] { text-decoration: underline; }`).join('\n')}`;

const percents = (b) => [b.words === null ? '' : `words ${b.words}%`, b.minutes === null ? '' : `minutes ${b.minutes}%`].filter(Boolean).join(', ');
// A row's budget use, as a line above its problems; '' without a budget.
const budgetLine = (b) => {
  if (!b) return '';
  const parts = [percents(b), ...b.sections.filter((s) => percents(s)).map((s) => `<code>${esc(s.path)}</code> ${percents(s)}`)].filter(Boolean);
  return parts.length ? `<p>Budget: ${parts.join('; ')}</p>` : '';
};
const where = (p) => `<code>${esc(p.check)} ${esc(p.rule)}</code> at <code>${esc(p.path || '(root)')}</code>: ${esc(p.message)}`;
const problemItem = (p) => `<li>${where(p)}</li>`;
// With a baseline, the problems it holds back in a row, after its new ones.
const heldLine = (n) => (n ? `<p>${plural(n, 'baselined problem')} not listed.</p>` : '');

// --show-baselined: the baseline's problems, closed until clicked.
const baselinedSection = (list) => `<h2>Baselined problems</h2>
<details class="baselined"><summary>${plural(list.length, 'problem')} the baseline accepts</summary>
${list.length ? `<ul>\n${list.map((p) => `<li><code>${esc(p.file)}</code>: ${where(p)}</li>`).join('\n')}\n</ul>` : '<p>None.</p>'}
</details>
`;

/** The report as one standalone HTML page; `refresh` seconds, when given, add a meta refresh (watch --report-refresh). */
export function reportPage(data, { refresh = 0 } = {}) {
  const { summary: s, docs, deadLinks, orphans } = data;
  const counts = Object.entries(s.problems).map(([check, n]) => `${esc(check)} ${n}`).join(', ');
  const problems = s.baselined === undefined && !s.new ? `problems: ${counts}` : `new problems: ${counts}${s.baselined === undefined ? '' : `; ${plural(s.baselined, 'baselined problem')}`}`;
  const lead = s.new ? `<p class="new">${esc(newLine(s))}</p>\n` : '';
  const place = ranks(docs);
  const rows = docs.map((r, i) => {
    const style = COLUMNS.map(([key], c) => `--by-${key}: ${place[c][i]}`).join('; ');
    const cells = COLUMNS.map(([key]) => `<span>${esc(cell(r, key))}</span>`).join('');
    const none = r.baselined === undefined && !s.new ? 'No problems.' : 'No new problems.';
    const body = budgetLine(r.budget) + (r.problems.length ? `<ul>${r.problems.map(problemItem).join('')}</ul>` : `<p>${none}</p>`) + heldLine(r.baselined);
    return `<details class="row${r.problems.length ? ' bad' : ''}" style="${style}"><summary>${cells}</summary>${body}</details>`;
  });
  const radios = COLUMNS.map(([key], c) => `<input class="sort" type="radio" name="sort" id="by-${key}"${c ? '' : ' checked'}>`).join('');
  const heads = COLUMNS.map(([key, head]) => `<label for="by-${key}">${head}</label>`).join('');
  const listOf = (items, none) => (items.length ? `<ul>\n${items.join('\n')}\n</ul>` : `<p>${none}</p>`);
  const body = `<h1>Docs report</h1>
${lead}<p class="summary">${plural(s.docs, 'doc')}; ${problems}; ${plural(s.orphans, 'orphan')}; ${plural(s.deadLinks, 'dead link')}</p>
${data.changes ? changesHtml(data.changes) : ''}<div class="table">${radios}
<div class="rows"><div class="head">${heads}</div>
${rows.join('\n')}
</div></div>
<h2>Dead links</h2>
${listOf(deadLinks.map((d) => `<li><code>${esc(d.file)}</code> at <code>${esc(d.path || '(root)')}</code>: ${esc(d.message)}</li>`), 'No dead links.')}
<h2>Orphans</h2>
${listOf(orphans.map((f) => `<li><code>${esc(f)}</code></li>`), 'No orphans: every doc has a link to it.')}
${data.stubs ? `<h2>Stubs</h2>\n<p>Linked to but not written yet.</p>\n${listOf(data.stubs.map((f) => `<li><code>${esc(f)}</code></li>`), '')}\n` : ''}${data.baselined ? baselinedSection(data.baselined) : ''}${data.trend ? trendSection(data.trend) : ''}`;
  return standalonePage({ title: 'Docs report', css: CSS, body, head: refresh ? `<meta http-equiv="refresh" content="${Number(refresh)}">` : '' });
}

export async function run(args, io) {
  const { files: given, opts } = parseArgs(flags, args);
  if (!given.length || given.includes('-')) throw new UsageError('give a folder or files; report does not read stdin');
  if (opts.failOn !== undefined && opts.failOn !== 'problems') throw new UsageError(`--fail-on takes problems, not ${shown(opts.failOn)}`);
  if (opts.json && opts.markdown) throw new UsageError('--json and --markdown cannot be used together');
  if (opts.since !== undefined && !opts.markdown) throw new UsageError('--since goes with --markdown');
  const newSince = opts.newSince !== undefined;
  if (newSince && opts.since !== undefined) throw new UsageError('--since and --new-since cannot be used together');
  if (newSince && (opts.baseline !== undefined || opts.showBaselined)) throw new UsageError('--new-since holds the docs against the ref instead of a baseline: leave out --baseline');
  if (opts.baseline === '' || opts.baseline === '-') throw new UsageError('--baseline takes the baseline file check --write-baseline wrote');
  if (opts.trend !== undefined && !PERIODS.includes(opts.trend)) throw new UsageError(`--trend takes week or month, not ${shown(opts.trend)}`);
  if (opts.trend !== undefined && opts.markdown) throw new UsageError('--trend draws a chart on the page or adds trend to --json, not --markdown');
  if (opts.compare !== undefined && newSince) throw new UsageError('--compare holds the folder against a saved report: leave out --new-since');
  for (const name of ['save', 'compare']) if (opts[name] === '' || opts[name] === '-') throw new UsageError(`--${name} takes a file, not stdin or stdout`);
  let saved = null;
  if (opts.compare !== undefined) {
    let text;
    try {
      text = fs.readFileSync(opts.compare, 'utf8');
    } catch (error) {
      return io.stderr(`${shown(opts.compare)}: cannot read: ${readWords(error)}\n`), 2;
    }
    try {
      saved = readSaved(JSON.parse(text));
    } catch {
      saved = null;
    }
    if (!saved) throw new UsageError(`${shown(opts.compare)} is not a report --save wrote`);
  }
  const config = configOf(opts);
  const lintOptions = lintOptionsOf({}, config);
  const baseline = newSince ? null : baselineFor(opts.baseline, config);
  if (opts.showBaselined && !baseline) throw new UsageError('--show-baselined needs --baseline <file> or a baseline in portable-doc.json');
  if (baseline?.error) return io.stderr(`${baseline.error}\n`), 2;
  // A baseline, or a saved report, kept in a reported folder is not a doc, as for check.
  const kept = (f) => [opts.save, opts.compare].every((k) => k === undefined || !sameFile(f, k));
  const inputs = [...new Set(given.flatMap((f) => (isFolder(f) ? jsonFiles(f, config).filter(kept) : [f])))].filter((f) => !baseline || !sameFile(f, baseline.file));
  if (inputs.length > MAX_DOCS) throw new UsageError(`${inputs.length} docs is more than one report reads (${MAX_DOCS}); give a smaller folder`);
  const output = opts.output === undefined || opts.output === '-' ? null : opts.output;
  if (output !== null && inputs.some((f) => sameFile(f, output))) throw new UsageError('-o would overwrite an input');
  if (opts.save !== undefined && inputs.some((f) => sameFile(f, opts.save))) throw new UsageError('--save would overwrite an input');
  if (opts.save !== undefined && output !== null && sameFile(opts.save, output)) throw new UsageError('--save and -o name the same file');
  let only = null;
  let at = null; // under --new-since, the merge base's commit
  const ref = opts.since ?? opts.newSince;
  if (ref !== undefined) {
    const got = changedFiles(ref, given);
    if (got.error) return io.stderr(`${newSince ? got.error.replace('--since', '--new-since') : got.error}\n`), 2;
    only = new Set(got.files.map((f) => path.resolve(f.file)));
    at = got.base;
  }
  const docs = [];
  const unread = [];
  const files = new Map();
  for (const file of inputs) {
    const input = await load(file, io);
    files.set(input.name, file);
    if (input.failure) unread.push(input);
    else docs.push({ file, name: input.name, doc: input.doc });
  }
  const all = reportData(docs, unread, lintOptions, config, baseline && { entries: baseline.entries, show: Boolean(opts.showBaselined) });
  const listed = only && new Set([...files].filter(([, f]) => only.has(path.resolve(f))).map(([name]) => name));
  const data = newSince ? newSinceData(all, docs, listed, at, opts.newSince, lintOptions) : all;
  if (opts.trend !== undefined) {
    const trend = await statsTrend(given, { period: opts.trend, lint: lintOptions });
    if (trend.error) return io.stderr(`${trend.error}\n`), 2;
    data.trend = trend.rows;
  }
  if (saved) data.changes = compareReports(saved, data);
  // The folder whole, under --new-since too.
  if (opts.save !== undefined) {
    try {
      fs.writeFileSync(opts.save, jsonText(savedReport(all)));
    } catch (error) {
      return io.stderr(`${shown(opts.save)}: cannot write: ${writeWords(error)}\n`), 2;
    }
  }
  const base = output === null ? process.cwd() : path.dirname(path.resolve(output));
  const out = opts.json ? jsonText(data) : opts.markdown ? reportMarkdown(data, { files, base, only: newSince ? null : listed }) + (data.changes ? changesMarkdown(data.changes) : '') : reportPage(data);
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
\`\`\`

\`report\` writes one HTML page of a docs folder's health, to open after CI or
keep as its artifact. It runs \`check\`'s validate, lint and links over the
same docs \`check\` picks, counts each doc as \`stats\` does and links the docs
as \`graph\` does. The page holds a summary line (docs, problems per check,
orphans, dead links), a table of the docs (file, title, words, minutes,
problems, the score \`accessibility\` gives, links in and out) that sorts
by a click on a column head, each row opening on its problems with their block paths, and the lists of dead links
and orphans. With a \`budget\` in \`portable-doc.json\`, each row opens on
the percent of its size budget the doc uses, as \`stats\` shows it, and in
JSON each doc gains \`budget: { words, minutes, sections }\`. It needs no
script and no outside file and carries the
Content-Security-Policy \`render --standalone\` uses, so it opens offline.
\`--json\` writes the same data as \`{ summary, docs, deadLinks, orphans }\`.
\`--markdown\` writes it as Markdown to paste into a pull request comment
or a wiki page: a totals line, a table of problems by check, the 20 docs
with the most problems (each file a relative link, its title, words and
problems), and the dead links and orphans, 50 of each at most and then an
"and N more" line. Every piece of text is escaped as \`explain --markdown\`
escapes it. With \`--since <ref>\` it lists only the docs added or changed
since the merge base of the ref and \`HEAD\`; the totals still count them all.
It exits 0 whatever the docs hold, as a report; \`--fail-on problems\` exits
1 when a check lists a problem or a doc cannot be read. At most 10,000 docs.

A repo that took up lint with \`check --baseline\` gets the same view here:
\`--baseline <file>\` (or the \`baseline\` key of \`portable-doc.json\`, as
\`check\` reads it) leaves each problem the baseline holds out of the lists,
matched by \`check\`'s own fingerprints. Each row says how many it left out,
the summary line counts new problems and baselined ones apart, and
\`--fail-on problems\` fails only on new ones. \`--show-baselined\` lists
them too, in their own section, closed until clicked. In JSON the summary
and each doc gain \`baselined\`, a count, and \`--show-baselined\` adds a
top-level \`baselined\` list. The baseline file is never reported as a doc,
and one it cannot read is exit 2.

A pull request's report can be about the change alone: \`--new-since <ref>\`
lists only the docs added or changed since the merge base of the ref and
\`HEAD\`, each with only the problems \`check --new-since\` calls new, by the
same fingerprints against the doc at the ref, and gives the folder's problem
totals at the ref and now beside them. With \`--markdown\` the summary leads
with "N new problems in M docs" and the tables list only the new ones; in
JSON the summary gains \`since\`, \`new: { problems, docs }\` and
\`totals: { then, now }\`. \`--fail-on problems\` then fails only on a new
problem. It cannot go with \`--since\` or a baseline.

\`--trend week\` (or \`month\`) adds a Growth section: the docs' words and
count per period, read from git as \`stats --trend\` reads them, drawn as
an inline SVG line chart (words solid on the left axis, docs dashed on the
right) with no chart library, and beside it a table of each period's docs,
words, sections and problems by check for screen readers. In JSON the data
gains \`trend: [{ period, docs, words, sections, problems }]\`. It cannot go
with \`--markdown\`; outside a git repository it exits 2.

A release review asks what changed since the last release: \`--save <file>\`
also writes the report's data as JSON (each doc's problems, words and links,
the dead links and the totals) with \`kind: "portable-doc report"\`, and a
later \`--compare <file>\` adds a Changes section to the page and to
\`--markdown\`: the docs added and removed, the problems new and fixed
(matched by doc, check, rule and message, so a problem that only moved is
neither), the dead links gained and fixed, and the words then and now of
each doc that changed, largest change first. In JSON the data gains
\`changes: { docs, problems, deadLinks, words }\`. A saved file from a newer
version is read leniently, its unknown fields left; any other file is a
usage error, exit 2. It cannot go with \`--new-since\`.`;
