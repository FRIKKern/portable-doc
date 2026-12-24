// SPDX-License-Identifier: Apache-2.0
// validate and explain: the same check of each doc, printed as one line per
// error or with each error explained in full.

import fs from 'node:fs';
import path from 'node:path';
import { isFileInside } from './inside-folder.js';
import { validate } from '@portable-doc/validate';
import { UsageError, errorLine, jsonText, load, moreLine, number, readWords } from './shared.js';
import { summary, summaryLines } from './check-summary.js';
import { markdownReport } from './check-markdown.js';
import { compactLines, failureRow, formatOf } from './compact.js';
import { CONFIG_FILE, excluder, readConfig } from './config.js';
import { explainAll } from './explain-text.js';
import { folderKind } from './left-out.js';
import { picked } from './pick.js';
import { explainError, refusedWhen, shown } from './words.js';

export const isFolder = (file) => {
  try {
    return fs.statSync(file).isDirectory();
  } catch {
    return false; // load reports why it cannot be read
  }
};

/**
 * Every file under `folder` whose name ends in one of `endings`, sorted unless `sort` is false.
 * Dot folders, node_modules, symlinks to anything but a file inside `folder`, and files `skip(path)` holds are skipped.
 * None found is a usage error naming `what` unless `allowEmpty` is set. A folder that cannot be read is always an error.
 */
export function filesUnder(folder, endings, what, skip = () => false, names = [], { allowEmpty = false, sort = true } = {}) {
  const found = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      throw new UsageError(`cannot read the folder ${shown(dir)}: ${readWords(error)}`);
    }
    for (const e of entries) {
      const at = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && e.name !== 'node_modules') walk(at);
        continue;
      }
      if (!names.includes(e.name.toLowerCase()) && !endings.some((end) => e.name.endsWith(end))) continue;
      if ((e.isFile() || (e.isSymbolicLink() && isFileInside(folder, path.resolve(at)))) && !skip(at)) found.push(at);
    }
  };
  walk(folder);
  if (!found.length && !allowEmpty) throw new UsageError(`no ${what} file in ${shown(folder)}`);
  const left = picked(folder, found);
  if (!left.length && !allowEmpty) throw new UsageError(`no ${what} file in ${shown(folder)} is left by --include and --exclude`);
  return sort ? left.sort() : left;
}

/**
 * Everything in `folder` that a walk may pass by: { files, links, hidden }, the files and the symbolic links by their paths from it,
 * sorted, and how many hidden folders with something in them there are, but for a tool's own (left-out.js). Nothing is opened and no
 * link is followed; a folder that cannot be listed stands among the files, with a / after it.
 */
export function everythingIn(folder) {
  const found = { files: [], links: [], hidden: 0 };
  const entriesOf = (rel) => {
    try {
      return fs.readdirSync(path.join(folder, rel), { withFileTypes: true });
    } catch {
      return undefined;
    }
  };
  const dirs = [''];
  while (dirs.length) {
    const dir = dirs.pop();
    const entries = entriesOf(dir);
    if (!entries && dir) found.files.push(`${dir}/`);
    for (const e of entries ?? []) {
      const rel = path.join(dir, e.name);
      if (e.isSymbolicLink()) found.links.push(rel);
      else if (!e.isDirectory()) found.files.push(rel);
      else if (folderKind(e.name) === '') dirs.push(rel);
      else if (folderKind(e.name) === 'hidden' && entriesOf(rel)?.length !== 0) found.hidden++;
    }
  }
  found.files.sort();
  found.links.sort();
  return found;
}

/**
 * Every .json file under `folder`, sorted, as filesUnder walks, less any portable-doc.json (a config, never a doc)
 * and those `config`'s exclude globs leave out (portable-doc.json's by default; null for none).
 */
export function jsonFiles(folder, config = readConfig()) {
  const excluded = excluder(config);
  return filesUnder(folder, ['.json'], '.json', (file) => path.basename(file) === CONFIG_FILE || excluded(file));
}

/** As jsonFiles, with each .md and .markdown note (or each file ending in one of `notes`) beside the docs, for the commands that read a note through import. */
export function docsAndNotes(folder, config = readConfig(), notes = ['.md', '.markdown'], opts) {
  const excluded = excluder(config);
  return filesUnder(folder, ['.json', ...notes], '.json', (file) => path.basename(file) === CONFIG_FILE || excluded(file), [], opts);
}

