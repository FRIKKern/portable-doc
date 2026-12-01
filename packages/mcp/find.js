// The find tool: each block whose plain text holds some words, so an edit can name its id.

import { toPlainText } from '@portable-doc/text';
import { eachBlock } from '../cli/commands/outline.js';

export const MAX_MATCHES = 100;
export const SNIPPET_LENGTH = 80;
// Characters of text kept before the hit, where the block has them.
const LEAD = 20;

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const flat = (text) => text.replace(/\s+/g, ' ').trim();
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A pattern for `text`: case-insensitive, any run of spaces matching any run of whitespace. */
export const wordsPattern = (text) => new RegExp(flat(text).split(' ').map(escape).join('\\s+'), 'iu');

/** At most SNIPPET_LENGTH characters of `text` around the hit at `index`, whole emoji only, … where cut. */
export function snippet(text, index) {
  const parts = [...graphemes.segment(text)];
  if (parts.length <= SNIPPET_LENGTH) return text;
  let hit = parts.findIndex((p) => p.index + p.segment.length > index);
  if (hit < 0) hit = parts.length - 1;
  const start = Math.max(0, Math.min(hit - LEAD, parts.length - SNIPPET_LENGTH));
  const end = start + SNIPPET_LENGTH;
  const kept = parts.slice(start, end).map((p) => p.segment).join('');
  return `${start > 0 ? '…' : ''}${kept}${end < parts.length ? '…' : ''}`;
}

/** Each block under `blocks`, nested ones too, whose plain text holds `text`: { matches: [{ id, type, path, snippet }], more? }. */
export function find(blocks, text) {
  const pattern = wordsPattern(text);
  const matches = [];
  let more = 0;
  eachBlock(blocks, (b, path) => {
    const plain = flat(toPlainText([b]));
    const hit = pattern.exec(plain);
    if (!hit) return;
    if (matches.length >= MAX_MATCHES) return void more++;
    matches.push({ id: typeof b.id === 'string' && b.id !== '' ? b.id : null, type: b.type, path, snippet: snippet(plain, hit.index) });
  });
  return more ? { matches, more } : { matches };
}
