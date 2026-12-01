// SPDX-License-Identifier: Apache-2.0
// The find tool: each block, nested ones too, whose plain text holds some words, with its id, type,
// block path and a snippet, so an agent can name the block in apply_ops without reading the doc back.

import { toPlainText } from '@portable-doc/text';
import { eachBlock } from '../cli/commands/outline.js';

export const MAX_MATCHES = 100;
export const SNIPPET_LENGTH = 80;

const words = (s) => s.replace(/\s+/g, ' ').trim();
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** At most SNIPPET_LENGTH UTF-16 units of `text` around the hit at `at`, cut only between graphemes, so no emoji is split. */
function snippet(text, at, length) {
  if (text.length <= SNIPPET_LENGTH) return text;
  const from = length >= SNIPPET_LENGTH ? at : Math.max(0, Math.min(at - Math.floor((SNIPPET_LENGTH - length) / 2), text.length - SNIPPET_LENGTH));
  const to = from + SNIPPET_LENGTH;
  let start = -1;
  let end = from;
  for (const { index, segment } of graphemes.segment(text)) {
    if (index >= to) break;
    if (start === -1 && index >= from) start = index;
    if (index + segment.length <= to) end = index + segment.length;
  }
  return start === -1 || end <= start ? '' : text.slice(start, end);
}

/** Each block under `blocks` whose plain text holds `text`, case-insensitive, whitespace runs read as one space: { matches: [{ id, type, path, snippet }], more? }. */
export function find(blocks, text) {
  const pattern = new RegExp(escape(words(text)), 'iu');
  const matches = [];
  let more = 0;
  eachBlock(blocks, (b, path) => {
    const plain = words(toPlainText([b]));
    const hit = pattern.exec(plain);
    if (!hit) return;
    if (matches.length >= MAX_MATCHES) return void more++;
    matches.push({ id: typeof b.id === 'string' && b.id !== '' ? b.id : null, type: b.type, path, snippet: snippet(plain, hit.index, hit[0].length) });
  });
  return more ? { matches, more } : { matches };
}
