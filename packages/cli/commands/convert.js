// SPDX-License-Identifier: Apache-2.0
// `portable-doc convert`: import a file, then render the doc, in one step; the formats come from the endings.
// It runs import's and render's own run() through a doc in a temporary folder, so it is no third path.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { everythingIn, filesUnder, isFolder } from '../check.js';
import { isInputPath, untilStopped } from '../convert-watch.js';
import { dryRun } from '../dry-run.js';
import { INPUT_FORMATS, fileRow, namedRow } from '../import-formats.js';
import { UsageError, jsonText, parseArgs, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import * as importCommand from './import.js';
import * as renderCommand from './render.js';

/** The --from formats for `rows` of import's table (import-formats.js): each file row's endings by its --from name, then .json, a doc. */
export const fromFormats = (rows = INPUT_FORMATS) => ({ ...Object.fromEntries(rows.filter((row) => !row.folder).map((row) => [row.from ?? row.id, row.ends.map((end) => `.${end}`)])), json: ['.json'] });
// The formats each side takes, and the endings that name them.
const FROM = fromFormats();
// What a folder converts with no --from: each file of a text format import tells by its name.
const FOLDER_FROM = INPUT_FORMATS.filter((row) => row.text && !row.folder).map((row) => row.from ?? row.id);
const TO = { markdown: ['.md', '.markdown'], text: ['.txt'], html: ['.html', '.htm'], email: [], latex: ['.tex'], confluence: ['.xml'], man: ['.1', '.2', '.3', '.4', '.5', '.6', '.7', '.8', '.9'], docx: ['.docx'], ipynb: ['.ipynb'], json: ['.json'] };

// Each option convert passes on: its flag, the side that takes it, whether it takes a value, and the formats it is for (all when none).
const PASSED = [
  ['--ids', 'import'], ['--allow-svg', 'import'], ['--keep-data-images', 'import'], ['--whole-page', 'import', false, ['html']], ['--all-cells', 'import', false, ['ipynb']],
  ['--standalone', 'render', false, ['html']], ['--template', 'render', true, ['html']], ['--social', 'render', false, ['html']], ['--base-url', 'render', true, ['html']],
  ['--heading-ids', 'render', false, ['html']], ['--width', 'render', true, ['text']], ['--links', 'render', true, ['markdown', 'text']], ['--images', 'render', true, ['markdown', 'text']],
  ['--front-matter', 'render', false, ['markdown']], ['--callouts', 'render', true, ['markdown']], ['--round-trip', 'render', false, ['markdown']], ['--section', 'render', true],
  ['--wikilinks', 'render', true, ['html', 'markdown']], ['--man-section', 'render', true, ['man']], ['--name', 'render', true, ['man']], ['--language', 'render', true, ['ipynb']], ['--force', 'render'],
];
export const flags = { '--from': 'from=', '--to': 'to=', '--report': 'report', '--json': 'json', '--strict': 'strict', '--watch': 'watch', '--prune': 'prune', '--dry-run': 'dryRun', ...Object.fromEntries(PASSED.map(([flag, , value]) => [flag, `${flag}${value ? '=' : ''}`])) };

export const order = 6.5;
export const synopsis = '<input> <output>';
export const summary = 'import a file and render it in another format, by the file endings';
export const usage = `Usage: portable-doc convert <input> <output> [--from ${Object.keys(FROM).join('|')}] [--to markdown|text|html|email|latex|confluence|man|docx|ipynb|json] [--report [--json] [--strict]] [--watch [--prune]] [--dry-run [--json]] [import and render options]
       portable-doc convert <folder> <folder> --to <format> [--report [--json] [--strict]] [--watch [--prune]] [--dry-run [--json]] [import and render options]

Imports the input as import does, then renders the doc as render does, into the output: convert notes.md notes.tex.
The formats come from the endings: each one import reads, as --from lists them, and .json (a doc, not imported) on the way in;
.md, .txt, .html, .tex, .xml (Confluence), .1 to .9 (a man page in that section), .docx, .ipynb and .json (the doc,
not rendered) on the way out. --from and --to name them instead.
  --from <f>            the input's format, whatever its ending
  --to <f>              the output's format, whatever its ending; needed for a folder or "-" (stdout)
  --report              then print one table of what each file lost: its import notices, its render losses
                        (round-trip blocks not kept, blocks docx wrote as words) and the worst one, lossiest first
  --json                with --report: print { files: [{ input, output, notices: { code: count }, losses }] } instead
  --strict              with --report: exit 1 when any file has a notice or a loss
  --watch               then watch the input file or folder and convert each input again as it is saved (saves
                        within 150 ms count once), writing its output only when the bytes differ; one line per
                        change, input -> output: n notices, written or unchanged. Runs until Ctrl-C (exit 0)
  --prune               with --watch: a deleted input's output is removed too, else it is left and named
  --dry-run             write nothing: convert into a temporary folder, then print one line per input, its format, its
                        output, new, would change or same, and its import notice counts by code, each image it would write
                        beside it, and a total; --json prints { ok, files: [{ input, format, output, state, notices }],
                        attachments: [{ output, state }] }, state missing, differs or same, as import --dry-run does
Import options: --ids, --allow-svg, --keep-data-images, --whole-page (html), --all-cells (ipynb).
Render options: --standalone, --template, --social, --base-url and --heading-ids (html), --width (text), --links and
--images (markdown, text), --front-matter, --callouts and --round-trip (markdown), --wikilinks (html, markdown),
--man-section and --name (man), --language (ipynb), --section and --force; each as render's --help says. An option
the chosen format does not take is a usage error.
Import's notices and render's losses go to stderr. Images import writes beside its doc (a notebook's plots, a pasted
data: image, a book's pictures) are written beside the output, packed into it for docx. The output may never be the input.
A folder converts each file under it of a text format import tells by its name, or with --from each of that format
(dot folders and node_modules skipped), to the same relative path under the output folder, its ending the --to
format's; one line per file, file -> output, on stdout. The files it does not read are counted on stderr, the first three by
name, links too; pictures and other media, and hidden folders, by their number alone. What a system or a tool keeps beside
them is not counted.
--report keeps all of that, then prints the table on stdout: file, notices, losses and the worst, and a total line.
Exit: 0 converted, 1 the doc is invalid (without --force) or, with --strict, a file has a notice or a loss, 2 usage
error, unreadable input or an output that cannot be written, 3 converted with --round-trip but some blocks not kept.`;

const endings = (table) => Object.entries(table).flatMap(([f, ends]) => ends.map((e) => `${e} (${f})`)).join(', ');
// Exact-named files (such as .eslintrc.json, .eslintrc.yaml) win before suffix matching; a generic .json is a doc.
const formatOf = (table, file) => {
  if (table === FROM) {
    const named = namedRow(file);
    if (named) return named.from ?? named.id;
  }
  return table.json?.includes(path.extname(file).toLowerCase()) ? 'json' : Object.keys(table).find((f) => table[f].includes(path.extname(file).toLowerCase()));
};

/** The format of `file` on `side` ('from' or 'to'): `given`, else its ending's; a usage error naming the formats when neither. */
function pick(side, given, file) {
  const table = side === 'from' ? FROM : TO;
  if (given !== undefined) {
    // A row's id or its --from name alike (fileRow), as import --from reads them: notebook is ipynb.
    const row = side === 'from' ? fileRow(given) : undefined;
    const name = row ? (row.from ?? row.id) : given;
    if (!Object.hasOwn(table, name)) throw new UsageError(`--${side} must be ${Object.keys(table).join(', ')}, not "${shown(given)}"`);
    return name;
  }
  const found = formatOf(table, file);
  if (found === undefined) throw new UsageError(`cannot tell the ${side === 'from' ? 'input' : 'output'} format of "${shown(file)}" from its ending; the endings are ${endings(table)}, or give --${side}`);
  return found;
}

// Each passed option as the argument words its command takes, refusing one the chosen format does not take.
function passed(opts, from, to) {
  const out = { import: [], render: [], named: opts.from !== undefined };
  for (const [flag, side, value, formats] of PASSED) {
    if (opts[flag] === undefined) continue;
    const format = side === 'import' ? from : to;
    if (format === 'json') throw new UsageError(`${flag} is a ${side} option, and ${side === 'import' ? 'a .json input is not imported' : 'a .json output is not rendered'}`);
    if (formats && !formats.includes(format)) throw new UsageError(`${flag} is for --${side === 'import' ? 'from' : 'to'} ${formats.join(' or ')}, not ${format}`);
    out[side].push(value ? `${flag}=${opts[flag]}` : flag);
  }
  return out;
}

/** Convert one file: import into a doc in a temporary folder (with --from, symlinked into an isolated folder under its own name), render that doc. */
async function one(input, output, from, to, args, io) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-convert-'));
  try {
    const stem = path.basename(output === '-' ? input : output, path.extname(output === '-' ? input : output)) || 'doc';
    let doc = input;
    if (from !== 'json') {
      let source = input;
      const fromArgs = [];
      if (formatOf(FROM, input) !== from) {
        // In an isolated folder of the input's folder name (which a Slack export titles by) under the input's real name,
        // so sibling files beside the input are not seen while filename suffixes (.eslintrc.cjs) stay intact.
        const folder = path.join(tmp, 'in', path.basename(path.dirname(path.resolve(input))));
        fs.mkdirSync(folder, { recursive: true });
        fs.symlinkSync(path.resolve(input), (source = path.join(folder, path.basename(input))));
        const fromId = fileRow(from)?.id;
        if (fromId) fromArgs.push('--from', fromId);
      }
      doc = path.join(tmp, `${stem}.json`);
      // Names under the temporary folder are said as the input, so each line on stderr names the file given.
      const named = { ...io, named: args.named, alone: args.alone, stderr: (t) => io.stderr(t.split(shown(source)).join(shown(input))) };
      const code = await importCommand.run([...args.import, ...fromArgs, '-o', to === 'json' ? output : doc, '--', source], named);
      if (code !== 0 || to === 'json') return code;
    }
    const named = { ...io, varsFrom: input, stderr: (t) => io.stderr(t.split(shown(doc)).join(shown(input))) };
    const code = await renderCommand.run([...args.render, '--format', to, ...(to === 'man' && !args.render.some((a) => a.startsWith('--man-section')) && formatOf(TO, output) === 'man' ? ['--man-section', path.extname(output).slice(1)] : []), '-o', output, '--', doc], named);
    // The images import wrote beside the doc go beside the output, as import then render in one folder leaves them.
    if ((code === 0 || code === 3) && from !== 'json' && output !== '-' && to !== 'docx') {
      for (const entry of fs.readdirSync(tmp)) {
        if (entry === path.basename(doc) || entry === 'in' || fs.lstatSync(path.join(tmp, entry)).isSymbolicLink()) continue;
        fs.cpSync(path.join(tmp, entry), path.join(path.dirname(output), entry), { recursive: true });
      }
    }
    return code;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** One file converted as one() does; with `rows`, what it lost is heard into a new row there. */
function converted(input, output, from, to, args, io, rows) {
  if (!rows) return one(input, output, from, to, args, io);
  const row = { input: shown(input), output: shown(output), notices: {}, losses: [] };
  rows.push(row);
  // id_added (--ids) names an id given, not anything lost.
  const onNotices = (notices) => notices.filter((n) => n.code !== 'id_added').forEach((n) => (row.notices[n.code] = (row.notices[n.code] ?? 0) + 1));
  return one(input, output, from, to, args, { ...io, onNotices, onLosses: (losses) => losses.forEach((l) => row.losses.push(l)) });
}

const count = (row) => Object.values(row.notices).reduce((a, b) => a + b, 0);
const clip = (text, n = 70) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);

/** The rows lossiest first (losses, then notices), as --json or as one table and a total line; true when any file lost anything. */
function report(rows, json, io) {
  const sorted = rows.map((row, i) => ({ row, i })).sort((a, b) => b.row.losses.length - a.row.losses.length || count(b.row) - count(a.row) || a.i - b.i).map(({ row }) => row);
  if (json) io.stdout(jsonText({ files: sorted }));
  else {
    const worst = (row) => {
      const [loss] = row.losses;
      if (loss) return clip(loss.path === null ? shown(loss.reason) : `${loss.path}: ${shown(loss.reason)}`);
      const top = Object.entries(row.notices).sort((a, b) => b[1] - a[1])[0];
      return top ? `${top[0]} x${top[1]}` : '';
    };
    const lines = [['file', 'notices', 'losses', 'worst'], ...sorted.map((r) => [r.input, String(count(r)), String(r.losses.length), worst(r)])];
    const widths = [0, 1, 2].map((c) => lines.reduce((w, l) => Math.max(w, l[c].length), 0));
    const noisy = sorted.filter((r) => count(r) || r.losses.length).length;
    const total = `total: ${sorted.length} file${sorted.length === 1 ? '' : 's'}, ${noisy} lost something; ${sorted.reduce((a, r) => a + count(r), 0)} notices, ${sorted.reduce((a, r) => a + r.losses.length, 0)} losses\n`;
    io.stdout(lines.map((l) => `${l.map((cell, c) => (c < 3 ? cell.padEnd(widths[c]) : cell)).join('  ').trimEnd()}\n`).join('') + total);
  }
  return sorted.some((r) => count(r) || r.losses.length);
}

/** The files under `input` that --from reads, the --to format and each file's output under `outFolder`; `left`, the line that says which files are not read. */
function plan(input, outFolder, opts, io) {
  if (opts.to === undefined) throw new UsageError('converting a folder needs --to naming the format to write');
  const to = pick('to', opts.to);
  const inside = path.relative(path.resolve(input), path.resolve(outFolder));
  if (!inside || (inside !== '..' && !inside.startsWith(`..${path.sep}`) && !path.isAbsolute(inside))) throw new UsageError('the output folder cannot be inside the input folder');
  if (fs.existsSync(outFolder) && !isFolder(outFolder)) throw new UsageError('the output must be a folder when converting a folder');
  const kinds = opts.from === undefined ? FOLDER_FROM : [pick('from', opts.from)];
  if (kinds[0] === 'json' && to === 'json') throw new UsageError('the input and the output are both docs; use format to rewrite a doc');
  const endings = kinds.flatMap((f) => FROM[f]);
  const names = opts.from === undefined
    ? INPUT_FORMATS.filter((row) => !row.folder && row.names?.length).flatMap((row) => row.names)
    : kinds.flatMap((f) => fileRow(f)?.names ?? []);
  const wantRel = (rel) => {
    const base = path.basename(rel).toLowerCase();
    const exact = names.includes(base);
    return isInputPath(rel, exact) && (exact || endings.includes(path.extname(base)));
  };
  const files = filesUnder(input, endings, kinds.join(', '), (file) => !wantRel(path.relative(input, file)), names, { allowEmpty: true });
  const all = everythingIn(input);
  const read = files.map((file) => path.relative(input, file));
  const left = opts.from === undefined ? importCommand.leftOutLine(input, all, read, 'with a name or an ending that convert does not read from a folder', 'convert one alone') : importCommand.leftOutLine(input, all, read, `with a name or an ending that --from ${kinds[0]} does not read`);
  if (!files.length) {
    if (left) io.stderr(left);
    throw new UsageError(`no ${kinds.join(', ')} file in ${shown(input)}${importCommand.besideHidden(all)}`);
  }
  const ending = TO[to][0] ?? '.html';
  const target = (file) => path.join(outFolder, path.relative(input, file).replace(/(?<=[^/\\])\.[^./\\]+$/, '') + ending);
  const twice = files.find((f, i) => files.findIndex((g) => target(g) === target(f)) !== i);
  if (twice) throw new UsageError(`${shown(twice)} and another file would both write ${shown(target(twice))}`);
  return { files, to, target, endings, names, left, pick: (rel) => (wantRel(rel) ? path.join(input, rel) : undefined) };
}

/** Every file under `folder` that --from reads (each ending's own format), to the same relative path under `outFolder` as --to. */
async function folder(input, outFolder, opts, io, rows) {
  const { files, to, target, left } = plan(input, outFolder, opts, io);
  let worst = 0;
  for (const file of files) {
    const from = opts.from !== undefined ? pick('from', opts.from) : formatOf(FROM, file);
    const args = { ...passed(opts, from, to), alone: 'convert it alone' };
    fs.mkdirSync(path.dirname(target(file)), { recursive: true });
    const code = await converted(file, target(file), from, to, args, io, rows);
    if ((code === 0 || code === 3) && !opts.json) io.stdout(`${shown(file)} -> ${shown(target(file))}\n`);
    // Worst first: a file not converted (2), an invalid doc (1), blocks not kept (3), converted (0).
    if ([0, 3, 1, 2].indexOf(code) > [0, 3, 1, 2].indexOf(worst)) worst = code;
  }
  if (left) io.stderr(left);
  return worst;
}

/**
 * --watch: convert `input` again into a temporary folder, then write the output and the images beside it only
 * where the bytes differ, so a viewer reloading on change does not flicker; prints its line.
 */
async function reconvert(input, output, from, to, args, io) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-convert-watch-'));
  try {
    const out = path.join(tmp, path.basename(output));
    let notices = 0;
    const named = { ...io, stderr: (t) => io.stderr(t.split(shown(out)).join(shown(output))), onNotices: (list) => (notices += list.filter((n) => n.code !== 'id_added').length) };
    const code = await one(input, out, from, to, args, named);
    if (code !== 0 && code !== 3) return code;
    let written = false;
    const walk = (rel) => {
      for (const entry of fs.readdirSync(path.join(tmp, rel), { withFileTypes: true })) {
        const name = path.join(rel, entry.name);
        if (entry.isDirectory()) walk(name);
        else if (!entry.isSymbolicLink()) {
          const bytes = fs.readFileSync(path.join(tmp, name));
          const dest = path.join(path.dirname(output), name);
          if (fs.existsSync(dest) && !isFolder(dest) && fs.readFileSync(dest).equals(bytes)) continue;
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, bytes);
          if (name === path.basename(output)) written = true;
        }
      }
    };
    try {
      walk('');
    } catch (error) {
      io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`);
      return 2;
    }
    io.stdout(`${shown(input)} -> ${shown(output)}: ${notices} notice${notices === 1 ? '' : 's'}, ${written ? 'written' : 'unchanged'}\n`);
    return code;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** --watch: after the first conversion, watch the input file's folder (that file only) or the input folder, as watch does. */
function watching(input, output, opts, io, hooks) {
  if (fs.existsSync(input) && isFolder(input)) {
    const { files, to, target, names, pick: inputAt } = plan(input, output, opts, io);
    const again = (file) => {
      const from = opts.from !== undefined ? pick('from', opts.from) : formatOf(FROM, file);
      return reconvert(file, target(file), from, to, { ...passed(opts, from, to), alone: 'convert it alone' }, io);
    };
    return untilStopped({ root: input, recursive: true, pick: inputAt, allowDotfile: names.length > 0, inputs: files, target, reconvert: again, prune: opts.prune, io, ...hooks });
  }
  const from = pick('from', opts.from, input);
  const to = pick('to', opts.to, output);
  const args = passed(opts, from, to);
  // Only the input's own name: the output, even beside it, is never converted again.
  const only = (rel) => (rel === path.basename(input) ? input : undefined);
  return untilStopped({ root: path.dirname(input), recursive: false, pick: only, allowDotfile: path.basename(input).startsWith('.'), inputs: [input], target: () => output, reconvert: (file) => reconvert(file, output, from, to, args, io), prune: opts.prune, io, ...hooks });
}

/** --dry-run: convert into a temporary folder, each file heard as --report hears it, and list what it would write (dry-run.js). */
function dryRunConvert(input, output, opts, io) {
  if (output === '-') throw new UsageError('--dry-run lists what convert would write, so the output must be a file or folder');
  const other = ['watch', 'report'].find((k) => opts[k]);
  if (other) throw new UsageError(`--dry-run and --${other} do not go together`);
  const isDir = fs.existsSync(input) && isFolder(input);
  // The usage errors the real output gives (a folder inside the input, a file where a folder goes), before any work.
  if (isDir) plan(input, output, opts, io);
  return dryRun(output, isDir, async (out) => {
    const rows = [];
    const quiet = { ...io, stdout: () => {}, stderr: (t) => io.stderr(t.split(out).join(output)) };
    let code;
    if (isDir) code = await folder(input, out, opts, quiet, rows);
    else {
      const from = pick('from', opts.from, input);
      const to = pick('to', opts.to, output);
      if (from === 'json' && to === 'json') throw new UsageError('the input and the output are both docs; use format to rewrite a doc');
      code = await converted(input, out, from, to, passed(opts, from, to), quiet, rows);
    }
    return { code, rows: rows.map((row) => ({ input: row.input, format: opts.from !== undefined ? pick('from', opts.from) : formatOf(FROM, row.input), output: row.output, notices: row.notices })) };
  }, io, opts.json);
}

/** `hooks` ({ watch, clock, stopped }) replace fs.watch, the timers and Ctrl-C in tests of --watch. */
export async function run(args, io, hooks = {}) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 2) throw new UsageError('convert takes an input and an output');
  const [input, output] = files;
  if (input === '-') throw new UsageError('convert reads a file, not stdin');
  if (output !== '-' && sameFile(input, output)) throw new UsageError('the output would overwrite the input');
  if (!opts.report && ((opts.json && !opts.dryRun) || opts.strict)) throw new UsageError(`${opts.json && !opts.dryRun ? '--json' : '--strict'} goes with --report`);
  if (opts.report && output === '-') throw new UsageError('--report prints on stdout, so the output must be a file');
  if (opts.prune && !opts.watch) throw new UsageError('--prune goes with --watch');
  if (opts.watch && output === '-') throw new UsageError('--watch writes the output again on each save, so it needs a file, not stdout');
  if (opts.watch && opts.report) throw new UsageError('--watch and --report do not go together');
  if (opts.dryRun) return dryRunConvert(input, output, opts, io);
  const rows = opts.report ? [] : undefined;
  let code;
  if (fs.existsSync(input) && isFolder(input)) code = await folder(input, output, opts, io, rows);
  else {
    if (output === '-' && opts.to === undefined) throw new UsageError('writing to stdout needs --to naming the format');
    const from = pick('from', opts.from, input);
    const to = pick('to', opts.to, output);
    if (from === 'json' && to === 'json') throw new UsageError('the input and the output are both docs; use format to rewrite a doc');
    code = await converted(input, output, from, to, passed(opts, from, to), io, rows);
  }
  if (opts.watch) return watching(input, output, opts, io, hooks);
  if (!rows) return code;
  // --strict: a file that lost anything makes the exit at least 1, worse codes (2) kept.
  return report(rows, opts.json, io) && opts.strict && (code === 0 || code === 3) ? 1 : code;
}

export const readme = `## Convert

\`\`\`console
$ npx portable-doc convert notes.md notes.tex
$ npx portable-doc convert page.html page.md --callouts github
$ npx portable-doc convert analysis.ipynb analysis.html --standalone
$ npx portable-doc convert notes/ site/ --to html
\`\`\`

Goes from one format to another in one step: it imports the input as
[\`import\`](#import) does and renders the doc as [\`render\`](#render) does,
through the same code, so \`convert a.md a.tex\` writes what \`import a.md -o
a.json\` and then \`render a.json --format latex -o a.tex\` would. The formats
come from the endings: \`.md\` and \`.markdown\`, \`.html\` and \`.htm\`,
\`.ipynb\`, \`.csv\` and \`.tsv\`, \`.epub\`, \`.org\` (Emacs Org) and \`.json\`
(a doc, rendered as it is) on the way in; \`.md\`, \`.txt\`, \`.html\`, \`.tex\`, \`.xml\`
(Confluence storage format), \`.1\` to \`.9\` (a man page in that section),
\`.docx\`, \`.ipynb\` and \`.json\` (the doc, not rendered) on the way out.
\`--from\` and \`--to\` name a format instead; an ending neither knows is a
usage error that lists them all.

Import's options (\`--ids\`, \`--allow-svg\`, \`--keep-data-images\`,
\`--whole-page\`, \`--all-cells\`) and render's (\`--standalone\`,
\`--heading-ids\`, \`--width\`, \`--links\`, \`--callouts\`, \`--section\`,
\`--man-section\` and the rest) pass through; one the chosen format does not
take, such as \`--width\` with \`--to latex\`, is a usage error (exit 2).
Import's notices and render's losses go to stderr, naming the input. Images
import would write beside its doc (a notebook's plots, a pasted \`data:\`
image, a book's pictures) are written beside the output, or packed into a
\`.docx\`. The output is never the input, by any path or link.

Given a folder, convert writes each file under it with an ending it reads
(\`.json\` and \`.epub\` only with \`--from\`) to the same relative path under
the output folder with the \`--to\` format's ending, \`notes/a/b.ipynb\` as
\`site/a/b.html\`, one line each, \`file -> output\`. \`--to\` is then
required, and the output folder cannot be inside the input. The exit is the
worst of the files': 2 a usage error or a file that cannot be read or written,
else 1 an invalid doc (without \`--force\`), else 3 converted with
\`--round-trip\` but some blocks not kept, else 0.

\`--report\` then prints one table on stdout of what each file lost on the
way, lossiest first: its import notices (counted by code), its render losses
(each block \`--round-trip\` did not keep, each one a \`.docx\` wrote as its
words) and the worst of them, then a total line, so the few files of a folder
that lost something are not buried in stderr. \`--json\` prints \`{ files: [{
input, output, notices, losses }] }\` instead, \`notices\` a code's count and
each loss \`{ path, reason }\`; \`--strict\` exits 1 when any file has a notice
or a loss. The conversion itself is the same.

\`--watch\` keeps the output current while you write: after the first
conversion it watches the input file, or the input folder, as
[\`watch\`](#watch) does (saves within 150 ms count as one, so an editor
that saves by rename reads as one change), converts only the saved input
again and writes its output only when the bytes differ, so a viewer that
reloads on change does not flicker. Each change prints one line,
\`notes/a.md -> out/a.tex: 2 notices, written\` (or \`unchanged\`). An
input deleted leaves its output, named as orphaned; \`--prune\` removes it.
The output is never watched, even beside the input. Ctrl-C stops it with
exit 0; \`--watch\` with stdout or \`--report\` is a usage error.

\`--dry-run\` checks a big conversion first and writes nothing: it converts
into a temporary folder through the same code, then prints one line per
input, \`notes/a.md (markdown) -> site/a.html: new, 2 notices (link_to_doc
x2)\`, each image it would write beside the output (\`new\`, \`would change\`
or \`same\` against what is there now), and a total. \`--json\` prints \`{ ok,
files: [{ input, format, output, state, notices }], attachments: [{ output,
state }] }\`, \`state\` \`"missing"\`, \`"differs"\` or \`"same"\` and
\`notices\` a code's count. With stdout, \`--watch\` or \`--report\` it is a
usage error.`;
