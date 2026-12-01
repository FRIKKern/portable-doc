// SPDX-License-Identifier: Apache-2.0
// Front matter: a first line ---, key: value lines, then a line ---. `lines` counts all of them, so
// notices can point at the note's own lines. `keys` is set only when each value is a plain string
// or a list of them, flow ([a, b]) or block (- a lines); a number, true, null, another list, a
// quoted string with escapes, a list title, or a repeated key leaves it unset.
// readMarkdown leaves front matter with `keys` out of the blocks; round-trip toMarkdown writes it.

const PLAIN = /^(?:"([^"\\]*)"|'((?:[^']|'')*)'|([^\s"'[\]{}>|*&!%@`#,?:-](?:[^#]|(?<=\S)#)*?|[-?:][^\s#](?:[^#]|(?<=\S)#)*?))\s*(?:\s#.*)?$/;
const NOT_STRING = /^(?:~|null|true|false|yes|no|on|off|[-+]?(?:\d[\d_]*(?:\.\d*)?(?:e[-+]?\d+)?|\.\d+|\.inf|\.nan)|0x[\da-f]+|0o[0-7]+)$/i;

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
    const m = /^([A-Za-z_][\w-]*):(?:[ \t]+(.*)|[ \t]*)$/.exec(line);
    if (!m || keys.some(([k]) => k === m[1])) return found;
    let value;
    if (m[2] === undefined || m[2] === '') {
      // A block list: the key alone, then `- item` lines with one indent.
      const items = [];
      for (let indent; i + 1 < body.length && /^[ \t]*-[ \t]/.test(body[i + 1]); i++) {
        const [, pad, item] = /^([ \t]*)-[ \t]+(.*)$/.exec(body[i + 1]);
        if ((indent ??= pad) !== pad) return found;
        items.push(scalar(item));
      }
      value = items.length ? items : undefined;
    } else value = /^\[/.test(m[2]) ? flowList(m[2]) : scalar(m[2]);
    if (value === undefined || (Array.isArray(value) && (m[1] === 'title' || value.includes(undefined)))) return found;
    keys.push([m[1], value]);
  }
  return { ...found, keys: Object.fromEntries(keys) };
}

/** A plain or quoted YAML string as itself; undefined for any other value. */
function scalar(text) {
  const v = PLAIN.exec(text);
  if (!v) return undefined;
  const value = v[1] ?? v[2]?.replaceAll("''", "'") ?? v[3] ?? v[4];
  return v[3] !== undefined || v[4] !== undefined ? (NOT_STRING.test(value) || /:\s/.test(value) ? undefined : value) : value;
}

/** `[a, 'b, c']` as its strings; undefined when an item is not one or the list does not close. */
function flowList(text) {
  const inner = /^\[(.*)\](?:[ \t]+#.*)?[ \t]*$/.exec(text)?.[1];
  if (inner === undefined || !inner.trim()) return inner === undefined ? undefined : [];
  const items = [];
  const item = /[ \t]*("[^"\\]*"|'(?:[^']|'')*'|[^\s,"'[\]{}#][^,[\]{}#]*?)[ \t]*(,|$)/y;
  for (let m; (m = item.exec(inner)); ) {
    items.push(/^["']/.test(m[1]) || !/:$/.test(m[1]) ? scalar(m[1]) : undefined);
    if (!m[2]) return item.lastIndex === inner.length && !items.includes(undefined) ? items : undefined;
  }
  return undefined;
}
