// SPDX-License-Identifier: Apache-2.0
// Hugo's other two front matter forms: TOML between +++ lines, and one JSON object at the top.
// Each reads into the same { lines, body, keys } the --- form gives. A value is a string, a number,
// true or false, or a flat list of those; a TOML date stays its text. A [table]'s keys, a dotted
// key and a JSON object's keys are flattened to table.key, so [params] x = 1 is meta 'params.x'.
// `keys` also holds FORM_KEY, 'toml' or 'json': round-trip toMarkdown reads it to write the same
// form back, and nothing else reads it. Anything else in a +++ block (a multi-line string, an inline
// table, [[array]], a repeated key) leaves `keys` unset, as an unreadable --- block does; a first
// line { that is not JSON up to its matching } on a line's end is not front matter at all.

/** The meta key that names a doc's front matter form, 'toml' or 'json'; absent is the --- form. */
export const FORM_KEY = '$frontMatter';

const KEY_PATH = /^[\w-]+(?:\.[\w-]+)*$/;
const END = /(?=[ \t\n,\]#]|$)/.source;
const DATE = new RegExp(`^(?:\\d{4}-\\d{2}-\\d{2}(?:[Tt ]\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?(?:[Zz]|[-+]\\d{2}:\\d{2})?)?|\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?)${END}`);
const NUMBER = new RegExp(`^[-+]?(?:0|[1-9](?:_?\\d)*)(?:\\.\\d(?:_?\\d)*)?(?:[eE][-+]?\\d(?:_?\\d)*)?${END}`);
const BOOL = new RegExp(`^(?:true|false)${END}`);
const BASIC = /^"((?:[^"\\\x00-\x08\x0a-\x1f\x7f]|\\[btnfr"\\]|\\u[\da-fA-F]{4}|\\U[\da-fA-F]{8})*)"/;
const ESCAPES = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', '"': '"', '\\': '\\' };
const LITERAL_OK = /^[^'\x00-\x08\x0a-\x1f\x7f]*$/;

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const scalarOk = (v) => typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v) && !Object.is(v, -0) && (!Number.isInteger(v) || Number.isSafeInteger(v)));
const valueOk = (v) => scalarOk(v) || (Array.isArray(v) && v.every(scalarOk));

/** One TOML string, number, boolean or date at s[at], as [value, next], or undefined. */
function tomlScalar(s, at) {
  const rest = s.slice(at);
  let m;
  if (rest.startsWith('"""') || rest.startsWith("'''")) return undefined;
  if ((m = BASIC.exec(rest))) {
    try {
      return [m[1].replace(/\\(?:u([\da-fA-F]{4})|U([\da-fA-F]{8})|(.))/g, (_, u, U, c) => (c ? ESCAPES[c] : String.fromCodePoint(parseInt(u ?? U, 16)))), at + m[0].length];
    } catch {
      return undefined; // a code point past U+10FFFF
    }
  }
  if ((m = /^'([^'\n]*)'/.exec(rest))) return [m[1], at + m[0].length];
  if ((m = BOOL.exec(rest))) return [m[0] === 'true', at + m[0].length];
  if ((m = DATE.exec(rest))) return [m[0], at + m[0].length];
  if ((m = NUMBER.exec(rest))) {
    const n = Number(m[0].replaceAll('_', ''));
    return scalarOk(n) ? [n, at + m[0].length] : undefined;
  }
  return undefined;
}

