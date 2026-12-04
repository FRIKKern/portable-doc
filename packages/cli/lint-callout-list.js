// SPDX-License-Identifier: Apache-2.0
// lint's callout-empty rule (a callout or expandable whose body has no words) and list-single-item (a
// bullet or numbered list of one item with nothing nested under it) with its --fix. No file or process
// access, as lint-core.js has none.

import { toPlainText } from '@portable-doc/text';
import { eachBlock } from './block-walk.js';
import { links } from './link-list.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
const hasWords = (s) => /[\p{L}\p{N}]/u.test(s);
const nameOf = (v) => (typeof v === 'string' ? v.trim() : '');

// A body of blocks says nothing when it holds no words and no block but paragraphs: an image, a code block
// or a nested callout is something to see.
const silent = (blocks) => blocks.every((x) => isMap(x) && x.type === 'paragraph') && !hasWords(toPlainText(blocks));

/** callout-empty's problems: each callout whose text, content and body blocks hold no words, and each expandable whose blocks hold none; a title or tone alone does not count. */
export function calloutEmptyProblems(blocks, show = String) {
  const out = [];
  eachBlock(blocks, (b, path) => {
    if (b.type === 'callout') {
      const inline = Array.isArray(b.content) ? toPlainText([{ type: 'paragraph', content: b.content }]) : '';
      if (hasWords(nameOf(b.text)) || hasWords(inline) || !silent(list(isMap(b.slots) ? b.slots.body : undefined))) return;
      const title = nameOf(b.title);
      out.push({ rule: 'callout-empty', path, message: `the callout${title ? ` "${show(title)}"` : ''} has no words in its body, so readers see a box that says nothing; write what it tells them or remove it` });
    } else if (b.type === 'expandable') {
      if (!silent([...list(b.blocks), ...list(b.children)])) return;
      const summary = nameOf(b.summary);
      out.push({ rule: 'callout-empty', path, message: `the expandable${summary ? ` "${show(summary)}"` : ''} opens on nothing; write what it holds or remove it` });
    }
  });
  return out;
}

// A paragraph with no words and no link: empty-paragraph's, which its fix removes. Under a list item it is not
// something nested, or the one-item list would only show up once that fix ran, and --fix would not settle.
const blank = (x) => isMap(x) && x.type === 'paragraph' && toPlainText([x]).trim() === '' && !links([x]).length;

const LISTS = new Set(['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'numbered_list', 'ordered-list']);
// A list in these is a shape of its own: a table cell's, a step's, or a sub-list under a list item.
const HOLDERS = new Set(['table', 'steps', ...LISTS]);

// Each list that is one item with nothing under it, not a checklist and not in a holder: { b, path, kind }.
function singles(blocks) {
  const holders = new Set();
  const out = [];
  eachBlock(blocks, (b, path) => {
    let held = false;
    for (let p = path.slice(0, path.lastIndexOf('/')); p.includes('/') && !held; p = p.slice(0, p.lastIndexOf('/'))) held = holders.has(p);
    if (HOLDERS.has(b.type)) holders.add(path);
    if (held || !LISTS.has(b.type) || b.task === true || !Array.isArray(b.items) || b.items.length !== 1) return;
    const item = b.items[0];
    if (isMap(item) && (typeof item.checked === 'boolean' || !list(item.children).every(blank))) return;
    out.push({ b, path, kind: b.ordered === true || b.type === 'numbered_list' || b.type === 'ordered-list' ? 'numbered list' : 'bullet list' });
  });
  return out;
}

/** list-single-item's problems: each bullet or numbered list of one item with nothing nested under it, checklists and lists in a table, a step or a list item left alone. */
export function singleItemProblems(blocks) {
  return singles(blocks).map(({ path, kind }) => ({ rule: 'list-single-item', path, message: `the ${kind} has one item, which reads better as a paragraph; make it one or add items` }));
}

// A list item's inline nodes: its own list of them, its content, or its text (or the string or number it is).
function inlineOf(item) {
  if (Array.isArray(item)) return item;
  if (isMap(item)) return Array.isArray(item.content) ? item.content : typeof item.text === 'string' ? [{ type: 'text', value: item.text }] : [];
  return typeof item === 'string' || typeof item === 'number' ? [{ type: 'text', value: `${item}` }] : [];
}

/** list-single-item's fix, in place: each such list becomes a paragraph of its item's inline nodes, marks kept, at the same path with the list's id: { rule, path, message: 'bullet list -> paragraph' }. */
export function fixSingleItemLists(blocks) {
  return singles(blocks).map(({ b, path, kind }) => {
    const { id } = b;
    const content = inlineOf(b.items[0]);
    for (const key of Object.keys(b)) delete b[key];
    b.type = 'paragraph';
    if (id !== undefined) b.id = id;
    b.content = content;
    return { rule: 'list-single-item', path, message: `${kind} -> paragraph` };
  });
}
