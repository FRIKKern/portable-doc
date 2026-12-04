// SPDX-License-Identifier: Apache-2.0
// A stale toc in `portable-doc lsp`: when a doc's toc block (the first, nested ones too) is not what toc --write
// would write, by the check toc --check makes (writeToc's changed), it gets an Information diagnostic, code
// stale-toc, and a lens above it "Contents out of date — refresh" that runs portable-doc.refreshContents: the
// server sends the editor Refresh contents' edit (lsp-contents.js) as workspace/applyEdit. A toc that matches gets
// the quiet lens "Contents match the headings". Recomputed with the diagnostics; a doc over MAX_DOC_BYTES, the most
// validate reads, or one whose repeated key or inexact number a rewrite would change (toc --check refuses it), gets none.

import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { findToc, writeToc } from './commands/toc.js';
import { lossyAt } from './json.js';
import { isRenderable } from './shared.js';
import { isSectionToc } from './toc-sections.js';
import { contentsActions } from './lsp-contents.js';
import { docPointer, lineStarts, parseText, positionAt } from './lsp-text.js';

export const STALE_TOC = 'stale-toc';
export const REFRESH_CONTENTS = 'portable-doc.refreshContents';
export const STALE_TITLE = 'Contents out of date — refresh';
export const FRESH_TITLE = 'Contents match the headings';
const INFORMATION = 3;

/** The toc block of the doc `text` and whether toc --check calls it out of date: { parsed, path, stale }, or null for none. */
function tocState(text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return null;
  const blocks = Array.isArray(parsed.doc) ? parsed.doc : parsed.doc.blocks;
  if (!findToc(blocks) && !blocks.some(isSectionToc)) return null;
  // writeToc sets the items on this parse's own doc; changed is toc --check's verdict.
  const { path, changed } = writeToc(blocks);
  return { parsed, path, stale: changed };
}

/** The stale-toc problem ({ check, rule, path, severity, message }) of the doc `text`, as diagnostics() takes it; [] when its toc matches. */
export function tocProblems(text) {
  const state = tocState(text);
  if (!state?.stale) return [];
  return [{ check: 'toc', rule: STALE_TOC, path: state.path, severity: INFORMATION, message: 'Contents out of date: the toc block does not match the headings; Refresh contents or portable-doc toc --write rewrites it' }];
}

/** The lens on the line the toc block of `text` (open at `uri`) starts: stale, it runs portable-doc.refreshContents; current, it only shows. */
export function tocLenses(text, uri) {
  const state = tocState(text);
  if (!state) return [];
  const { parsed, path, stale } = state;
  const start = pointerOffsets(parsed.body).get(docPointer(parsed.doc, path));
  if (start === undefined) return [];
  const at = positionAt(lineStarts(text), start + parsed.shift);
  const command = stale ? { title: STALE_TITLE, command: REFRESH_CONTENTS, arguments: [uri] } : { title: FRESH_TITLE, command: '' };
  return [{ range: { start: at, end: at }, command }];
}

/** Refresh contents' workspace edit for the doc `text` at `uri`, as the code action gives it; null when its toc is current or the result would not validate. */
export function refreshEdit(text, uri) {
  return contentsActions(text, { textDocument: { uri }, context: {} }).find((a) => a.title === 'Refresh contents')?.edit ?? null;
}
