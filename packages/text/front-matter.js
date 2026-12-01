// SPDX-License-Identifier: Apache-2.0
// Front matter: a first line ---, key: value lines, then a line ---. `lines` counts all of them, so
// notices can point at the note's own lines. `keys` is set only when each value is a plain string;
// a number, true, null, a list, a quoted string with escapes, or a repeated key leaves it unset.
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
  for (const raw of lines.slice(1, end)) {
    const line = raw.replace(/\r$/, '');
    if (!line.trim() || /^#/.test(line)) continue;
    const m = /^([A-Za-z_][\w-]*):[ \t]+(.*)$/.exec(line);
    const v = m && PLAIN.exec(m[2]);
    if (!v || keys.some(([k]) => k === m[1])) return found;
    const value = v[1] ?? v[2]?.replaceAll("''", "'") ?? v[3] ?? v[4];
    if (v[3] !== undefined || v[4] !== undefined ? NOT_STRING.test(value) || /:\s/.test(value) : false) return found;
    keys.push([m[1], value]);
  }
  return { ...found, keys: Object.fromEntries(keys) };
}
