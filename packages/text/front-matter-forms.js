// SPDX-License-Identifier: Apache-2.0
// Hugo's two other front matter forms, read and written. TOML: a first line +++, key = value lines
// and [table] headers (a table's keys flattened to table.key), then a line +++. JSON: a first line
// {, then one object up to its matching }. Each reads to the { lines, body, keys } the --- form
// gives, with FORM in keys, so round-trip toMarkdown writes the note back in its own form.

import { numberText } from './number-text.js';

/** The meta key that names a doc's front matter form, 'toml' or 'json': the writer reads it, and every reader drops it from the note. */
export const FORM = 'frontMatterForm';

const DECIMAL = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;
// A TOML date, date-time or time, kept as its text.
const DATE = /^(?:\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})?)?|\d{2}:\d{2}:\d{2}(?:\.\d+)?)/;
const BARE = /^[A-Za-z0-9_-]+$/;
const UNESCAPE = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', '"': '"', '\\': '\\' };
const ESCAPE = { '"': '\\"', '\\': '\\\\', '\b': '\\b', '\t': '\\t', '\n': '\\n', '\f': '\\f', '\r': '\\r', '\x7f': '\\u007f' };

/** A number as plain decimal text that reads back as the same number, or undefined. */
function decimal(v) {
  const text = typeof v === 'number' && !Object.is(v, -0) ? numberText(v) : '';
  return DECIMAL.test(text) ? text : undefined;
}

/** A "basic" TOML string opening at text[i], as [value, end], or undefined. */
function basicString(text, i) {
  if (text.startsWith('"""', i)) return undefined;
  let out = '';
  for (let j = i + 1; j < text.length; j++) {
    if (text[j] === '"') return [out, j + 1];
    if (text[j] !== '\\') { out += text[j]; continue; }
    const e = text[++j];
    if (UNESCAPE[e] !== undefined) { out += UNESCAPE[e]; continue; }
    const hex = (e === 'u' && /^[\da-fA-F]{4}/.exec(text.slice(j + 1))) || (e === 'U' && /^[\da-fA-F]{8}/.exec(text.slice(j + 1)));
    const cp = hex ? parseInt(hex[0], 16) : -1;
    if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return undefined;
    out += String.fromCodePoint(cp);
    j += hex[0].length;
  }
  return undefined;
}

/** One TOML value at text[i] as [value, end], or undefined: a string, a plain decimal, true, false, a date as its text, or (outside a list) a list of those. */
function tomlValue(text, i, inList = false) {
  if (text[i] === '"') return basicString(text, i);
  if (text[i] === "'") {
    const m = text.startsWith("'''", i) ? null : /^'([^'\n]*)'/.exec(text.slice(i));
    return m ? [m[1], i + m[0].length] : undefined;
  }
  if (text[i] === '[') {
    if (inList) return undefined;
    const list = [];
    for (let j = i + 1; ;) {
      j += /^[ \t]*/.exec(text.slice(j))[0].length;
      if (text[j] === ']') return [list, j + 1];
      const item = tomlValue(text, j, true);
      if (!item) return undefined;
      list.push(item[0]);
      j = item[1] + /^[ \t]*/.exec(text.slice(item[1]))[0].length;
      if (text[j] === ',') j++;
      else if (text[j] !== ']') return undefined;
    }
  }
  const date = DATE.exec(text.slice(i));
  if (date && !/^[^\s,\]#]/.test(text.slice(i + date[0].length))) return [date[0], i + date[0].length];
  const word = /^[^\s,\]#]+/.exec(text.slice(i))?.[0];
  if (word === 'true' || word === 'false') return [word === 'true', i + word.length];
  return word && decimal(Number(word)) === word ? [Number(word), i + word.length] : undefined;
}

