// SPDX-License-Identifier: Apache-2.0
// An <aside> HTML block, as Notion's Markdown export writes a callout, as a callout block:
//   <aside>
//   💡 Words on the first lines are its content.
//
//   Markdown up to the </aside> block is its body.
//
//   </aside>
// Its first emoji names the tone (TONES below, else info) and is not kept in its words. With no
// words after the emoji, a first paragraph is the content. The closing </aside> is a later sibling
// HTML block of only it, paired by depth, or the end of the opening block. One never closed, or past
// MAX_DEPTH, reads as any HTML block does.

import { MAX_DEPTH } from '@portable-doc/validate';
import { paragraphSource } from './shortcode-import.js';
import { str } from './util.js';

const ATTRS = String.raw`(?:\s(?:[^>"']|"[^"]*"|'[^']*')*)?`;
const OPEN = new RegExp(String.raw`^\s*<aside${ATTRS}>`, 'i');
const CLOSE = /^\s*<\/aside\s*>\s*$/i;
const END = /<\/aside\s*>\s*$/i;
const TAGS = /<(\/?)aside(?=[\s/>])/gi;
const EMOJI = /^\p{Extended_Pictographic}(?:️|⃣|\p{Emoji_Modifier}|‍\p{Extended_Pictographic}️?)*\s*/u;

// A callout's tone from its emoji; any other is info.
const TONES = new Map([
  ...['✅', '✔️', '🎉', '👍', '🚀', '🟢'].map((e) => [e, 'success']),
  ...['⚠️', '⚠', '🚧', '🟡', '🟠'].map((e) => [e, 'warning']),
  ...['❗', '‼️', '🚨', '⛔', '🛑', '❌', '🔥', '🔴'].map((e) => [e, 'danger']),
  ...['📎', '🗒️', '💬'].map((e) => [e, 'neutral']),
]);

/** An HTML block that opens an <aside> as { tone, rest, closed }: `rest` its words after the emoji, as Markdown. Else null. */
function opener(html) {
  const head = OPEN.exec(html);
  if (!head) return null;
  let rest = html.slice(head[0].length);
  let depth = 1;
  for (const m of rest.matchAll(TAGS)) depth += m[1] ? -1 : 1;
  const closed = depth === 0 && END.test(rest);
  if (depth !== 1 && !closed) return null;
  if (closed) rest = rest.replace(END, '');
  rest = rest.trim();
  const emoji = EMOJI.exec(rest);
  const tone = (emoji && TONES.get(emoji[0].trim())) ?? 'info';
  return { tone, rest: (emoji ? rest.slice(emoji[0].length) : rest).replace(/\s*\n\s*/g, ' ').trim(), closed };
}

// Each opening HTML block's index among `nodes` to the index of the </aside> that closes it, by depth.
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
 * The <aside> that opens at nodes[i] as { blocks: [callout], end }, `end` the index of its closing
 * node, else null. Its content is read by `readInline`, its body by `convert` with `state` moved into
 * the callout's body, as a quote's callout is (from-markdown.js quote).
 */
export function aside(nodes, i, state, convert, readInline) {
  if (state.depth + 1 >= MAX_DEPTH) return null;
  const head = opener(str(nodes[i].tok.content));
  if (!head) return null;
  const end = head.closed ? i : pairsOf(nodes).get(i);
  if (end === undefined) return null;
  let middle = nodes.slice(i + 1, end);
  let content = [];
  if (head.rest) content = readInline(head.rest);
  else if (paragraphSource(middle[0]) !== null) [content, middle] = [readInline(paragraphSource(middle[0])), middle.slice(1)];
  const { at, blocks } = state;
  state.depth++;
  state.level += 3; // the callout's slots, its body, and the body's blocks
  state.blocks = `${at}/slots/body`;
  const body = convert(middle, state);
  state.blocks = blocks;
  state.level -= 3;
  state.depth--;
  state.at = at;
  const callout = { type: 'callout', tone: head.tone, content };
  return { blocks: [body.length ? { ...callout, slots: { body } } : callout], end };
}
