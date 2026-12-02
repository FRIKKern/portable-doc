// SPDX-License-Identifier: Apache-2.0
// `portable-doc lsp` completion, on text that may be half typed: in the value of a "type" key every
// block type and alias, its tier the detail; at a key of a block, the fields its type has and it
// lacks, required ones first, as `portable-doc types <type>` lists them.

import { listTypes, typeDetail } from './commands/types.js';
import { lineStarts } from './lsp-core.js';
import { isRenderable } from './shared.js';

const PROPERTY = 10;
const ENUM_MEMBER = 20;

// The offset of the closing quote of the string whose opening quote is at `i`, or of its line's end when it has none.
function stringEnd(text, i) {
  let j = i + 1;
  while (j < text.length && !'"\n\r'.includes(text[j])) j += text[j] === '\\' ? 2 : 1;
  return j;
}

const read = (quoted) => {
  try {
    return JSON.parse(quoted);
  } catch {
    return undefined;
  }
};

/** At `offset`: the innermost open object or array { open, start, key (a key comes next), last (the last key) }, and the string it is in, if any. */
function contextAt(text, offset) {
  const stack = [];
  for (let i = 0; i < offset; i++) {
    const c = text[i];
    const top = stack.at(-1);
    if (c === '"') {
      const end = stringEnd(text, i);
      const isKey = top?.open === '{' && top.key;
      if (end >= offset) return { top, string: { from: i + 1, isKey } };
      if (isKey) top.last = read(text.slice(i, end + 1));
      i = end;
    } else if (c === '{' || c === '[') stack.push({ open: c, start: i, key: c === '{', last: undefined });
    else if (c === '}' || c === ']') stack.pop();
    else if (c === ':' && top) top.key = false;
    else if (c === ',' && top?.open === '{') top.key = true;
  }
  return { top: stack.at(-1), string: null };
}

/** The keys of the object that opens at `start`, and its "type" value when that is a string. */
function members(text, start) {
  const keys = new Set();
  let type;
  let key = null;
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      const end = stringEnd(text, i);
      const value = read(text.slice(i, end + 1));
      if (depth === 1 && value !== undefined) {
        let k = end + 1;
        while (/\s/.test(text[k] ?? '')) k++;
        if (text[k] === ':') keys.add((key = value));
        else if (key === 'type' && type === undefined) type = value;
      }
      i = end;
    } else if (c === '{' || c === '[') depth++;
    else if ((c === '}' || c === ']') && --depth === 0) break;
    else if (c === ',' && depth === 1) key = null;
  }
  return { keys, type };
}

const tierOf = (type) => typeDetail(type)?.tier ?? null;

/** The completion list at `position` in a doc's text, or null where there is nothing to offer. */
export function completion(text, position) {
  try {
    if (!isRenderable(JSON.parse(text.replace(/^﻿/, '')))) return null;
  } catch {
    // Half typed: complete it as a doc.
  }
  const starts = lineStarts(text);
  const offset = (starts[position.line] ?? text.length) + position.character;
  const { top, string } = contextAt(text, offset);
  if (top?.open !== '{') return null;
  const typed = string ? text.slice(string.from, offset) : '';
  const range = { start: { line: position.line, character: position.character - typed.length }, end: position };
  const fits = (name) => name.toLowerCase().startsWith(typed.toLowerCase());
  if (string && !string.isKey) {
    if (top.last !== 'type') return null;
    const { blocks, aliases } = listTypes();
    const items = [
      ...blocks.map((b) => ({ label: b.type, detail: b.tier ?? 'block' })),
      ...aliases.map((a) => ({ label: a.type, detail: `${tierOf(a.type) ?? tierOf(a.aliasOf) ?? 'block'}, alias of ${a.aliasOf}` })),
    ];
    return { isIncomplete: false, items: items.filter((i) => fits(i.label)).map((i) => ({ ...i, kind: ENUM_MEMBER, textEdit: { range, newText: i.label } })) };
  }
  if (!string && !top.key) return null;
  const { keys, type } = members(text, top.start);
  const detail = typeof type === 'string' ? typeDetail(type) : null;
  if (!detail) return null;
  const fields = detail.fields.filter((f) => !keys.has(f.name) && fits(f.name)).sort((a, b) => b.required - a.required);
  return {
    isIncomplete: false,
    items: fields.map((f, i) => ({
      label: f.name,
      kind: PROPERTY,
      detail: `${f.type}, ${f.required ? 'required' : 'optional'}`,
      sortText: String(i).padStart(3, '0'),
      ...(string ? { textEdit: { range, newText: f.name } } : { insertText: `"${f.name}": ` }),
    })),
  };
}