/** TOML front matter, `lines` the note's lines with lines[0] the opening +++: { lines, body?, keys? } as frontMatter gives. */
export function tomlFront(lines) {
  const end = lines.findIndex((l, i) => i > 0 && /^\+\+\+[ \t]*\r?$/.test(l));
  if (end < 0) return { lines: 0 };
  const found = { lines: end + 1, body: lines.slice(end + 1).join('\n') };
  // [table, key, value] for each key line. A key holds no dot and a table comes once, so table.key is new
  // exactly when the key is new to its table: each table checks its own short names, and table.key is
  // built only once the whole block has read, so a long table name is not hashed again for every key.
  const rows = [];
  const tables = new Set();
  let table = '';
  let names = new Set();
  for (const raw of lines.slice(1, end)) {
    const line = raw.replace(/\r$/, '').trim();
    if (!line || line.startsWith('#')) continue;
    const head = /^\[([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)\][ \t]*(?:#.*)?$/.exec(line);
    if (head) {
      if (tables.has(head[1])) return found;
      tables.add(head[1]);
      table = `${head[1]}.`;
      names = new Set();
      continue;
    }
    const m = /^([A-Za-z0-9_-]+)[ \t]*=[ \t]*/.exec(line);
    const read = m && tomlValue(line, m[0].length);
    if (!read || !/^[ \t]*(?:#.*)?$/.test(line.slice(read[1]))) return found;
    if (names.has(m[1]) || (table === '' && m[1] === 'title' && typeof read[0] !== 'string')) return found;
    names.add(m[1]);
    rows.push([table, m[1], read[0]]);
  }
  const keys = rows.filter(([t, k]) => t !== '' || k !== FORM).map(([t, k, v]) => [t + k, v]);
  return { ...found, keys: { ...Object.fromEntries(keys), [FORM]: 'toml' } };
}

const flat = (v) => typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v) && !Object.is(v, -0));

/** JSON front matter, `text` opening with a line {: the object up to its matching } (the rest of that line blank), as frontMatter gives. Flat values only: a string, number, true, false or a list of those. */
export function jsonFront(text) {
  let depth = 0;
  let inString = false;
  let close = -1;
  for (let i = 0; i < text.length && close < 0; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && !--depth) close = i;
  }
  if (close < 0) return { lines: 0 };
  const after = text.indexOf('\n', close);
  if (!/^[ \t]*\r?$/.test(after < 0 ? text.slice(close + 1) : text.slice(close + 1, after))) return { lines: 0 };
  const head = after < 0 ? text : text.slice(0, after);
  const found = { lines: head.split('\n').length, body: after < 0 ? '' : text.slice(after + 1) };
  let object;
  try {
    object = JSON.parse(head);
  } catch {
    return found;
  }
  const keys = Object.entries(object).filter(([k]) => k !== FORM);
  if (!keys.every(([k, v]) => (k === 'title' ? typeof v === 'string' : flat(v) || (Array.isArray(v) && v.every(flat))))) return found;
  return { ...found, keys: { ...Object.fromEntries(keys), [FORM]: 'json' } };
}

const tomlString = (v) => `"${v.replace(/["\\\x00-\x1f\x7f]/g, (c) => ESCAPE[c] ?? JSON.stringify(c).slice(1, -1))}"`;

/** A value as TOML text that reads back the same, or undefined. A string that reads as a date is written bare, as Hugo writes dates. */
function tomlText(v, inList = false) {
  if (typeof v === 'string') return DATE.exec(v)?.[0] === v ? v : tomlString(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return decimal(v);
  if (inList || !Array.isArray(v)) return undefined;
  const items = v.map((item) => tomlText(item, true));
  return items.includes(undefined) ? undefined : `[${items.join(', ')}]`;
}

/** [key, text] pairs as a +++ block: plain keys first, then each table.key under its [table] header. */
function tomlBlock(pairs) {
  const top = [];
  const tables = new Map();
  for (const [key, text] of pairs) {
    const dot = key.lastIndexOf('.');
    if (dot < 0) {
      top.push(`${key} = ${text}`);
      continue;
    }
    // One list per table, pushed to: copying it for each key would square a table's key count.
    const name = key.slice(0, dot);
    const rows = tables.get(name);
    const row = `${key.slice(dot + 1)} = ${text}`;
    if (rows) rows.push(row);
    else tables.set(name, [row]);
  }
  return `+++\n${[...top, ...[...tables].flatMap(([name, rows]) => [`[${name}]`, ...rows])].map((row) => `${row}\n`).join('')}+++\n`;
}

const jsonText = (v) => (flat(v) ? JSON.stringify(v) : Array.isArray(v) && v.every(flat) ? `[${v.map((item) => JSON.stringify(item)).join(', ')}]` : undefined);

/**
 * The writers round-trip toMarkdown picks by a doc's meta FORM. `value(key, v, isMeta)` is the
 * value's text, or undefined when the form cannot hold it (the title must be a string);
 * `block(pairs)` the front matter from [key, text] pairs.
 */
export const FORMS = {
  toml: {
    value: (key, v, isMeta) => (key.split('.').every((s) => BARE.test(s)) && (isMeta || typeof v === 'string') ? tomlText(v) : undefined),
    block: tomlBlock,
  },
  json: {
    value: (key, v, isMeta) => (isMeta || typeof v === 'string' ? jsonText(v) : undefined),
    block: (pairs) => `{\n${pairs.map(([key, text]) => `  ${JSON.stringify(key)}: ${text}`).join(',\n')}${pairs.length ? '\n' : ''}}\n`,
  },
};
