// SPDX-License-Identifier: Apache-2.0
// Formatting for `portable-doc lsp`: a doc laid out as `portable-doc format` writes it (with
// --canonical when portable-doc.json's format.canonical asks for it), or one whole block of it.

import path from 'node:path';
import { canonical } from './canonical.js';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { readConfig } from './config.js';
import { laidWith } from './format-indent.js';
import { lossyAt } from './json.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

/** Whether the portable-doc.json above `file` asks for --canonical; a bad or missing one does not. */
export function canonicalFor(file) {
  try {
    return (file ? readConfig(path.dirname(file)) : null)?.format.canonical === true;
  } catch {
    return false;
  }
}

/** The indent unit a request's FormattingOptions ask for: a tab when insertSpaces is false, else tabSize spaces (1-16), two spaces when it names none. */
export function unitFor(options) {
  if (options?.insertSpaces === false) return '\t';
  const size = options?.tabSize;
  return Number.isInteger(size) && size >= 1 && size <= 16 ? ' '.repeat(size) : '  ';
}

/** The edits that lay `text` out as format writes it, indented by `unit`: one that replaces it all, or none when it is already, is not JSON, or a rewrite would change a value. */
export function formatting(text, ordered, unit = '  ') {
  const parsed = parseText(text);
  if (!parsed || lossyAt(parsed.body)) return [];
  const laid = laidWith(ordered ? canonical(parsed.doc) : parsed.doc, unit);
  if (laid === text) return [];
  const starts = lineStarts(text);
  return [{ range: { start: { line: 0, character: 0 }, end: positionAt(starts, text.length) }, newText: laid }];
}

/** The edit that lays out the one block `range` selects (whitespace around it aside) as format writes it, indented as its first line and each level by `unit`; none for any other selection. */
export function rangeFormatting(text, range, ordered, unit = '  ') {
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  let [from, to] = [offsetAt(text, starts, range?.start), offsetAt(text, starts, range?.end)];
  while (from < to && /\s/.test(text[from])) from++;
  while (to > from && /\s/.test(text[to - 1])) to--;
  const offsets = pointerOffsets(body);
  let found = null;
  eachBlock(Array.isArray(doc) ? doc : doc.blocks, (block, blockPath) => {
    const start = offsets.get(docPointer(doc, blockPath));
    if (!found && start !== undefined && start + shift === from && valueEnd(body, start) + shift === to) found = { block, start: start + shift };
  });
  if (!found) return [];
  const indent = /^[ \t]*/.exec(text.slice(starts[positionAt(starts, found.start).line]))[0];
  const one = ordered ? canonical([found.block])[0] : found.block;
  const newText = laidWith(one, unit).trimEnd().replace(/\n/g, `\n${indent}`);
  if (newText === text.slice(from, to)) return [];
  return [{ range: { start: positionAt(starts, from), end: positionAt(starts, to) }, newText }];
}
