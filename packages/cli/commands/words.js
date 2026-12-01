// SPDX-License-Identifier: Apache-2.0
// `portable-doc words`: each distinct word of the docs' plain text with its count and first place,
// and with --not-in only the words missing from a word list, so CI shows new or misspelled words.

import { toPlainText } from '@portable-doc/text';
import { eachBlock } from '../block-walk.js';
import { isFolder, jsonFiles } from '../check.js';
import { UsageError, jsonText, load, parseArgs, readUtf8, readWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 7.55;
export const synopsis = '[file...]';
export const summary = 'list each distinct word in the docs with its count and first place';
export const usage = `Usage: portable-doc words [file...] [--not-in <list>] [--min <n>] [--json]

Each distinct word of the docs' plain text, most frequent first: its count, the word and the
first place it is seen (file:block path). A word is a run of letters and digits in any script,
with apostrophes and hyphens inside it; words are compared lowercased (Unicode case folding).
A folder stands for every .json file under it.
  --not-in  read a file of allowed words, one per line (# starts a comment), and list only
            the words not in it
  --min     list only words seen at least this many times
  --json    print a JSON list of { word, count, places: [{ file, path }] }, at most 5 places each
Exit: 0 listed, 1 --not-in listed a word, 2 usage error, unreadable file or bad JSON.`;

const flags = { '--json': 'json', '--not-in': 'notIn=', '--min': 'min=' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const PLACES = 5; // places kept per word in --json
const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’‐-][\p{L}\p{M}\p{N}]+)*/gu;

/** `word` compared as the command compares it: composed, case folded (ß and SS alike), lowercased. */
export const fold = (word) => word.normalize('NFC').toUpperCase().toLowerCase().normalize('NFC');

/** Each word of `text`, folded, with how many times it occurs. */
export function countWords(text) {
  const counts = new Map();
  for (const [w] of text.matchAll(WORD)) {
    const key = fold(w);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/**
 * Each block under `blocks` with the words its own text holds, in document order: { path, words }.
 * A block's plain text holds its nested blocks' text too, so each nested block's words are taken
 * off its parent's, and every word counts once, in the innermost block that holds it.
 */
export function blockWords(blocks) {
  const rows = [];
  const stack = [];
  eachBlock(blocks, (b, path) => {
    const words = countWords(toPlainText([b]));
    while (stack.length && !path.startsWith(`${stack[stack.length - 1].path}/`)) stack.pop();
    if (stack.length) {
      const parent = stack[stack.length - 1].words;
      for (const [w, n] of words) {
        const left = (parent.get(w) ?? 0) - n;
        if (left > 0) parent.set(w, left);
        else parent.delete(w);
      }
    }
    const row = { path, words };
    stack.push(row);
    rows.push(row);
  });
  return rows;
}

/** The allowed words in a word list's text: one per line, folded; blank lines and # comments skipped. */
export function wordList(text) {
  const list = new Set();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line !== '' && !line.startsWith('#')) list.add(fold(line));
  }
  return list;
}

const byCount = (a, b) => b.count - a.count || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0);
const line = (r) => `${r.count}  ${shown(r.word)}  ${r.places[0].file}:${shown(r.places[0].path)}\n`;

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  let min = 1;
  if (opts.min !== undefined) {
    if (!/^[1-9][0-9]*$/.test(opts.min)) throw new UsageError(`--min takes a whole number from 1, not "${shown(opts.min)}"`);
    min = Number(opts.min);
  }
  let allowed = null;
  if (opts.notIn !== undefined) {
    try {
      allowed = wordList(readUtf8(opts.notIn));
    } catch (error) {
      throw new UsageError(`--not-in ${shown(opts.notIn)}: ${readWords(error)}`);
    }
  }
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const seen = new Map();
  let failed = false;
  for (const file of inputs) {
    const input = await load(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    const doc = input.doc;
    for (const { path, words } of blockWords(Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : [])) {
      for (const [word, n] of words) {
        if (!seen.has(word)) seen.set(word, { word, count: 0, places: [] });
        const row = seen.get(word);
        row.count += n;
        if (row.places.length < PLACES) row.places.push({ file: input.name, path });
      }
    }
  }
  const rows = [];
  for (const r of seen.values()) if (r.count >= min && (allowed === null || !allowed.has(r.word))) rows.push(r);
  rows.sort(byCount);
  io.stdout(opts.json ? jsonText(rows) : rows.map(line).join(''));
  if (failed) return 2;
  return allowed !== null && rows.length ? 1 : 0;
}

export const readme = `## Words

\`\`\`console
$ npx portable-doc words docs --min 2
4  harbour  docs/harbour.json:/blocks/0
2  fuel  docs/harbour.json:/blocks/2/slots/body/0
\`\`\`

Every distinct word of a folder of docs, for a spell checker or a reviewer:
spell checkers do not read PortableDoc JSON, and a list with places finds
typos and product names spelled two ways. Each line is the count, the word
and the first place it is seen, as file and block path, most frequent first.
A word is a run of letters and digits in any script, with apostrophes and
hyphens inside it, compared lowercased with Unicode case folding, so
\`Harbour\` and \`harbour\` are one word. A word in a nested block counts
once, at that block. \`--not-in words.txt\` reads a project dictionary, one
word per line and \`#\` comments, and lists only the words not in it; it
exits 1 when it lists any, so CI shows a new or misspelled word.
\`--min 2\` hides words seen fewer than 2 times. \`--json\` prints a list of
\`{ word, count, places: [{ file, path }] }\`, at most 5 places per word.
Exit 2 for an unreadable file or bad JSON.`;
