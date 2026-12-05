// SPDX-License-Identifier: Apache-2.0
// lint's list-lead-in rule: a list, checklist or table with no sentence before it that says what it is, as style
// guides ask ("You need the following:"). A heading followed straight by bullets gives no context, and a
// screen reader reads the list with nothing before it. Off unless portable-doc.json sets lint.listLeadIn.

import { toPlainText } from '@portable-doc/text';
import { isHeading } from './block-walk.js';
import { links } from './link-list.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// A paragraph with no words and no link, as empty-paragraph reads one: nothing stands between the blocks.
const isEmptyParagraph = (b) => b.type === 'paragraph' && toPlainText([b]).trim() === '' && !links([b]).length;

const LISTS = new Set(['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'numbered_list', 'ordered-list']);
const isListOrTable = (b) => LISTS.has(b.type) || b.type === 'table';
// A list in these is a shape of its own: a callout's, a table cell's, a step's, or a sub-list under a list item.
const HOLDERS = new Set(['callout', 'table', 'steps', ...LISTS]);
// Docs that are lists by nature.
const EXEMPT_KINDS = new Set(['reference', 'glossary']);

const nameOf = (b) => (b.type === 'table' ? 'table' : b.task === true ? 'checklist' : b.ordered === true || b.type === 'numbered_list' || b.type === 'ordered-list' ? 'numbered list' : 'bullet list');

/**
 * list-lead-in, when `on` (portable-doc.json lint.listLeadIn): each list, checklist or table that is the first block
 * under a heading, or follows another list or table, with only empty paragraphs between, in document order. The doc's
 * first block, a list in a callout, step, table or list item, and a doc whose `meta`.kind is reference or glossary give
 * none. `byPath` maps each block's pointer to the block, nested ones too, in document order.
 */
export function listLeadInProblems(byPath, on, meta, show = String) {
  if (on !== true || (isMap(meta) && EXEMPT_KINDS.has(meta.kind))) return [];
  const before = new Map(); // each list's pointer to the last block in it that was not an empty paragraph
  const out = [];
  for (const [path, b] of byPath) {
    const parent = path.slice(0, path.lastIndexOf('/'));
    const prev = before.get(parent);
    if (!isEmptyParagraph(b)) before.set(parent, b);
    if (!prev || !isListOrTable(b)) continue;
    let held = false;
    for (let p = parent; p.includes('/') && !held; p = p.slice(0, p.lastIndexOf('/'))) held = HOLDERS.has(byPath.get(p)?.type);
    if (held) continue;
    const what = nameOf(b);
    if (isHeading(prev)) {
      const words = toPlainText([prev]).trim();
      out.push({ rule: 'list-lead-in', path, message: `the ${what} comes straight after the heading${words ? ` "${show(words)}"` : ''}; write a sentence before it that says what it lists` });
    } else if (isListOrTable(prev)) {
      out.push({ rule: 'list-lead-in', path, message: `the ${what} comes straight after a ${nameOf(prev)}; write a sentence between them that says what this one lists` });
    }
  }
  return out;
}
