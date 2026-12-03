// SPDX-License-Identifier: Apache-2.0
// fromPlainText: a plain .txt note as a doc. It reads the common shapes, the ones toPlainText writes
// and people type, and nothing else:
//   Title                    a line followed by a line of only = (level 1) or only - (level 2),
//   =====                    the underline at least half the line's width, is a heading
//   - item, * item           a list item; 1. item and 1) item an ordered one, numbered from the first;
//   1. item                  an item indented past the list's first is nested under the item before
//     - nested               (one level: a deeper one joins that level); an indented line after an
//                            item is more of its text, unless it is code
//       code                 a block indented four spaces or a tab (past a list's own indent),
//                            where no paragraph is open, is code, less those four columns
//   words                    everything else: paragraphs split on blank lines, soft wraps joined by
//   more words               a space
// Marks, links and addresses stay text as typed. Every line is charged to the import's work meter
// (import-work.js) before it is read; where the work passes the budget, that line and the rest are
// one plain paragraph, whitespace collapsed, with the budget's notice.

import { budgetNotice, meterFor } from './import-work.js';

const BLANK = /^[ \t]*$/;
const UNDERLINE = /^[ \t]{0,3}(=+|-+)[ \t]*$/;
const ITEM = /^([ \t]*)(?:([-*])|(\d{1,9})[.)])[ \t]+(?=\S)/;

const t = (value) => [{ type: 'text', value }];
// A new list; an ordered one numbered from `num` when that is not 1.
const newList = (ordered, num) => ({ type: 'list', ordered, items: [], ...(ordered && Number(num) !== 1 ? { start: Number(num) } : {}) });
// A line's indent in columns, a tab to the next stop of 4, and where its text starts.
function indentOf(line) {
  let col = 0;
  let i = 0;
  for (; i < line.length && (line[i] === ' ' || line[i] === '\t'); i++) col = line[i] === '\t' ? col + 4 - (col % 4) : col + 1;
  return { col, at: i };
}
// `line` less its first `n` columns of indent.
function dedent(line, n) {
  let col = 0;
  let i = 0;
  while (i < line.length && col < n && (line[i] === ' ' || line[i] === '\t')) col = line[i++] === '\t' ? col + 4 - (col % 4) : col + 1;
  return line.slice(i);
}

/**
 * A plain text note as { doc, notices }: the doc { blocks } as read by the rules above. `limits`
 * are the import's (importLimits), or the meter of an import already under way. Never throws.
 */
export function fromPlainText(text, limits) {
  const meter = meterFor(limits);
  const lines = (typeof text === 'string' ? text : '').replace(/\r\n?/g, '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  const blocks = [];
  const notices = [];
  let para = null; // the open paragraph's lines
  let code = null; // the open code block's lines, blank ones kept until more code follows
  let list = null; // { block, base: its first item's indent, nested: { block, col } | null, top, last: { ref } items }
  let blank = false; // the line before was blank

  const closeList = () => {
    if (list) blocks.push(list.block);
    list = null;
  };
  const closePara = () => {
    if (para) blocks.push({ type: 'paragraph', content: t(para.join(' ')) });
    para = null;
  };
  const closeCode = () => {
    if (code) {
      while (code.at(-1) === '') code.pop();
      blocks.push({ type: 'code', value: code.join('\n') });
    }
    code = null;
  };
  const close = () => (closePara(), closeCode(), closeList());
  // Words added to an item, its inline array or, once it holds a nested list, its content.
  const more = (item, words) => {
    const content = Array.isArray(item.ref) ? item.ref : item.ref.content;
    content[0].value += ` ${words}`;
  };
  const addItem = (m, line, col) => {
    const ordered = m[3] !== undefined;
    const words = line.slice(m[0].length).trim();
    if (list && col > list.base) {
      // Nested under the last top-level item.
      if (!list.nested) {
        const nest = newList(ordered, m[3]);
        const top = list.block.items.at(-1);
        const content = Array.isArray(top) ? top : top.content;
        list.block.items[list.block.items.length - 1] = { content, children: [nest] };
        list.top = { ref: list.block.items.at(-1) };
        list.nested = { block: nest, col };
      }
      const item = t(words);
      list.nested.block.items.push(item);
      list.last = { ref: item };
      return;
    }
    if (!list || list.block.ordered !== ordered) {
      close();
      list = { block: newList(ordered, m[3]), base: col, nested: null };
    }
    const item = t(words);
    list.block.items.push(item);
    list.nested = null;
    list.top = list.last = { ref: item };
  };

  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    if (!meter.spend(2 + line.length)) {
      close();
      const rest = lines.slice(n).join('\n').replace(/\s+/g, ' ').trim();
      if (rest) blocks.push({ type: 'paragraph', content: t(rest) });
      notices.push(budgetNotice(meter, `/blocks/${rest ? blocks.length - 1 : blocks.length}`, n + 1, lines.length - n));
      return { doc: { blocks }, notices };
    }
    if (BLANK.test(line)) {
      closePara();
      if (code) code.push('');
      blank = true;
      continue;
    }
    const { col, at } = indentOf(line);
    const after = blank;
    blank = false;
    if (code) {
      if (col >= 4) {
        code.push(dedent(line, 4));
        continue;
      }
      closeCode();
    }
    const under = UNDERLINE.exec(line);
    if (under && para) {
      const words = para.at(-1);
      meter.spend(words.length);
      if (under[1].length * 2 >= [...words].length) {
        para.pop();
        if (!para.length) para = null;
        closePara();
        blocks.push({ type: 'heading', level: under[1][0] === '=' ? 1 : 2, content: t(words) });
        continue;
      }
    }
    const m = ITEM.exec(line);
    if (m && (list || col < 4)) {
      closePara();
      addItem(m, line, col);
      continue;
    }
    if (list && (col > list.base || !after) && !(after && col >= list.base + 4)) {
      // More words of the last nested item when indented past its marker, else of the top-level one.
      more(list.nested && col > list.nested.col ? list.last : list.top, line.slice(at).trimEnd());
      continue;
    }
    closeList();
    if (!para && col >= 4) {
      code = [dedent(line, 4)];
      continue;
    }
    (para ??= []).push(line.slice(at).trimEnd());
  }
  close();
  return { doc: { blocks }, notices };
}
