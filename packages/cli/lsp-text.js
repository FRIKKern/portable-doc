// SPDX-License-Identifier: Apache-2.0
// Places in a doc's text for `portable-doc lsp`: offsets as LSP positions and back, and where a JSON value ends.

export const lineStarts = (text) => {
  const starts = [0];
  for (const m of text.matchAll(/\r\n|\r|\n/g)) starts.push(m.index + m[0].length);
  return starts;
};

/** An offset as an LSP position: 0-based line, and character in UTF-16 units, as LSP counts by default. */
export function positionAt(starts, offset) {
  // The last line that starts at or before offset, found by halving: a scan from the end made N links in an
  // N-line doc cost N x N.
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] > offset) hi = mid - 1;
    else lo = mid;
  }
  return { line: lo, character: offset - starts[lo] };
}

/** An LSP position as an offset, held inside the text. */
export const offsetAt = (text, starts, position) => Math.min(text.length, (starts[position?.line] ?? text.length) + (position?.character ?? 0));

/** The range from `offset` to the end of its line. */
export function rangeAt(text, starts, offset) {
  const start = positionAt(starts, offset);
  const next = starts[start.line + 1] ?? text.length + 1;
  const end = /\r\n$/.test(text.slice(0, next)) ? next - 2 : next - 1;
  return { start, end: positionAt(starts, Math.max(offset, Math.min(end, text.length))) };
}

/** The offset just after the JSON value that starts at `start`; for an unclosed one, the end of the text. */
export function valueEnd(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === '\\') i++;
      if (depth === 0) return i + 1;
    } else if (depth === 0 && /[\s,\]}]/.test(c)) return i;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      if (--depth === 0) return i + 1;
    }
  }
  return text.length;
}

/** A doc's text parsed: { body, shift, doc }, body without a leading BOM and shift its length; null for bad JSON. */
export function parseText(text) {
  const body = text.replace(/^﻿/, '');
  try {
    return { body, shift: text.length - body.length, doc: JSON.parse(body) };
  } catch {
    return null;
  }
}

/** A block path as lint and outline write it (/blocks/N…), for a doc that is a bare blocks array (/N…). */
export const docPointer = (doc, path) => (Array.isArray(doc) && path.startsWith('/blocks') ? path.slice('/blocks'.length) : path);
