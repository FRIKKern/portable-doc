// SPDX-License-Identifier: Apache-2.0
// Contents actions in `portable-doc lsp`: "Insert contents" when a doc has headings and no toc block, which
// adds one after the first top-level heading as `portable-doc toc` does, and "Refresh contents" when the toc
// block is stale by toc --check's rule, which sets its items again. Each is a source action whose edit is the
// whole doc as toc --write writes it (laid out as format lays it out). A doc the change would not leave valid,
// a lossy one or one over MAX_DOC_BYTES gets neither.

import { validate } from '@portable-doc/validate';
import { lossyAt } from './json.js';
import { outline } from './commands/outline.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { findToc, writeToc } from './commands/toc.js';
import { lineStarts, parseText, positionAt } from './lsp-text.js';
import { isRenderable, jsonText } from './shared.js';

/** The contents action for `params` (an LSP codeAction request's) over `text`: [] or one, kept only when params.context.only asks for "source". */
export function tocActions(text, params) {
  const wanted = !params.context?.only || params.context.only.some((k) => k === 'source');
  if (!wanted || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const copy = JSON.parse(parsed.body);
  const blocks = Array.isArray(copy) ? copy : copy.blocks;
  const had = findToc(blocks) !== null;
  if (!had && outline(blocks).length === 0) return [];
  if (!writeToc(blocks).changed || !validate(copy).ok) return [];
  const starts = lineStarts(text);
  const range = { start: positionAt(starts, parsed.shift), end: positionAt(starts, text.length) };
  return [{ title: had ? 'Refresh contents' : 'Insert contents', kind: 'source', edit: { changes: { [params.textDocument.uri]: [{ range, newText: jsonText(copy) }] } } }];
}
