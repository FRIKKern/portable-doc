// SPDX-License-Identifier: Apache-2.0
// Tidy on save for `portable-doc lsp`: when portable-doc.json's lsp.onSave lists them, a doc about to
// be saved gets the edit that lays it out as format writes it, refreshes its toc block as toc --write
// does and applies what lint --fix fixes, as watch --fix tidies a saved file on disk.

import path from 'node:path';
import { canonical } from './canonical.js';
import { readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { findToc, writeToc } from './commands/toc.js';
import { laidWith } from './format-indent.js';
import { lossyAt } from './json.js';
import { fixDoc } from './lint-fix.js';
import { isRenderable, jsonText } from './shared.js';
import { lineStarts, parseText, positionAt } from './lsp-text.js';

/** What the portable-doc.json above (or in) `dir` lists under lsp.onSave; none for a missing or bad one. */
export function onSaveIn(dir) {
  try {
    return (dir ? readConfig(dir) : null)?.lsp.onSave ?? [];
  } catch {
    return [];
  }
}

/** lsp.onSave for the doc `file`, read afresh, so a changed portable-doc.json counts at the next save. */
export const onSaveFor = (file) => onSaveIn(file ? path.dirname(file) : null);

/**
 * The edits that tidy `text` as `steps` (lsp.onSave) ask: one that replaces the doc, or none when it is
 * tidy already, is not a doc, does not parse, is over 32 MiB or a rewrite would change a value of it.
 * `options` are the lint choices, as lintOptions gives them; `ordered` is format.canonical.
 * The lint fixes go first and the toc after them, so the toc names the headings as fixed; the layout is last.
 */
export function saveEdits(text, steps, options, ordered = false) {
  if (!steps.length || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { doc, shift } = parsed;
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  let changed = false;
  if (steps.includes('fix')) changed = fixDoc(blocks, options.ignore, options.terms, options.headingCase).fixes.length > 0;
  if (steps.includes('toc') && findToc(blocks)) changed = writeToc(blocks).changed || changed;
  const format = steps.includes('format');
  if (!changed && !format) return [];
  // Without format a changed doc is still written as fix-all writes it, from after a byte order mark.
  const from = format ? 0 : shift;
  const newText = format ? laidWith(ordered ? canonical(doc) : doc, '  ') : jsonText(doc);
  if (newText === text.slice(from)) return [];
  const starts = lineStarts(text);
  return [{ range: { start: positionAt(starts, from), end: positionAt(starts, text.length) }, newText }];
}
