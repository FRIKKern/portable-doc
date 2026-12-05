// SPDX-License-Identifier: Apache-2.0
// `portable-doc duplicates`: paragraphs, list items and callouts copied across docs, word for word or nearly,
// grouped with where each copy lives. Near copies are found through an index of each text's rarest word
// 3-grams (a prefix filter), so no pair is compared unless it shares one. The MCP duplicates tool answers
// from duplicateGroups too.

import { toPlainText } from '@portable-doc/text';
import { isFolder, jsonFiles } from '../check.js';
import { eachBlock } from '../block-walk.js';
import { MAX_DOCS } from '../index-file.js';
import { loadDoc } from '../load-doc.js';
import { fold } from '../search-reader.js';
import { UsageError, jsonText, number, parseArgs } from '../shared.js';
import { shown } from '../words.js';
import { itemText } from './tasks.js';

export const order = 7.6125;
export const synopsis = '<folder or file...> [--min-words <n>] [--similarity <n>] [--json]';
export const summary = 'group the paragraphs, list items and callouts copied across docs, word for word or nearly';
export const usage = `Usage: portable-doc duplicates <folder or file...> [--min-words N] [--similarity N] [--json]

Finds text copied into two or more docs, so copies that drift apart are seen before readers get
two answers. Reads each paragraph, list item and callout of at least --min-words words, its words
folded as search folds them (case and accents). Copies with the same words are one group; a text
whose word 3-grams overlap another's by --similarity or more (shared 3-grams over all 3-grams of
the two) joins its group. Prints each group with its copies (file: block path and the first
words); a copy worded unlike the group's most common wording is marked differs, with its words
the other lacks (+) and lacks (-). A folder stands for every .json doc under it; at most
${MAX_DOCS.toLocaleString('en')} docs.
  --min-words N    leave out texts shorter than N words, 3 to 1000 (default 20)
  --similarity N   how close a near copy must be, 0.5 to 1 (default 0.9); 1 finds exact copies only.
                   A changed word changes up to three 3-grams: one in 30 words scores about 0.8
  --json           print a JSON list of { similarity, copies: [{ file, path }] }
Exit: 0 listed, 2 usage error, unreadable file, bad JSON or not a doc.`;

export const flags = { '--min-words': 'minWords=', '--similarity': 'similarity=', '--json': 'json' };

const WORD = /[\p{L}\p{N}\p{M}]+/gu;
const GRAM = 3;
const FIRST_WORDS = 8;
const LISTS = new Set(['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'numbered_list', 'ordered-list']);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const collapse = (s) => s.replace(/\s+/g, ' ').trim();

/** Each paragraph, list item and callout under `blocks`: { path, text }. */
function textsOf(blocks) {
  const out = [];
  eachBlock(blocks, (b, path) => {
    if (b.type === 'paragraph') out.push({ path, text: collapse(toPlainText([b])) });
    else if (b.type === 'callout') out.push({ path, text: itemText({ content: b.content, text: b.text }) });
    else if (LISTS.has(b.type) && Array.isArray(b.items)) b.items.forEach((item, i) => out.push({ path: `${path}/items/${i}`, text: itemText(item) }));
  });
  return out;
}

/** The distinct word 3-grams of `words` (the whole run when shorter). */
function gramsOf(words) {
  const out = new Set();
  for (let i = 0; i + GRAM <= words.length || i === 0; i++) out.add(words.slice(i, i + GRAM).join(' '));
  return out;
}

/** Shared over all of two sorted id lists. */
function jaccard(x, y) {
  let i = 0, j = 0, both = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) both++, i++, j++;
    else if (x[i] < y[j]) i++;
    else j++;
  }
  return both / (x.length + y.length - both);
}

/** Calls join(i, j) for each pair of `sets` (each a Set of 3-grams) at `t` or more, checking only pairs that share a 3-gram among each one's rarest. */
function nearPairs(sets, t, join) {
  const df = new Map();
  for (const s of sets) for (const g of s) df.set(g, (df.get(g) ?? 0) + 1);
  // Rarest first; the sort is stable, so ties keep the order the texts were read in.
  const rank = new Map(Array.from(df.keys()).sort((a, b) => df.get(a) - df.get(b)).map((g, i) => [g, i]));
  const ids = sets.map((s) => Int32Array.from(s, (g) => rank.get(g)).sort());
  const index = new Map();
  const seen = new Int32Array(sets.length).fill(-1);
  ids.forEach((x, i) => {
    // Two sets at t or more share an id among each one's first n - ceil(t n) + 1.
    const prefix = x.length - Math.ceil(t * x.length - 1e-9) + 1;
    for (let p = 0; p < prefix; p++) {
      for (const j of index.get(x[p]) ?? []) {
        if (seen[j] === i) continue;
        seen[j] = i;
        const y = ids[j];
        if (Math.min(x.length, y.length) >= t * Math.max(x.length, y.length) - 1e-9 && jaccard(x, y) >= t - 1e-9) join(i, j);
      }
    }
    for (let p = 0; p < prefix; p++) {
      if (!index.has(x[p])) index.set(x[p], []);
      index.get(x[p]).push(i);
    }
  });
}

const round = (n) => Math.floor(n * 100 + 1e-9) / 100;

