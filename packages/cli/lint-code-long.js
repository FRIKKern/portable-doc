// SPDX-License-Identifier: Apache-2.0
// code-long: a code block or terminal block of more lines than readers take in, a whole config or source
// file pasted in, which readers scroll past and which goes stale against the real file. Off until
// lint.codeLong is true. No file or process access, as lint-core.js has none.

/** The most lines a code or terminal block may hold before code-long flags it, unless told otherwise. */
export const MAX_CODE_LINES = 60;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// A block's or inline node's text, wherever it sits: a string, or inline nodes' values.
const textOf = (v) => (typeof v === 'string' ? v : Array.isArray(v) ? v.map((n) => (isMap(n) ? textOf(n.value ?? n.text ?? n.children ?? n.content) : '')).join('') : '');
const sourceOf = (b) => textOf([b.value, b.code, b.content, b.text].find((v) => typeof v === 'string' || Array.isArray(v)));
// How many lines `text` holds: one closing line break opens no line.
const linesOf = (text) => (text === '' ? 0 : text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').length);
const langOf = (b) => [b.lang, b.language].find((v) => typeof v === 'string' && v.trim() !== '')?.trim();
// The nearest of `path`'s ancestors' paths in `paths`, or undefined.
function ancestorIn(path, paths) {
  for (let cut = path.lastIndexOf('/'); cut > 0; cut = path.lastIndexOf('/', cut - 1)) if (paths.has(path.slice(0, cut))) return path.slice(0, cut);
  return undefined;
}

/**
 * code-long: each code block and terminal block under `byPath` (path to block) of more than `maxLines` lines,
 * named with its count and language. A terminal counts its own text and the lines of the code and paragraphs in
 * it, and the code in it is not named apart. A block inside an expandable (already folded) or with meta.full
 * true (a deliberate full listing) is left alone. None unless `on` is true.
 */
export function codeLongProblems(byPath, on, maxLines = MAX_CODE_LINES, show = String) {
  if (on !== true) return [];
  const folded = new Set();
  const terminals = new Map();
  for (const [path, b] of byPath) {
    if (b.type === 'expandable') folded.add(path);
    else if (b.type === 'terminal') terminals.set(path, { lines: linesOf(sourceOf(b)), lang: undefined });
    else if (b.type === 'code' || b.type === 'paragraph') {
      const t = terminals.get(ancestorIn(path, terminals) ?? '');
      if (!t) continue;
      t.lines += linesOf(sourceOf(b));
      if (b.type === 'code') t.lang ??= langOf(b);
    }
  }
  const out = [];
  for (const [path, b] of byPath) {
    const terminal = terminals.get(path);
    if (!terminal && (b.type !== 'code' || ancestorIn(path, terminals) !== undefined)) continue;
    if ((isMap(b.meta) && b.meta.full === true) || ancestorIn(path, folded) !== undefined) continue;
    const lines = terminal ? terminal.lines : linesOf(sourceOf(b));
    if (lines <= maxLines) continue;
    const lang = terminal ? terminal.lang : langOf(b);
    out.push({ rule: 'code-long', path, message: `the ${terminal ? 'terminal' : 'code'} block (${lang ? show(lang) : 'no language'}) has ${lines} lines, more than ${maxLines}, so readers scroll past it and it goes stale against the real file; show a shorter excerpt and link to the full file, fold it in an expandable, or set meta.full true for a deliberate full listing` });
  }
  return out;
}
