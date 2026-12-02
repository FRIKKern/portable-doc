// SPDX-License-Identifier: Apache-2.0
// The outline for `portable-doc lsp`: a doc's headings as `portable-doc outline` lists them,
// each under the heading above it of a higher level, with the range of its block.

import { pointerOffsets } from './check-sarif.js';
import { outline } from './commands/outline.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

const STRING = 15;

/** The headings of `text` as nested LSP document symbols; none for bad JSON or a file that is not a doc. */
export function documentSymbols(text) {
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  const top = [];
  const above = [];
  for (const h of outline(Array.isArray(doc) ? doc : doc.blocks)) {
    const start = offsets.get(docPointer(doc, h.path));
    if (start === undefined) continue;
    const range = { start: positionAt(starts, start + shift), end: positionAt(starts, valueEnd(body, start) + shift) };
    const symbol = { name: h.text || '(no text)', detail: `h${h.level}`, kind: STRING, range, selectionRange: range, children: [] };
    while (above.length && above.at(-1).level >= h.level) above.pop();
    (above.length ? above.at(-1).symbol.children : top).push(symbol);
    above.push({ level: h.level, symbol });
  }
  return top;
}
