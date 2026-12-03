// SPDX-License-Identifier: Apache-2.0
// Tidy on save for `portable-doc lsp`: when portable-doc.json has { "lsp": { "onSave": [...] } },
// textDocument/willSaveWaitUntil answers with the edit that applies the steps it lists, as watch --fix
// does on disk: "format" (the layout formatting writes), "toc" (a doc's toc block refreshed, as
// toc --write does) and "fix" (the fixes lint --fix and the fix-all code action make). No config, no edits.

import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { canonical } from './canonical.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { findToc, writeToc } from './commands/toc.js';
import { readConfig } from './config.js';
import { laidWith } from './format-indent.js';
import { lossyAt } from './json.js';
import { fixDoc } from './lint-fix.js';
import { isRenderable, jsonText } from './shared.js';
import { canonicalFor } from './lsp-format.js';
import { lineStarts, parseText, positionAt } from './lsp-text.js';

/** The steps the portable-doc.json above `file` (or in folder `dir`) lists under lsp.onSave; [] for none, a bad file or no file. */
export function onSaveSteps({ file, dir } = {}) {
  try {
    const from = dir ?? (file ? path.dirname(file) : null);
    return (from ? readConfig(from) : null)?.lsp.onSave ?? [];
  } catch {
    return [];
  }
}

/** Whether any workspace folder's portable-doc.json asks for a step on save. */
export const onSaveAsked = (roots) => roots.some((dir) => onSaveSteps({ dir }).length > 0);

/**
 * The TextEdits that tidy `text` (the doc at `file`) as it is saved: one that replaces it all, or none when
 * the config lists no step, the text is already tidy, is not a doc, is over MAX_DOC_BYTES, nests past
 * validate's depth limit, or a rewrite would change a value. `options` are the lint choices (lintOptions).
 */
export function willSaveEdits(text, file, options) {
  const steps = onSaveSteps({ file });
  if (!steps.length || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const checked = validate(parsed.doc);
  if (!checked.ok && checked.errors.some((e) => e.code === 'too_deep')) return [];
  const { doc } = parsed;
  const blocks = () => (Array.isArray(doc) ? doc : doc.blocks);
  let changed = false;
  // The fixes go in before the toc is refreshed, as watch --fix does, so a heading a fix moves
  // (an h4 after an h2 made an h3) is listed at its new level; the layout is written last.
  if (steps.includes('fix')) changed = fixDoc(blocks(), options.ignore, options.terms, options.headingCase).fixes.length > 0;
  if (steps.includes('toc') && findToc(blocks())) changed = writeToc(blocks()).changed || changed;
  let newText;
  if (steps.includes('format')) newText = laidWith(canonicalFor(file) ? canonical(doc) : doc, '  ');
  else if (changed) newText = text.slice(0, text.length - parsed.body.length) + jsonText(doc);
  if (newText === undefined || newText === text) return [];
  return [{ range: { start: { line: 0, character: 0 }, end: positionAt(lineStarts(text), text.length) }, newText }];
}
