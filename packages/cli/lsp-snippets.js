// SPDX-License-Identifier: Apache-2.0
// Block snippets for `portable-doc lsp`: at a new element of a blocks array (a doc's blocks, a callout's
// slots.body, a tab's blocks, a list item's children), one completion per common block type. Each is the
// type's `portable-doc types <type> --example` block with the fields worth typing added as tab stops,
// checked by validate with its placeholders filled, and laid out as format writes it.

import { validate } from '@portable-doc/validate';
import { laidWith } from './format-indent.js';
import { scan } from './lsp-complete.js';
import { lineStarts, offsetAt, positionAt } from './lsp-text.js';
import { example } from './type-example.js';

const SNIPPET = 15; // CompletionItemKind.Snippet
const SNIPPET_FORMAT = 2; // InsertTextFormat.Snippet
const AS_IS = 1; // InsertTextMode.asIs: the lines come indented already
const TONES = ['info', 'success', 'warning', 'danger', 'neutral'];
const STOP = Symbol('tab stop');

// A tab stop: a placeholder string, a placeholder number, or one of a few choices.
const text = (value) => ({ [STOP]: 'text', value });
const number = (value) => ({ [STOP]: 'number', value });
const choice = (values) => ({ [STOP]: 'choice', value: values[0], values });

// label, the type its example comes from, and the fields added to that example.
const SHAPES = [
  ['paragraph', 'paragraph', () => ({ text: text('Text') })],
  ['heading', 'heading', () => ({ level: number(2), text: text('Heading') })],
  ['list', 'list', () => ({ items: [text('Item')] })],
  ['checklist', 'list', () => ({ task: true, items: [{ text: text('Task'), checked: false }] })],
  ['callout', 'callout', () => ({ tone: choice(TONES), text: text('Text') })],
  ['code', 'code', () => ({ lang: text('js'), code: text('code') })],
  ['table', 'table', () => ({ head: [text('Heading')], rows: [[text('Cell')]] })],
  ['image', 'image', () => ({ src: text('./image.png'), alt: text('What the image shows') })],
  ['figure', 'figure', () => ({ child: { ...example('image').block, src: text('./image.png'), alt: text('What the image shows') }, caption: text('Caption') })],
  ['toc', 'toc', () => ({})],
  ['divider', 'divider', () => ({})],
];

/** `value` with each tab stop swapped by `swap(stop)`. */
function each(value, swap) {
  if (value && typeof value === 'object' && Object.hasOwn(value, STOP)) return swap(value);
  if (Array.isArray(value)) return value.map((v) => each(v, swap));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, each(v, swap)]));
  return value;
}

/** The block laid out as format writes it, each tab stop a numbered LSP snippet placeholder in reading order. */
function snippetOf(block) {
  const stops = [];
  const marked = each(block, (stop) => (stops.push(stop), `@stop-${stops.length}@`));
  const escaped = laidWith(marked, '  ').trimEnd().replace(/[\\$]/g, '\\$&');
  return escaped.replace(/"@stop-(\d+)@"/g, (_, n) => {
    const stop = stops[n - 1];
    if (stop[STOP] === 'number') return `\${${n}:${stop.value}}`;
    if (stop[STOP] === 'choice') return `"\${${n}|${stop.values.join(',')}|}"`;
    return `"\${${n}:${stop.value.replace(/[\\$}]/g, '\\$&')}}"`;
  });
}

let built;
/** The snippets, built once: each from its type's example, kept only when validate passes it filled. */
export function blockSnippets() {
  built ??= SHAPES.flatMap(([label, type, fields]) => {
    const base = example(type)?.block;
    if (!base) return [];
    const block = { ...base, ...fields() };
    if (!validate({ blocks: [each(block, (stop) => stop.value)] }).ok) return [];
    return [{ label, type, snippet: snippetOf(block) }];
  });
  return built;
}

const BLOCK_ARRAY = /"(?:blocks|body|children)"\s*:\s*$/;

/** Whether the array opening at `at` holds blocks: a doc that is an array, or the value of a blocks, body or children key. */
const blockArray = (text, at, depth) => text[at] === '[' && (depth === 0 || BLOCK_ARRAY.test(text.slice(Math.max(0, at - 200), at)));

/** The block snippets at `position`, at a new element of a blocks array (or in a `{}` just typed there); else null. */
export function snippetCompletion(text, position) {
  const starts = lineStarts(text);
  const offset = offsetAt(text, starts, position);
  const { open, string } = scan(text, offset);
  if (string !== null || !open.length) return null;
  let from;
  let to = offset;
  const word = /[[,]\s*([A-Za-z-]*)$/.exec(text.slice(open.at(-1), offset));
  if (blockArray(text, open.at(-1), open.length - 1) && word) from = offset - word[1].length;
  else if (text[open.at(-1)] === '{' && open.length >= 2 && blockArray(text, open.at(-2), open.length - 2)) {
    // A `{` just typed (its `}` maybe closed by the editor) on this line, nothing in it yet.
    const brace = open.at(-1);
    if (!/^\s*$/.test(text.slice(brace + 1, offset)) || !/[[,]\s*$/.test(text.slice(open.at(-2), brace))) return null;
    if (positionAt(starts, brace).line !== position.line) return null;
    from = brace;
    const close = /[ \t]*\}/y;
    close.lastIndex = offset;
    if (close.test(text)) to = close.lastIndex;
  } else return null;
  const line = positionAt(starts, from).line;
  const indent = /^[ \t]*/.exec(text.slice(starts[line]))[0];
  const range = { start: positionAt(starts, from), end: positionAt(starts, to) };
  const items = blockSnippets().map(({ label, type, snippet }, i) => ({
    label,
    kind: SNIPPET,
    detail: label === type ? `${type} block` : `${type} block, as a ${label}`,
    sortText: `snippet-${String(i).padStart(2, '0')}`,
    filterText: label,
    insertTextFormat: SNIPPET_FORMAT,
    insertTextMode: AS_IS,
    textEdit: { range, newText: snippet.replace(/\n/g, `\n${indent}`) },
  }));
  return { isIncomplete: false, items };
}
