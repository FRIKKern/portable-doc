// SPDX-License-Identifier: Apache-2.0
// `portable-doc new --like`: another doc's outline as a fresh doc to fill in: its headings, its toc,
// and its callouts and checklists with their words emptied to a placeholder; every block a new id.

import { toPlainText } from '@portable-doc/text';
import { eachBlock, isHeading, levelOf } from './commands/outline.js';
import { fillIds } from './commands/ids.js';

export const CALLOUT_PLACEHOLDER = 'Write this note.';
export const ITEM_PLACEHOLDER = 'Write this step.';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (value) => (value === '' ? [] : [{ type: 'text', value }]);
const plain = (b) => toPlainText([b]).trim();

/** A block's or list item's own inline words: its content, else its text string, else none. */
function inlineOf(item) {
  if (typeof item === 'string' || typeof item === 'number') return text(String(item));
  if (Array.isArray(item)) return item;
  if (!isMap(item)) return [];
  if (Array.isArray(item.content)) return item.content;
  return typeof item.text === 'string' ? text(item.text) : [];
}

const pick = (b, keys) => Object.fromEntries(keys.filter((k) => b[k] !== undefined).map((k) => [k, b[k]]));

/**
 * A doc shaped like `doc`, { title, blocks }, or null when it has no headings. Each heading, nested
 * ones too, in order, at the top level with its level and text (one reading the source's title reads
 * `title` instead); each toc (its depth and numbering, not its stored items); each callout (its tone
 * and title) and each checklist (one open item per source item) with placeholder words. With
 * `keepText` paragraphs come too, and callouts and checklist items keep their words. Every other
 * block, meta and every id is left out; then each block gets a new id, as `portable-doc ids` gives.
 */
export function like(doc, { title, keepText = false } = {}) {
  const source = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const own = isMap(doc) && typeof doc.title === 'string' ? doc.title : 'Untitled';
  const named = title ?? own;
  const blocks = [];
  let headings = 0;
  eachBlock(source, (b) => {
    if (isHeading(b)) {
      const words = plain(b);
      headings++;
      blocks.push({ type: 'heading', level: levelOf(b), content: text(words === own.trim() ? named : words) });
    } else if (b.type === 'toc') blocks.push({ type: 'toc', ...pick(b, ['depth', 'numbered']) });
    else if (b.type === 'callout') {
      const words = keepText ? inlineOf(b) : [];
      blocks.push({ type: 'callout', ...pick(b, ['tone', 'title']), content: words.length ? words : text(CALLOUT_PLACEHOLDER) });
    } else if (b.task === true && Array.isArray(b.items)) {
      const items = b.items.map((item) => {
        const words = keepText ? inlineOf(item) : [];
        return { checked: false, content: words.length ? words : text(ITEM_PLACEHOLDER) };
      });
      blocks.push({ type: 'list', ordered: false, task: true, items: items.length ? items : [{ checked: false, content: text(ITEM_PLACEHOLDER) }] });
    } else if (keepText && b.type === 'paragraph' && plain(b) !== '') blocks.push({ type: 'paragraph', content: inlineOf(b) });
  });
  if (!headings) return null;
  const made = { title: named, blocks };
  fillIds(made);
  return made;
}
