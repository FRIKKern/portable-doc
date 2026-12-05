// SPDX-License-Identifier: Apache-2.0
// list-sequence: a bullet list whose items read as steps in order ("First, ...", "Then, ...", "Finally, ...", or in a
// tutorial or how-to every item opening on a step verb), so the order is hidden from readers and screen readers;
// --fix makes it a numbered list. Off until lint.listSequence is true. No file or process access, as lint-core.js has none.

import { toPlainText } from '@portable-doc/text';
import { eachBlock } from './block-walk.js';

/** The verbs a step opens on, lower case: an item of a tutorial or how-to opening on one reads as an instruction. */
export const STEP_VERBS = new Set(['add', 'apply', 'build', 'change', 'check', 'choose', 'click', 'clone', 'close', 'configure', 'confirm', 'connect', 'copy', 'create', 'delete', 'deploy', 'disable', 'download', 'drag', 'edit', 'enable', 'enter', 'export', 'extract', 'fill', 'go', 'import', 'insert', 'install', 'launch', 'log', 'move', 'navigate', 'open', 'paste', 'press', 'pull', 'push', 'remove', 'rename', 'replace', 'restart', 'run', 'save', 'select', 'set', 'start', 'stop', 'submit', 'tap', 'type', 'unzip', 'update', 'upgrade', 'upload', 'verify', 'wait']);
// A word at an item's start that says where it falls in an order; followed by a space, a mark or nothing.
const SEQUENCE = /^(first(?:ly)?|second(?:ly)?|third(?:ly)?|then|next|after that|finally|lastly)(?=[\s,:;]|$)/i;
// The same word with the comma or colon that sets it off: only order, so --fix takes it out.
const MARKER = /^(?:first(?:ly)?|second(?:ly)?|third(?:ly)?|then|next|after that|finally|lastly)\s*[,:]\s*/i;
const BULLETS = new Set(['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list']);
const HOW_TO = new Set(['tutorial', 'how-to']);

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// A list item's inline nodes: its own list of them, its content, or its text (or the string it is).
const inlineOf = (item) => (Array.isArray(item) ? item : isMap(item) ? (Array.isArray(item.content) ? item.content : typeof item.text === 'string' ? [{ type: 'text', value: item.text }] : []) : typeof item === 'string' ? [{ type: 'text', value: item }] : []);
const textOf = (item) => toPlainText([{ type: 'paragraph', content: inlineOf(item) }]).trim();

// Each bullet list of three or more items that reads as steps, checklists left alone: { b, path, words }, words the order words found.
function sequences(blocks, meta) {
  const howTo = isMap(meta) && typeof meta.kind === 'string' && HOW_TO.has(meta.kind.trim().toLowerCase());
  const out = [];
  eachBlock(blocks, (b, path) => {
    if (!BULLETS.has(b.type) || b.ordered === true || b.task === true || !Array.isArray(b.items) || b.items.length < 3) return;
    if (b.items.some((item) => isMap(item) && typeof item.checked === 'boolean')) return;
    const texts = b.items.map(textOf);
    const words = texts.map((t) => SEQUENCE.exec(t)?.[1]).filter(Boolean);
    const verbs = howTo && texts.every((t) => STEP_VERBS.has(/^\p{L}+/u.exec(t)?.[0].toLowerCase()));
    if (words.length >= 2 || verbs) out.push({ b, path, words });
  });
  return out;
}

/** list-sequence's problems: each bullet list of three or more items, not a checklist, of which two or more open on an order word, or (meta.kind tutorial or how-to) all on a step verb. None unless `on` is true. */
export function listSequenceProblems(blocks, on, meta, show = String) {
  if (on !== true) return [];
  return sequences(blocks, meta).map(({ path, words }) => ({
    rule: 'list-sequence',
    path,
    message: `the bullet list reads as steps in order (${words.length ? words.map((w) => `"${show(w)}"`).join(', ') : 'each item an instruction'}), which bullets hide from readers and screen readers; make it a numbered list or a steps block`,
  }));
}

// Takes a leading order word set off by a comma or colon ("First, ", "Then: ") out of the text node `node`, the next letter
// raised to a capital when the word was one; true when the node is left empty.
function unmark(node) {
  const cut = MARKER.exec(node.value);
  if (!cut) return false;
  const rest = node.value.slice(cut[0].length);
  node.value = /^\p{Lu}/u.test(cut[0]) ? rest.replace(/^\p{Ll}/u, (c) => c.toUpperCase()) : rest;
  return node.value === '';
}

// Takes the order word off the start of `item`, marks and nested blocks kept: the item, a new string when it is one.
function unmarkItem(item) {
  if (typeof item === 'string') {
    const node = { value: item };
    unmark(node);
    return node.value;
  }
  if (isMap(item) && !Array.isArray(item.content) && typeof item.text === 'string') {
    const node = { value: item.text };
    unmark(node);
    item.text = node.value;
    return item;
  }
  const nodes = Array.isArray(item) ? item : isMap(item) && Array.isArray(item.content) ? item.content : null;
  const first = nodes?.[0];
  if (isMap(first) && first.type === 'text' && typeof first.value === 'string' && unmark(first)) {
    nodes.shift();
    const next = nodes[0];
    if (isMap(next) && next.type === 'text' && typeof next.value === 'string') next.value = next.value.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
  }
  return item;
}

/** list-sequence's fix, in place: each such list becomes a numbered list at the same path, its items, nesting, marks and id kept, a leading "First, " or "Then, " taken out: { rule, path, message: 'bullet list -> numbered list' }. None unless `on` is true. */
export function fixListSequences(blocks, on, meta) {
  if (on !== true) return [];
  return sequences(blocks, meta).map(({ b, path }) => {
    if (b.type === 'list') b.ordered = true;
    else b.type = 'numbered_list';
    b.items = b.items.map(unmarkItem);
    return { rule: 'list-sequence', path, message: 'bullet list -> numbered list' };
  });
}
