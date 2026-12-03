// SPDX-License-Identifier: Apache-2.0
// Tidy on save for `portable-doc lsp`: when portable-doc.json's lsp.onSave lists "format", "toc" or
// "fix", textDocument/willSaveWaitUntil answers with the edit that tidies the doc as watch --fix does on
// disk: the lint fixes lint --fix makes (fixDoc, as the fixAll code action), a fresh toc when the doc has
// a toc block (writeToc, as toc --write) and the layout format writes (as the formatting request). The
// fixes come first so the toc lists the fixed headings. No config, a bad one, a doc that does not parse,
// is not a doc, would lose a value in a rewrite or is over MAX_DOC_BYTES: no edits.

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

/** What the portable-doc.json above `file` (or in folder `dir`) asks to do on save: its lsp.onSave, [] for none or a bad file. */
export function onSaveFor(file, dir = file ? path.dirname(file) : null) {
  try {
    return (dir ? readConfig(dir) : null)?.lsp.onSave ?? [];
  } catch {
    return [];
  }
}

/** Whether any of the workspace folders `roots` has a portable-doc.json that asks to tidy on save. */
export const onSaveAsked = (roots) => roots.some((root) => onSaveFor(null, root).length > 0);

/**
 * The edits that tidy `text` on save, doing the steps `steps` lists: one that replaces it all, or none.
 * `lint` is the lint choices ({ ignore, terms, headingCase }), `ordered` format.canonical.
 */
export function willSaveEdits(text, steps, { lint, ordered = false } = {}) {
  if (!steps.length || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const doc = parsed.doc;
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  let changed = false;
  if (steps.includes('fix')) changed = fixDoc(blocks, lint?.ignore ?? new Set(), lint?.terms, lint?.headingCase).fixes.length > 0;
  if (steps.includes('toc') && findToc(blocks)) changed = writeToc(blocks).changed || changed;
  let tidy;
  if (steps.includes('format')) tidy = laidWith(ordered ? canonical(doc) : doc, '  ');
  else if (changed) tidy = jsonText(doc);
  if (tidy === undefined || tidy === text) return [];
  return [{ range: { start: { line: 0, character: 0 }, end: positionAt(lineStarts(text), text.length) }, newText: tidy }];
}
