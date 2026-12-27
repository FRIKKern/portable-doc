// SPDX-License-Identifier: Apache-2.0
// `portable-doc watch`: run check over a folder once, then recheck each doc as it is saved and print
// only what changed, so a writer need not rerun check by hand.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isFolder, jsonFiles } from '../check.js';
import { CONFIG_FILE, CONFIG_FLAGS, CONFIG_HELP, configOf, excluder } from '../config.js';
import { lossyAt } from '../json.js';
import { fixDoc } from '../lint-fix.js';
import { UsageError, isRenderable, jsonSafe, jsonText, load, parseArgs, parseDoc, read, readWords, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { CHECK_NAMES, RUN, line, lintOptionsOf, ownConfigs, rowOf, runOptionsOf, skipped, unsetIn } from './check.js';
import { MAX_DOCS, baselineFor, reportData, reportPage } from './report.js';
import { findToc, writeToc } from './toc.js';
import { upgraded } from './upgrade.js';

export const order = 8.85;
export const synopsis = '[folder]';
export const summary = 'run check over a folder, then recheck each doc as it is saved';
export const usage = `Usage: portable-doc watch [folder] [--skip check[,check]] [--ignore rule[,rule]] [--max-words n] [--no-config] [--fix] [--json]
                          [--config <file>] [--config-profile <profile>] [--report <file> [--report-refresh] [--baseline <file> [--show-baselined]]]

Runs check over every .json doc under the folder (default: the working folder), printing each
problem as check does and a total, then watches it. Each time a doc is saved (a burst of saves
within 150 ms counts once) it checks that doc again and prints only what changed: its problems
when they differ from before, file: clean now when they went away, and the new total. A save that
changes nothing prints nothing. Dot folders, node_modules and editor temp files are left out.
  --skip, --ignore, --max-words and --no-config work as for check, portable-doc.json included.
${CONFIG_HELP}
  --fix  first tidy each saved doc in place, as upgrade --write, lint --fix (not with --skip lint,
         --ignore rules left), toc --write (a doc with a toc block) and format --write do, writing it
         back only when its bytes change and naming it (file: fixed lint 1, toc, layout); then check
         it. Its own write is not checked again. Docs are tidied only when saved.
  --report <file>   also write report's HTML page of the folder after the first check, and again
         after a save only when the report's data changed; never a doc, and its own write is not
         checked. At most 10,000 docs, as report.
  --report-refresh  give that page a meta refresh of 5 seconds, so an open browser tab reloads it.
  --baseline <file>, --show-baselined  as for report: the page leaves the baseline's problems out
         and counts them apart (default: portable-doc.json's baseline); the lines watch prints do not.
  --json  print one JSON object per line instead: an initial line per doc after the first check,
         then a changed line for each save that changes its problems, fixes it or rewrites the
         report, and a removed line for each doc that goes away: { event, file, problems, fixed
         (with --fix), report (when written), time }, its problems the rows check --json prints.
Runs until Ctrl-C. Not for stdin.
Exit: 0 stopped, 2 usage error or a folder that cannot be watched.`;

export const flags = { '--skip': 'skip=', '--ignore': 'ignore=', '--max-words': 'maxWords=', ...CONFIG_FLAGS, '--fix': 'fix', '--report': 'report=', '--report-refresh': 'reportRefresh', '--baseline': 'baseline=', '--show-baselined': 'showBaselined', '--json': 'json' };
export const DEBOUNCE_MS = 150;

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

/** Whether a changed path under the watched folder, relative to it, is a doc to recheck. */
export function isDoc(rel) {
  const parts = rel.split(/[\\/]/);
  const base = parts.at(-1);
  if (!base.endsWith('.json') || base === CONFIG_FILE) return false;
  // Dot folders and node_modules, as check skips them; editor lock and temp names (.#a.json, #a.json, ~a.json).
  return !parts.some((p) => p.startsWith('.') || p === 'node_modules') && !/^[#~]/.test(base);
}

/**
 * Check `folder`, then recheck each saved doc until `stopped` resolves; resolves to the exit code.
 * `watch` is fs.watch, `clock` holds setTimeout and clearTimeout: both replaceable in tests.
 */
export async function watchFolder(folder, opts, io, { watch = fs.watch, clock = globalThis, stopped }) {
  const skip = skipped(opts.skip, CHECK_NAMES);
  if (skip.has('lint') && (opts.ignore !== undefined || opts.maxWords !== undefined)) throw new UsageError('--ignore and --max-words set lint, so they cannot go with --skip lint');
  const config = configOf(opts);
  const lintOptions = lintOptionsOf(opts, config); // --fix's and --report's, the run's for every doc as check's and report's are
  const options = runOptionsOf(lintOptions, config, skip);
  const { ownOf } = ownConfigs(opts, config, (c) => runOptionsOf(lintOptionsOf(opts, c), c, skip));
  const unset = unsetIn(options);
  const checks = CHECK_NAMES.filter((c) => RUN[c] && !skip.has(c) && !unset[c]);
  const excluded = excluder(config);
  if (opts.reportRefresh && opts.report === undefined) throw new UsageError('--report-refresh needs --report <file>');
  if (opts.report === '' || opts.report === '-') throw new UsageError('--report takes a file to write the page to');
  const report = opts.report === undefined ? null : path.resolve(opts.report);
  if (!report && (opts.baseline !== undefined || opts.showBaselined)) throw new UsageError(`--${opts.baseline !== undefined ? 'baseline' : 'show-baselined'} goes with --report <file>`);
  if (opts.baseline === '' || opts.baseline === '-') throw new UsageError('--baseline takes the baseline file check --write-baseline wrote');
  const baseline = report ? baselineFor(opts.baseline, config) : null;
  if (opts.showBaselined && !baseline) throw new UsageError('--show-baselined needs --baseline <file> or a baseline in portable-doc.json');
  if (baseline?.error) {
    io.stderr(`${baseline.error}\n`);
    return 2;
  }
  const isBaseline = (file) => baseline !== null && path.resolve(file) === path.resolve(baseline.file);

  const loaded = new Map(); // file -> its last load, for --report

  const names = new Map(); // file -> the name its rows give it
  /** One doc's problems, as the rows check --json prints; a file it cannot read or parse is one read row. */
  async function rowsOf(file) {
    const input = await load(file, io);
    if (report) loaded.set(file, input);
    names.set(file, input.name);
    const f = input.failure;
    if (f) return [{ file: input.name, check: 'read', rule: f.kind, path: '', message: f.message, ...(f.line ? { line: f.line, column: f.column } : {}) }];
    const own = ownOf(file)?.options ?? options;
    return checks.flatMap((check) => RUN[check](file, input.doc, own).map((p) => rowOf(input.name, check, p, own)));
  }
  /** A row as the line check prints for it; an unreadable file as its name and why. */
  const textOf = (row) => (row.check === 'read' ? `${row.file}: ${row.message}\n` : line(row));
  /** --json: one line, written alone, for a doc's state; `wrote` is writeReport's answer ('written' adds report). */
  const emit = (event, file, problems, fixed, wrote) =>
    io.stdout(`${jsonSafe(JSON.stringify({ event, file, problems, ...(opts.fix && event === 'changed' ? { fixed } : {}), ...(wrote === 'written' ? { report: opts.report } : {}), time: new Date().toISOString() }))}\n`);

  const written = new Map(); // file -> the hash of the bytes --fix last wrote to it

  /**
   * --fix: rewrite one saved doc tidied, only when its bytes change, and name what changed.
   * Returns what it fixed (upgrade 1, lint 2, toc, layout; none: []), or false when the save is
   * the one --fix itself wrote, so it needs no check again.
   */
  async function tidy(file) {
    let bytes;
    try {
      bytes = fs.readFileSync(file);
    } catch {
      return []; // the check names why it cannot be read
    }
    const own = written.get(file);
    written.delete(file);
    if (own === hash(bytes)) return false;
    const input = await read(file, io);
    const parsed = input.failure ? input : parseDoc(input.name, input.text);
    if (parsed.failure || !isRenderable(parsed.doc)) return []; // left for the check to report
    const laid = jsonText(parsed.doc) !== input.text;
    const { doc, changed } = upgraded(parsed.doc);
    const blocks = Array.isArray(doc) ? doc : doc.blocks;
    const lint = skip.has('lint') ? 0 : fixDoc(blocks, lintOptions.ignore, lintOptions.terms, lintOptions.headingCase).fixes.length;
    const toc = findToc(blocks) ? writeToc(blocks).changed : false;
    const text = jsonText(doc);
    if (text === bytes.toString('utf8')) return [];
    const lossy = lossyAt(input.text);
    if (lossy) {
      io.stderr(`${input.name}: ${shown(`not fixed, left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`);
      return [];
    }
    try {
      fs.writeFileSync(file, text);
    } catch (error) {
      io.stderr(`${input.name}: cannot write: ${writeWords(error)}\n`);
      return [];
    }
    written.set(file, hash(Buffer.from(text)));
    const parts = [changed.length && `upgrade ${changed.length}`, lint && `lint ${lint}`, toc && 'toc', (laid || !(changed.length || lint || toc)) && 'layout'].filter(Boolean);
    if (!opts.json) io.stdout(`${input.name}: fixed ${parts.join(', ')}\n`);
    return parts;
  }

  const seen = new Map(); // file -> its problem rows
  const total = () => {
    const lists = [...seen.values()];
    const problems = lists.reduce((n, l) => n + l.length, 0);
    return `total: ${plural(problems, 'problem')} in ${lists.filter((l) => l.length).length} of ${plural(lists.length, 'doc')}\n`;
  };

  let files = [];
  try {
    files = jsonFiles(folder, config);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error; // none there yet: watch for the first
  }
  files = files.filter((f) => !isBaseline(f) && !ownOf(f)?.excluded(f)); // a folder's portable-doc.json it cannot read is a usage error, as for check
  if (report) {
    if (files.some((f) => sameFile(f, report))) throw new UsageError('--report would overwrite a doc');
    if (files.length > MAX_DOCS) throw new UsageError(`${files.length} docs is more than one report reads (${MAX_DOCS}); give a smaller folder`);
  }
  for (const file of files) seen.set(file, await rowsOf(file));
  if (!opts.json) io.stdout([...seen.values()].flat().map(textOf).join('') + total());

  let reported = null; // the JSON of the data last written to the report
  let tooMany = false;
  /** --report: write the page when its data differs from the last write; false when it cannot be written. */
  function writeReport() {
    if (!report) return true;
    if (loaded.size > MAX_DOCS) {
      if (!tooMany) io.stderr(`${shown(opts.report)}: not updated: more than ${MAX_DOCS} docs\n`);
      return (tooMany = true);
    }
    tooMany = false;
    const docs = [];
    const unread = [];
    for (const file of [...loaded.keys()].sort()) {
      const input = loaded.get(file);
      if (input.failure) unread.push(input);
      else docs.push({ file, name: input.name, doc: input.doc });
    }
    const data = reportData(docs, unread, lintOptions, config, baseline && { entries: baseline.entries, show: Boolean(opts.showBaselined) });
    const json = jsonText(data);
    if (json === reported) return true;
    try {
      fs.writeFileSync(report, reportPage(data, { refresh: opts.reportRefresh ? 5 : 0 }));
    } catch (error) {
      io.stderr(`${shown(opts.report)}: cannot write: ${writeWords(error)}\n`);
      reported = null;
      return false;
    }
    reported = json;
    return 'written';
  }
  const first = writeReport();
  if (opts.json) for (const [file, rows] of seen) emit('initial', names.get(file), rows, [], first);
  if (!first) return 2;

  /** Check a saved doc again and print what changed; under --json, resolves to its line's parts for after the report. */
  async function recheck(file) {
    const before = seen.get(file);
    let gone = !fs.existsSync(file) || isFolder(file);
    try {
      gone ||= excluded(file) || Boolean(ownOf(file)?.excluded(file));
    } catch (error) {
      if (error instanceof UsageError) throw error; // its folder's portable-doc.json cannot be read
      gone = true; // its folder went away
    }
    if (gone) {
      seen.delete(file);
      loaded.delete(file);
      const name = names.get(file) ?? shown(file);
      names.delete(file);
      if (opts.json) return before === undefined ? null : { event: 'removed', name, rows: [], fixed: [], news: true };
      if (before?.length) io.stdout(`${shown(file)}: gone\n${total()}`);
      return null;
    }
    const fixed = opts.fix ? await tidy(file) : [];
    if (!fixed) return null;
    const now = await rowsOf(file);
    seen.set(file, now);
    const same = before !== undefined && JSON.stringify(now) === JSON.stringify(before);
    if (opts.json) return { event: 'changed', name: names.get(file), rows: now, fixed, news: !same || fixed.length > 0 };
    if (before === undefined ? !now.length : same) return null;
    io.stdout((now.length ? now.map(textOf).join('') : `${shown(file)}: clean now\n`) + total());
    return null;
  }
  /** Recheck a saved doc, rewrite the report, and under --json print its line when anything changed. */
  async function afterSave(file) {
    const change = await recheck(file);
    const wrote = writeReport();
    if (change && (change.news || wrote === 'written')) emit(change.event, change.name, change.rows, change.fixed, wrote);
  }

  let queue = Promise.resolve(); // one recheck at a time, in save order
  const pending = new Map(); // file -> its debounce timer
  const saved = (_event, name) => {
    if (name == null || !isDoc(String(name))) return;
    const file = path.join(folder, String(name));
    if (report && path.resolve(file) === report) return; // --report's own page
    if (isBaseline(file)) return; // read once, at the start
    clock.clearTimeout(pending.get(file));
    pending.set(
      file,
      clock.setTimeout(() => {
        pending.delete(file);
        return (queue = queue.then(() => afterSave(file)).catch((error) => io.stderr(`${shown(file)}: ${shown(error?.message ?? error)}\n`)));
      }, DEBOUNCE_MS),
    );
  };

  let watcher;
  try {
    watcher = watch(folder, { recursive: true }, saved);
  } catch (error) {
    io.stderr(`portable-doc watch: cannot watch ${shown(folder)} for changes: ${readWords(error)}\n`);
    return 2;
  }
  io.stderr(`Watching ${shown(folder)} (Ctrl-C stops)\n`);
  const failed = new Promise((resolve) =>
    watcher.on?.('error', (error) => {
      io.stderr(`portable-doc watch: ${shown(folder)} can no longer be watched: ${shown(error?.message ?? error)}\n`);
      resolve(2);
    }),
  );
  const code = await Promise.race([stopped.then(() => 0), failed]);
  watcher.close();
  for (const timer of pending.values()) clock.clearTimeout(timer);
  await queue;
  return code;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.includes('-')) throw new UsageError('give a folder; watch does not read stdin');
  if (files.length > 1) throw new UsageError('give one folder to watch');
  const folder = files[0] ?? '.';
  if (!isFolder(folder)) throw new UsageError(`${shown(folder)} is not a folder; watch takes a folder of docs`);
  let stop;
  const stopped = new Promise((resolve) => (stop = resolve));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    return await watchFolder(folder, opts, io, { stopped });
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

export const readme = `## Watch

\`\`\`console
$ npx portable-doc watch docs/
docs/notes.json: lint image-alt at /blocks/5: the image has no alt text; say what it shows in alt
total: 1 problem in 1 of 4 docs
docs/notes.json: clean now
total: 0 problems in 0 of 4 docs
\`\`\`

\`check\` while writing: it checks every \`.json\` doc under the folder (the
working folder when none is given) once, printing each problem as \`check\`
does and a total, then watches the folder. Each time a doc is saved, it checks
that doc again and prints only what changed: the doc's problems when they
differ from before, \`file: clean now\` when they went away, and the new total.
A save that changes nothing prints nothing, and saves within 150 ms count as
one. Dot folders, \`node_modules\`, \`portable-doc.json\` and editor temp files
are left out. \`--skip\`, \`--ignore\`, \`--max-words\`, \`--no-config\` and
\`portable-doc.json\` work as for \`check\`. Ctrl-C stops it with exit 0.

\`--fix\` tidies each doc as it is saved, before the check: it moves old field
names as \`upgrade --write\` does, applies \`lint --fix\` (left out with
\`--skip lint\`; rules \`--ignore\` names stay unfixed), refreshes the toc of a
doc that has a toc block as \`toc --write\` does, and lays it out as
\`format --write\` does. The doc is written back only when its bytes change, and named
(\`docs/notes.json: fixed lint 1, toc\`), so the editor reloads it once; the
save that write causes is not checked again. A doc whose repeated key or
inexact number a rewrite would change is left as it is and named.

\`--report <file>\` keeps \`report\`'s HTML page of the folder up to date while
you write: it writes the page after the first check, and after each save
writes it again only when the report's data changed, so a save that fixes
nothing leaves the file alone and a reload extension does not flicker. Its
own write is never checked, even inside the watched folder, and it never
overwrites a doc. \`--report-refresh\` gives the page a meta refresh of 5
seconds, so a browser tab left open on it reloads by itself. At most 10,000
docs, as \`report\`. With \`--baseline <file>\` (or \`portable-doc.json\`'s
\`baseline\`) the page leaves the baseline's problems out and counts them
apart, and \`--show-baselined\` lists them in their own section, as
\`report\` does; the lines \`watch\` prints still name every problem. The
baseline is read once, at the start, and never checked as a doc.

\`--json\` prints one JSON object per line instead, for an editor task, a
status bar or a script to follow: after the first check an \`initial\` line
per doc, then a \`changed\` line for each save that changes the doc's
problems, fixes it or rewrites the report, and a \`removed\` line for each
doc that goes away. Each line is \`{ event, file, problems, fixed, report,
time }\`: \`problems\` holds the rows \`check --json\` prints, so one reader
serves both; \`fixed\` (with \`--fix\`) names what was tidied; \`report\`
is the page's file when it was written; \`time\` is when, in ISO form.

\`\`\`json
{"event":"changed","file":"docs/notes.json","problems":[{"file":"docs/notes.json","check":"lint","rule":"image-alt","path":"/blocks/5","message":"the image has no alt text; say what it shows in alt"}],"time":"2026-12-03T10:00:00.000Z"}
\`\`\``;
