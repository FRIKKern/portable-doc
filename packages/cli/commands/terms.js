// SPDX-License-Identifier: Apache-2.0
// `portable-doc terms --suggest`: the spellings that disagree across docs (e-mail and email, Github and
// GitHub), each with its count and first place, to seed lint.terms; --write adds the clear winners.

import fs from 'node:fs';
import path from 'node:path';
import { docsAndNotes, isFolder } from '../check.js';
import { CONFIG_FILE, findConfig, readConfig } from '../config.js';
import { parseJsonc, writeConfigKeeping } from '../config-jsonc.js';
import { spots } from '../lint-terms.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, parseArgs, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { MAX_DOCS, MAX_DOC_BYTES } from './rename.js';

const MAX_GROUPS = 500;
const MIN_USES = 3;
const SHARE = 70;

export const order = 7.651;
export const synopsis = '--suggest <file or folder...>';
export const summary = 'list spellings that disagree across docs, such as e-mail and email, and add the clear winners to lint.terms';
export const usage = `Usage: portable-doc terms --suggest <file or folder...> [--write] [--json]

Groups the words of the docs that differ only by case, a hyphen or a space (email, e-mail and
E-mail; Github and GitHub; login and log in) and lists each group with two spellings or more:
each spelling's count and the file and block path where it is first seen, most used first.
Words are read as lint's terms rule reads them: code, maths, terminal blocks and addresses are
left out. A capital at a sentence start is not a spelling of its own: Email starting a sentence
counts as email when the docs write email elsewhere.
A folder stands for every .json doc and .md or .markdown note under it. At most ${MAX_DOCS} docs,
each at most 32 MiB, and at most ${MAX_GROUPS} groups listed.
  --suggest  list the groups (the one thing terms does yet)
  --write    add each group whose most used spelling has at least ${MIN_USES} uses and ${SHARE} percent
             of them to lint.terms in portable-doc.json (the nearest, else a new one here),
             each other spelling to it; a two-word spelling (in to beside into), one only
             its first capital apart and a word lint.terms names already are left out.
             Prints what it added
  --json     print a JSON list of { uses, spellings, added }, spellings { word, count, file,
             path } most used first, added the spellings --write put in lint.terms
Exit: 0 listed, 2 usage error, unreadable file, bad JSON, not a doc or a portable-doc.json that cannot be written.`;

