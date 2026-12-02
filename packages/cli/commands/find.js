// SPDX-License-Identifier: Apache-2.0
// `portable-doc find`: the blocks whose plain text holds the given words, or of one type, with file and block path.

import fs from 'node:fs';
import { toPlainText } from '@portable-doc/text';
import { docsAndNotes, isFolder } from '../check.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, closest, jsonText, parseArgs } from '../shared.js';
import { shown } from '../words.js';
import { eachBlock, isHeading } from './outline.js';
import { listTypes } from './types.js';

export const order = 7.6;
export const synopsis = '<words> [file...]';
export const summary = 'list the blocks whose text holds the words, with file and block path';
export const usage = `Usage: portable-doc find <words> [file...] [--type <type>] [--files] [--json]
       portable-doc find --type <type> [words] [file...] [--files] [--json]
       portable-doc find --regex <pattern> [file...] [--type <type>] [--files] [--json]

Each block, nested ones too, whose plain text holds the words: case does not count and
runs of spaces and line breaks count as one space. Quote words that hold a space.
One line each: file, block path, type, the text around the words and, after the first
heading, (under <heading>): the nearest heading before the block. When a block and a
block inside it both hold the words, only the inner one is listed.
A folder stands for every .json doc and .md or .markdown note under it.
A note is read as import reads it, so block paths in the output are its imported doc's.
  --type   list only blocks of this type, such as image or table; the words are then optional,
           and a first argument that names a file or folder is read as one
  --regex  match a JavaScript regular expression (u and i flags) instead of the words; every
           argument is then a file or folder. A pattern that does not compile, or that can
           match empty text, is a usage error
  --files  one line per file that has a match instead: the file, a tab and its count of
           blocks, in file-name order
  --json   print the blocks as a JSON list of { file, path, type, snippet, under }, under
           the heading's text or null; with --files,
           a list of { file, blocks }
Exit: 0 found, 1 nothing found, 2 usage error (an unknown type names the closest), unreadable file, bad JSON
or a file that is not a doc.`;

