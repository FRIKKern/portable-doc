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

const PLAIN = /^(?:"([^"\\]*)"|'((?:[^']|'')*)'|([^\s"'[\]{}>|*&!%@`#,?:-](?:[^#]|(?<=\S)#)*?|[-?:][^\s#](?:[^#]|(?<=\S)#)*?))\s*(?:\s#.*)?$/;
const NOT_STRING = /^(?:~|null|true|false|yes|no|on|off|[-+]?(?:\d[\d_]*(?:\.\d*)?(?:e[-+]?\d+)?|\.\d+|\.inf|\.nan)|0x[\da-f]+|0o[0-7]+)$/i;
const LITERAL = /^(true|false|-?(?:0|[1-9]\d*)(?:\.\d+)?)(?:[ \t]+#.*)?$/;

/** A meta value as front matter writes it and reads it back the same, or undefined: true, false or a plain decimal. */
export function frontLiteral(v) {
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  const text = typeof v === 'number' && !Object.is(v, -0) ? numberText(v) : '';
  return LITERAL.test(text) ? text : undefined;
}

/** `text` as a plain string, or undefined. */
function scalar(text) {
  const v = PLAIN.exec(text);
  const value = v && (v[1] ?? v[2]?.replaceAll("''", "'") ?? v[3] ?? v[4]);
  if (!v || ((v[3] !== undefined || v[4] !== undefined) && (NOT_STRING.test(value) || /:\s/.test(value)))) return undefined;
  return value;
}

/** The block scalar after body[at] with header `head` (| or >, then -, + or nothing), as [text, last line it holds]. */
function blockScalar(body, at, head) {
  let end = at;
  const indent = /^ */.exec(body.slice(at + 1).find((l) => l.trim()) ?? '')[0].length;
  while (end + 1 < body.length && (!body[end + 1].trim() || (indent && body[end + 1].startsWith(' '.repeat(indent))))) end++;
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

/** A flow list [a, 'b, c'] of plain strings as an array, or undefined. An unquoted item holds no [ ] { } , or comment. */
function flow(text) {
  const m = /^\[(.*)\][ \t]*$/.exec(text);
  if (!m || !m[1].trim()) return m ? [] : undefined;
  const items = m[1].split(/,(?=(?:[^'"]|'(?:[^']|'')*'|"[^"\\]*")*$)/).map((s) => s.trim());
  const values = items.map((s) => scalar(s));
  return values.every((v, i) => v !== undefined && (/^['"]/.test(items[i]) || (v === items[i] && !/[[\]{},]/.test(v)))) ? values : undefined;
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
  const keys = [];
  const body = lines.slice(1, end).map((l) => l.replace(/\r$/, ''));
  for (let i = 0; i < body.length; i++) {
    const line = body[i];
    if (!line.trim() || /^#/.test(line)) continue;
    const m = /^([A-Za-z_][\w-]*):(?:[ \t]+(.*))?$/.exec(line);
    if (!m || keys.some(([k]) => k === m[1])) return found;
    const raw = m[2]?.trim();
    const lit = raw && LITERAL.exec(raw);
    const block = /^[|>][-+]?$/.test(raw ?? '') && blockScalar(body, i, raw);
    if (block && m[1] === 'title') return found;
    if (block) [, i] = block;
    let value = block ? block[0] : !raw ? undefined : lit ? JSON.parse(lit[1]) : raw.startsWith('[') ? flow(raw) : scalar(raw);
    if (!raw) for (value = []; /^[ \t]*-[ \t]/.test(body[i + 1] ?? ''); i++) value.push(scalar(body[i + 1].replace(/^[ \t]*-[ \t]+/, '')));
    if (lit && frontLiteral(value) !== lit[1]) return found; // 1.0 or a number past exact: it would not read back as written
    if (value === undefined || (m[1] === 'title' && typeof value !== 'string') || (Array.isArray(value) && ((!raw && !value.length) || value.includes(undefined)))) return found;
    keys.push([m[1], value]);
  }
  return { ...found, keys: Object.fromEntries(keys.filter(([k]) => k !== FORM)) };
}
