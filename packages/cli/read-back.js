// SPDX-License-Identifier: Apache-2.0
// What a trip through a format costs: a doc's output read back by the import row that reads that format
// (import-formats.js), its blocks matched as diff matches them (diff-match.js), and each top-level block
// listed that came back another type, with words lost, or not at all. render --read-back and MCP render
// read_back both run it. Nothing is written to disk and nothing is fetched.
import { toPlainText } from '@portable-doc/text';
import { inOrder, matchBlocks } from './diff-match.js';
import { blockType, isMap } from './diff-shared.js';
import { formatNames, orList } from './formats.js';
import { TEXT_READS } from './import-formats.js';

// Rows named like a render format that read something else: import's slack reads a channel export's
// message objects, not the list of mrkdwn texts render --format slack writes.
const READS_OTHER = new Set(['slack']);

/** The import row that reads, from text alone, what render --format `format` writes; undefined when none. */
export const readerOf = (format) => (READS_OTHER.has(format) ? undefined : TEXT_READS.find((row) => (row.from ?? row.id) === format));

/** "a, b or c": the formats of `names` (render's by default) that have such a reader, in their order. */
export const readBackList = (names = formatNames()) => orList(names.filter((name) => readerOf(name) !== undefined));

const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

// A block without its own id: few formats keep ids, and diff never pairs a block that has one with one that has none.
const bare = (block) => {
  if (!isMap(block)) return block;
  const { id, ...rest } = block;
  return rest;
};

// `raw` without the run of code points at each end that are neither letter nor number. The end is walked back
// one code point at a time: a /[^\p{L}\p{N}]+$/ tried from each place in a long run of punctuation that a
// letter ends ("a!!!…!a") reads the rest of the run each time, in time that grows with the run's square.
const LEAD = /^[^\p{L}\p{N}]+/u;
const WORDY = /^[\p{L}\p{N}]$/u;
const isLow = (c) => c >= 0xdc00 && c <= 0xdfff;
const isHigh = (c) => c >= 0xd800 && c <= 0xdbff;
function trimEdges(raw) {
  const start = LEAD.exec(raw)?.[0].length ?? 0;
  let end = raw.length;
  while (end > start) {
    const width = end - 2 >= start && isLow(raw.charCodeAt(end - 1)) && isHigh(raw.charCodeAt(end - 2)) ? 2 : 1;
    if (WORDY.test(raw.slice(end - width, end))) break;
    end -= width;
  }
  return raw.slice(start, end);
}

// The words of `blocks` as plain text, each without the punctuation at its ends, counted.
function words(blocks) {
  const bag = new Map();
  for (const raw of toPlainText(blocks).split(/\s+/)) {
    const word = trimEdges(raw);
    if (word) bag.set(word, (bag.get(word) ?? 0) + 1);
  }
  return bag;
}

/**
 * Each top-level block of `doc` that `text`, the doc written as `format`, does not give back whole when
 * read with readerOf(format): [{ path, from, to, lost }], in the doc's order. `to` is the type it came
 * back as, null when it was not found; `lost` counts its words that the blocks it came back as lack.
 * Blocks pair as diff pairs them, ids aside. A block left unpaired between two pairs kept in order came
 * back as the unpaired blocks read between them, one each in order, the last of the run taking the rest.
 */
export function readBack(doc, format, text) {
  const row = readerOf(format);
  const a = blocksOf(doc);
  const read = row.read(text, { name: `read-back.${row.ends[0]}` });
  const b = read.failure ? [] : blocksOf(read.doc);
  const pairs = matchBlocks(a.map(bare), b.map(bare));
  const kept = inOrder(pairs);
  const cameBack = new Map(pairs.map(([i, j]) => [i, [b[j]]]));
  const taken = new Set(pairs.map(([, j]) => j));
  const fences = [[-1, -1]].concat(pairs.filter((_, k) => kept.has(k)), [[a.length, b.length]]);
  for (let k = 1; k < fences.length; k++) {
    const [[i0, j0], [i1, j1]] = [fences[k - 1], fences[k]];
    const left = [];
    for (let i = i0 + 1; i < i1; i++) if (!cameBack.has(i)) left.push(i);
    const between = [];
    for (let j = j0 + 1; j < j1; j++) if (!taken.has(j)) between.push(b[j]);
    left.forEach((i, n) => {
      if (n < between.length) cameBack.set(i, n === left.length - 1 ? between.slice(n) : [between[n]]);
    });
  }
  const changed = [];
  a.forEach((block, i) => {
    const back = cameBack.get(i) ?? [];
    const have = words(back);
    let lost = 0;
    for (const [word, n] of words([block])) lost += Math.max(0, n - (have.get(word) ?? 0));
    const [from, to] = [blockType(block), back.length ? blockType(back[0]) : null];
    if (from !== to || lost > 0) changed.push({ path: `/blocks/${i}`, from, to, lost });
  });
  return changed;
}

/** One change as render --read-back prints it: path: type -> type, n words lost. */
export const changeLine = ({ path, from, to, lost }) => `${path}: ${from} -> ${to ?? 'not found'}, ${lost} ${lost === 1 ? 'word' : 'words'} lost`;
