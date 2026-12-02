// SPDX-License-Identifier: Apache-2.0
// Front matter: a first line ---, key: value lines, then a line ---. `lines` counts all of them, so
// notices can point at the note's own lines. `keys` is set only when each value is a plain string,
// a list of them (key: [a, b], or key: then - a lines), or true, false or a plain decimal (draft:
// true, weight: 10) that reads back as the same text; null, yes, 1e3, 010, another list, a quoted
// string with escapes, a title not a string, or a repeated key leaves it unset. A block of text,
// key: | or key: > (with - or + to drop or keep trailing breaks) then indented lines, reads as YAML
// does: | keeps the line breaks, > folds them to spaces; one as the title, or |2, leaves it unset.
// readMarkdown leaves front matter with `keys` out of the blocks; round-trip toMarkdown writes it.
// Hugo's other two forms read to the same { lines, body, keys }: TOML between +++ lines (key =
// value, basic and literal strings, integers, floats, true, false, dates kept as their text, inline
// arrays of those, [table] headers flattened to table.key), and one JSON object opening the text
// whose values are flat (a string, true, false, a number or an array of those). Their keys add
// FORM_KEY, 'toml' or 'json', which round-trip toMarkdown reads to write the same form back; a
// FORM_KEY in the front matter itself is ignored. A leading { that is not JSON is no front matter.

import { numberText } from './number-text.js';

const PLAIN = /^(?:"([^"\\]*)"|'((?:[^']|'')*)'|([^\s"'[\]{}>|*&!%@`#,?:-](?:[^#]|(?<=\S)#)*?|[-?:][^\s#](?:[^#]|(?<=\S)#)*?))\s*(?:\s#.*)?$/;
const NOT_STRING = /^(?:~|null|true|false|yes|no|on|off|[-+]?(?:\d[\d_]*(?:\.\d*)?(?:e[-+]?\d+)?|\.\d+|\.inf|\.nan)|0x[\da-f]+|0o[0-7]+)$/i;
/** The meta key that remembers a note's front matter form, 'toml' or 'json'; readers drop it from the text. */
export const FORM_KEY = 'frontMatterForm';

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

const FENCE = { yaml: /^---[ \t]*\r?$/, toml: /^\+\+\+[ \t]*\r?$/ };

/** `text`'s front matter as { lines, body?, keys? }: lines 0 when it opens with none. */
export function frontMatter(text) {
  const lines = text.split('\n');
  if (text.startsWith('{')) return jsonFront(text, lines);
  const form = FENCE.yaml.test(lines[0]) ? 'yaml' : FENCE.toml.test(lines[0]) ? 'toml' : '';
  const end = form ? lines.findIndex((l, i) => i > 0 && FENCE[form].test(l)) : -1;
  if (end < 0) return { lines: 0 };
  const found = { lines: end + 1, body: lines.slice(end + 1).join('\n') };
  const body = lines.slice(1, end).map((l) => l.replace(/\r$/, ''));
  const keys = form === 'yaml' ? yamlKeys(body) : tomlKeys(body);
  return keys ? { ...found, keys: withForm(keys, form) } : found;
}

/** `keys` without a FORM_KEY of its own, and with `form` there when it is not YAML. */
function withForm(keys, form) {
  const { [FORM_KEY]: _, ...rest } = keys;
  return form === 'yaml' ? rest : { ...rest, [FORM_KEY]: form };
}

/** The YAML-style key: value lines as keys, or undefined. */
function yamlKeys(body) {
  const keys = [];
  for (let i = 0; i < body.length; i++) {
    const line = body[i];
    if (!line.trim() || /^#/.test(line)) continue;
    const m = /^([A-Za-z_][\w-]*):(?:[ \t]+(.*))?$/.exec(line);
    if (!m || keys.some(([k]) => k === m[1])) return undefined;
    const raw = m[2]?.trim();
    const lit = raw && LITERAL.exec(raw);
    const block = /^[|>][-+]?$/.test(raw ?? '') && blockScalar(body, i, raw);
    if (block && m[1] === 'title') return undefined;
    if (block) [, i] = block;
    let value = block ? block[0] : !raw ? undefined : lit ? JSON.parse(lit[1]) : raw.startsWith('[') ? flow(raw) : scalar(raw);
    if (!raw) for (value = []; /^[ \t]*-[ \t]/.test(body[i + 1] ?? ''); i++) value.push(scalar(body[i + 1].replace(/^[ \t]*-[ \t]+/, '')));
    if (lit && frontLiteral(value) !== lit[1]) return undefined; // 1.0 or a number past exact: it would not read back as written
    if (value === undefined || (m[1] === 'title' && typeof value !== 'string') || (Array.isArray(value) && ((!raw && !value.length) || value.includes(undefined)))) return undefined;
    keys.push([m[1], value]);
  }
  return Object.fromEntries(keys);
}

// TOML: a bare key, dotted or not; a date, date-time or time, kept as its text; a decimal number.
const TOML_KEY = /^([\w-]+(?:[ \t]*\.[ \t]*[\w-]+)*)/;
const TOML_DATE = /^(?:\d{4}-\d\d-\d\d(?:[Tt ]\d\d:\d\d:\d\d(?:\.\d+)?(?:[Zz]|[-+]\d\d:\d\d)?)?|\d\d:\d\d:\d\d(?:\.\d+)?)(?![\w:.+-])/;
const TOML_NUMBER = /^[-+]?(?:0|[1-9](?:_?\d)*)(\.\d(?:_?\d)*)?([eE][-+]?\d(?:_?\d)*)?(?![\w.:+-])/;
const TOML_BASIC = /^"((?:[^"\\\x00-\x08\x0a-\x1f\x7f]|\\(?:[btnfr"\\]|u[\da-fA-F]{4}|U[\da-fA-F]{8}))*)"/;
const TOML_LITERAL = /^'([^'\x00-\x08\x0a-\x1f\x7f]*)'/;
const ESCAPES = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', '"': '"', '\\': '\\' };