export const flags = { '--json': 'json', '--type': 'type=', '--regex': 'regex=', '--files': 'files' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const AROUND = 30; // characters of context on each side of the words
const collapse = (s) => s.replace(/\s+/g, ' ').trim();
const lowSurrogate = (s, i) => /[\udc00-\udfff]/.test(s[i] ?? '');

/** `text` around [at, end): up to AROUND characters each side, `…` where cut, never half an emoji. */
function snippet(text, at, end) {
  let from = Math.max(0, at - AROUND);
  let to = Math.min(text.length, end + AROUND);
  if (lowSurrogate(text, from)) from--;
  if (lowSurrogate(text, to)) to++;
  return `${from > 0 ? '…' : ''}${text.slice(from, to)}${to < text.length ? '…' : ''}`;
}

/** `source` as a regular expression (u and i flags); a usage error when it does not compile or matches empty text. */
export function compileRegex(source) {
  let pattern;
  try {
    pattern = new RegExp(source, 'iu');
  } catch (error) {
    throw new UsageError(`--regex: ${shown(error.message)}`);
  }
  if (pattern.test('')) throw new UsageError(`--regex "${shown(source)}" matches empty text, so every block would match`);
  return pattern;
}

/**
 * Each block under `blocks` whose plain text holds `words`, in document order: { path, type, snippet, under }.
 * `under` is the text of the nearest heading before the block (itself for a heading), or null.
 * A block whose nested block also holds them is left out: only the innermost is listed.
 * With `regex`, a block counts when its plain text matches that pattern instead of the words.
 * With `type`, only blocks of that type count; with no words too, every block of that type is listed.
 */
export function find(blocks, words, { type, regex } = {}) {
  const wanted = regex !== undefined ? regex : words === undefined ? '' : collapse(words);
  const pattern = regex !== undefined ? compileRegex(regex) : new RegExp(wanted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu');
  const out = [];
  let under = null;
  eachBlock(blocks, (b, path) => {
    if (isHeading(b)) under = collapse(toPlainText([b])) || null;
    if (type !== undefined && b?.type !== type) return;
    const text = collapse(toPlainText([b]));
    const hit = pattern.exec(text);
    if (!hit) return;
    if (wanted === '') return void out.push({ path, type: b.type, snippet: snippet(text, 0, 0), under });
    // Blocks come parent first, so a parent that holds the words is the last row when its nested block is found.
    while (out.length && path.startsWith(`${out[out.length - 1].path}/`)) out.pop();
    out.push({ path, type: b.type, snippet: snippet(text, hit.index, hit.index + hit[0].length), under });
  });
  return out;
}

// With --type the words are optional: a first argument that names a file or folder (or - for stdin) is read as one.
const isPath = (arg) => arg === '-' || fs.existsSync(arg);

const tail = (under) => (under === null ? '' : `  (under ${shown(snippet(under, 0, 0))})`);
const line = (r) => `${r.file}  ${shown(r.path)}  ${shown(r.type)}  ${shown(r.snippet)}${tail(r.under)}\n`;
const fileLine = (r) => `${r.file}\t${r.blocks} ${r.blocks === 1 ? 'block' : 'blocks'}\n`;

/** One { file, blocks } per file among `rows`, with its count of rows, in file-name order. */
function byFile(rows) {
  const counts = new Map();
  for (const r of rows) counts.set(r.file, (counts.get(r.file) ?? 0) + 1);
  const out = [];
  for (const [file, blocks] of counts) out.push({ file, blocks });
  return out.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}

export async function run(args, io) {
  const { files: all, opts } = parseArgs(flags, args);
  const words = opts.regex === undefined && all.length && (opts.type === undefined || !isPath(all[0])) ? all[0] : undefined;
  const files = words === undefined ? all : all.slice(1);
  if (opts.regex !== undefined) compileRegex(opts.regex);
  else if (opts.type === undefined && (words === undefined || collapse(words) === '')) throw new UsageError('give the words to find');
  if (opts.type !== undefined) {
    const { blocks, aliases } = listTypes();
    const known = [];
    for (const t of blocks) known.push(t.type);
    for (const t of aliases) known.push(t.type);
    if (!known.includes(opts.type)) {
      const near = closest(opts.type, known);
      throw new UsageError(`unknown block type "${shown(opts.type)}"\n${near === undefined ? 'Run "portable-doc types" for the list.' : `Did you mean ${near}?`}`);
    }
  }
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? docsAndNotes(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const rows = [];
  let failed = false;
  for (const file of inputs) {
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    const doc = input.doc;
    for (const r of find(Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : [], words, { type: opts.type, regex: opts.regex })) rows.push({ file: input.name, ...r });
  }
  const shownRows = opts.files ? byFile(rows) : rows;
  io.stdout(opts.json ? jsonText(shownRows) : shownRows.map(opts.files ? fileLine : line).join(''));
  return failed ? 2 : rows.length ? 0 : 1;
}

export const readme = `## Find

\`\`\`console
$ npx portable-doc find "fuel dock" docs
docs/harbour.json  /blocks/3/slots/body/0  paragraph  The fuel dock opens at six.  (under Hours)
docs/visits.json  /blocks/1  paragraph  …after the long swim, call the fuel dock on channel 9.
\`\`\`

Where a sentence lives in a folder of docs: each block, nested ones too (in a
section, a callout's body, a tab), whose plain text holds the words. Case does
not count, and runs of spaces and line breaks count as one space. Each line is
the file, the block path, the type and the text around the words, then
\`(under Hours)\`: the nearest heading before the block, so you know which
section to open; a block before any heading has none. When a block
and a block inside it both hold the words, only the inner one is listed. Give a
folder and every \`.json\` file under it is read. \`--type image\` lists only
blocks of that type, and the words become optional: \`find --type image docs\`
lists every image in the folder, nested ones too. An unknown type exits 2 and
names the closest one. \`find --regex 'TODO|FIXME' docs\` matches a JavaScript
regular expression (\`u\` and \`i\` flags) instead of the words, such as
\`\\d{3}-\\d{4}\` for a phone number; every argument is then a file or folder.
A pattern that does not compile, or that can match empty text, exits 2.
\`--files\` prints each file that has a match once instead, with a tab and
its count of blocks, such as \`2 blocks\`, in file-name order, so
\`find --files TODO docs | cut -f1\` lists the docs to open; it works with
\`--type\` and \`--regex\` too.
\`--json\` prints a list of \`{ file, path, type, snippet, under }\`, \`under\`
the heading's text or \`null\`, or of
\`{ file, blocks }\` with \`--files\`. Exit 0 when a
block holds the words, 1 when none does, 2 for an unreadable file, bad JSON
or a file that is not a doc.`;
