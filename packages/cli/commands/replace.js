// SPDX-License-Identifier: Apache-2.0
// `portable-doc replace`: rewrite a word or phrase in the text of docs, never in ids, types or addresses.

import fs from 'node:fs';
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { eachBlock } from '../block-walk.js';
import { isFolder, jsonFiles } from '../check.js';
import { lossyAt } from '../json.js';
import { replaceOutput } from '../replace-json.js';
import { UsageError, closest, jsonText, load, parseArgs, readUtf8, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { compileRegex } from './find.js';
import { listTypes } from './types.js';

export const order = 8.65;
export const synopsis = '<old> <new> [file...] [--write] [--ignore-case] [--type <type>]';
export const summary = 'rewrite a word or phrase in the text of docs, leaving ids and addresses alone';
export const usage = `Usage: portable-doc replace <old> <new> [file...] [--write] [--ignore-case] [--word | --regex] [--type <type>] [--json]

Finds <old> in the words of docs: each inline text leaf's value and the text, title, caption,
alt and label of blocks, nested ones too. Ids, types and addresses are never changed (relink
moves addresses). Without --write it names each place, one line each: the file, the block
path, the text around it -> the same text with <new>. A match is found within one text leaf:
a phrase split across marks, such as bold and plain, is not changed, only counted on a last line.
A folder stands for every .json file under it.
  --write         rewrite each file that has one, laid out as format lays it out, and name it
  --ignore-case   match <old> whatever its case
  --word          match <old> only as a whole word: no letter, digit or _ next to it
  --regex         read <old> as a JavaScript regular expression (u flag) and <new> as its
                  replacement: $1, $2 and $<name> put in its groups. A pattern that does not
                  compile, or that can match empty text, is a usage error; write \\b for --word
  --type T        change words only in blocks of type T (an alias such as h2 means its type),
                  nested ones too; an unknown type is a usage error naming the closest
  --json          print a JSON list of { file, path, before, after } for each place, with --write
                  of { file, replaced } for each file rewritten, then { split: n } when some are
                  split across marks, then { errors: [{ file, message }] } for each failure
Exit: 0 nothing found (with --write: rewritten), 1 without --write: some text to replace,
2 usage error, unreadable file, bad JSON, a doc whose repeated key or inexact number a rewrite
would change, or a file that cannot be written.`;

export const flags = { '--write': 'write', '--ignore-case': 'ignoreCase', '--word': 'word', '--regex': 'regex', '--type': 'type=', '--json': 'json' };
// A word character in any script, for --word: Café and naïve are words.
const WORD = '[\\p{L}\\p{N}_]';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// The string fields of a block (or of a node in it) that a reader sees as words.
const FIELDS = ['text', 'title', 'caption', 'alt', 'label'];
const AROUND = 30; // characters of context on each side
// One JSON Pointer step: ~ and / escaped, as eachBlock writes block paths.
const step = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');
const isLeaf = (n) => isMap(n) && n.type === 'text';
// A text leaf's words: value, else its old name text.
const leafText = (n) => (typeof n.value === 'string' ? n.value : typeof n.text === 'string' ? n.text : null);

/**
 * Each place under `blocks` whose words hold `pattern` (a global RegExp): { path, text, set },
 * path the block's, set the writer that puts new words back. `split` counts the matches that
 * only appear when neighbouring text leaves are read together, which are not changed.
 * With `type`, a block whose type (an alias read as its type) differs is skipped; its nested blocks are still visited.
 */
export function places(blocks, pattern, type) {
  const aliases = new Map(listTypes().aliases.map((a) => [a.type, a.aliasOf]));
  const typeOf = (t) => aliases.get(t) ?? t;
  const wanted = type === undefined ? undefined : typeOf(type);
  const paths = new Set();
  eachBlock(blocks, (_, path) => paths.add(path));
  const out = [];
  let split = 0;
  const count = (s) => (s.match(pattern) ?? []).length;
  eachBlock(blocks, (block, path) => {
    if (wanted !== undefined && typeOf(block?.type) !== wanted) return;
    // A nested block is skipped here: eachBlock visits it with its own path.
    const walk = (v, at, depth) => {
      if (depth >= MAX_VALUE_DEPTH) return;
      if (Array.isArray(v)) {
        let joined = '';
        let apart = 0;
        const close = () => {
          split += Math.max(0, count(joined) - apart);
          joined = '';
          apart = 0;
        };
        v.forEach((x, i) => {
          const text = isLeaf(x) && !paths.has(`${at}/${i}`) ? leafText(x) : null;
          if (text === null) close();
          else (joined += text), (apart += count(text));
          if (!paths.has(`${at}/${i}`)) walk(x, `${at}/${i}`, depth + 1);
        });
        close();
        return;
      }
      if (!isMap(v)) return;
      const keys = isLeaf(v) && typeof v.value === 'string' ? ['value', ...FIELDS] : FIELDS;
      for (const k of keys) if (typeof v[k] === 'string' && count(v[k])) out.push({ path, text: v[k], set: (s) => void (v[k] = s) });
      for (const [k, x] of Object.entries(v)) if (k !== 'marks' && typeof x === 'object' && !paths.has(`${at}/${step(k)}`)) walk(x, `${at}/${step(k)}`, depth + 1);
    };
    walk(block, path, 0);
  });
  return { out, split };
}

const lowSurrogate = (s, i) => /[\udc00-\udfff]/.test(s[i] ?? '');

const isDigit = (c) => c !== undefined && c >= '0' && c <= '9';

/**
 * `to` with its $ patterns filled in for `hit`, a match in `text`, as String.prototype.replace fills them:
 * $$, $&, $`, $', $1 to $99 and $<name>. Built from the hit alone, so filling in every match of a long
 * text costs the length of the replacements, not the text once per match.
 */
export function expand(to, hit, text) {
  const groups = hit.length - 1;
  let out = '';
  for (let i = 0; i < to.length; i++) {
    const next = to[i + 1];
    if (to[i] !== '$' || next === undefined) out += to[i];
    else if (next === '$') (out += '$'), i++;
    else if (next === '&') (out += hit[0]), i++;
    else if (next === '`') (out += text.slice(0, hit.index)), i++;
    else if (next === "'") (out += text.slice(hit.index + hit[0].length)), i++;
    else if (isDigit(next)) {
      const two = isDigit(to[i + 2]) ? Number(next + to[i + 2]) : 0;
      const one = Number(next);
      if (two >= 1 && two <= groups) (out += hit[two] ?? ''), (i += 2);
      else if (one >= 1 && one <= groups) (out += hit[one] ?? ''), i++;
      else out += '$';
    } else if (next === '<' && hit.groups !== undefined && to.indexOf('>', i + 2) !== -1) {
      const close = to.indexOf('>', i + 2);
      out += hit.groups[to.slice(i + 2, close)] ?? '';
      i = close;
    } else out += '$';
  }
  return out;
}

/**
 * Each match of `pattern` in `text`: { before, after }, the text around it with old and new words, `…` where cut.
 * `budget.chars`, when given, is how many characters of before and after may still be built; the rows stop
 * once it runs out, and `budget.over` is then true.
 */
export function changes(text, pattern, to, regex, budget) {
  const rows = [];
  for (const hit of text.matchAll(pattern)) {
    const end = hit.index + hit[0].length;
    let from = Math.max(0, hit.index - AROUND);
    let until = Math.min(text.length, end + AROUND);
    if (lowSurrogate(text, from)) from--;
    if (lowSurrogate(text, until)) until++;
    const left = `${from > 0 ? '…' : ''}${text.slice(from, hit.index)}`;
    const right = `${text.slice(end, until)}${until < text.length ? '…' : ''}`;
    const row = { before: left + hit[0] + right, after: left + (regex ? expand(to, hit, text) : to) + right };
    if (budget) {
      budget.chars -= row.before.length + row.after.length;
      if (budget.chars < 0) return (budget.over = true), rows;
    }
    rows.push(row);
  }
  return rows;
}

/** The global pattern for `from`: a regular expression when `regex`, else the words, as a whole word when `word`. */
export function patternOf(from, { regex = false, word = false, ignoreCase = false } = {}) {
  const literal = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const source = regex ? from : word ? `(?<!${WORD})${literal}(?!${WORD})` : literal;
  return new RegExp(source, ignoreCase ? 'giu' : 'gu');
}

/** `text` with each match of `pattern` made `to`: its $ groups filled in when `regex`, else `to` as written. */
export const rewrite = (text, pattern, to, regex) => (regex ? text.replace(pattern, to) : text.replace(pattern, () => to));

export async function run(args, io) {
  const { files: words, opts } = parseArgs(flags, args);
  if (words.length < 2) throw new UsageError('give the old words and the new ones');
  const [from, to, ...files] = words;
  if (from === '') throw new UsageError('the old words cannot be empty');
  if (from === to) throw new UsageError('the old and new words are the same');
  if (opts.write && (!files.length || files.includes('-'))) throw new UsageError('--write rewrites files, so it needs files, not stdin');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  if (opts.regex && opts.word) throw new UsageError('--word cannot go with --regex: write \\b in the pattern');
  // compileRegex refuses a pattern that does not compile or that matches empty text, as find --regex does.
  if (opts.regex) compileRegex(from);
  if (opts.type !== undefined) {
    const { blocks, aliases } = listTypes();
    const known = [...blocks, ...aliases].map((t) => t.type);
    if (!known.includes(opts.type)) {
      const near = closest(opts.type, known);
      throw new UsageError(`unknown block type "${shown(opts.type)}"\n${near === undefined ? 'Run "portable-doc types" for the list.' : `Did you mean ${near}?`}`);
    }
  }
  const pattern = patternOf(from, opts);
  let code = 0;
  let found = 0;
  let split = 0;
  const out = replaceOutput(io, opts.json);
  for (const file of inputs) {
    const input = await load(file, io);
    if (input.failure) {
      out.fail(input.name, input.failure.message);
      code = 2;
      continue;
    }
    const doc = input.doc;
    const seen = places(Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [], pattern, opts.type);
    split += seen.split;
    if (!seen.out.length) continue;
    const count = seen.out.reduce((n, p) => n + (p.text.match(pattern) ?? []).length, 0);
    found += count;
    if (!opts.write) {
      out.places(seen.out.flatMap((p) => changes(p.text, pattern, to, opts.regex).map((c) => ({ file: input.name, path: p.path, ...c }))));
      continue;
    }
    // A file whose keys or numbers JSON.parse would not keep as written is left as it is, as format leaves it.
    const lossy = lossyAt(readUtf8(file).replace(/^﻿/, ''));
    if (lossy) {
      const message = `left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`;
      out.fail(input.name, message, shown(message));
      code = 2;
      continue;
    }
    for (const p of seen.out) p.set(rewrite(p.text, pattern, to, opts.regex));
    try {
      fs.writeFileSync(file, jsonText(doc));
      out.replaced(input.name, count);
    } catch (error) {
      out.fail(input.name, `cannot write: ${writeWords(error)}`);
      code = 2;
    }
  }
  out.end(found, split, from);
  return code || (found && !opts.write ? 1 : 0);
}

export const readme = `## Replace

\`\`\`console
$ npx portable-doc replace Harbor Harbour content/
content/notes.json: /blocks/0: Boats leave Harbor at noon. -> Boats leave Harbour at noon.
content/notes.json: /blocks/2: Harbor rules -> Harbour rules
$ npx portable-doc replace Harbor Harbour content/ --write
content/notes.json: replaced 2
\`\`\`

When a product or a term is renamed, every doc that names it must change,
and \`sed\` on JSON also hits keys, ids and escapes. \`replace\` finds the old
words only where a reader sees them: each inline text leaf's value and the
\`text\`, \`title\`, \`caption\`, \`alt\` and \`label\` of blocks, nested blocks
too. Ids, types and addresses are left alone (\`relink\` moves addresses).
Without \`--write\` it names each place (the file, the block path, the text
around it before and after) and exits 1 when there is one. \`--write\`
rewrites each file that has one, laid out as \`format\` lays it out, and names
it. \`--ignore-case\` matches the old words whatever their case. \`--word\`
matches them only as a whole word, with no letter, digit or \`_\` of any
script next to them, so \`cat\` leaves \`catalog\` and \`concat\` alone.
\`--regex\` reads the old words as a JavaScript regular expression and the new
ones as its replacement, with \`$1\`, \`$2\` and \`$<name>\` for its groups:
\`replace --regex 'v(\\d+)\\.x' 'v$1.0' docs/\` turns \`v2.x\` into \`v2.0\`. A
pattern that does not compile or can match empty text is a usage error, and
\`--word\` cannot go with it (write \`\\b\`). \`--type heading\` changes the
words only in blocks of that type, nested ones too, so a paragraph that
quotes the old name is left alone; \`--type image\` changes only alt and
caption text, an alias such as \`h2\` means its type, and an unknown type
names the closest one. A match is
found within one text leaf: a phrase split across bold and plain text is not
changed, only counted on a last line. A folder stands for every \`.json\` file
under it. Exit 2 for an unreadable file, bad JSON, a doc whose repeated key or
inexact number a rewrite would change, or a file that cannot be written.

\`--json\` prints the places as a list of \`{ file, path, before, after }\`
for scripts and review bots, with the same text around the words as the
lines show, and with \`--write\` the files it rewrote as \`{ file, replaced }\`.
Phrases split across marks add \`{ split: n }\`, and a file it could not read,
or left as it is, adds one last entry \`{ errors: [{ file, message }] }\`, as
\`relink --json\` does. The exit codes are the same.`;