/** The TOML scalar at the start of `s` as [value, length], or undefined. */
function tomlScalar(s) {
  let m = TOML_BASIC.exec(s);
  if (m) {
    try {
      return [m[1].replace(/\\(?:u([\da-fA-F]{4})|U([\da-fA-F]{8})|(.))/g, (_, u, U, c) => (c ? ESCAPES[c] : String.fromCodePoint(parseInt(u ?? U, 16)))), m[0].length];
    } catch {
      return undefined; // \U past U+10FFFF
    }
  }
  if ((m = TOML_LITERAL.exec(s))) return [m[1], m[0].length];
  if ((m = /^(true|false)(?![\w-])/.exec(s))) return [m[1] === 'true', m[0].length];
  if ((m = TOML_DATE.exec(s))) return [m[0], m[0].length];
  if (!(m = TOML_NUMBER.exec(s))) return undefined;
  const n = Number(m[0].replaceAll('_', ''));
  return Number.isFinite(n) && (m[1] || m[2] || Number.isSafeInteger(n)) ? [n, m[0].length] : undefined;
}

/** A TOML value line's value: a scalar or an inline array of them, then nothing but a comment; else undefined. */
export function tomlValue(s) {
  let value, at;
  if (s.startsWith('[')) {
    value = [];
    at = 1;
    for (;;) {
      at += /^[ \t]*/.exec(s.slice(at))[0].length;
      if (s[at] === ']') break;
      const item = tomlScalar(s.slice(at));
      if (!item) return undefined;
      value.push(item[0]);
      at += item[1];
      at += /^[ \t]*/.exec(s.slice(at))[0].length;
      if (s[at] === ',') at++;
      else if (s[at] !== ']') return undefined;
    }
    at++;
  } else {
    const item = tomlScalar(s);
    if (!item) return undefined;
    [value, at] = item;
  }
  return /^[ \t]*(?:#.*)?$/.test(s.slice(at)) ? value : undefined;
}

/** The TOML lines as keys, a table's keys as table.key, or undefined. */
function tomlKeys(body) {
  const keys = new Map();
  const tables = new Set();
  let table = '';
  for (const raw of body) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const head = /^\[[ \t]*([\w-]+(?:[ \t]*\.[ \t]*[\w-]+)*)[ \t]*\][ \t]*(?:#.*)?$/.exec(line);
    if (head) {
      table = `${head[1].replace(/[ \t]/g, '')}.`;
      if (tables.has(table)) return undefined;
      tables.add(table);
      continue;
    }
    const k = TOML_KEY.exec(line);
    const eq = k && /^[ \t]*=[ \t]*/.exec(line.slice(k[0].length));
    const key = k && table + k[1].replace(/[ \t]/g, '');
    const value = eq ? tomlValue(line.slice(k[0].length + eq[0].length)) : undefined;
    if (value === undefined || keys.has(key) || (key === 'title' && typeof value !== 'string')) return undefined;
    keys.set(key, value);
  }
  return Object.fromEntries(keys);
}

/** A flat front matter value: a string, true, false, a finite number, or an array of those. */
const flatValue = (v) => ['string', 'boolean'].includes(typeof v) || (typeof v === 'number' && Number.isFinite(v));

/** Front matter as one JSON object opening `text` up to its matching } at a line's end; else lines 0. */
function jsonFront(text, lines) {
  let depth = 0, inString = false, escaped = false, end = -1;
  for (let i = 0; i < text.length && end < 0; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{' || c === '[') depth++;
    else if ((c === '}' || c === ']') && --depth === 0) end = i;
  }
  if (end < 0 || !/^[ \t]*\r?(?:\n|$)/.test(text.slice(end + 1))) return { lines: 0 };
  let value;
  try {
    value = JSON.parse(text.slice(0, end + 1));
  } catch {
    return { lines: 0 };
  }
  const count = text.slice(0, end + 1).split('\n').length;
  const found = { lines: count, body: lines.slice(count).join('\n') };
  const ok = Object.entries(value).every(([k, v]) => (k === 'title' ? typeof v === 'string' : flatValue(v) || (Array.isArray(v) && v.every(flatValue))));
  return ok ? { ...found, keys: withForm(value, 'json') } : found;
}