export const flags = { '--suggest': 'suggest', '--write': 'write', '--json': 'json' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// A word as the words command reads one: letters and digits with single apostrophes or hyphens inside.
const WORD = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu;
const LETTER = /\p{L}/u;
// What ends a sentence before the next word: . ! ? or a colon, then closing quotes or brackets.
const ENDS = /[.!?:…]["'”’)\]]*\s*$/u;
const OPENS = /["'“‘([*_\s]*$/u;
const LOOK = 40;

/** A group's key: case folded, hyphens and spaces out, so email, e-mail, E-Mail and e mail meet. */
const keyOf = (w) => w.toUpperCase().toLowerCase().replace(/[-\s]/g, '');
const decapital = (w) => {
  const [first, ...rest] = w;
  return first.toLowerCase() + rest.join('');
};

/** Each word of each doc as { word, file, path, start }, start when it opens a sentence or a field. */
function* occurrences(docs) {
  for (const { file, blocks } of docs) {
    let text = '';
    let last = null;
    for (const { path: at, holder, key } of spots(blocks)) {
      // The text leaves of one block run on into one sentence; any other field starts afresh.
      if (key !== 'value' || at !== last) text = '';
      last = at;
      const value = holder[key];
      let prev = null;
      for (const m of value.matchAll(WORD)) {
        const word = m[0].normalize('NFC');
        // Only the last few characters before a word say whether it opens a sentence.
        const before = (m.index < LOOK ? text : '') + value.slice(Math.max(0, m.index - LOOK), m.index);
        const lead = before.replace(OPENS, '');
        const start = (lead === '' && text.length + m.index <= LOOK) || ENDS.test(lead);
        const spaced = prev && value.slice(prev.end, m.index) === ' ';
        if (LETTER.test(word)) {
          yield { word, file, path: at, start };
          if (spaced) yield { word: `${prev.word} ${word}`, file, path: at, start: prev.start, pair: true };
        }
        prev = LETTER.test(word) ? { word, end: m.index + m[0].length, start } : null;
      }
      text = (text + value).slice(-LOOK);
    }
  }
}

/** The groups of spellings across `docs` ([{ file, blocks }]): [{ uses, spellings: [{ word, count, file, path }] }], most used first. */
export function suggest(docs) {
  const groups = new Map(); // key → { plain: Map word → row, capital: Map word → row }
  let n = 0;
  const singles = new Set();
  for (const o of occurrences(docs)) {
    const key = keyOf(o.word);
    if (!o.pair) singles.add(key);
    if (!groups.has(key)) groups.set(key, { plain: new Map(), capital: new Map() });
    const g = groups.get(key);
    const capital = o.start && decapital(o.word) !== o.word;
    const rows = capital ? g.capital : g.plain;
    const row = rows.get(o.word) ?? { word: o.word, count: 0, file: o.file, path: o.path, at: n++ };
    rows.set(o.word, row);
    row.count++;
  }
  const out = [];
  for (const [key, { plain, capital }] of groups) {
    // A word joined from two is a spelling only where the one word is written too: login beside log in.
    if (!singles.has(key)) continue;
    for (const [word, row] of capital) {
      // Counted as its small-letter spelling when the docs write that one, else as itself.
      const same = plain.get(decapital(word)) ?? plain.get(word);
      if (!same) plain.set(word, row);
      else {
        same.count += row.count;
        if (row.at < same.at) Object.assign(same, { file: row.file, path: row.path, at: row.at });
      }
    }
    if (plain.size < 2) continue;
    const spellings = [...plain.values()].sort((a, b) => b.count - a.count || a.at - b.at).map(({ word, count, file, path: at }) => ({ word, count, file, path: at }));
    out.push({ uses: spellings.reduce((sum, s) => sum + s.count, 0), spellings });
  }
  return out.sort((a, b) => b.uses - a.uses || (a.spellings[0].word < b.spellings[0].word ? -1 : 1));
}

/** The lint.terms entries a group earns: each other spelling to its winner, when the winner has 3 uses and 70 percent. */
export function winners(group, terms = {}) {
  const [best, ...rest] = group.spellings;
  if (best.count < MIN_USES || best.count * 100 < group.uses * SHARE) return [];
  const named = new Set([...Object.keys(terms), ...Object.values(terms)]);
  if (named.has(best.word)) return [];
  return rest.filter((s) => !s.word.includes(' ') && decapital(s.word) !== decapital(best.word) && !named.has(s.word)).map((s) => [s.word, best.word]);
}

/** Add each group's winners to lint.terms in the nearest portable-doc.json, or a new one here: the [from, to] pairs added and the file. */
function writeTerms(groups) {
  const file = findConfig() ?? path.resolve(CONFIG_FILE);
  let data = {};
  let text = null;
  if (fs.existsSync(file)) {
    readConfig(); // a config with a mistake is named before anything is added to it
    text = fs.readFileSync(file, 'utf8');
    data = parseJsonc(text);
  }
  const lint = isMap(data.lint) ? data.lint : {};
  if (typeof lint.terms === 'string') throw new UsageError(`lint.terms in ${shown(path.relative('.', file) || file)} names the file ${shown(lint.terms)}; add the words there`);
  const terms = isMap(lint.terms) ? { ...lint.terms } : {};
  const added = [];
  for (const group of groups) {
    group.added = [];
    for (const [from, to] of winners(group, terms)) {
      terms[from] = to;
      group.added.push(from);
      added.push([from, to]);
    }
  }
  // A file with comments keeps them: the new terms are added to its text in place.
  if (added.length) writeConfigKeeping(file, shown(path.relative('.', file) || file), text, { ...data, lint: { ...lint, terms } }, ['lint', 'terms'], added);
  return { added, file };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (!opts.suggest) throw new UsageError('terms needs --suggest: portable-doc terms --suggest <folder>');
  if (!files.length) throw new UsageError('give a file or folder to read');
  if (files.includes('-')) throw new UsageError('terms reads files and folders, not stdin');
  const inputs = files.flatMap((f) => (isFolder(f) ? docsAndNotes(f) : [f]));
  if (inputs.length > MAX_DOCS) throw new UsageError(`${inputs.length} docs, more than ${MAX_DOCS}; give a smaller folder`);
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_DOC_BYTES) throw new UsageError(`${shown(file)} is over 32 MiB; give a folder without it`);
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    docs.push({ file: input.name, blocks: Array.isArray(input.doc) ? input.doc : input.doc.blocks });
  }
  const groups = suggest(docs).map((g) => ({ ...g, added: [] }));
  let wrote = null;
  if (opts.write && failed) io.stderr('portable-doc terms: lint.terms left as it was, as a doc could not be read\n');
  else if (opts.write) {
    try {
      wrote = writeTerms(groups);
    } catch (error) {
      if (error instanceof UsageError) throw error;
      io.stderr(`portable-doc terms: ${shown(CONFIG_FILE)}: ${writeWords(error)}\n`);
      return 2;
    }
  }
  const shownGroups = groups.slice(0, MAX_GROUPS);
  const more = groups.length - shownGroups.length;
  if (opts.json) io.stdout(jsonText(shownGroups));
  else {
    const place = (s) => `${s.file}:${shown(s.path)}`;
    io.stdout(shownGroups.map((g) => `${shown(g.spellings[0].word)} (${g.uses} uses)\n${g.spellings.map((s) => `  ${s.count}  ${shown(s.word)}  ${place(s)}\n`).join('')}`).join(''));
    if (wrote) {
      const name = shown(path.relative('.', wrote.file) || wrote.file);
      io.stdout(wrote.added.length ? wrote.added.map(([from, to]) => `added "${shown(from)}": "${shown(to)}" to lint.terms in ${name}\n`).join('') : `nothing added to ${name}: no spelling has ${MIN_USES} uses and ${SHARE} percent of its group\n`);
    }
  }
  if (more) io.stderr(`${more} more ${more === 1 ? 'group' : 'groups'}, not listed\n`);
  return failed ? 2 : 0;
}

export const readme = `## Terms

\`\`\`console
$ npx portable-doc terms --suggest docs
email (7 uses)
  5  email  docs/visits.json:/blocks/2
  2  e-mail  docs/harbour.json:/blocks/0
GitHub (5 uses)
  4  GitHub  docs/setup.json:/blocks/1
  1  Github  docs/visits.json:/blocks/4
\`\`\`

lint's terms rule holds a team to its spellings once they are in
\`lint.terms\` (see [Lint](#lint)), but nobody knows which pairs to list until a
reviewer spots one. \`terms --suggest\` reads the words of every doc, as the terms
rule reads them (code, maths, terminal blocks and addresses left out), and groups
those that differ only by case, a hyphen or a space: \`email\` and \`e-mail\`,
\`Github\` and \`GitHub\`, \`login\` and \`log in\`. Each group with two spellings or
more is listed, most used spelling first, with each spelling's count and the file
and block path where it is first seen. A capital at a sentence start is not a
spelling of its own: \`Email\` opening a sentence counts as \`email\` when the docs
write \`email\` elsewhere. A folder stands for every \`.json\` doc and \`.md\` note
under it; at most 10,000 docs are read, each at most 32 MiB, and at most 500
groups listed.

\`--write\` adds each group whose most used spelling has at least 3 uses and 70
percent of them to \`lint.terms\` in \`portable-doc.json\` (the nearest one, else a
new one in the working folder), mapping each other spelling to it, and prints what
it added; a two-word spelling (\`in to\` is right beside \`into\` in its place),
a spelling only its first capital apart and a word \`lint.terms\` names already
are left out. \`--json\` prints a list of \`{ uses, spellings, added }\`.
Exit 0 when listed, 2 for an unreadable file, bad JSON, a file that is not a doc
or a \`portable-doc.json\` that cannot be written.`;
