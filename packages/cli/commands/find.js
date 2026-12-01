// SPDX-License-Identifier: Apache-2.0
// `portable-doc find`: the blocks whose plain text holds the given words, with file and block path.

import { toPlainText } from '@portable-doc/text';
import { isFolder, jsonFiles } from '../check.js';
import { UsageError, jsonText, load, parseArgs } from '../shared.js';
import { shown } from '../words.js';
import { eachBlock } from './outline.js';

export const order = 7.6;
export const synopsis = '<words> [file...]';
export const summary = 'list the blocks whose text holds the words, with file and block path';
export const usage = `Usage: portable-doc find <words> [file...] [--json]

Each block, nested ones too, whose plain text holds the words: case does not count and
runs of spaces and line breaks count as one space. Quote words that hold a space.
One line each: file, block path, type and the text around the words. When a block and a
block inside it both hold the words, only the inner one is listed.
A folder stands for every .json file under it.
  --json   print the blocks as a JSON list of { file, path, type, snippet }
Exit: 0 found, 1 nothing found, 2 usage error, unreadable file or bad JSON.`;

const flags = { '--json': 'json' };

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

/**
 * Each block under `blocks` whose plain text holds `words`, in document order: { path, type, snippet }.
 * A block whose nested block also holds them is left out: only the innermost is listed.
 */
export function find(blocks, words) {
  const pattern = new RegExp(collapse(words).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu');
  const out = [];
  eachBlock(blocks, (b, path) => {
    const text = collapse(toPlainText([b]));
    const hit = pattern.exec(text);
    if (!hit) return;
    // Blocks come parent first, so a parent that holds the words is the last row when its nested block is found.
    while (out.length && path.startsWith(`${out[out.length - 1].path}/`)) out.pop();
    out.push({ path, type: b.type, snippet: snippet(text, hit.index, hit.index + hit[0].length) });
  });
  return out;
}

const line = (r) => `${r.file}  ${shown(r.path)}  ${shown(r.type)}  ${shown(r.snippet)}\n`;

export async function run(args, io) {
  const { files: [words, ...files], opts } = parseArgs(flags, args);
  if (words === undefined || collapse(words) === '') throw new UsageError('give the words to find');
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const rows = [];
  let failed = false;
  for (const file of inputs) {
    const input = await load(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    const doc = input.doc;
    for (const r of find(Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : [], words)) rows.push({ file: input.name, ...r });
  }
  io.stdout(opts.json ? jsonText(rows) : rows.map(line).join(''));
  return failed ? 2 : rows.length ? 0 : 1;
}

export const readme = `## Find

\`\`\`console
$ npx portable-doc find "fuel dock" docs
docs/harbour.json  /blocks/3/slots/body/0  paragraph  The fuel dock opens at six.
docs/visits.json  /blocks/1  paragraph  …after the long swim, call the fuel dock on channel 9.
\`\`\`

Where a sentence lives in a folder of docs: each block, nested ones too (in a
section, a callout's body, a tab), whose plain text holds the words. Case does
not count, and runs of spaces and line breaks count as one space. Each line is
the file, the block path, the type and the text around the words. When a block
and a block inside it both hold the words, only the inner one is listed. Give a
folder and every \`.json\` file under it is read. \`--json\` prints a list of
\`{ file, path, type, snippet }\`. Exit 0 when a block holds the words, 1 when
none does, 2 for an unreadable file or bad JSON.`;
