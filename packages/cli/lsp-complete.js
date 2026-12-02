// SPDX-License-Identifier: Apache-2.0
// Completion for `portable-doc lsp`: in a "type" value, every block type and alias with its tier;
// at a key of a block, the fields its type has and it lacks, required first, as `portable-doc types <type>` lists them;
// in an "href" value, #anchors, relative .json paths and their docs' anchors (lsp-complete-links.js).

import { listTypes, typeDetail } from './commands/types.js';
import { lineStarts, offsetAt, positionAt } from './lsp-text.js';

const FIELD = 5;
const ENUM_MEMBER = 20;

// The containers open at `offset`, each its opening offset, and the string `offset` is in (its opening quote), or null.
function scan(text, offset) {
  const open = [];
  let string = null;
  for (let i = 0; i < offset; i++) {
    const c = text[i];
    if (string !== null) {
      if (c === '\\') i++;
      else if (c === '"') string = null;
    } else if (c === '"') string = i;
    else if (c === '{' || c === '[') open.push(i);
    else if (c === '}' || c === ']') open.pop();
  }
  return { open, string };
}

// The keys of the object opening at `start`, but the one at `skip`, and its "type" when that is a string.
function keysOf(text, start, skip) {
  const keys = new Set();
  let type;
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      const from = i;
      for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === '\\') i++;
      const colon = /\s*:\s*/y;
      colon.lastIndex = i + 1;
      if (depth !== 1 || from === skip || !colon.test(text)) continue;
      let key;
      try {
        key = JSON.parse(text.slice(from, i + 1));
      } catch {
        continue;
      }
      keys.add(key);
      const value = /"(?:[^"\\]|\\.)*"/y;
      value.lastIndex = colon.lastIndex;
      if (key === 'type' && value.test(text)) type = JSON.parse(text.slice(colon.lastIndex, value.lastIndex));
    } else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      if (--depth === 0) break;
    }
  }
  return { keys, type };
}

/**
 * The completion list at `position` in `text`: block types in a "type" value, missing field names at a block's key,
 * and with `links` (a linkCompleter) link addresses in an "href" value of the doc at `file`; else null.
 */
export function completion(text, position, links = null, file = null) {
  const starts = lineStarts(text);
  const offset = offsetAt(text, starts, position);
  const { open, string } = scan(text, offset);
  if (!open.length || text[open.at(-1)] !== '{') return null;
  const from = string ?? offset;
  const typed = string === null ? '' : text.slice(string + 1, offset);
  const range = { start: positionAt(starts, from + (string === null ? 0 : 1)), end: positionAt(starts, offset) };
  // In a string, the words replace what is typed in it; outside one, they come quoted.
  const item = (label, kind, detail, i, documentation) => ({
    label,
    kind,
    detail,
    sortText: String(i).padStart(4, '0'),
    ...(documentation && { documentation }),
    textEdit: { range, newText: string === null ? JSON.stringify(label) : JSON.stringify(label).slice(1, -1) },
  });
  const before = text.slice(Math.max(0, from - 200), from);
  if (/"type"\s*:\s*$/.test(before)) {
    const { blocks, aliases } = listTypes();
    const all = [...blocks.map((b) => [b.type, b.tier ?? 'block']), ...aliases.map((a) => [a.type, `${typeDetail(a.type)?.tier ?? 'block'}, alias of ${a.aliasOf}`])];
    const items = all.filter(([type]) => type.startsWith(typed)).map(([type, detail], i) => item(type, ENUM_MEMBER, detail, i));
    return { isIncomplete: false, items };
  }
  if (links && string !== null && /"href"\s*:\s*$/.test(before)) {
    const found = links.items(typed, text, offset, file);
    return found && { isIncomplete: false, items: found.map((f, i) => item(f.label, f.kind, f.detail, i)) };
  }
  if (!/[{,]\s*$/.test(before)) return null;
  const { keys, type } = keysOf(text, open.at(-1), string);
  const detail = typeof type === 'string' ? typeDetail(type) : null;
  if (!detail) return null;
  const fields = detail.fields.filter((f) => !keys.has(f.name) && f.name.startsWith(typed));
  const ordered = [...fields.filter((f) => f.required), ...fields.filter((f) => !f.required)];
  const items = ordered.map((f, i) => item(f.name, FIELD, `${f.type}, ${f.required ? 'required' : 'optional'}`, i, f.description));
  return { isIncomplete: false, items };
}
