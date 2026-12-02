// SPDX-License-Identifier: Apache-2.0
// `portable-doc terms --suggest`: spellings of one word that disagree across docs (e-mail and email,
// Github and GitHub), to seed lint's terms list; --write puts the clear winners in portable-doc.json.

import fs from 'node:fs';
import path from 'node:path';
import { docsAndNotes, isFolder } from '../check.js';
import { CONFIG_FILE, findConfig, readConfig } from '../config.js';
import { loadDoc } from '../load-doc.js';
import { spots } from '../lint-terms.js';
import { UsageError, jsonText, parseArgs, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { MAX_DOCS, MAX_DOC_BYTES } from './rename.js';

const MAX_GROUPS = 500; // groups listed

export const order = 7.652;
export const synopsis = '--suggest <folder...>';
export const summary = 'list spellings of one word that disagree across docs (e-mail and email), and add clear winners to lint.terms';
export const usage = `Usage: portable-doc terms --suggest <folder...> [--json] [--write]

Groups the words of the docs that differ only by case, a hyphen or a space (email and e-mail,
GitHub and Github, login and log in), with each spelling's count and first place, most-used
spelling first. Words are read as lint's terms rule reads them: code, terminal and maths blocks,
inline code and addresses are left out. A capitalised word at a sentence start or in a heading,
such as Email for email, is that word's own casing there, not a variant.
A folder stands for every .json doc and .md or .markdown note under it, less portable-doc.json's
exclude globs. At most ${MAX_DOCS} docs, each at most 32 MiB; at most ${MAX_GROUPS} groups are listed.
  --json   print { groups, more, added }: each group { word, total, spellings }, each spelling
           { spelling, count, file, path }; more counts the groups not listed
  --write  add each group whose most-used spelling has at least 3 uses and 80% of the group to
           lint.terms in portable-doc.json (the nearest, else a new one here), each other
           spelling to it, and print what was added; a word lint.terms already names is kept
Exit: 0 listed or written, 2 usage error, unreadable file, bad JSON or not a doc.`;

const flags = { '--suggest': 'suggest', '--json': 'json', '--write': 'write' };

const WORD = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu;
const LETTER = /\p{L}/u;
/** The key spellings of one word share: case folded, hyphens and spaces out. */
const keyOf = (w) => w.toUpperCase().toLowerCase().replace(/[- ]/g, '');
const decap = (w) => w.charAt(0).toLowerCase() + w.slice(1);
// Between the last word and this one: a sentence ended, or a line did.
const ENDS = /[.!?:\n]/;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The spelling groups of `docs` ([{ file, blocks }]): [{ word, total, spellings: [{ spelling, count, file, path }] }],
 * the biggest group first, then by word; each group's spellings most-used first, then first seen.
 */
export function suggestTerms(docs) {
  const words = new Map(); // key -> Map spelling -> { plain, start, places: { plain?, start? } }
  const pairs = []; // two words with one space between: [key, spelling, start, place, seq]
  let seq = 0;
  const add = (map, key, spelling, start, place) => {
    if (!map.has(key)) map.set(key, new Map());
    const group = map.get(key);
    const row = group.get(spelling) ?? { plain: 0, start: 0, places: {} };
    group.set(spelling, row);
    const kind = start ? 'start' : 'plain';
    row[kind]++;
    row.places[kind] ??= { ...place, seq };
  };
  for (const { file, blocks } of docs) {
    for (const { path: at, holder, key, block } of spots(blocks)) {
      const text = holder[key].normalize('NFC');
      const heading = block?.type === 'heading';
      let end = 0;
      let last = null;
      for (const m of text.matchAll(WORD)) {
        const [w] = m;
        const gap = text.slice(end, m.index);
        const start = heading || (end === 0 && !/[\p{L}\p{N}]/u.test(gap)) || ENDS.test(gap);
        seq++;
        const word = LETTER.test(w) ? w : null;
        if (word) add(words, keyOf(word), word, start, { file, path: at });
        if (word && last && gap === ' ') pairs.push([keyOf(last.word + word), `${last.word} ${word}`, last.start, { file, path: at }, seq]);
        last = word ? { word, start } : null;
        end = m.index + w.length;
      }
    }
  }
  // Two words count as a spelling only of a word written as one somewhere, such as log in for login.
  for (const [key, spelling, start, place] of pairs) if (words.has(key)) add(words, key, spelling, start, place);
  const groups = [];
  for (const group of words.values()) {
    if (group.size < 2) continue;
    const spellings = [];
    for (const [spelling, row] of group) {
      // At a sentence start, Email is email's own casing: not counted when email is written mid-sentence.
      const own = decap(spelling) !== spelling && (group.get(decap(spelling))?.plain ?? 0) > 0;
      const count = row.plain + (own ? 0 : row.start);
      if (!count) continue;
      const place = [row.places.plain, own ? undefined : row.places.start].filter(Boolean).sort((a, b) => a.seq - b.seq)[0];
      spellings.push({ spelling, count, file: place.file, path: place.path, seq: place.seq });
    }
    if (spellings.length < 2) continue;
    spellings.sort((a, b) => b.count - a.count || a.seq - b.seq);
    const total = spellings.reduce((n, s) => n + s.count, 0);
    groups.push({ word: spellings[0].spelling, total, spellings: spellings.map(({ seq: _, ...s }) => s) });
  }
  return groups.sort((a, b) => b.total - a.total || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));
}

