// SPDX-License-Identifier: Apache-2.0
// The contents actions of `portable-doc lsp`, as `portable-doc toc` makes them: Insert contents for a doc
// with headings and no toc block (one after its first top-level heading, or at the top), and Refresh
// contents for a toc block that toc --check calls out of date. Each edit is the whole doc as toc --write
// writes it, so only a doc that still validates, and that a rewrite would not change a value of, gets one.

import { validate } from '@portable-doc/validate';
import { outline } from './commands/outline.js';
import { findToc, writeToc } from './commands/toc.js';
import { lossyAt } from './json.js';
import { isRenderable, jsonText } from './shared.js';
import { isSectionToc } from './toc-sections.js';
import { lineStarts, parseText, positionAt } from './lsp-text.js';

/** The contents actions for `params` (an LSP codeAction request's) over `text`, of kind source; [] when params.context.only leaves it out. */
export function contentsActions(text, params) {
  const only = params.context?.only;
  if (only && !only.includes('source')) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
  const blocks = blocksOf(parsed.doc);
  // A doc with section contents only (toc --sections) gets them refreshed, no main toc inserted.
  const fresh = !findToc(blocks) && !blocks.some(isSectionToc);
  if (fresh && !outline(blocks).length) return [];
  const copy = JSON.parse(parsed.body);
  if (!writeToc(blocksOf(copy)).changed || !validate(copy).ok) return [];
  const starts = lineStarts(text);
  const range = { start: positionAt(starts, parsed.shift), end: positionAt(starts, text.length) };
  return [{ title: fresh ? 'Insert contents' : 'Refresh contents', kind: 'source', edit: { changes: { [params.textDocument.uri]: [{ range, newText: jsonText(copy) }] } } }];
}
