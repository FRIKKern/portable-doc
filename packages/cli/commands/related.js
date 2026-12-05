// SPDX-License-Identifier: Apache-2.0
// `portable-doc related`: for each doc, the docs most like it by shared words (the search index's folded,
// weighted words), tags and links; --write keeps a Related section at the end of each doc. The MCP related
// tool answers from relatedRows too.

import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { isFolder, jsonFiles } from '../check.js';
import { MAX_DOCS } from '../index-file.js';
import { lossyAt } from '../json.js';
import { loadDoc } from '../load-doc.js';
import { createIndex } from '../search-index.js';
import { UsageError, jsonText, number, parseArgs, readUtf8, writeWords } from '../shared.js';
import { tagsOf } from '../tags-core.js';
import { shown } from '../words.js';
import { titleOf } from './feed.js';
import { edges } from './graph.js';

export const order = 7.612;
export const synopsis = '<folder or file...> [--top <n>] [--doc <file>] [--write] [--json]';
export const summary = 'name the docs most like each doc by shared words, tags and links, or write a Related section';
export const usage = `Usage: portable-doc related <folder or file...> [--top N] [--doc <file>] [--write] [--json]

Scores every pair of docs: the cosine of their word weights, as search indexes them (case and
accents folded, a heading word counted three times, common words such as "the" left out, each
word weighted down by how many docs hold it), plus 0.1 for each tag both use and 0.2 when either
links to the other. A word or tag in more than half of 20 docs or more is left out. Prints each
doc and its best matches, scores rounded to two places. A folder stands for every .json doc
under it; at most ${MAX_DOCS.toLocaleString('en')} docs. A Related section written before is not counted.
  --top N       list at most N docs for each, 1 to 10 (default 3)
  --doc <file>  list only that doc's matches
  --write       end each doc with a Related section: a heading with id related and a list (id
                related-list) linking each match by its title; a later run replaces it
  --json        print a JSON list of { doc, related: [{ doc, score }] }
Exit: 0 listed or written, 1 a doc would not validate with its Related section and is left as it is,
2 usage error, unreadable file, bad JSON, not a doc, or a doc that cannot be written.`;

export const flags = { '--top': 'top=', '--doc': 'doc=', '--write': 'write', '--json': 'json' };

export const TAG_BONUS = 0.1;
export const LINK_BONUS = 0.2;
export const HEADING_ID = 'related';
export const LIST_ID = 'related-list';
const CROWD_DOCS = 20; // from this many docs, a word or tag in more than half of them is left out

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
// Where the Related section starts among `blocks`: its heading, followed by its list; -1 when there is none.
const sectionAt = (blocks) => blocks.findIndex((b, i) => isMap(b) && b.id === HEADING_ID && isMap(blocks[i + 1]) && blocks[i + 1].id === LIST_ID);
const withoutSection = (doc) => {
  const blocks = blocksOf(doc);
  const at = sectionAt(blocks);
  if (at < 0) return doc;
  const kept = [...blocks.slice(0, at), ...blocks.slice(at + 2)];
  return Array.isArray(doc) ? kept : { ...doc, blocks: kept };
};
// Each key's list of the docs (indexes) that hold it, without the keys too many docs hold.
const postings = (sets, crowd) => {
  const out = new Map();
  sets.forEach((keys, i) => {
    for (const key of keys) {
      if (!out.has(key)) out.set(key, []);
      out.get(key).push(i);
    }
  });
  for (const [key, list] of out) if (list.length > crowd) out.delete(key);
  return out;
};

/**
 * The word weights of `docs` ([{ file, doc }]), a Related section left out: for each doc a Map of its words, as
 * search indexes them, each its count times log(1 + docs / docs holding it), a word too many docs hold left
 * out; `norms` each map's length, `byWord` each word's list of the docs (indexes) holding it. tags --suggest weighs words so too.
 */
export function wordWeights(docs) {
  const n = docs.length;
  const at = new Map(docs.map((d, i) => [d.file, i]));
  const index = createIndex();
  for (const { file, doc } of docs) index.add(file, blocksOf(withoutSection(doc)));
  const weights = docs.map(() => new Map());
  for (const { file, tf } of index.entries()) {
    const w = weights[at.get(file)];
    for (const [word, count] of tf) w.set(word, (w.get(word) ?? 0) + count);
  }
  const byWord = postings(weights.map((w) => w.keys()), n >= CROWD_DOCS ? n / 2 : Infinity);
  for (const w of weights) for (const word of w.keys()) if (!byWord.has(word)) w.delete(word);
  const norms = new Float64Array(n);
  for (const [word, list] of byWord) {
    const idf = Math.log(1 + n / list.length);
    for (const i of list) {
      const x = weights[i].get(word) * idf;
      weights[i].set(word, x);
      norms[i] += x * x;
    }
  }
  for (let i = 0; i < n; i++) norms[i] = Math.sqrt(norms[i]);
  return { weights, norms, byWord };
}