// GitHub workflow command escapes: % CR LF in the message, and also : and , in a property.
// Other control characters are then shown as \uXXXX, as in the terminal.
const ghData = (s) => shown(String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'));
const ghProp = (s) => ghData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

/**
 * One GitHub Actions annotation line (no newline), `::error` unless `kind` says otherwise: `props` is { file, title, line, col }, unset ones left out.
 * `kind` is the workflow command: 'error', 'warning' or 'notice'.
 */
export function githubError(props, message, kind = 'error') {
  const set = Object.entries(props).filter(([, v]) => v !== undefined && v !== '');
  return `::${kind} ${set.map(([k, v]) => `${k}=${ghProp(v)}`).join(',')}::${ghData(message)}`;
}

// explain --json: each error with its explanation and rule, and the fields MCP explain gives:
// where, under, guess, first and fix.
function explainedJson(errors, doc) {
  const told = explainAll(errors, doc);
  return errors.map((e, i) => {
    const { where, under, guess, first, fix } = told[i];
    return { ...e, explanation: explainError(e, doc, String, told[i]).join(' '), refusedWhen: refusedWhen(e.code), where, under, guess, first, fix };
  });
}

/**
 * Check each file (stdin when none) and print the results. `command` is 'validate' or 'explain'.
 * `loaded`, when given, is the inputs already loaded ({ name, doc } or { name, failure }), and `files` is not read.
 * With `opts.summary` the doc counts and the errors per code follow the results.
 * `opts.markdown` prints one Markdown report of the invalid docs; `opts.format` 'compact' one file:line:col: line per error. `opts.quiet` leaves valid docs out; `opts.maxErrors` (1 to 1000) lists at most that many errors per doc, the rest counted.
 */
export async function check(command, files, opts, io, loaded) {
  if (opts.github && opts.json) throw new UsageError('--github and --json cannot be used together');
  if (opts.markdown && (opts.json || opts.github)) throw new UsageError(`--markdown cannot be used with ${opts.json ? '--json' : '--github'}`);
  if (formatOf(opts.format) && (opts.json || opts.github)) throw new UsageError(`--format cannot be used with ${opts.json ? '--json' : '--github'}`);
  const max = number('--max-errors', opts.maxErrors, { max: 1000, fallback: Infinity });
  const config = loaded || opts.noConfig ? null : readConfig();
  const inputs = loaded ?? (files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f, config) : [f])) : ['-']);
  if (!loaded && inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  if (!loaded && !files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const results = [];
  const sources = new Map(); // each shown name's file, to find its blocks in for --format compact
  for (const file of inputs) {
    const input = loaded ? file : await load(file, io);
    if (loaded || file !== '-') sources.set(input.name, loaded ? input.name : file);
    if (input.failure) {
      results.push({ file: input.name, ok: false, failure: input.failure });
      continue;
    }
    const result = validate(input.doc);
    const all = result.ok ? [] : result.errors;
    const errors = all.slice(0, max);
    results.push({ file: input.name, ok: result.ok, errors, more: (result.more ?? 0) + all.length - errors.length, doc: input.doc });
  }
  const code = results.some((r) => r.failure) ? 2 : results.every((r) => r.ok) ? 0 : 1;
  const sum = opts.summary ? summary(results) : undefined;
  const shownResults = opts.quiet ? results.filter((r) => !r.ok) : results;
  if (opts.json) {
    const files = shownResults.map(({ file, ok, failure, errors, more, doc }) => {
      if (failure) return { file, ok, error: failure };
      const list = command === 'explain' ? explainedJson(errors, doc) : errors;
      return more ? { file, ok, errors: list, more } : { file, ok, errors: list };
    });
    io.stdout(jsonText(sum ? { ok: code === 0, files, summary: sum } : { ok: code === 0, files }));
    return code;
  }
  if (opts.markdown) {
    io.stdout(markdownReport(results, sum));
    return code;
  }
  if (opts.format) {
    const rows = results.flatMap((r) => (r.failure ? [failureRow(r.file, r.failure)] : (r.errors ?? []).map((e) => ({ file: r.file, check: 'validate', rule: e.code, path: e.path, message: e.message }))));
    io.stdout(compactLines(rows, sources) + results.map((r) => moreLine(r.file, r.more)).join(''));
    if (sum) io.stdout(summaryLines(sum).map((l) => `${l}\n`).join(''));
    return code;
  }
  if (opts.github) {
    for (const r of shownResults) {
      if (r.failure) io.stdout(`${githubError({ file: r.file, title: r.failure.kind, line: r.failure.line, col: r.failure.column }, r.failure.message)}\n`);
      else if (r.ok) io.stdout(`${r.file}: ok\n`);
      else {
        const told = command === 'explain' ? explainAll(r.errors, r.doc) : [];
        const lines = r.errors.map((e, i) => githubError({ file: r.file, title: e.code }, command === 'explain' ? explainError(e, r.doc, String, told[i]).join('\n') : `${e.path || '(root)'}: ${e.message}`));
        if (r.more) lines.push(githubError({ file: r.file }, `${r.more} more ${r.more === 1 ? 'error' : 'errors'}, not listed`));
        io.stdout(lines.map((l) => `${l}\n`).join(''));
      }
    }
    if (sum) io.stdout(`::notice title=summary::${ghData(summaryLines(sum).join('; '))}\n`);
    return code;
  }
  for (const r of shownResults) {
    if (r.failure) io.stderr(`${r.file}: ${r.failure.message}\n`);
    else if (command === 'validate') io.stdout(r.ok ? `${r.file}: ok\n` : r.errors.map((e) => `${errorLine(r.file, e)}\n`).join('') + moreLine(r.file, r.more));
    else if (r.ok) io.stdout(`${r.file}: ok, nothing to explain\n`);
    else {
      const n = r.errors.length + r.more;
      const told = explainAll(r.errors, r.doc);
      const body = r.errors.map((e, i) => explainError(e, r.doc, shown, told[i]).map((l, j) => `${j ? '   ' : `${i + 1}. `}${l}`).join('\n')).join('\n\n');
      io.stdout(`${r.file}: ${n} ${n === 1 ? 'error' : 'errors'}\n\n${body}\n\n${moreLine(r.file, r.more)}`);
    }
  }
  if (sum) io.stdout(summaryLines(sum).map((l) => `${l}\n`).join(''));
  return code;
}
