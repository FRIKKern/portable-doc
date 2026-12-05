// SPDX-License-Identifier: Apache-2.0
// `portable-doc which`: the doc, and the section in it, that a few words of its title, an alias or a heading name.

import path from 'node:path';
import { toPlainText } from '@portable-doc/text';
import { anchors } from '../anchors.js';
import { eachBlock, isHeading } from '../block-walk.js';
import { docsAndNotes, isFolder } from '../check.js';
import { loadDoc } from '../load-doc.js';
import { queryWords, wordsOf } from '../search-index.js';
import { UsageError, jsonText, parseArgs } from '../shared.js';
import { shown } from '../words.js';

export const order = 7.611;
export const synopsis = '<words> [file or folder...]';
export const summary = "find a doc by words of its title, an alias or a heading: its path and the best section's #anchor";
export const usage = `Usage: portable-doc which <words> [file | folder...] [--all] [--json]

Ranks the docs under the folders (the current folder when none is given) by how well the words
match each doc's title, its meta.aliases and its headings, folded as search folds them (case and
accents, common words such as "the" left out). A word matches a word that is the same, that it
starts or that is one letter off. A title match weighs 3, an alias 2 and a heading 1, times the
share of the words it holds; at least half the words must match. Prints the best doc's path, or
with a heading match its path#anchor, and its title. No body text is matched.
  --all    list the best 10, one per line: path or path#anchor, score and title
  --json   print a JSON list of { path, anchor, title, score }, best first (with --all the best 10)
Exit: 0 found, 1 nothing found, 2 usage error, unreadable file, bad JSON or a file that is not a doc.`;

export const flags = { '--all': 'all', '--json': 'json' };

const WEIGHT = { title: 3, alias: 2, heading: 1 };
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v) => (typeof v === 'string' ? v.trim() : '');

/** Whether `a` and `b` are one letter apart: one changed, added or dropped. */
function oneOff(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** How well a query word matches one of `words`: 1 the same, 0.8 a start of one, 0.6 one letter off, else 0. */
function best(q, words) {
  let top = 0;
  for (const w of words) {
    if (w === q) return 1;
    if (q.length >= 3 && w.startsWith(q)) top = Math.max(top, 0.8);
    else if (q.length >= 4 && w.length >= 4 && oneOff(q, w)) top = Math.max(top, 0.6);
  }
  return top;
}

/** The share of `wanted` that `phrase` holds, each word weighed by how well it matches; 0 under half. */
function share(wanted, phrase) {
  const words = wordsOf(phrase).map((w) => w.word);
  if (!words.length) return 0;
  const sum = wanted.reduce((n, q) => n + best(q, words), 0) / wanted.length;
  return sum >= 0.5 ? sum : 0;
}

/** The doc's best match: { anchor, score } (anchor null for a title or alias), or null when nothing matches. */
function matchOf(doc, wanted) {
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const title = text(isMap(doc) ? doc.title : '') || text(meta.title);
  const aliases = (Array.isArray(meta.aliases) ? meta.aliases : []).map(text).filter(Boolean);
  let top = { anchor: null, score: title ? WEIGHT.title * share(wanted, title) : 0 };
  for (const a of aliases) {
    const score = WEIGHT.alias * share(wanted, a);
    if (score > top.score) top = { anchor: null, score };
  }
  const heads = [];
  eachBlock(Array.isArray(doc) ? doc : doc.blocks, (b) => {
    if (isHeading(b)) heads.push({ text: toPlainText([b]).replace(/\s+/g, ' ').trim(), id: typeof b.id === 'string' && b.id !== '' ? b.id : null });
  });
  const names = anchors(heads);
  heads.forEach((h, i) => {
    const score = WEIGHT.heading * share(wanted, h.text);
    if (score > top.score) top = { anchor: names[i], score };
  });
  return top.score > 0 ? { ...top, title: title || heads[0]?.text || '' } : null;
}

/** The query words of `words` folded as search folds them; a UsageError when they hold only common words. */
export function wantedWords(words) {
  const wanted = queryWords(words);
  if (!wanted.length) throw new UsageError(`"${shown(words)}" holds only common words such as "the" or "og"; give a word to match`);
  return wanted;
}

/** One doc's row { path, anchor, title, score } for `wanted`, score rounded to two places, or null; no title or heading titles it by `file`'s name. */
export function whichRow({ path: where, doc, file = where }, wanted) {
  const hit = matchOf(doc, wanted);
  return hit ? { path: where, anchor: hit.anchor, title: hit.title || path.basename(file).replace(/\.(?:json|md|markdown)$/i, ''), score: Math.round(hit.score * 100) / 100 } : null;
}

/** Rows best first, ties by path. */
export const ranked = (rows) => rows.sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

export async function run(args, io) {
  const { files: all, opts } = parseArgs(flags, args);
  const [words, ...given] = all;
  if (words === undefined || words.trim() === '') throw new UsageError('give the words of a title, alias or heading to look for');
  const wanted = wantedWords(words);
  if (given.includes('-')) throw new UsageError('which reads files and folders, not stdin');
  const inputs = given.length ? given : ['.'];
  const docs = inputs.flatMap((f) => (isFolder(f) ? docsAndNotes(f) : [f]));
  const rows = [];
  let failed = false;
  for (const file of docs) {
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    const row = whichRow({ path: input.name, doc: input.doc, file }, wanted);
    if (row) rows.push(row);
  }
  ranked(rows);
  const shownRows = rows.slice(0, opts.all ? 10 : 1);
  const where = (r) => shown(r.anchor === null ? r.path : `${r.path}#${r.anchor}`);
  if (opts.json) io.stdout(jsonText(shownRows));
  else if (opts.all) io.stdout(shownRows.map((r) => `${where(r)}  ${r.score.toFixed(2)}  ${shown(r.title)}\n`).join(''));
  else if (shownRows.length) io.stdout(`${where(shownRows[0])}  ${shown(shownRows[0].title)}\n`);
  if (!rows.length && !failed) io.stderr(`nothing found for "${shown(words)}"\n`);
  return failed ? 2 : rows.length ? 0 : 1;
}

export const readme = `## Which

\`\`\`console
$ npx portable-doc which "harbour notes" docs
docs/notes.json  Harbour notes
$ npx portable-doc which berths docs
docs/guide.json#berths  Harbour guide
\`\`\`

The doc a few words name, for scripts and people who know a doc by its title,
not its path. Each doc under the folders (the current folder when none is
given) is ranked by how well the words match its title, its \`meta.aliases\`
and its headings, folded as \`search\` folds them: case and accents fold and
common words such as \`the\` are left out. A word matches a word that is the
same, that it starts, or that is one letter off. A title match weighs 3, an
alias 2 and a heading 1, times the share of the words it holds, and at least
half the words must match. It prints the best doc's path, or with a heading
match its \`path#anchor\`, and its title. \`--all\` lists the best 10 with
their scores, \`--json\` prints \`[{ path, anchor, title, score }]\`. No
body text is matched, so a folder of 10,000 docs answers in well under a
second. Exit 0 when a doc matches, 1 when none does, 2 for an
unreadable file, bad JSON or a file that is not a doc.`;