/** The groups whose most-used spelling has at least 3 uses and 80% of them, as terms: [{ from, to }]. */
export const clearWinners = (groups) =>
  groups.filter((g) => g.spellings[0].count >= 3 && g.spellings[0].count >= 0.8 * g.total).flatMap((g) => g.spellings.slice(1).map((s) => ({ from: s.spelling, to: g.word })));

/** Adds `terms` to lint.terms of the nearest portable-doc.json (else a new one in the working folder): { file, added }. */
function writeTerms(terms) {
  readConfig(); // a bad file is a usage error before anything is written
  const file = findConfig() ?? path.join(process.cwd(), CONFIG_FILE);
  const data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  data.lint ??= {};
  if (typeof data.lint.terms === 'string') throw new UsageError(`lint.terms names the file ${shown(data.lint.terms)}; add the words there`);
  const had = { ...(data.lint.terms ?? {}) };
  const used = new Set([...Object.keys(had), ...Object.values(had)]);
  const added = terms.filter(({ from, to }) => !used.has(from) && !Object.hasOwn(had, to));
  if (!added.length) return { file, added };
  data.lint.terms = { ...had, ...Object.fromEntries(added.map(({ from, to }) => [from, to])) };
  try {
    fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  } catch (error) {
    throw new UsageError(`cannot write ${shown(file)}: ${writeWords(error)}`);
  }
  return { file, added };
}

const line = (s) => `${s.count}  ${shown(s.spelling)}  ${s.file}:${shown(s.path)}\n`;

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (!opts.suggest) throw new UsageError('terms needs --suggest: portable-doc terms --suggest <folder>');
  if (!files.length) throw new UsageError('give a folder');
  if (files.includes('-')) throw new UsageError('terms reads folders and files, not stdin');
  const inputs = [...new Set(files.flatMap((f) => (isFolder(f) ? docsAndNotes(f) : [f])))];
  if (inputs.length > MAX_DOCS) throw new UsageError(`${inputs.length} docs is more than terms reads (${MAX_DOCS}); give a smaller folder`);
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_DOC_BYTES) {
      failed = true;
      io.stderr(`${shown(file)}: over 32 MiB, not read\n`);
      continue;
    }
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    docs.push({ file: input.name, blocks: Array.isArray(input.doc) ? input.doc : isMap(input.doc) ? input.doc.blocks : [] });
  }
  const groups = suggestTerms(docs);
  const listed = groups.slice(0, MAX_GROUPS);
  const more = groups.length - listed.length;
  const { file, added } = opts.write ? writeTerms(clearWinners(groups)) : { added: [] };
  const name = file && shown(path.relative(process.cwd(), file) || file);
  if (opts.json) io.stdout(jsonText({ groups: listed, more, added }));
  else if (opts.write) io.stdout(added.length ? added.map((t) => `added "${shown(t.from)}": "${shown(t.to)}" to lint.terms in ${name}\n`).join('') : 'nothing added: no spelling has 3 uses and 80% of its group, or lint.terms names it already\n');
  else io.stdout(listed.map((g) => g.spellings.map(line).join('')).join('\n') + (more ? `\n${more} more groups, not listed\n` : ''));
  return failed ? 2 : 0;
}

export const readme = `## Terms

\`\`\`console
$ npx portable-doc terms --suggest docs
5  email  docs/setup.json:/blocks/2
2  e-mail  docs/faq.json:/blocks/7

4  GitHub  docs/setup.json:/blocks/4
1  Github  docs/faq.json:/blocks/1
$ npx portable-doc terms --suggest docs --write
added "e-mail": "email" to lint.terms in portable-doc.json
added "Github": "GitHub" to lint.terms in portable-doc.json
\`\`\`

lint's terms rule holds a team to its spellings once they are listed, and
\`terms --suggest\` finds which to list: words across the docs that differ
only by case, a hyphen or a space (email and e-mail, GitHub and Github, login
and log in). Each group lists its spellings, most-used first, with each one's
count and the file and block path where it is first seen; the biggest group
comes first. Words are read as the terms rule reads them, so code, terminal
and maths blocks, inline code and addresses are left out. A capitalised word
at a sentence start or in a heading, such as Email where the docs write email,
is not counted as a variant. \`--write\` adds each group whose most-used
spelling has at least 3 uses and 80 percent of the group to \`lint.terms\` in
\`portable-doc.json\` (the nearest one, else a new one in the working folder),
keeps any word the list already names, and prints what it added; \`lint\` then
flags the other spellings and \`lint --fix\` puts the winner in. \`--json\`
prints \`{ groups, more, added }\`. At most 10000 docs are read, each at most
32 MiB, and at most 500 groups are listed. Exit 0, or 2 for a usage error, an
unreadable file, bad JSON or a file that is not a doc.`;
