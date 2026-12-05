// SPDX-License-Identifier: Apache-2.0
// `portable-doc words`: every distinct word in docs' plain text with its count and first places, for spell checks.

import fs from 'node:fs';
import path from 'node:path';
import { toPlainText } from '@portable-doc/text';
import { eachBlock } from '../block-walk.js';
import { docsAndNotes, isFolder } from '../check.js';
import { dictionaryOf, readConfig } from '../config.js';
import { dictionaryWords, oneEditFrom, unknownWords } from '../lint-spelling.js';
import { PICK_FLAGS, PICK_USAGE } from '../pick.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, closest, configFrom, jsonText, number, parseArgs, readUtf8, readWords, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { CODE_TYPES, WORD, addCounts, countTop, proseText, topLine, topRows } from '../words-top.js';
import { listTypes } from './types.js';

export const order = 7.65;
export const synopsis = '[file...]';
export const summary = 'list every distinct word in docs with its count and first place, for spell checks';
export const usage = `Usage: portable-doc words [file...] [--not-in <file>] [--skip-type <types>] [--min N] [--json]
  [--top [N] [--bigrams] [--per-doc]] [--unknown [--write <file>]]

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
  --json           print a JSON list of { word, count, places }, places up to 5 { file, path }
  --top [N]        list instead the N words used most, 1 to 500 (default 30): count, word and
                   share of all words, by count then word. Code, link addresses and ids are not
                   read; words fold as search folds them (case, accents), a word ending in s counts
                   with the word without it when both are used, and search's common words are left
                   out. With --json, a list of { word, count, share }
  --bigrams        with --top, count two words side by side on one line instead
  --per-doc        with --top, each doc's own list (default 10 each), under its file name; with
                   --json, a list of { file, words }
  --unknown        list the words lint's spelling rule names: each word in text runs (not code,
                   links, ids or terms) in none of portable-doc.json's lint.dictionaries and
                   lint.words, folded as the rule folds it, with its count, the file:path it is
                   first seen at, and "likely typo" when a known word is one edit away and the
                   word is seen once or twice; --json gives [{ word, count, first, typo }]
  --write <file>   with --unknown, add each listed word not flagged as a typo to this word list,
                   a file inside the folder read: one per line, sorted, none it already holds
${PICK_USAGE}
Exit: 0 listed, 1 --not-in or --unknown listed a word (not with --write), 2 usage error,
unreadable file, bad JSON or not a doc.`;

export const flags = { ...PICK_FLAGS, '--json': 'json', '--not-in': 'notIn=', '--min': 'min=', '--skip-type': 'skipType=', '--top': 'top=', '--bigrams': 'bigrams', '--per-doc': 'perDoc', '--unknown': 'unknown', '--write': 'write=' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const PLACES = 5; // places kept per word in --json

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

const line = (r) => `${r.count}  ${shown(r.word)}  ${r.places[0].file}:${shown(r.places[0].path)}\n`;

/** --top's rows for `docs` ([{ file, blocks }]): one list, or with `perDoc` [{ file, words }]. The MCP words tool's top gives these too. */
export function topOf(docs, skip, { top, min, bigrams, perDoc }) {
  const all = new Set(CODE_TYPES);
  for (const type of skip) all.add(type);
  const each = docs.map((d) => ({ file: d.file, counted: countTop(proseText(d.blocks, all), { bigrams }) }));
  if (perDoc) return each.map((d) => ({ file: d.file, words: topRows(d.counted, { top, min }) }));
  return topRows(each.reduce((sum, d) => addCounts(sum, d.counted), { counts: new Map(), total: 0 }), { top, min });
}

/** The spelling rule's dictionary from the portable-doc.json found from `from`; a usage error when the rule is off. */
function spellingDictionary(from) {
  const config = readConfig(from);
  const dictionary = config?.lint.dictionaries ? dictionaryOf(config).dictionary : null;
  if (!dictionary?.size) throw new UsageError('--unknown needs portable-doc.json lint.dictionaries: the spelling rule is off without them');
  return dictionary;
}

/** The words of `docs` the spelling rule names: [{ word, count, first, typo, near }], most frequent first, then by word. */
export function unknownList(docs, dictionary) {
  const all = new Map();
  for (const { file, blocks } of docs) {
    for (const [key, { word, path: at, count }] of unknownWords(blocks, dictionary)) {
      const row = all.get(key);
      if (row) row.count += count;
      else all.set(key, { key, word, count, first: `${file}:${at}` });
    }
  }
  const rows = [...all.values()].map(({ key, ...r }) => {
    const near = r.count <= 2 ? oneEditFrom(key, dictionary) : undefined;
    return { ...r, typo: near !== undefined, near, key };
  });
  return rows.sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** `file`, checked to be inside one of `folders` (a file there, or a new one in a folder there). */
function writeTarget(file, folders) {
  const at = path.resolve(file);
  let real;
  try {
    real = fs.existsSync(at) ? fs.realpathSync(at) : path.join(fs.realpathSync(path.dirname(at)), path.basename(at));
  } catch (error) {
    throw new UsageError(`--write ${shown(file)}: ${readWords(error)}`);
  }
  const inside = folders.some((f) => {
    const rel = path.relative(fs.realpathSync(f), real);
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  });
  if (!inside) throw new UsageError(`--write ${shown(file)} is not inside the folder read; give a word list file there`);
  if (fs.existsSync(real) && !fs.statSync(real).isFile()) throw new UsageError(`--write ${shown(file)} is not a file`);
  return real;
}

/** Add `words` to the word list `file`, one per line and sorted, leaving out those it holds: how many were added. */
function addWords(file, words) {
  const text = fs.existsSync(file) ? readUtf8(file) : '';
  const held = new Set(dictionaryWords(text));
  const keys = new Map();
  for (const w of words) if (!held.has(fold(w))) keys.set(fold(w), w);
  const add = [...keys].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, w]) => w);
  if (add.length) fs.appendFileSync(file, `${text === '' || text.endsWith('\n') ? '' : '\n'}${add.join('\n')}\n`);
  return add.length;
}

