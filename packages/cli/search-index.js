// SPDX-License-Identifier: Apache-2.0
// Ranking a doc's heading sections by how well they answer a few words: BM25 over folded words.
// No file or process access, so the search-index example can import it as the search command does.
// The words, ranking and snippets are search-rank.js's, so a site reading `portable-doc index` ranks the same.

import { toPlainText } from '@portable-doc/text';
import { anchors } from './anchors.js';
import { eachBlock, isHeading } from './block-walk.js';
import { rank, wordsOf } from './search-rank.js';

export { STOP_WORDS, fold, queryWords, snippet, wordsOf } from './search-rank.js';

export const HEADING_WEIGHT = 3; // a word in the heading counts as this many in the body

const collapse = (s) => s.replace(/\s+/g, ' ').trim();

/**
 * `blocks` split at each heading, nested ones too: [{ heading, anchor, path, blocks: [{ path, text }] }].
 * Blocks before the first heading make a section with heading, anchor and path null. A block is counted
 * once, as its own text with what it holds, unless it holds a heading: then the blocks inside it are.
 */
export function sectionsOf(blocks) {
  const heads = [];
  eachBlock(blocks, (b, path) => {
    if (isHeading(b)) heads.push({ text: collapse(toPlainText([b])), path, id: typeof b.id === 'string' && b.id !== '' ? b.id : null });
  });
  const names = anchors(heads);
  // Each path a heading sits under, so a block holding one is known without a scan of every heading.
  const holding = new Set();
  for (const { path } of heads) for (let i = path.indexOf('/', 1); i !== -1; i = path.indexOf('/', i + 1)) holding.add(path.slice(0, i));
  const sections = [{ heading: null, anchor: null, path: null, blocks: [] }];
  let covered = null;
  let h = 0;
  eachBlock(blocks, (b, path) => {
    if (covered !== null && path.startsWith(`${covered}/`)) return;
    if (isHeading(b)) {
      sections.push({ heading: heads[h].text, anchor: names[h], path, blocks: [] });
      h++;
      return;
    }
    if (holding.has(path)) return;
    covered = path;
    const text = collapse(toPlainText([b]));
    if (text !== '') sections.at(-1).blocks.push({ path, text });
  });
  return sections.filter((s) => s.heading !== null || s.blocks.length);
}

/** Each section of `blocks` as an index entry under `file`: { file, section, tf, length }. */
function entriesOf(file, blocks) {
  return sectionsOf(blocks).map((section) => {
    const tf = new Map();
    const count = (text, weight) => {
      for (const { word } of wordsOf(text)) tf.set(word, (tf.get(word) ?? 0) + weight);
    };
    if (section.heading !== null) count(section.heading, HEADING_WEIGHT);
    for (const b of section.blocks) count(b.text, 1);
    let length = 0;
    for (const n of tf.values()) length += n;
    return { file, section, tf, length };
  });
}

/** An index of the sections of many docs: add each doc, then rank. */
export function createIndex() {
  let entries = [];
  const docFreq = new Map();
  let totalLength = 0;
  const tally = (list, step) => {
    for (const e of list) {
      totalLength += step * e.length;
      for (const word of e.tf.keys()) {
        const df = (docFreq.get(word) ?? 0) + step;
        if (df) docFreq.set(word, df);
        else docFreq.delete(word);
      }
    }
  };
  return {
    /** Adds every section of `blocks`, under `file`. */
    add(file, blocks) {
      const added = entriesOf(file, blocks);
      tally(added, 1);
      for (const e of added) entries.push(e);
    },
    /** Replaces the sections under `file` with those of `blocks`, where the old ones stood (a new file goes last). */
    set(file, blocks) {
      const at = entries.findIndex((e) => e.file === file);
      const added = entriesOf(file, blocks);
      tally(entries.filter((e) => e.file === file), -1);
      tally(added, 1);
      if (at < 0) {
        for (const e of added) entries.push(e);
        return;
      }
      entries = [...entries.slice(0, at).filter((e) => e.file !== file), ...added, ...entries.slice(at).filter((e) => e.file !== file)];
    },
    /** Drops every section under `file`. */
    remove(file) {
      tally(entries.filter((e) => e.file === file), -1);
      entries = entries.filter((e) => e.file !== file);
    },
    /** The sections that hold a word of `query`, best first: { file, heading, anchor, path, score, snippet, blocks }. */
    search: (query, { limit = 10 } = {}) => rank(entries, docFreq, totalLength, query, limit),
    /** Every section, in the order search breaks ties by: { file, section, tf, length }. */
    entries: () => entries,
  };
}
