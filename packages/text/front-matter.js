// SPDX-License-Identifier: Apache-2.0
// Front matter: a first line ---, key: value lines, then a line ---. `lines` counts all of them, so
// notices can point at the note's own lines. `keys` is set only when each value is a plain string,
// a list of them (key: [a, b], or key: then - a lines), or true, false or a plain decimal (draft:
// true, weight: 10) that reads back as the same text; null, yes, 1e3, 010, another list, a quoted
// string with escapes, a title not a string, or a repeated key leaves it unset. A block of text,
// key: | or key: > (with - or + to drop or keep trailing breaks) then indented lines, reads as YAML
// does: | keeps the line breaks, > folds them to spaces; one as the title, or |2, leaves it unset.
// readMarkdown leaves front matter with `keys` out of the blocks; round-trip toMarkdown writes it.
// A first line +++ (Hugo's TOML) or { (JSON) reads in front-matter-forms.js. Every form drops FORM.

import { FORM, jsonFront, tomlFront } from './front-matter-forms.js';
import { numberText } from './number-text.js';

// Each read below is one walk, as the regexes they replace gave it: /^(?:"([^"\\]*)"|'((?:[^']|'')*)'|([^\s"'[\]{}>|*&!%@`#,?:-]
// (?:[^#]|(?<=\S)#)*?|[-?:][^\s#](?:[^#]|(?<=\S)#)*?))\s*(?:\s#.*)?$/ tried \s* at each place of its lazy part, a square.
const SPACE = /\s/;
const BREAK = /[\n\r\u2028\u2029]/;
const NOT_FIRST = `"'[]{}>|*&!%@\`#,?:-`;
const NOT_STRING = /^(?:~|null|true|false|yes|no|on|off|[-+]?(?:\d[\d_]*(?:\.\d*)?(?:e[-+]?\d+)?|\.\d+|\.inf|\.nan)|0x[\da-f]+|0o[0-7]+)$/i;
const LITERAL = /^(true|false|-?(?:0|[1-9]\d*)(?:\.\d+)?)(?:[ \t]+#.*)?$/;

/** A meta value as front matter writes it and reads it back the same, or undefined: true, false or a plain decimal. */
export function frontLiteral(v) {
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  const text = typeof v === 'number' && !Object.is(v, -0) ? numberText(v) : '';
  return LITERAL.test(text) ? text : undefined;
}

/** Whether text from `at` is blank to its end, or a blank then # and a comment with no line break: \s*(?:\s#.*)?$. */
function blankTail(text, at) {
  let k = at;
  while (k < text.length && SPACE.test(text[k])) k++;
  return k === text.length || (k > at && text[k] === '#' && !BREAK.test(text.slice(k + 1)));
}

/** `text` as a "quoted", 'quoted' or plain string, with any trailing blank or # comment off, or undefined. */
function plain(text) {
  if (text[0] === '"') {
    const close = text.indexOf('"', 1);
    return close > 0 && !text.slice(1, close).includes('\\') && blankTail(text, close + 1) ? { value: text.slice(1, close) } : undefined;
  }
  if (text[0] === "'") {
    let i = 1;
    while (i < text.length && (text[i] !== "'" || text[i + 1] === "'")) i += text[i] === "'" ? 2 : 1;
    return i < text.length && blankTail(text, i + 1) ? { value: text.slice(1, i).replaceAll("''", "'") } : undefined;
  }
  const first = text !== '' && !SPACE.test(text[0]);
  const from = first && !NOT_FIRST.includes(text[0]) ? 1 : first && '-?:'.includes(text[0]) && text.length > 1 && !SPACE.test(text[1]) && text[1] !== '#' ? 2 : 0;
  if (!from) return undefined;
  // The first # after a blank ends the value, and only a comment may follow it; else trailing blanks do.
  let hash = from;
  while (hash < text.length && (text[hash] !== '#' || !SPACE.test(text[hash - 1]))) hash++;
  if (hash < text.length && BREAK.test(text.slice(hash + 1))) return undefined;
  let end = hash;
  while (end > from && SPACE.test(text[end - 1])) end--;
  return { value: text.slice(0, end), bare: true };
}

/** `text` as a plain string, or undefined. */
function scalar(text) {
  const v = plain(text);
  if (!v || (v.bare && (NOT_STRING.test(v.value) || /:\s/.test(v.value)))) return undefined;
  return v.value;
}

/** The block scalar after body[at] with header `head` (| or >, then -, + or nothing), as [text, last line it holds]. */
function blockScalar(body, at, head) {
  let end = at, first = at + 1;
  while (first < body.length && !body[first].trim()) first++;
  const indent = /^ */.exec(body[first] ?? '')[0].length;
  const pad = ' '.repeat(indent);
  while (end + 1 < body.length && (!body[end + 1].trim() || (indent && body[end + 1].startsWith(pad)))) end++;
  const lines = body.slice(at + 1, end + 1).map((l) => (l.trim() ? l.slice(indent) : ''));
  let last = lines.length;
  while (last && !lines[last - 1]) last--;
  let text = '', prev = '', blanks = 0;
  for (const l of lines.slice(0, last)) {
    if (!l) { blanks++; continue; }
    const more = /^[ \t]/.test(l);
    if (head[0] === '|' || !prev) text += '\n'.repeat(blanks + (prev ? 1 : 0));
    else text += prev === 'text' && !more ? (blanks ? '\n'.repeat(blanks) : ' ') : '\n'.repeat(blanks + 1);
    text += l; prev = more ? 'more' : 'text'; blanks = 0;
  }
  const chomp = head[1] === '-' || !last ? '' : head[1] === '+' ? '\n'.repeat(lines.length - last + 1) : '\n';
  return [text + chomp, end];
}

/**
 * `s` cut at each comma outside quotes, as split(/,(?=(?:[^'"]|'(?:[^']|'')*'|"[^"\\]*")*$)/) cuts it: that lookahead
 * read to the end from every comma, a square. One walk back keeps, for the text after each place, whether it closes
 * its quotes when read from outside them, from inside '…', or from inside "…" (where a backslash never closes).
 */
function commaSplit(s) {
  const cuts = [];
  let out = true, single = false, double = false;
  for (let i = s.length - 1; i >= 0; i--) {
    const c = s[i];
    if (c === ',' && out) cuts.push(i);
    [out, single, double] = [c === "'" ? single : c === '"' ? double : out, c === "'" ? out : single, c === '"' ? out : c === '\\' ? false : double];
  }
  const items = [];
  let from = 0;
  for (let k = cuts.length - 1; k >= 0; k--) items.push(s.slice(from, cuts[k])), (from = cuts[k] + 1);
  items.push(s.slice(from));
  return items;
}

/** A flow list [a, 'b, c'] of plain strings as an array, or undefined. An unquoted item holds no [ ] { } , or comment. */
function flow(text) {
  const m = /^\[(.*)\][ \t]*$/.exec(text);
  if (!m || !m[1].trim()) return m ? [] : undefined;
  const items = commaSplit(m[1]).map((s) => s.trim());
  const values = items.map((s) => scalar(s));
  return values.every((v, i) => v !== undefined && (/^['"]/.test(items[i]) || (v === items[i] && !/[[\]{},]/.test(v)))) ? values : undefined;
}

/** A key line, key: or key: value, as [line, key, value?] the way /^([A-Za-z_][\w-]*):(?:[ \t]+(.*))?$/ reads it, or null. */
function keyLine(line) {
  const key = /^[A-Za-z_][\w-]*:/.exec(line);
  if (!key) return null;
  const rest = line.slice(key[0].length);
  if (!rest) return [line, key[0].slice(0, -1), undefined];
  return (rest[0] === ' ' || rest[0] === '\t') && !BREAK.test(rest) ? [line, key[0].slice(0, -1), rest.replace(/^[ \t]+/, '')] : null;
}

/** `text`'s front matter as { lines, body?, keys? }: lines 0 when it opens with none. */
export function frontMatter(text) {
  const lines = text.split('\n');
  if (/^\+\+\+[ \t]*\r?$/.test(lines[0])) return tomlFront(lines);
  if (/^\{[ \t]*\r?$/.test(lines[0])) return jsonFront(text);
  if (!/^---[ \t]*\r?$/.test(lines[0])) return { lines: 0 };
  const end = lines.findIndex((l, i) => i > 0 && /^---[ \t]*\r?$/.test(l));
  if (end < 0) return { lines: 0 };
  const found = { lines: end + 1, body: lines.slice(end + 1).join('\n') };
  const keys = [], seen = new Set();
  const body = lines.slice(1, end).map((l) => l.replace(/\r$/, ''));
  for (let i = 0; i < body.length; i++) {
    const line = body[i];
    if (!line.trim() || /^#/.test(line)) continue;
    const m = keyLine(line);
    if (!m || seen.has(m[1])) return found;
    const raw = m[2]?.trim();
    const lit = raw && LITERAL.exec(raw);
    const block = /^[|>][-+]?$/.test(raw ?? '') && blockScalar(body, i, raw);
    if (block && m[1] === 'title') return found;
    if (block) [, i] = block;
    let value = block ? block[0] : !raw ? undefined : lit ? JSON.parse(lit[1]) : raw.startsWith('[') ? flow(raw) : scalar(raw);
    if (!raw) for (value = []; /^[ \t]*-[ \t]/.test(body[i + 1] ?? ''); i++) value.push(scalar(body[i + 1].replace(/^[ \t]*-[ \t]+/, '')));
    if (lit && frontLiteral(value) !== lit[1]) return found; // 1.0 or a number past exact: it would not read back as written
    if (value === undefined || (m[1] === 'title' && typeof value !== 'string') || (Array.isArray(value) && ((!raw && !value.length) || value.includes(undefined)))) return found;
    keys.push([m[1], value]), seen.add(m[1]);
  }
  return { ...found, keys: Object.fromEntries(keys.filter(([k]) => k !== FORM)) };
}
