// SPDX-License-Identifier: Apache-2.0
// `portable-doc lsp` document symbols: a doc's headings, nested ones too, as `portable-doc outline`
// lists them, each under the nearest heading above it of a lower level, each with its block's range.

import { pointerOffsets } from './check-sarif.js';
import { outline } from './commands/outline.js';
import { lineStarts, positionAt, valueEnd } from './lsp-core.js';
import { isRenderable } from './shared.js';

const STRING = 15;

/** The headings of a doc's text as nested DocumentSymbols, or null for bad JSON or a file that is not a doc. */
export function documentSymbols(text) {
  const body = text.replace(/^﻿/, '');
  const shift = text.length - body.length;
  let doc;
  try {
    doc = JSON.parse(body);
  } catch {
    return null;
  }
  if (!isRenderable(doc)) return null;
  const starts = lineStarts(text);
  const at = pointerOffsets(body);
  const top = [];
  const open = [];
  for (const h of outline(Array.isArray(doc) ? doc : doc.blocks)) {
    const from = at.get(Array.isArray(doc) ? h.path.slice('/blocks'.length) : h.path);
    if (from === undefined) continue;
    const range = { start: positionAt(starts, from + shift), end: positionAt(starts, valueEnd(body, from) + shift) };
    const symbol = { name: h.text.replace(/\s+/g, ' ') || '(no text)', detail: `h${h.level}`, kind: STRING, range, selectionRange: range, children: [] };
    while (open.length && open.at(-1).level >= h.level) open.pop();
    (open.length ? open.at(-1).symbol.children : top).push(symbol);
    open.push({ level: h.level, symbol });
  }
  return top;
}