/** The index after spaces, line breaks and comments from s[at]. */
function skip(s, at) {
  const re = /(?:[ \t\n]|#[^\n]*)*/y;
  re.lastIndex = at;
  re.exec(s);
  return re.lastIndex;
}

/** A TOML value at s[at], a scalar or a flat [list] that may span lines, as [value, next], or undefined. */
function tomlValue(s, at) {
  if (s[at] !== '[') return tomlScalar(s, at);
  const items = [];
  for (at++; ; ) {
    at = skip(s, at);
    if (s[at] === ']') return [items, at + 1];
    const item = tomlScalar(s, at);
    if (!item) return undefined;
    items.push(item[0]);
    at = skip(s, item[1]);
    if (s[at] === ',') at++;
    else if (s[at] !== ']') return undefined;
  }
}

/** TOML `src`'s keys as [flat key, value] entries, or undefined. */
function tomlEntries(src) {
  const entries = [];
  const tables = new Set();
  let table = '';
  for (let at = 0; at < src.length; ) {
    const nl = src.indexOf('\n', at);
    const lineEnd = nl < 0 ? src.length : nl;
    const line = src.slice(at, lineEnd);
    const head = /^[ \t]*\[[ \t]*([\w-]+(?:\.[\w-]+)*)[ \t]*\][ \t]*(?:#.*)?$/.exec(line);
    if (/^[ \t]*(?:#.*)?$/.test(line) || head) {
      if (head && tables.has(head[1])) return undefined;
      if (head) tables.add((table = head[1]));
      at = lineEnd + 1;
      continue;
    }
    const m = /^[ \t]*([\w-]+(?:\.[\w-]+)*)[ \t]*=[ \t]*/.exec(line);
    const value = m && tomlValue(src, at + m[0].length);
    if (!value) return undefined;
    const end = /[ \t]*(?:#[^\n]*)?(?:\n|$)/y;
    end.lastIndex = value[1];
    if (!end.exec(src)) return undefined;
    at = end.lastIndex;
    entries.push([table ? `${table}.${m[1]}` : m[1], value[0]]);
  }
  return entries;
}

/** A JSON object's keys flattened onto `out` as [flat key, value], or false when a key is not a plain name. */
function flatten(obj, prefix, out) {
  for (const [k, v] of Object.entries(obj)) {
    if (!/^[\w-]+$/.test(k)) return false;
    if (!isMap(v)) out.push([prefix + k, v]);
    else if (!flatten(v, `${prefix}${k}.`, out)) return false;
  }
  return true;
}

/** `entries` as front matter keys with FORM_KEY `form`, or undefined: a repeated key, a key that is also a table, a value meta cannot hold, a title not a string. */
function keysOf(entries, form) {
  if (!entries) return undefined;
  const names = entries.map(([k]) => k);
  if (new Set(names).size < names.length || names.some((k) => names.some((o) => o.startsWith(`${k}.`)))) return undefined;
  if (entries.some(([k, v]) => !valueOk(v) || (k === 'title' && typeof v !== 'string'))) return undefined;
  return Object.fromEntries([...entries, [FORM_KEY, form]]);
}

/** `lines`' +++ TOML front matter as { lines, body?, keys? }: lines 0 when it has no closing +++. */
export function tomlFrontMatter(lines) {
  const end = lines.findIndex((l, i) => i > 0 && /^\+\+\+[ \t]*\r?$/.test(l));
  if (end < 0) return { lines: 0 };
  const found = { lines: end + 1, body: lines.slice(end + 1).join('\n') };
  const keys = keysOf(tomlEntries(lines.slice(1, end).map((l) => l.replace(/\r$/, '')).join('\n')), 'toml');
  return keys ? { ...found, keys } : found;
}

/** `text`'s leading JSON object as { lines, body?, keys? }: lines 0 when it is not JSON closing at a line's end. */
export function jsonFrontMatter(text) {
  let depth = 0;
  let close = -1;
  for (let i = 0, inString = false; i < text.length && close < 0; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{' || c === '[') depth++;
    else if ((c === '}' || c === ']') && --depth === 0) close = i;
  }
  const nl = close < 0 ? -1 : text.indexOf('\n', close);
  if (close < 0 || text.slice(close + 1, nl < 0 ? text.length : nl).trim()) return { lines: 0 };
  let obj;
  try {
    obj = JSON.parse(text.slice(0, close + 1));
  } catch {
    return { lines: 0 };
  }
  const found = { lines: text.slice(0, close).split('\n').length, body: nl < 0 ? '' : text.slice(nl + 1) };
  const entries = [];
  const keys = isMap(obj) && flatten(obj, '', entries) ? keysOf(entries, 'json') : undefined;
  return keys ? { ...found, keys } : found;
}

const tomlText = (v) => (typeof v === 'string' ? (LITERAL_OK.test(v) ? `'${v}'` : JSON.stringify(v).replaceAll('\x7f', '\\u007f')) : Array.isArray(v) ? `[${v.map(tomlText).join(', ')}]` : String(v));
const pointer = (k) => k.replaceAll('~', '~0').replaceAll('/', '~1');

/**
 * A doc's title and meta as `form` ('toml' or 'json') front matter, { text, lost }, read back the
 * same by tomlFrontMatter or jsonFrontMatter. A flat key a.b is written in table [a] or object "a".
 * A title not a string, a meta title, a value not a string, number, boolean or flat list of them,
 * a key not a name, and a.b beside a meta a are left out and listed in `lost`.
 */
export function formFrontMatter(doc, form) {
  const lost = [];
  const entries = [];
  const drop = (path) => lost.push({ path, id: null, type: null, reason: 'front_matter' });
  if (Object.hasOwn(doc, 'title')) (typeof doc.title === 'string' ? entries.push(['title', doc.title]) : drop('/title'));
  for (const [k, v] of Object.entries(doc.meta)) {
    if (k === FORM_KEY) continue;
    if (k === 'title' || !KEY_PATH.test(k) || !valueOk(v)) drop(`/meta/${pointer(k)}`);
    else entries.push([k, v]);
  }
  const kept = [];
  for (const [k, v] of entries) {
    if (entries.some(([o]) => k.startsWith(`${o}.`))) drop(`/meta/${pointer(k)}`);
    else kept.push([k, v]);
  }
  if (!kept.length) return { text: '', lost };
  if (form === 'json') {
    const root = Object.create(null);
    for (const [k, v] of kept) {
      const parts = k.split('.');
      const at = parts.slice(0, -1).reduce((o, p) => (o[p] ??= Object.create(null)), root);
      at[parts.at(-1)] = v;
    }
    return { text: `${JSON.stringify(root, null, 2)}\n`, lost };
  }
  const lines = kept.filter(([k]) => !k.includes('.')).map(([k, v]) => `${k} = ${tomlText(v)}`);
  const tables = new Map();
  for (const [k, v] of kept) {
    const dot = k.lastIndexOf('.');
    if (dot < 0) continue;
    const name = k.slice(0, dot);
    if (!tables.has(name)) tables.set(name, []);
    tables.get(name).push(`${k.slice(dot + 1)} = ${tomlText(v)}`);
  }
  for (const [name, rows] of tables) lines.push(`[${name}]`, ...rows);
  return { text: `+++\n${lines.join('\n')}\n+++\n`, lost };
}
