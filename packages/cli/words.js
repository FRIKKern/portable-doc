// SPDX-License-Identifier: Apache-2.0
// Plain words for validation errors, from @portable-doc/validate alone: its
// message for each error, and the "Refused when" column of its CODES.md.

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CODES } from '@portable-doc/validate';
import { where } from './explain-words.js';

let refused = null;

/** Code → the sentence that finishes "Refused when …", read once from CODES.md. */
export function refusedWhen(code) {
  if (refused === null) {
    refused = new Map();
    const file = fileURLToPath(new URL('CODES.md', import.meta.resolve('@portable-doc/validate')));
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const cells = line.split('|').map((c) => c.trim());
      const code = /^`([a-z_]+)`$/.exec(cells[1] ?? '')?.[1];
      if (code && CODES.includes(code) && !refused.has(code)) refused.set(code, cells[2].replaceAll('`', ''));
    }
  }
  return refused.get(code) ?? '';
}

/** Text from a doc, a file name or an argument, safe to print: control
 * characters (C0, DEL, C1), bidi marks (U+200E, U+200F, U+061C), overrides
 * and isolates (U+202A-U+202E, U+2066-U+2069) and line and paragraph
 * separators (U+2028-U+2029) shown as \\u escapes, so they never reach a
 * terminal to reorder or split a line; invisibles (U+00AD, U+200B,
 * U+2060-U+2064, U+FEFF) and lone surrogates too, so look-alike ids differ.
 * Joiners (U+200C, U+200D) stay, as emoji and scripts need them. */
export const shown = (s) => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
/** `s` as its graphemes, so a cut between two never splits a flag, a family emoji or an accented letter. */
export const graphemesOf = (s) => Array.from(segmenter.segment(s), (g) => g.segment);

/** `s` cut to at most `max` UTF-16 units plus `…`, at the last whole grapheme
 * that fits, so a flag or a family emoji at the edge is kept whole or left out. */
export function clip(s, max = 60) {
  if (s.length <= max) return s;
  let out = '';
  for (const { segment } of segmenter.segment(s)) {
    if (out.length + segment.length > max) break;
    out += segment;
  }
  return `${out}…`;
}

/** The innermost typed block on a JSON pointer, in words (`the heading block
 * at /blocks/2`), or '' when there is none. `show` makes doc text printable. */
export function blockAt(path, doc, show = shown) {
  let node = doc;
  let at = '';
  let found = null;
  let parent = null;
  for (const raw of path.split('/').slice(1)) {
    const key = raw.replaceAll('~1', '/').replaceAll('~0', '~');
    if (Array.isArray(node) ? !/^\d+$/.test(key) : !isMap(node) || !Object.hasOwn(node, key)) break;
    const inline = Array.isArray(node) && parent === 'content';
    node = node[key];
    at += `/${raw}`;
    if (isMap(node) && typeof node.type === 'string' && node.type !== '') found = { type: node.type, at, inline };
    parent = key;
  }
  return found ? `the ${show(clip(found.type))} ${found.inline ? 'node' : 'block'} at ${show(found.at)}` : '';
}

/** The full explanation of one error, as lines. `show` makes doc text
 * printable: `shown` for a terminal, `String` for JSON, which escapes it itself.
 * `told`, explain-text.js's explainAll for this error, adds what MCP explain says:
 * where it is in words and the heading it sits under, the guess, the first duplicate and the fix. */
export function explainError(error, doc, show = shown, told = undefined) {
  const why = refusedWhen(error.code);
  const block = blockAt(error.path, doc, show);
  return [
    `${error.code} at ${show(error.path) || '(root)'}${block ? `, in ${block}` : ''}`,
    told ? `At ${show(told.where)}${told.under ? `, under the heading "${show(told.under)}"` : ''}.` : '',
    error.message ? show(`${error.message.charAt(0).toUpperCase()}${error.message.slice(1)}.`) : '',
    told?.guess ? show(told.guess) : '',
    why ? `Refused when ${why}.` : '',
    told?.first ? `The first block with this id is at ${show(where(told.first, doc))}.` : '',
    told?.fix ? `Fix: ${show(told.fix)}` : '',
  ].filter(Boolean);
}
