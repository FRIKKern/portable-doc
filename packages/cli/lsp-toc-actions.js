// SPDX-License-Identifier: Apache-2.0
// Contents code actions for `portable-doc lsp`: Insert contents, offered when a doc has headings and no toc
// block, adds one after the first top-level heading (or at the top) as `portable-doc toc` does; Refresh
// contents, offered when the toc block is out of date by toc --check's rule, replaces it with the items
// toc --write gives. Each edit touches only that block, laid out as format writes it at its place, so on a
// formatted doc the result is the text toc --write writes. A doc that would not validate after the change,
// would lose a value in a rewrite or is over MAX_DOC_BYTES gets neither.

import { validate } from '@portable-doc/validate';
import { pointerOffsets } from './check-sarif.js';
import { outline } from './commands/outline.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { findToc, writeToc } from './commands/toc.js';
import { lossyAt } from './json.js';
import { isRenderable, jsonSafe } from './shared.js';
import { docPointer, lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

export const TOC_KIND = 'source.toc';
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

/** The value at JSON pointer `pointer` (no escapes: block paths have none) in `doc`. */
const valueAt = (doc, pointer) => pointer.split('/').slice(1).reduce((v, step) => v?.[step], doc);

/** The Insert contents or Refresh contents action for `params` (an LSP codeAction request's) over `text`, as a list of none or one. */
export function tocActions(text, params) {
  const wanted = !params.context?.only || params.context.only.some((k) => TOC_KIND === k || TOC_KIND.startsWith(`${k}.`));
  if (!wanted || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const blocks = blocksOf(doc);
  const had = findToc(blocks);
  if (!had && !outline(blocks).length) return [];
  const copy = JSON.parse(body);
  const { path, changed } = writeToc(blocksOf(copy));
  if (!changed || !validate(copy).ok) return [];
  const uri = params.textDocument.uri;
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  const at = (p) => offsets.get(docPointer(doc, p)) + shift;
  const indentAt = (offset) => /^[ \t]*/.exec(text.slice(starts[positionAt(starts, offset).line]))[0];
  const laidOut = (value, indent) => jsonSafe(JSON.stringify(value, null, 2)).replace(/\n/g, `\n${indent}`);
  const block = valueAt(copy, docPointer(copy, path));
  const edit = (from, to, newText) => ({ changes: { [uri]: [{ range: { start: positionAt(starts, from), end: positionAt(starts, to) }, newText }] } });
  if (had) {
    const start = at(path);
    return [{ title: 'Refresh contents', kind: TOC_KIND, edit: edit(start, valueEnd(text, start), laidOut(block, indentAt(start))) }];
  }
  const index = Number(path.slice(path.lastIndexOf('/') + 1));
  if (index === 0) {
    const first = at('/blocks/0');
    const indent = indentAt(first);
    return [{ title: 'Insert contents', kind: TOC_KIND, edit: edit(first, first, `${laidOut(block, indent)},\n${indent}`) }];
  }
  const before = at(`/blocks/${index - 1}`);
  const end = valueEnd(text, before);
  return [{ title: 'Insert contents', kind: TOC_KIND, edit: edit(end, end, `,\n${indentAt(before)}${laidOut(block, indentAt(before))}`) }];
}
