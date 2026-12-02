// SPDX-License-Identifier: Apache-2.0
// Contents code actions for `portable-doc lsp`: Insert contents, when the doc has headings and no toc
// block, and Refresh contents, when its toc block is out of date by toc --check's rule. Each edit is the
// whole doc as toc --write writes it (writeToc, then laid out as format writes it), and is offered only when
// that doc validates, as toc --write refuses one that does not. A doc a rewrite would change (lossy) gets none.

import { validate } from '@portable-doc/validate';
import { findToc, writeToc } from './commands/toc.js';
import { outline } from './commands/outline.js';
import { lossyAt } from './json.js';
import { isRenderable, jsonText } from './shared.js';
import { lineStarts, parseText, positionAt } from './lsp-text.js';

export const TOC_KIND = 'source.toc';
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

/** The contents actions for `params` (an LSP codeAction request's) over `text`, kept only when params.context.only asks for their kind. */
export function tocActions(text, params) {
  if (params.context?.only && !params.context.only.some((k) => TOC_KIND === k || TOC_KIND.startsWith(`${k}.`))) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const blocks = blocksOf(doc);
  const had = findToc(blocks);
  if (!had && outline(blocks).length === 0) return [];
  const copy = JSON.parse(body);
  const { changed } = writeToc(blocksOf(copy));
  if (!changed || !validate(copy).ok) return [];
  const starts = lineStarts(text);
  const range = { start: positionAt(starts, shift), end: positionAt(starts, text.length) };
  const edit = { changes: { [params.textDocument.uri]: [{ range, newText: jsonText(copy) }] } };
  return [{ title: had ? 'Refresh contents' : 'Insert contents', kind: TOC_KIND, edit }];
}
