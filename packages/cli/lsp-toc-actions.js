// SPDX-License-Identifier: Apache-2.0
// The contents actions of `portable-doc lsp`: Insert contents, for a doc with headings and no toc block,
// puts one after the first top-level heading; Refresh contents, for a doc whose toc block is out of date
// by toc --check's rule, sets its items. Each replaces the doc with what `portable-doc toc --write` writes,
// laid out as format writes it, and neither is offered when toc --write would refuse the doc.

import { validate } from '@portable-doc/validate';
import { findToc, writeToc } from './commands/toc.js';
import { outline } from './commands/outline.js';
import { lossyAt } from './json.js';
import { isRenderable, jsonText } from './shared.js';
import { lineStarts, parseText, positionAt } from './lsp-text.js';

export const KIND = 'source.toc';

/** The contents action for `params` (an LSP codeAction request's) over `text`, as a list of none or one. */
export function tocActions(text, params) {
  if (params.context?.only && !params.context.only.some((k) => KIND === k || KIND.startsWith(`${k}.`))) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { shift, doc } = parsed;
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const had = findToc(blocks) !== null;
  if (!had && outline(blocks).length === 0) return [];
  if (!writeToc(blocks).changed || !validate(doc).ok) return [];
  const starts = lineStarts(text);
  const range = { start: positionAt(starts, shift), end: positionAt(starts, text.length) };
  return [{ title: had ? 'Refresh contents' : 'Insert contents', kind: KIND, edit: { changes: { [params.textDocument.uri]: [{ range, newText: jsonText(doc) }] } } }];
}
