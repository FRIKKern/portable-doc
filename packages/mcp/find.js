// The find tool: each block, nested ones too, whose plain text holds some words.
import { toPlainText } from '@portable-doc/text';
import { eachBlock } from '../cli/block-walk.js';
import { headingsAbove } from './heading-above.js';
import { nearWords } from './near-words.js';

export const MAX_MATCHES = 100;
export const SNIPPET = 80;

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const oneLine = (text) => text.replace(/\s+/g, ' ').trim();
const SINGLE = /[\u2018\u2019\u201A\u201B\u2032\u02BC]/u;
const DOUBLE = /[\u201C-\u201F\u2033]/u;
const DASH = /[\u2010-\u2015\u2212]/u;
const MARK = /\p{M}/gu;
const SPACE = /\s/u;
// A word character in any script, for word: as portable-doc replace --word reads one.
const WORD = '[\\p{L}\\p{N}_]';
// NFKD turns a no-break or thin space into a space and a spacing accent into a space and a mark: only whitespace stays one.
const plain = (ch) => (SPACE.test(ch) ? ' ' : ch.normalize('NFKD').replace(MARK, '').trim());
// Letters with no accent for NFKD to drop, read as the plain letters people type for them.
const LETTERS = { æ: 'ae', Æ: 'AE', ø: 'o', Ø: 'O', ß: 'ss', ẞ: 'SS', ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ð: 'd', Ð: 'D', þ: 'th', Þ: 'TH', œ: 'oe', Œ: 'OE' };

/**
 * `text` folded for matching: compatibility forms as plain ones and accents dropped (NFKD, combining marks
 * removed: ﬁ as fi, ＡＢＣ as ABC, ² as 2), letters without one as plain ones (æ as ae, ø as o, ß as ss, ł as l, …),
 * any whitespace as one space and a spacing accent (¨, ´) as nothing, curly quotes and apostrophes straight,
 * dashes as -. `from[i]` and `to[i]` are where the character that gave
 * folded unit i starts and ends in `text`, so a hit in `folded` maps back to the original.
 */
export function fold(text) {
  let folded = '';
  const from = [];
  const to = [];
  for (let i = 0; i < text.length; ) {
    const ch = String.fromCodePoint(text.codePointAt(i));
    const out = SINGLE.test(ch) ? "'" : DOUBLE.test(ch) ? '"' : DASH.test(ch) ? '-' : LETTERS[ch] ?? plain(ch);
    for (let k = 0; k < out.length; k++) {
      from.push(i);
      to.push(i + ch.length);
    }
    folded += out;
    i += ch.length;
  }
  return { folded, from, to };
}

/** At most SNIPPET graphemes of `text` around the hit at `at`, `length` UTF-16 units long; an emoji is never cut. */
function snippetOf(text, at, length) {
  const parts = [...graphemes.segment(text)];
  if (parts.length <= SNIPPET) return text;
  const end = (s) => s.index + s.segment.length;
  const first = parts.findIndex((s) => end(s) > at);
  const last = parts.findIndex((s) => end(s) >= at + length);
  const before = Math.max(0, Math.floor((SNIPPET - (last - first + 1)) / 2));
  const start = Math.max(0, Math.min(first - before, parts.length - SNIPPET));
  return text.slice(parts[start].index, end(parts[start + SNIPPET - 1]));
}

/**
 * Every block under `blocks` whose plain text holds `words` (case-insensitive, runs of whitespace as one space,
 * both folded: accents, ligatures, fullwidth letters, letters like æ, ø and ß, curly quotes and dashes read as plain ones;
 * the snippet keeps the block's own text),
 * in document order, a block holding others before them: { matches: [{ id, type, path, snippet, section }], more? },
 * section the top-level heading above the hit's top-level block, as headingsAbove gives it (null before the first),
 * at most MAX_MATCHES, more counting the rest. `words` must hold more than whitespace.
 * With no match, near holds the doc's words closest to `words` (nearWords), left out when none is close.
 * Options, as portable-doc find takes them: `regex` (a compiled RegExp) matches the block's own plain text instead
 * of the words; `type` keeps only blocks of that type, and with no words and no regex lists every one;
 * `word` matches the words only as a whole word, no letter, digit or _ next to them.
 */
export function find(blocks, words, { regex, type, word = false } = {}) {
  const needle = words === undefined ? '' : fold(oneLine(words)).folded;
  if (!needle && words !== undefined) return { matches: [] };
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = regex ?? (needle ? new RegExp(word ? `(?<!${WORD})${escaped}(?!${WORD})` : escaped, 'iu') : null);
  const matches = [];
  let more = 0;
  const texts = [];
  const above = headingsAbove(blocks);
  eachBlock(blocks, (b, path) => {
    if (type !== undefined && b?.type !== type) return;
    const text = oneLine(toPlainText([b]));
    let at = 0;
    let length = 0;
    if (regex) {
      const hit = regex.exec(text);
      if (!hit) return;
      [at, length] = [hit.index, hit[0].length];
    } else if (pattern) {
      const { folded, from, to } = fold(text);
      const hit = pattern.exec(folded);
      if (!hit) return void (matches.length || texts.push(folded));
      at = from[hit.index];
      length = to[hit.index + hit[0].length - 1] - at;
    }
    if (matches.length === MAX_MATCHES) return void more++;
    const id = typeof b.id === 'string' && b.id !== '' ? b.id : null;
    const section = above[Number(/^\/blocks\/(\d+)/.exec(path)[1])];
    matches.push({ id, type: b.type, path, snippet: snippetOf(text, at, length), section });
  });
  if (more) return { matches, more };
  const near = matches.length || regex || !needle ? [] : nearWords(texts, needle);
  return near.length ? { matches, near } : { matches };
}
