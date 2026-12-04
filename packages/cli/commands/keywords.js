// SPDX-License-Identifier: Apache-2.0
// `portable-doc keywords`: each doc's most distinctive words and two-word phrases, by TF-IDF over the
// folder's search index (folded words, heading weight, common words left out); --write keeps them in
// meta.keywords, which render --standalone and feed carry. The MCP keywords tool answers from keywordRows too.

import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { isFolder, jsonFiles } from '../check.js';
import { MAX_DOCS } from '../index-file.js';
import { lossyAt } from '../json.js';
import { loadDoc } from '../load-doc.js';
import { createIndex, wordsOf } from '../search-index.js';
import { UsageError, jsonText, number, parseArgs, readUtf8, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 7.613;
export const synopsis = '<folder or file...> [--top <n>] [--doc <file>] [--write] [--json]';
export const summary = "list each doc's most distinctive words and phrases by TF-IDF, or keep them in meta.keywords";
export const usage = `Usage: portable-doc keywords <folder or file...> [--top N] [--doc <file>] [--write] [--json]

Scores each word and two-word phrase of a doc by TF-IDF over the docs read: its count, as search
indexes it (case and accents folded, a heading word counted three times, common words such as
"the" left out), times the log of how many docs there are over how many hold it, so a term every
doc holds scores nothing. A phrase counts when it is written twice or in a heading. Numbers, ids
(any word with a digit) and words the doc writes in code are left out; a plural is merged into its
singular when some doc writes that. Prints each doc and its terms, scores rounded to two places.
A folder stands for every .json doc under it; at most ${MAX_DOCS.toLocaleString('en')} docs.
  --top N       list at most N terms for each doc, 1 to 30 (default 8)
  --doc <file>  list only that doc's terms
  --write       set each doc's meta.keywords to its terms, unless meta.keywordsManual is true
  --json        print a JSON list of { doc, keywords: [{ term, score }] }
Exit: 0 listed or written, 1 a doc would not validate with its keywords and is left as it is,
2 usage error, unreadable file, bad JSON, not a doc, or a doc that cannot be written.`;

export const flags = { '--top': 'top=', '--doc': 'doc=', '--write': 'write', '--json': 'json' };

const HEADING_WEIGHT = 3;
const CODE = new Set(['code', 'code-tabs', 'terminal', 'diff']);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const codeMark = (v) => Array.isArray(v.marks) && v.marks.some((m) => m === 'code' || (isMap(m) && m.type === 'code'));
const kept = (word, code) => !/\d/.test(word) && word.length > 1 && !code.has(word);

/** The folded words `doc` writes in code: code blocks, inline code nodes and text with a code mark. */
function codeWords(doc) {
  const out = new Set();
  const stack = [[doc, false]];
  while (stack.length) {
    const [v, inCode] = stack.pop();
    if (typeof v === 'string') {
      if (inCode) for (const { word } of wordsOf(v)) out.add(word);
    } else if (Array.isArray(v)) for (const x of v) stack.push([x, inCode]);
    else if (isMap(v)) {
      const code = inCode || CODE.has(v.type) || codeMark(v);
      for (const x of Object.values(v)) stack.push([x, code]);
    }
  }
  return out;
}

/** Each two-word phrase of `text` written with only spaces or a hyphen between, with `weight`, into `into`. */
function addPhrases(text, weight, into) {
  const words = wordsOf(text);
  for (let i = 1; i < words.length; i++) {
    if (!/^[ -]{1,3}$/.test(text.slice(words[i - 1].end, words[i].at))) continue;
    const pair = `${words[i - 1].word} ${words[i].word}`;
    into.set(pair, (into.get(pair) ?? 0) + weight);
  }
}

/** For `docs` ([{ file, doc }]): [{ doc, keywords: [{ term, score }] }] in the docs' order, each doc's `top` terms best first. */
export function keywordRows(docs, { top = 8 } = {}) {
  const at = new Map(docs.map((d, i) => [d.file, i]));
  const index = createIndex();
  for (const { file, doc } of docs) index.add(file, blocksOf(doc));
  const words = docs.map(() => new Map());
  const phrases = docs.map(() => new Map());
  for (const { file, section, tf } of index.entries()) {
    const i = at.get(file);
    for (const [word, count] of tf) words[i].set(word, (words[i].get(word) ?? 0) + count);
    if (section.heading !== null) addPhrases(section.heading, HEADING_WEIGHT, phrases[i]);
    for (const b of section.blocks) addPhrases(b.text, 1, phrases[i]);
  }
  const code = docs.map(({ doc }) => codeWords(doc));
  const vocabulary = new Set(words.flatMap((w, i) => [...w.keys()].filter((word) => kept(word, code[i]))));
  // A plural s or es merges into its singular when some doc writes that.
  const single = (w) => (!w.endsWith('s') || w.endsWith('ss') ? w : vocabulary.has(w.slice(0, -1)) ? w.slice(0, -1) : w.endsWith('es') && vocabulary.has(w.slice(0, -2)) ? w.slice(0, -2) : w);
  const terms = docs.map((_, i) => {
    const counts = new Map();
    const add = (term, n) => counts.set(term, (counts.get(term) ?? 0) + n);
    for (const [word, n] of words[i]) if (kept(word, code[i])) add(single(word), n);
    const pairs = new Map();
    for (const [pair, n] of phrases[i]) {
      const [a, b] = pair.split(' ');
      if (kept(a, code[i]) && kept(b, code[i])) pairs.set(`${single(a)} ${single(b)}`, (pairs.get(`${single(a)} ${single(b)}`) ?? 0) + n);
    }
    for (const [pair, n] of pairs) if (n >= 2) add(pair, n);
    return counts;
  });
  const df = new Map();
  for (const counts of terms) for (const term of counts.keys()) df.set(term, (df.get(term) ?? 0) + 1);
  const n = docs.length;
  return docs.map(({ file }, i) => {
    const scored = [...terms[i]].map(([term, count]) => ({ term, score: count * (n > 1 ? Math.log(n / df.get(term)) : 1) })).filter((t) => t.score > 0);
    scored.sort((a, b) => b.score - a.score || b.term.split(' ').length - a.term.split(' ').length || (a.term < b.term ? -1 : 1));
    // A word a phrase already listed holds says nothing more.
    const said = new Set();
    const keywords = [];
    for (const t of scored) {
      if (keywords.length >= top) break;
      if (said.has(t.term)) continue;
      for (const w of t.term.split(' ')) said.add(w);
      keywords.push({ term: t.term, score: Math.round(t.score * 100) / 100 });
    }
    return { doc: file, keywords };
  });
}

/** Set each listed doc's meta.keywords; the exit code. */
function writeAll(rows, docs, io) {
  const byFile = new Map(docs.map((d) => [d.file, d.doc]));
  let code = 0;
  for (const { doc: file, keywords } of rows) {
    const doc = byFile.get(file);
    if (!isMap(doc)) {
      io.stderr(`${shown(file)}: left as it is, as a bare blocks list has no meta\n`);
      continue;
    }
    if (isMap(doc.meta) && doc.meta.keywordsManual === true) {
      io.stderr(`${shown(file)}: left as it is, as meta.keywordsManual is true\n`);
      continue;
    }
    const before = jsonText(doc);
    doc.meta = { ...(isMap(doc.meta) ? doc.meta : {}), keywords: keywords.map((k) => k.term) };
    if (jsonText(doc) === before) continue;
    const checked = validate(doc);
    if (!checked.ok) {
      io.stderr(`${shown(file)}: left as it is, as it would not validate: ${shown(checked.errors[0]?.message ?? '')}\n`);
      code = Math.max(code, 1);
      continue;
    }
    const lossy = lossyAt(readUtf8(file).replace(/^\uFEFF/, ''));
    if (lossy) {
      io.stderr(`${shown(file)}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`);
      code = 2;
      continue;
    }
    try {
      fs.writeFileSync(file, jsonText(doc));
      io.stderr(`${shown(file)}: meta.keywords written\n`);
    } catch (error) {
      io.stderr(`${shown(file)}: cannot write: ${writeWords(error)}\n`);
      code = 2;
    }
  }
  return code;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (!files.length) throw new UsageError('give a folder or the docs to score');
  if (files.includes('-')) throw new UsageError('keywords reads files and folders, not stdin');
  const top = number('--top', opts.top, { max: 30, fallback: 8 });
  const inputs = [...new Set(files.flatMap((f) => (isFolder(f) ? jsonFiles(f) : [f])))];
  if (inputs.length > MAX_DOCS) throw new UsageError(`${inputs.length} docs, more than ${MAX_DOCS}; give a smaller folder`);
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    const input = await loadDoc(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
    } else docs.push({ file: input.name, doc: input.doc });
  }
  let rows = keywordRows(docs, { top });
  if (opts.doc !== undefined) {
    const wanted = path.resolve(opts.doc);
    rows = rows.filter((r) => path.resolve(r.doc) === wanted);
    if (!rows.length) throw new UsageError(`--doc ${shown(opts.doc)} is not one of the docs read`);
  }
  if (opts.json) io.stdout(jsonText(rows));
  else io.stdout(rows.map((r) => `${shown(r.doc)}\n${r.keywords.length ? r.keywords.map((k) => `  ${k.score.toFixed(2)}  ${shown(k.term)}\n`).join('') : '  (none)\n'}`).join(''));
  if (!opts.write) return failed ? 2 : 0;
  if (failed) {
    io.stderr('portable-doc keywords: nothing written, as a doc could not be read\n');
    return 2;
  }
  return writeAll(rows, docs, io);
}

export const readme = `## Keywords

\`\`\`console
$ npx portable-doc keywords docs --top 3
docs/guide.json
  4.83  harbour
  3.22  fuel dock
  1.61  diesel
docs/notes.json
  3.22  tide table
\`\`\`

Each doc's most distinctive terms, for search pages, feeds and tag ideas that
writers rarely fill in. Every word and two-word phrase is scored by TF-IDF over
the docs read, from the words \`search\` indexes (folded, a heading word counted
three times, common words left out): its count times the log of the number of
docs over the docs that hold it, so a term in every doc scores nothing. A phrase
counts when it is written twice or in a heading; numbers, ids and words the doc
writes in code are left out, and a plural merges into its singular. No network,
no model. \`--top 5\` lists five for each (1 to 30, default 8),
\`--doc docs/guide.json\` only that doc's, and \`--json\` prints
\`[{ doc, keywords: [{ term, score }] }]\`. \`--write\` sets each doc's
\`meta.keywords\` to its terms, unless \`meta.keywordsManual\` is true;
\`render --standalone\` writes them as \`<meta name="keywords">\` and \`feed\`
as each entry's categories. Exit 0 listed or written, 1 when a doc would not
validate with them, 2 for a usage error or a doc that cannot be read or written.`;