/**
 * For `docs` ([{ file, doc }]): the groups of texts of `minWords` words or more found in two or more docs, identical
 * or at `similarity` or more: [{ similarity, copies: [{ file, path, text, differs, added, removed }] }], in the order
 * the docs and their blocks were read. A group's similarity is the lowest of its wordings' against its most common.
 */
export function duplicateGroups(docs, { minWords = 20, similarity = 0.9 } = {}) {
  const wordings = new Map();
  let seq = 0;
  for (const { file, doc } of docs) {
    for (const { path, text } of textsOf(blocksOf(doc))) {
      const raw = text.match(WORD) ?? [];
      if (raw.length < minWords) continue;
      const words = raw.map(fold);
      const key = words.join(' ');
      if (!wordings.has(key)) wordings.set(key, { words, raw, copies: [] });
      wordings.get(key).copies.push({ file, path, text, seq: seq++ });
    }
  }
  const list = Array.from(wordings.values());
  const up = list.map((_, i) => i);
  const root = (i) => {
    while (up[i] !== i) i = up[i] = up[up[i]];
    return i;
  };
  const grams = similarity < 1 ? list.map((w) => gramsOf(w.words)) : [];
  if (similarity < 1) nearPairs(grams, similarity, (i, j) => void (up[root(i)] = root(j)));
  const members = new Map();
  list.forEach((w, i) => {
    const r = root(i);
    if (!members.has(r)) members.set(r, []);
    members.get(r).push(i);
  });
  const groups = [];
  for (const group of members.values()) {
    if (new Set(group.flatMap((i) => list[i].copies.map((c) => c.file))).size < 2) continue;
    const main = group.reduce((a, b) => (list[b].copies.length > list[a].copies.length ? b : a));
    const mainWords = new Set(list[main].words);
    let low = 1;
    const copies = group.flatMap((i) => {
      const w = list[i];
      if (i === main) return w.copies.map((c) => ({ ...c, differs: false, added: [], removed: [] }));
      const at = jaccard(Array.from(grams[i]).sort(), Array.from(grams[main]).sort());
      low = Math.min(low, at);
      const own = new Set(w.words);
      const added = [...new Set(w.raw.filter((_, k) => !mainWords.has(w.words[k])))];
      const removed = [...new Set(list[main].raw.filter((_, k) => !own.has(list[main].words[k])))];
      return w.copies.map((c) => ({ ...c, differs: true, added, removed }));
    });
    copies.sort((a, b) => a.seq - b.seq);
    groups.push({ similarity: round(low), copies: copies.map(({ seq, ...c }) => c), first: copies[0].seq });
  }
  return groups.sort((a, b) => a.first - b.first).map(({ first, ...g }) => g);
}

/** The groups as --json prints them: [{ similarity, copies: [{ file, path }] }]. */
export const groupsJson = (groups) => groups.map((g) => ({ similarity: g.similarity, copies: g.copies.map((c) => ({ file: c.file, path: c.path })) }));

const firstWords = (text) => {
  const words = text.split(' ');
  return words.length > FIRST_WORDS ? `${words.slice(0, FIRST_WORDS).join(' ')}…` : text;
};
const change = (c) => (c.differs ? `  (differs: ${[...c.removed.map((w) => `-${w}`), ...c.added.map((w) => `+${w}`)].join(' ') || 'word order'})` : '');
const groupText = (g) =>
  `${g.copies.length} copies, ${g.copies.some((c) => c.differs) ? `similarity ${g.similarity.toFixed(2)}` : 'identical'}\n` +
  g.copies.map((c) => `  ${shown(c.file)}: ${shown(c.path)}  ${shown(firstWords(c.text))}${shown(change(c))}\n`).join('');

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (!files.length) throw new UsageError('give a folder or the docs to look through');
  if (files.includes('-')) throw new UsageError('duplicates reads files and folders, not stdin');
  const minWords = number('--min-words', opts.minWords, { min: 3, max: 1000, fallback: 20 });
  const similarity = number('--similarity', opts.similarity, { min: 0.5, max: 1, integer: false, fallback: 0.9 });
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
  const groups = duplicateGroups(docs, { minWords, similarity });
  if (opts.json) io.stdout(jsonText(groupsJson(groups)));
  else io.stdout(groups.length ? groups.map(groupText).join('\n') : `no text of ${minWords} words or more is in two docs\n`);
  return failed ? 2 : 0;
}

export const readme = `## Duplicates

\`\`\`console
$ npx portable-doc duplicates docs --min-words 5
2 copies, identical
  docs/guide.json: /blocks/2  Stop the server before you back it…
  docs/notes.json: /blocks/4  Stop the server before you back it…
\`\`\`

Finds the warnings, prerequisites and install steps copied into many docs,
so copies that drift apart are seen before readers get two answers. Every
paragraph, list item and callout of at least \`--min-words\` words (default
20) is read with its words folded as \`search\` folds them. Copies with the
same words make one group; a text whose word 3-grams overlap another's by
\`--similarity\` or more (0.5 to 1, default 0.9; one word changed in 30 scores
about 0.8) joins it, marked \`differs\` with the words it adds (+) and lacks
(-). Only texts that share one of their rarest 3-grams are ever compared, so a
folder of thousands of docs takes seconds. \`--json\` prints \`[{ similarity, copies: [{ file, path }] }]\`.
Exit 0 listed, 2 for a usage error or a doc that cannot be read.`;
