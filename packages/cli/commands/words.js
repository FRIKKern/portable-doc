// SPDX-License-Identifier: Apache-2.0
// `portable-doc words`: every distinct word in docs' plain text with its count and first places, for spell checks.

import { toPlainText } from '@portable-doc/text';
import { eachBlock } from '../block-walk.js';
import { docsAndNotes, isFolder } from '../check.js';
import { readConfig } from '../config.js';
import { PICK_FLAGS, PICK_USAGE } from '../pick.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, closest, configFrom, jsonText, number, parseArgs, readUtf8, readWords } from '../shared.js';
import { shown } from '../words.js';
import { addToDictionary, spellingDictionary, unknownList } from '../words-unknown.js';
import { listTypes } from './types.js';

export const order = 7.65;
export const synopsis = '[file...]';
export const summary = 'list every distinct word in docs with its count and first place, for spell checks';
export const usage = `Usage: portable-doc words [file...] [--not-in <file>] [--skip-type <types>] [--min N] [--unknown] [--write <file>] [--json]

Each distinct word of the docs' plain text, most frequent first, then by word: its count, the
word and the file and block path where it is first seen. A word is a run of letters and digits
in any script, with single apostrophes or hyphens inside it; case does not count (Unicode case
folding). A word is counted once, in the innermost block that holds it.
A folder stands for every .json doc and .md or .markdown note under it.
A note is read as import reads it, so block paths in the output are its imported doc's.
  --not-in <file>  a file of allowed words, one per line (# starts a comment line); list only
                   the words not in it, so a project dictionary shows new or misspelled words
  --skip-type T    leave out blocks of these types (comma-separated, such as code,terminal)
                   and every block inside them, so a spell check sees prose only
  --min N          hide words seen fewer than N times
  --unknown        list only the words lint's spelling rule names: in none of portable-doc.json's
                   lint.dictionaries and lint.words (none: every word), outside code and addresses,
                   each as first seen with its first place, "likely typo" when a dictionary word is
                   one edit away and it is seen once or twice
  --write <file>   with --unknown, add the words listed, but not likely typos, to this dictionary
                   file in the project (portable-doc.json's folder), one per line, sorted, each once
  --json           print a JSON list of { word, count, places }, places up to 5 { file, path };
                   with --unknown, of { word, count, first: { file, path }, typo }
${PICK_USAGE}
Exit: 0 listed, 1 --not-in listed a word, 2 usage error, unreadable file, bad JSON or not a doc.`;

export const flags = { ...PICK_FLAGS, '--json': 'json', '--not-in': 'notIn=', '--min': 'min=', '--skip-type': 'skipType=', '--unknown': 'unknown', '--write': 'write=' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const PLACES = 5; // places kept per word in --json
const WORD = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu;

/** A word's key: Unicode case folding (upper then lower, so ß and SS, ς and σ meet), one apostrophe. */
export const fold = (w) => w.normalize('NFC').replace(/’/g, "'").toUpperCase().toLowerCase();

/** The words of `text`: Map key → { word, count }, word the first form seen, lowercased. */
function countWords(text) {
  const out = new Map();
  for (const [w] of text.matchAll(WORD)) {
    const key = fold(w);
    const had = out.get(key);
    if (had) had.count++;
    else out.set(key, { word: w.normalize('NFC').toLowerCase(), count: 1 });
  }
  return out;
}

/**
 * Each block under `blocks` with the words of its own text, in document order: [{ path, words }].
 * A block's plain text holds its nested blocks' text too, so each nested block's words are taken
 * off its parent's: a word counts once, in the innermost block. A block whose type is in `skip`,
 * and each block under it, has no words.
 */
export function blockWords(blocks, skip = new Set()) {
  const list = [];
  const open = []; // the chain of blocks above the one visited: indexes into list
  eachBlock(blocks, (b, path, depth) => {
    open.length = Math.min(open.length, depth);
    const parent = open.length ? open[open.length - 1] : -1;
    const skipped = skip.has(b.type) || (parent >= 0 && list[parent].skipped);
    list.push({ path, words: countWords(toPlainText([b])), parent, skipped });
    open.push(list.length - 1);
  });
  for (const item of list) {
    if (item.parent < 0) continue;
    const parent = list[item.parent].words;
    for (const [key, { count }] of item.words) {
      const had = parent.get(key);
      if (!had) continue;
      had.count -= count;
      if (had.count <= 0) parent.delete(key);
    }
  }
  return list.map(({ path, words, skipped }) => ({ path, words: skipped ? new Map() : words }));
}

/** The words of every doc in `docs` ([{ file, blocks }]): [{ word, count, places }], most frequent first, then by word. */
export function wordList(docs, skip = new Set()) {
  const all = new Map();
  for (const { file, blocks } of docs) {
    for (const { path, words } of blockWords(blocks, skip)) {
      for (const [key, { word, count }] of words) {
        const row = all.get(key) ?? { word, count: 0, places: [] };
        all.set(key, row);
        row.count += count;
        if (row.places.length < PLACES) row.places.push({ file, path });
      }
    }
  }
  return [...all.values()].sort((a, b) => b.count - a.count || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));
}

