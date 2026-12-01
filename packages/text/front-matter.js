// SPDX-License-Identifier: Apache-2.0
// Front matter: a first line ---, key: value lines, then a line ---. `lines` counts all of them, so
// notices can point at the note's own lines. `keys` is set only when each value is a plain string,
// a list of them (key: [a, b], or key: then - a lines), true, false or a plain decimal (10, -1.5);
// null, yes, 0x1f, another list, a quoted string with escapes, a title that is not a string, or a
// repeated key leaves it unset.
// readMarkdown leaves front matter with `keys` out of the blocks; round-trip toMarkdown writes it.

const PLAIN = /^(?:"([^"\\]*)"|'((?:[^']|'')*)'|([^\s"'[\]{}>|*&!%@`#,?:-](?:[^#]|(?<=\S)#)*?|[-?:][^\s#](?:[^#]|(?<=\S)#)*?))\s*(?:\s#.*)?$/;
const NOT_STRING = /^(?:~|null|true|false|yes|no|on|off|[-+]?(?:\d[\d_]*(?:\.\d*)?(?:e[-+]?\d+)?|\.\d+|\.inf|\.nan)|0x[\da-f]+|0o[0-7]+)$/i;
const DECIMAL = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

/** true, false, or a plain decimal that is a safe number, as its JSON value; else undefined. */
export const typed = (raw) => (raw === 'true' ? true : raw === 'false' ? false : DECIMAL.test(raw) && Math.abs(Number(raw)) <= Number.MAX_SAFE_INTEGER ? Number(raw) : undefined);

/** `text` as a plain string, or undefined. */
function scalar(text) {
  const v = PLAIN.exec(text);
  const value = v && (v[1] ?? v[2]?.replaceAll("''", "'") ?? v[3] ?? v[4]);
  if (!v || ((v[3] !== undefined || v[4] !== undefined) && (NOT_STRING.test(value) || /:\s/.test(value)))) return undefined;
  return value;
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
    let value = !raw ? undefined : raw.startsWith('[') ? flow(raw) : (typed(raw) ?? scalar(raw));
    if (!raw) for (value = []; /^[ \t]*-[ \t]/.test(body[i + 1] ?? ''); i++) value.push(scalar(body[i + 1].replace(/^[ \t]*-[ \t]+/, '')));
    if (value === undefined || (m[1] === 'title' && typeof value !== 'string') || (Array.isArray(value) && ((!raw && !value.length) || value.includes(undefined)))) return found;
    keys.push([m[1], value]);
  }
  return { ...found, keys: Object.fromEntries(keys) };
}
