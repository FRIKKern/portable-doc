// SPDX-License-Identifier: Apache-2.0
// A README's folded part, <details><summary>…</summary> … </details>, as an expandable block: the
// summary's words its `summary`, <details open> gives `open: true`, and the Markdown between the tags
// read as blocks. The opening HTML block holds <details> and its <summary>; a later sibling HTML
// block of only </details> closes it, paired by depth. A <details> closed in its own HTML block (on
// one line) keeps its inner words as one paragraph. One never closed, with no <summary>, or past
// MAX_DEPTH reads as any HTML block does.

import { MAX_DEPTH } from '@portable-doc/validate';
import { text, visibleText } from './from-markdown-inline.js';
import { IMG_ALT } from './inline-html.js';
import { str } from './util.js';

// A tag's attributes, quoted values skipped, so `title="a>b"` stays in the tag.
const ATTRS = String.raw`(?:\s(?:[^>"']|"[^"]*"|'[^']*')*)?`;
const OPEN = new RegExp(String.raw`^\s*<details(${ATTRS})>`, 'i');
const SUMMARY = new RegExp(String.raw`^\s*<summary${ATTRS}>([\s\S]*?)</summary\s*>`, 'i');
const CLOSE = /^\s*<\/details\s*>\s*$/i;
const END = /<\/details\s*>\s*$/i;
const TAGS = /<(\/?)details(?=[\s/>])/gi;
const QUOTED = /"[^"]*"|'[^']*'/g;

const words = (html, imgAlt) => visibleText(html, false, imgAlt).replace(/\s+/g, ' ').trim();

/**
 * An HTML block that opens a <details> with its <summary> as { summary, open, body, closed }: `body`
 * the words after the summary, `closed` when the block closes it too. Else null. `imgAlt`: an <img>
 * in it shows its alt (inline-html.js IMG_ALT).
 */
function opener(html, imgAlt = false) {
  const head = OPEN.exec(html);
  const sum = head && SUMMARY.exec(html.slice(head[0].length));
  if (!sum) return null;
  const rest = html.slice(head[0].length + sum[0].length);
  let depth = 1;
  for (const m of rest.matchAll(TAGS)) depth += m[1] ? -1 : 1;
  const closed = depth === 0 && END.test(rest);
  if (depth !== 1 && !closed) return null;
  const open = /(?:^|\s)open(?:[\s=]|$)/i.test(head[1].replace(QUOTED, '""'));
  return { summary: words(sum[1], imgAlt), open, body: words(closed ? rest.replace(END, '') : rest, imgAlt), closed };
}

// Each opening HTML block's index among `nodes` to the index of the </details> that closes it, by depth.
const pairs = new WeakMap();
function pairsOf(nodes) {
  let found = pairs.get(nodes);
  if (found) return found;
  found = new Map();
  const stack = [];
  for (let j = 0; j < nodes.length; j++) {
    if (nodes[j].type !== 'html_block') continue;
    const html = str(nodes[j].tok.content);
    if (CLOSE.test(html)) {
      if (stack.length) found.set(stack.pop(), j);
    } else if (opener(html)?.closed === false) stack.push(j);
  }
  pairs.set(nodes, found);
  return found;
}

/**
 * The <details> that opens at nodes[i] as { blocks: [expandable], end }, `end` the index of its
 * closing node, else null. Its body is read by `convert` with `state` moved into the expandable's
 * blocks, as a callout's body is (from-markdown.js quote).
 */
export function details(nodes, i, state, convert) {
  if (state.depth + 1 >= MAX_DEPTH) return null;
  const head = opener(str(nodes[i].tok.content), nodes[i].tok[IMG_ALT] === true);
  if (!head) return null;
  const end = head.closed ? i : pairsOf(nodes).get(i);
  if (end === undefined) return null;
  const lead = head.body ? [{ type: 'paragraph', content: [text(head.body)] }] : [];
  const { at, blocks } = state;
  state.depth++;
  state.level += 2; // the expandable's blocks, and their items
  state.blocks = `${at}/blocks`;
  const body = convert(nodes.slice(i + 1, end), state, lead);
  state.blocks = blocks;
  state.level -= 2;
  state.depth--;
  state.at = at;
  const block = { type: 'expandable', summary: head.summary, ...(head.open ? { open: true } : {}), blocks: body };
  return { blocks: [block], end };
}
