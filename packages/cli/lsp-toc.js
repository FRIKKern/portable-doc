// SPDX-License-Identifier: Apache-2.0
// Contents actions for `portable-doc lsp`: Insert contents, on a doc with headings and no toc block, adds
// one after the first top-level heading; Refresh contents, on a doc whose toc block toc --check calls out
// of date, sets its items. Each is the doc as `portable-doc toc --write` writes it (commands/toc.js),
// laid out as format writes it, and is offered only when that doc validates and a rewrite keeps every value.

import { validate } from '@portable-doc/validate';
import { findToc, writeToc } from './commands/toc.js';
import { outline } from './commands/outline.js';
import { lossyAt } from './json.js';
import { isRenderable, jsonText } from './shared.js';
import { lineStarts, parseText, positionAt } from './lsp-text.js';

export const KIND = 'source.toc';
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

/** The contents actions for `text` at `uri`: Insert contents or Refresh contents, or none; `wanted(kind)` filters by the request's only. */
export function tocActions(text, uri, wanted = () => true) {
  if (!wanted(KIND)) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const doc = JSON.parse(parsed.body);
  const blocks = blocksOf(doc);
  const had = findToc(blocks) !== null;
  if (!had && !outline(blocks).length) return [];
  const { changed } = writeToc(blocks);
  if (!changed || !validate(doc).ok) return [];
  const starts = lineStarts(text);
  const range = { start: positionAt(starts, parsed.shift), end: positionAt(starts, text.length) };
  return [{ title: had ? 'Refresh contents' : 'Insert contents', kind: KIND, edit: { changes: { [uri]: [{ range, newText: jsonText(doc) }] } } }];
}