const unknownLine = (r) => `${r.count}  ${shown(r.word)}  ${shown(r.first)}${r.typo ? `  likely typo of "${shown(r.near)}"` : ''}\n`;

export async function run(args, io) {
  // A bare --top (last, or before a word that is not a number) takes the default.
  const given = args.map((a, i) => (a === '--top' && !/^[0-9]+$/.test(args[i + 1] ?? '') ? '--top=default' : a));
  const { files, opts } = parseArgs(flags, given);
  const topMode = opts.top !== undefined;
  if (!topMode && (opts.bigrams || opts.perDoc)) throw new UsageError('--bigrams and --per-doc work only with --top');
  if (topMode && opts.notIn !== undefined) throw new UsageError('--not-in does not go with --top');
  if (topMode && opts.unknown) throw new UsageError('--unknown does not go with --top');
  const top = opts.top === 'default' || !topMode ? (opts.perDoc ? 10 : 30) : number('--top', opts.top, { max: 500 });
  const min = number('--min', opts.min, { fallback: 1 });
  if (opts.write !== undefined && !opts.unknown) throw new UsageError('--write goes with --unknown');
  if (opts.unknown && (opts.notIn !== undefined || opts.skipType !== undefined)) throw new UsageError(`--unknown cannot go with ${opts.notIn !== undefined ? '--not-in' : '--skip-type'}: it reads the spelling rule's dictionaries and words`);
  const dictionary = opts.unknown ? spellingDictionary(configFrom(io)) : null;
  const target = opts.write === undefined ? null : writeTarget(opts.write, files.filter((f) => f !== '-' && isFolder(f)));
  const skip = opts.skipType === undefined ? new Set() : skipTypes(opts.skipType);
  if (opts.skipType !== undefined && !skip.size) throw new UsageError('--skip-type needs a block type');
  const known = opts.notIn === undefined ? null : allowed(opts.notIn);
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? docsAndNotes(f) : [f])) : ['-'];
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
  if (dictionary) return listUnknown(io, docs, dictionary, { min, json: opts.json, target, write: opts.write, failed });
  if (topMode) {
    const rows = topOf(docs, skip, { top, min, bigrams: Boolean(opts.bigrams), perDoc: Boolean(opts.perDoc) });
    const text = opts.perDoc ? rows.map((d) => `${shown(d.file)}\n${d.words.map((r) => `  ${topLine(r)}`).join('')}`).join('') : rows.map(topLine).join('');
    io.stdout(opts.json ? jsonText(rows) : text);
    return failed ? 2 : 0;
  }
  const rows = wordList(docs, skip).filter((r) => r.count >= min && (known === null || !known.has(fold(r.word))));
  io.stdout(opts.json ? jsonText(rows) : rows.map(line).join(''));
  return failed ? 2 : known !== null && rows.length ? 1 : 0;
}

/** --unknown's list, and with --write the words it adds; the exit code. */
function listUnknown(io, docs, dictionary, { min, json, target, write, failed }) {
  const rows = unknownList(docs, dictionary).filter((r) => r.count >= min);
  io.stdout(json ? jsonText(rows.map(({ word, count, first, typo }) => ({ word, count, first, typo }))) : rows.map(unknownLine).join(''));
  if (target === null) return failed ? 2 : rows.length ? 1 : 0;
  if (failed) {
    io.stderr(`portable-doc words: ${shown(write)} left as it was, as a doc could not be read\n`);
    return 2;
  }
  let added;
  try {
    added = addWords(target, rows.filter((r) => !r.typo).map((r) => r.word));
  } catch (error) {
    io.stderr(`portable-doc words: ${shown(write)}: ${writeWords(error)}\n`);
    return 2;
  }
  const note = `added ${added} ${added === 1 ? 'word' : 'words'} to ${shown(write)}\n`;
  if (json) io.stderr(note);
  else io.stdout(note);
  return 0;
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

\`--top\` lists instead the 30 words the docs use most (\`--top 10\` for ten, up
to 500), with each one's count and share of all words, so writers spot
overused jargon and a team sees its real vocabulary. Code, link addresses and
ids are not read, words fold as search folds them (case and accents), a word
ending in s counts with the word without it when the docs use both, and the
common words search skips are left out. \`--bigrams\` counts two words side by
side instead, such as \`rate limit\`; \`--per-doc\` gives each doc its own top
ten; \`--json\` prints \`{ word, count, share }\` rows.

\`--unknown\` lists the words lint's spelling rule names, from the same
dictionaries (portable-doc.json's \`lint.dictionaries\` and \`lint.words\`) and
the same words: text runs, not code, links, ids or terms, folded as the rule
folds them. Each comes with its count, the \`file:path\` it is first seen at and
\`likely typo of "receive"\` when a known word is one edit away and the word is
seen once or twice; \`--json\` gives \`{ word, count, first, typo }\`.
\`--write words.txt\` then adds every listed word not flagged as a typo to that
word list, a file inside the folder read, one per line, sorted and without the
words it holds, and prints how many it added, so a team turns on the spelling
rule in one step and is left with the typos to fix.`;
