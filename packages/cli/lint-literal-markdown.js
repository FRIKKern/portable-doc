// SPDX-License-Identifier: Apache-2.0
// lint's literal-markdown rule: a paragraph whose text still holds Markdown that was pasted as plain
// text (**bold**, __bold__, [words](https://…), lines starting "# ", "- ", "* " or "1. "), and lint --fix
// reading that text with the Markdown importer (readMarkdown, on one work meter per pass) into real marks,
// headings, lists and links. No file or process access, as lint-core.js has none.

import { meterFor, readMarkdown, toPlainText } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { wordCount } from './doc-stats.js';
import { isCode } from './lint-terms.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// Each pattern stops at the first character that could end it, so a run is scanned once: linear in the text.
const STRONG = /\*\*\S(?:[^*\n]*\S)?\*\*|(?<![\p{L}\p{N}_])__\S(?:[^_\n]*\S)?__(?![\p{L}\p{N}_])/u;
// Its words and address hold no bracket, so each [ and each ]( starts a scan that the next one ends.
const LINK = /\[([^[\]\n]+)\]\(https?:\/\/[^\s()[\]]+\)/gu;
const WORDY = /[\p{L}\p{N}]/u;
// The first [words](https://…) in `value` whose words hold a letter or digit.
const linkIn = (value) => {
  for (const m of value.matchAll(LINK)) if (WORDY.test(m[1])) return m;
  return null;
};
const HEADING_LINE = /^#{1,6}[ \t]+\S/;
const MARKED_LINE = /^(?:#{1,6}|[-*]|\d{1,9}\.)[ \t]+\S/;
const BREAKS = new Set(['break', 'hardBreak']);
const SAMPLE = 40;

// A paragraph's inline nodes: its content, or its text as one run.
const inlineOf = (b) => (Array.isArray(b.content) ? b.content : typeof b.text === 'string' ? [{ type: 'text', value: b.text }] : []);
const plainRun = (n) => isMap(n) && n.type === 'text' && typeof n.value === 'string';

/** What in paragraph `b` reads as Markdown typed as text, the first match; null when nothing does. Code runs never count. */
function found(b) {
  let lines = '';
  let marked = 0;
  for (const n of inlineOf(b)) {
    if (!isMap(n)) continue;
    if (BREAKS.has(n.type)) lines += '\n';
    else if (plainRun(n) && !isCode(n)) {
      const hit = STRONG.exec(n.value) ?? linkIn(n.value);
      if (hit) return hit[0];
      lines += n.value;
    } else lines += 'x';
  }
  for (const line of lines.split('\n')) {
    if (HEADING_LINE.test(line)) return line;
    if (MARKED_LINE.test(line) && ++marked === 2) return line;
  }
  return null;
}

/**
 * What lint --fix makes of paragraph `b`: { blocks } read from its text as Markdown on `meter`, the first
 * block with the paragraph's id, or { why } it is left. The text must be plain runs; the blocks must
 * validate, keep every word, and hold no Markdown the rule would find again, so a second fix finds nothing.
 */
function readBack(b, meter) {
  const nodes = inlineOf(b);
  if (!nodes.every((n) => (plainRun(n) && !(Array.isArray(n.marks) && n.marks.length)) || (isMap(n) && BREAKS.has(n.type)))) return { why: 'it holds marks, links or other inline nodes already' };
  const text = nodes.map((n) => (plainRun(n) ? n.value : '\n')).join('');
  const read = readMarkdown(text, meter);
  if (read.notices.length) return { why: `the Markdown reader notes ${read.notices[0].code ?? 'a problem'}` };
  const blocks = read.blocks;
  if (!blocks.length || blocks.some((x) => x.type === 'footnote')) return { why: 'read as Markdown it is no blocks or a footnote' };
  // Plain text gives a link as "words (address)": the text's links are counted the same way.
  if (wordCount(toPlainText(blocks)) !== wordCount(text.replace(/\]\((https?:\/\/[^\s()[\]]+)\)/g, '] ($1)'))) return { why: 'read as Markdown it would lose words' };
  if (!validate({ blocks }).ok) return { why: 'read as Markdown it would not validate' };
  let again = false;
  eachBlock(blocks, (x) => void (x.type === 'paragraph' && found(x) && (again = true)));
  if (again) return { why: 'read as Markdown it still shows Markdown' };
  if (b.id !== undefined) blocks[0] = { ...blocks[0], id: b.id };
  return { blocks };
}

// Each paragraph that holds Markdown typed as text: { b, path, hit }.
function pasted(blocks) {
  const out = [];
  eachBlock(blocks, (b, path) => {
    const hit = b.type === 'paragraph' ? found(b) : null;
    if (hit !== null) out.push({ b, path, hit });
  });
  return out;
}

/** literal-markdown's problems: each paragraph whose text holds Markdown typed as text, with what lint --fix makes of it or why it leaves it. */
export function literalMarkdownProblems(blocks, show = String) {
  const meter = meterFor();
  return pasted(blocks).map(({ b, path, hit }) => {
    const { why } = readBack(b, meter);
    const sample = hit.length > SAMPLE ? `${hit.slice(0, SAMPLE)}…` : hit;
    const fix = why ? `lint --fix leaves it, as ${why}; fix it by hand` : 'lint --fix reads it as Markdown';
    return { rule: 'literal-markdown', path, message: `the paragraph shows Markdown as typed ("${show(sample)}"), so readers see the marks; ${fix}` };
  });
}

// The blocks of `{ blocks }` that `path` names the list of, and the index in it; null when that is no list.
function holder(blocks, path) {
  const steps = path.split('/').slice(1).map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
  let node = { blocks };
  for (const step of steps.slice(0, -1)) node = isMap(node) || Array.isArray(node) ? node[step] : undefined;
  const index = Number(steps.at(-1));
  return Array.isArray(node) && Number.isInteger(index) ? { list: node, index } : null;
}

/**
 * literal-markdown's fix, in place: each such paragraph that reads back (readBack) is replaced by its blocks,
 * last first so each path is the doc's as given: { rule, path, message: 'Markdown text -> list' }.
 */
export function fixLiteralMarkdown(blocks) {
  const meter = meterFor();
  const fixes = [];
  for (const { b, path } of pasted(blocks).reverse()) {
    const place = holder(blocks, path);
    const read = place && place.list[place.index] === b ? readBack(b, meter) : { why: 'not in a list' };
    if (read.why) continue;
    place.list.splice(place.index, 1);
    read.blocks.forEach((x, i) => place.list.splice(place.index + i, 0, x));
    fixes.push({ rule: 'literal-markdown', path, message: `Markdown text -> ${read.blocks.map((x) => x.type).join(', ')}` });
  }
  return fixes.reverse();
}