/** The folded words of an allowed-words file: one per line, blank lines and # comment lines skipped. */
function allowed(file) {
  let text;
  try {
    text = readUtf8(file);
  } catch (error) {
    throw new UsageError(`--not-in ${shown(file)}: ${readWords(error)}`);
  }
  const out = new Set();
  for (const raw of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (line !== '' && !line.startsWith('#')) out.add(fold(line));
  }
  return out;
}

/** The block types `--skip-type` names (comma-separated), each with its aliases; an alias stands for its type. */
function skipTypes(value) {
  const { blocks, aliases } = listTypes();
  const known = [...blocks.map((t) => t.type), ...aliases.map((t) => t.type)];
  const out = new Set();
  for (const name of value.split(',').map((n) => n.trim()).filter(Boolean)) {
    if (!known.includes(name)) {
      const near = closest(name, known);
      throw new UsageError(`unknown block type "${shown(name)}"\n${near === undefined ? 'Run "portable-doc types" for the list.' : `Did you mean ${near}?`}`);
    }
    const type = aliases.find((a) => a.type === name)?.aliasOf ?? name;
    out.add(type);
    for (const a of aliases) if (a.aliasOf === type) out.add(a.type);
  }
  return out;
}

const unknownLine = (r) => `${r.count}  ${shown(r.word)}  ${r.first.file}:${shown(r.first.path)}${r.typo ? '  likely typo' : ''}\n`;
const line = (r) => `${r.count}  ${shown(r.word)}  ${r.places[0].file}:${shown(r.places[0].path)}\n`;

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const min = number('--min', opts.min, { fallback: 1 });
  if (opts.unknown && (opts.notIn !== undefined || opts.skipType !== undefined)) throw new UsageError(`--unknown holds words against lint's dictionaries and skips code itself, so it cannot go with ${opts.notIn !== undefined ? '--not-in' : '--skip-type'}`);
  if (opts.write !== undefined && !opts.unknown) throw new UsageError('--write needs --unknown');
  if (opts.write !== undefined && opts.json) throw new UsageError('--write prints how many words it added, so it cannot go with --json');
  const skip = opts.skipType === undefined ? new Set() : skipTypes(opts.skipType);
  if (opts.skipType !== undefined && !skip.size) throw new UsageError('--skip-type needs a block type');
  const known = opts.notIn === undefined ? null : allowed(opts.notIn);
  const config = opts.unknown ? readConfig(configFrom(io)) : undefined;
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? docsAndNotes(f, config) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    const doc = input.doc;
    docs.push({ file: input.name, blocks: Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : [] });
  }
  if (opts.unknown) {
    const found = unknownList(docs, spellingDictionary(config)).filter((r) => r.count >= min);
    if (opts.write === undefined) io.stdout(opts.json ? jsonText(found) : found.map(unknownLine).join(''));
    else {
      const added = addToDictionary(opts.write, found.filter((r) => !r.typo).map((r) => r.word), config?.dir ?? configFrom(io));
      io.stdout(`added ${added} ${added === 1 ? 'word' : 'words'} to ${shown(opts.write)}\n`);
    }
    return failed ? 2 : 0;
  }
  const rows = wordList(docs, skip).filter((r) => r.count >= min && (known === null || !known.has(fold(r.word))));
  io.stdout(opts.json ? jsonText(rows) : rows.map(line).join(''));
  return failed ? 2 : known !== null && rows.length ? 1 : 0;
}

export const readme = `## Words

\`\`\`console
$ npx portable-doc words docs --not-in words.txt
3  harbor  docs/harbour.json:/blocks/2
1  recieve  docs/visits.json:/blocks/0/slots/body/1
\`\`\`

Spell checkers do not read PortableDoc JSON, so \`words\` lists each distinct
word of the docs' plain text, most frequent first: its count, the word, and
the file and block path where it is first seen. A word is a run of letters and
digits in any script, with single apostrophes or hyphens inside it, and case
does not count (Unicode case folding, so \`Harbour\` and \`harbour\` are one
word). A word is counted once, in the innermost block that holds it. Give a
folder and every \`.json\` file under it is read. \`--not-in words.txt\` reads
a file of allowed words, one per line, with \`#\` comment lines, and lists only
the words not in it, so a team keeps a project dictionary and CI shows new or
misspelled words. \`--skip-type code,code-tabs,terminal\` leaves out every
block of those types and every block inside them, so identifiers from code
samples stay out of the list; an alias stands for its type, and an unknown
type exits 2 and names the closest one. \`--min 3\` hides words seen fewer than three times.
\`--json\` prints a list of \`{ word, count, places }\`, with up to five
\`{ file, path }\` places per word. Exit 0 when listed, 1 when \`--not-in\`
lists any word, 2 for an unreadable file, bad JSON or a file that is not a doc.
\`--unknown\` lists only the words lint's spelling rule names: each word in
none of \`portable-doc.json\`'s \`lint.dictionaries\` and \`lint.words\`, read
as the rule reads it (code and addresses skipped), with its count, the place
it is first seen, and \`likely typo\` when a dictionary word is one edit away
and it is seen once or twice; \`--json\` gives \`{ word, count, first, typo }\`.
\`--write words/team.txt\` adds the words listed (at least \`--min\` times) and
not likely typos to that dictionary file inside the project, one per line,
sorted and each once, and prints how many it added, so a team can turn the
spelling rule on in one step and fix what is left.`;
