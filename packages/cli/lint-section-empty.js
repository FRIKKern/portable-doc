// SPDX-License-Identifier: Apache-2.0
// lint's section-empty rule: a heading with nothing of its own before the next heading of the same or a higher
// level, left from an outline or a removed paragraph, so a reader lands on an empty section from the contents.
// The section is cut as the section tool cuts it: the blocks after the heading in its own list. A heading whose
// subsections hold words is fine; one whose subsections are all empty too is named once, at the top.

import { toPlainText } from '@portable-doc/text';
import { isHeading, levelOf } from './block-walk.js';
import { links } from './link-list.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// A paragraph with no words and no link, as empty-paragraph reads one (lint-core.js isEmptyParagraph).
const isEmptyParagraph = (b) => b.type === 'paragraph' && toPlainText([b]).trim() === '' && !links([b]).length;

/**
 * section-empty, when `on` (portable-doc.json lint.sectionEmpty, which the strict profile sets): each heading whose
 * section holds no block but headings and empty paragraphs, the topmost of such a run only, in document order.
 * `byPath` maps each block's pointer to the block, nested ones too, in document order. A doc whose `meta`.kind is
 * index holds contents only and gives none.
 */
export function sectionEmptyProblems(byPath, on, meta, show = String) {
  if (on !== true || (isMap(meta) && meta.kind === 'index')) return [];
  // Each list's blocks in order, by the list's pointer: a section never reaches past its own list.
  const lists = new Map();
  const seq = new Map();
  for (const [path, b] of byPath) {
    seq.set(path, seq.size);
    const parent = path.slice(0, path.lastIndexOf('/'));
    if (!lists.has(parent)) lists.set(parent, []);
    lists.get(parent).push({ b, path });
  }
  const found = [];
  for (const list of lists.values()) {
    const open = []; // the headings whose sections the scan is in, as { level, empty }
    for (const [i, { b, path }] of list.entries()) {
      if (!isHeading(b)) continue;
      const level = levelOf(b);
      while (open.length && open.at(-1).level >= level) open.pop();
      let subs = 0;
      let empty = true;
      // Each block is scanned by at most one open heading of each level, so this stays linear in the list.
      for (let k = i + 1; k < list.length; k++) {
        const next = list[k].b;
        if (isHeading(next)) {
          if (levelOf(next) <= level) break;
          subs++;
        } else if (!isEmptyParagraph(next)) {
          empty = false;
          break;
        }
      }
      if (empty && !open.some((h) => h.empty)) {
        const words = toPlainText([b]).trim();
        const named = words === '' ? `the h${level} heading` : `the h${level} heading "${show(words)}"`;
        const under = subs === 0 ? '' : `, nor ${subs === 1 ? 'does the subheading' : `do the ${subs} subheadings`} under it`;
        found.push({ path, message: `${named} has nothing under it before the next heading${under}; write the section or remove the heading` });
      }
      open.push({ level, empty });
    }
  }
  return found.sort((x, y) => seq.get(x.path) - seq.get(y.path)).map((p) => ({ rule: 'section-empty', ...p }));
}