/** For `docs` ([{ file, doc }]): [{ doc, related: [{ doc, score }] }] in the docs' order, each doc's `top` best first, ties in the docs' order. */
export function relatedRows(docs, { top = 3 } = {}) {
  const n = docs.length;
  const plain = docs.map(({ file, doc }) => ({ file, doc: withoutSection(doc) }));
  const at = new Map(docs.map((d, i) => [d.file, i]));
  const { weights, norms, byWord } = wordWeights(docs);
  const crowd = n >= CROWD_DOCS ? n / 2 : Infinity;
  const tagSets = plain.map(({ doc }) => new Set(Array.from(tagsOf(doc), (t) => t.tag)));
  const byTag = postings(tagSets, crowd);
  const linked = docs.map(() => new Set());
  for (const e of edges(plain)) {
    linked[at.get(e.from)].add(at.get(e.to));
    linked[at.get(e.to)].add(at.get(e.from));
  }
  const score = new Float64Array(n);
  const seen = new Uint8Array(n);
  return docs.map(({ file }, i) => {
    const touched = [];
    const add = (j, x) => {
      if (j === i) return;
      if (!seen[j]) touched.push(j);
      seen[j] = 1;
      score[j] += x;
    };
    for (const [word, x] of weights[i]) {
      const list = byWord.get(word);
      if (list) for (const j of list) if (norms[j]) add(j, (x * weights[j].get(word)) / (norms[i] * norms[j]));
    }
    for (const tag of tagSets[i]) for (const j of byTag.get(tag) ?? []) add(j, TAG_BONUS);
    for (const j of linked[i]) add(j, LINK_BONUS);
    const best = touched.filter((j) => score[j] > 0).sort((a, b) => score[b] - score[a] || a - b).slice(0, top);
    const related = best.map((j) => ({ doc: docs[j].file, score: Math.round(score[j] * 100) / 100 }));
    for (const j of touched) {
      score[j] = 0;
      seen[j] = 0;
    }
    return { doc: file, related };
  });
}

/** The relative address from `file` to `other`, as a link in `file` names it. */
const hrefTo = (file, other) => {
  const rel = path.relative(path.dirname(file), other).split(path.sep).join('/');
  return rel.startsWith('../') ? rel : `./${rel}`;
};

/** `doc` (changed in place) ending in its Related section for `related` ([{ doc }]), titled by `titles`, the old section taken out; none when `related` is empty. */
export function writeSection(doc, file, related, titles) {
  const blocks = blocksOf(doc);
  const at = sectionAt(blocks);
  if (at >= 0) blocks.splice(at, 2);
  if (!related.length) return doc;
  const items = related.map((r) => [{ type: 'link', href: hrefTo(file, r.doc), children: [{ type: 'text', value: titles.get(r.doc) }] }]);
  blocks.push({ id: HEADING_ID, type: 'heading', level: 2, content: [{ type: 'text', value: 'Related' }] }, { id: LIST_ID, type: 'list', ordered: false, items });
  return doc;
}

/** Write each listed doc's Related section; the exit code. */
function writeAll(rows, docs, io) {
  const byFile = new Map(docs.map((d) => [d.file, d.doc]));
  const titles = new Map(docs.map((d) => [d.file, titleOf(d.doc, d.file)]));
  let code = 0;
  for (const { doc: file, related } of rows) {
    const doc = byFile.get(file);
    const before = jsonText(doc);
    if (jsonText(writeSection(doc, file, related, titles)) === before) continue;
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
      io.stderr(`${shown(file)}: Related section written\n`);
    } catch (error) {
      io.stderr(`${shown(file)}: cannot write: ${writeWords(error)}\n`);
      code = 2;
    }
  }
  return code;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (!files.length) throw new UsageError('give a folder or the docs to compare');
  if (files.includes('-')) throw new UsageError('related reads files and folders, not stdin');
  const top = number('--top', opts.top, { max: 10, fallback: 3 });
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
  let rows = relatedRows(docs, { top });
  if (opts.doc !== undefined) {
    const wanted = path.resolve(opts.doc);
    rows = rows.filter((r) => path.resolve(r.doc) === wanted);
    if (!rows.length) throw new UsageError(`--doc ${shown(opts.doc)} is not one of the docs read`);
  }
  if (opts.json) io.stdout(jsonText(rows));
  else io.stdout(rows.map((r) => `${shown(r.doc)}\n${r.related.length ? r.related.map((m) => `  ${m.score.toFixed(2)}  ${shown(m.doc)}\n`).join('') : '  (none)\n'}`).join(''));
  if (!opts.write) return failed ? 2 : 0;
  if (failed) {
    io.stderr('portable-doc related: nothing written, as a doc could not be read\n');
    return 2;
  }
  return writeAll(rows, docs, io);
}

export const readme = `## Related

\`\`\`console
$ npx portable-doc related docs
docs/guide.json
  0.42  docs/notes.json
docs/notes.json
  0.42  docs/guide.json
\`\`\`

For each doc, the docs most like it, so a reader who finishes a page finds what
else covers the same ground. Every pair is scored in one pass over the words
\`search\` indexes (folded, a heading word counted three times, common words left
out, each word weighted down by how many docs hold it): the cosine of the two
docs' word weights, plus 0.1 for each tag both use and 0.2 when either links to
the other. No network, no model. \`--top 5\` lists five for each (1 to 10,
default 3), \`--doc docs/guide.json\` only that doc's, and \`--json\` prints
\`[{ doc, related: [{ doc, score }] }]\`. \`--write\` ends each doc with a
Related section, a heading with id \`related\` and a list (id \`related-list\`)
linking each match by its title; a later run replaces that section rather than
adding another, and does not count it as words or links. Exit 0 listed or
written, 1 when a doc would not validate with its section and is left as it is,
2 for a usage error or a doc that cannot be read or written.`;
