// SPDX-License-Identifier: Apache-2.0
// portable-doc.json as JSONC, as editors read settings files: // and /* */ comments and trailing commas.
// blankJsonc turns each into spaces, line breaks kept, so every other character keeps its offset, line and
// column: JSON.parse's or errorOffset's place in the blanked text is the place in the file. Docs stay strict JSON.
// withEntries adds keys to an object by editing the text in place, so a writer keeps the file's comments.

import fs from 'node:fs';
import { errorOffset, lineColumn } from './json.js';
import { UsageError } from './shared.js';

const WS = new Set([' ', '\t', '\n', '\r']);
const isBreak = (c) => c === '\n' || c === '\r';

/** `text` with its comments (and, unless `commas` is false, its trailing commas) as spaces; one pass, strings left whole. An unclosed /* is left for the parser to name. */
export function blankJsonc(text, commas = true) {
  const out = text.split('');
  let last = -1; // the last character that is not a space or a comment
  let comma = -1; // a comma after a value, so trailing when a } or ] comes next
  for (let i = 0; i < text.length; ) {
    const c = text[i];
    const next = text[i + 1];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      last = i;
      i = j + 1;
    } else if (c === '/' && (next === '/' || next === '*')) {
      let j = i + 2;
      if (next === '/') while (j < text.length && !isBreak(text[j])) j++;
      else {
        const end = text.indexOf('*/', j);
        if (end === -1) break;
        j = end + 2;
      }
      for (let k = i; k < j; k++) if (!isBreak(out[k])) out[k] = ' ';
      i = j;
    } else {
      if (commas && (c === '}' || c === ']') && comma !== -1 && comma === last) out[comma] = ' ';
      if (!WS.has(c)) {
        comma = c === ',' && last !== -1 && !'[{,:'.includes(text[last]) ? i : -1;
        last = i;
      }
      i++;
    }
  }
  return out.join('');
}

/** Whether `text` holds a // or /* comment outside its strings. */
export const hasComments = (text) => blankJsonc(text, false) !== text;

/** `text` read as JSONC: its value, or an Error naming what is wrong at the line and column of `text`. */
export function parseJsonc(text) {
  const body = blankJsonc(text);
  try {
    return JSON.parse(body);
  } catch {
    const at = errorOffset(body);
    if (at === null) throw new Error('it is not valid JSON');
    const { line, column } = lineColumn(text, at);
    throw new Error(`${at < body.length ? `unexpected ${JSON.stringify(body[at])}` : 'the text ends too early'} at line ${line}, column ${column}`);
  }
}

/** The object whose { opens at `open` in `body`: { close, last } (last: the end of its last member's value, -1 when empty) and its members' value offsets by key. */
function objectAt(body, open) {
  const keys = new Map();
  let depth = 0;
  let last = -1;
  for (let i = open; i < body.length; i++) {
    const c = body[i];
    if (c === '"') {
      let j = i + 1;
      while (j < body.length && body[j] !== '"') j += body[j] === '\\' ? 2 : 1;
      if (depth === 1) {
        let k = j + 1;
        while (WS.has(body[k])) k++;
        if (body[k] === ':') {
          k++;
          while (WS.has(body[k])) k++;
          keys.set(JSON.parse(body.slice(i, j + 1)), k);
          i = k - 1;
          continue;
        }
      }
      if (depth === 1) last = j + 1;
      i = j;
    } else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') {
      if (--depth === 0) return { close: i, last, keys };
      if (depth === 1) last = i + 1;
    } else if (depth === 1 && !WS.has(c) && c !== ',') last = i + 1;
  }
  return null;
}

const lineStart = (text, i) => Math.max(text.lastIndexOf('\n', i - 1), text.lastIndexOf('\r', i - 1)) + 1;
const indentAt = (text, i) => /^[ \t]*/.exec(text.slice(lineStart(text, i)))[0];

/**
 * `text`, a portable-doc.json read already, with `entries` ([key, value] pairs) added to the object at `keys`
 * from the root, the objects on the way made when missing; the rest of the text, comments too, as it was.
 * null when something on the way is not an object.
 */
export function withEntries(text, keys, entries) {
  const body = blankJsonc(text);
  const plain = blankJsonc(text, false);
  let open = body.search(/\S/);
  if (body[open] !== '{') return null;
  let rest = [...keys];
  let object = objectAt(body, open);
  while (rest.length && object?.keys.has(rest[0])) {
    open = object.keys.get(rest.shift());
    if (body[open] !== '{') return null;
    object = objectAt(body, open);
  }
  if (!object) return null;
  const nested = rest.reduceRight((value, key) => [[key, Object.fromEntries(value)]], entries);
  const outer = indentAt(text, open);
  const inner = object.last === -1 || lineStart(text, object.last) === lineStart(text, open) ? `${outer}  ` : indentAt(text, object.last);
  const members = nested.map(([k, v]) => `\n${inner}${JSON.stringify(k)}: ${JSON.stringify(v, null, 2).replace(/\n/g, `\n${inner}`)}`);
  // After the last member, or the {, a comment on the rest of its line stays on that line.
  const from = object.last === -1 ? open + 1 : object.last;
  let end = from;
  while (end < body.length && !isBreak(body[end])) end++;
  const at = /^[\s,]*$/.test(plain.slice(from, end)) ? end : from;
  const comma = object.last !== -1 && !plain.slice(from, at).includes(',') ? ',' : '';
  const close = object.last === -1 && at === from ? `\n${outer}` : '';
  return `${text.slice(0, from)}${comma}${text.slice(from, at)}${members.join(',')}${close}${text.slice(at)}`;
}

/**
 * Write `data`, the portable-doc.json `file` (shown as `name`) read from `text` (null: a new file) with `entries`
 * added at `keys`: as plain JSON when the text has no comment, else by withEntries, so its comments stay.
 * A UsageError when that cannot be done without losing a comment.
 */
export function writeConfigKeeping(file, name, text, data, keys, entries) {
  if (text === null || !hasComments(text)) return fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  const edited = withEntries(text, keys, entries);
  if (edited === null) throw new UsageError(`${name} has comments, and adding to ${keys.join('.')} would lose them; add it by hand`);
  fs.writeFileSync(file, edited);
}
