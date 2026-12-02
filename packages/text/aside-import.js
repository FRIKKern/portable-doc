// SPDX-License-Identifier: Apache-2.0
// Notion's callout, as its Markdown export writes it: <aside>💡 words</aside> around Markdown, as a
// callout block. The leading emoji picks the tone (a small table, else info) and is not kept as words;
// the Markdown after it in the opening HTML block (Notion writes it there) is the content, read
// inline, and the Markdown up to a later sibling HTML block of only </aside> (paired by depth) is
// the body. When the opening block holds the emoji alone, the body's first paragraph is the content.
// One never closed, or past MAX_DEPTH, reads as any HTML block does.

import { MAX_DEPTH } from '@portable-doc/validate';
import { str } from './util.js';

const OPEN = /^\s*<aside(?:\s[^>]*)?>/i;
const CLOSE = /^\s*<\/aside\s*>\s*$/i;
const END = /<\/aside\s*>\s*$/i;
const TAGS = /<(\/?)aside(?=[\s/>])/gi;
const EMOJI = /^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}\uFE0F?)*)\s*/u;
const TONES = { '💡': 'info', 'ℹ': 'info', '📌': 'info', '📝': 'neutral', '⚠': 'warning', '🔥': 'warning', '🚧': 'warning', '❗': 'danger', '🚨': 'danger', '⛔': 'danger', '❌': 'danger', '✅': 'success', '🎉': 'success', '👍': 'success' };

/** An emoji's callout tone: by the table, its variation selector ignored, else info. */
export const emojiTone = (emoji) => TONES[emoji.replace(/\uFE0F/g, '')] ?? 'info';

/** An HTML block that opens an <aside> as { tone, words, closed }, `words` its Markdown after the emoji; else null. */
function opener(html) {
  const head = OPEN.exec(html);
  if (!head) return null;
  const rest = html.slice(head[0].length);
  let depth = 1;
  for (const m of rest.matchAll(TAGS)) depth += m[1] ? -1 : 1;
  const closed = depth === 0 && END.test(rest);
  if (depth !== 1 && !closed) return null;
  const words = (closed ? rest.replace(END, '') : rest).trim();
  const emoji = EMOJI.exec(words);
  return { tone: emoji ? emojiTone(emoji[1]) : 'info', words: emoji ? words.slice(emoji[0].length) : words, closed };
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
 * node, else null. Its body is read by `convert` with `state` moved into the callout's body, as a
 * quote's callout body is (from-markdown.js quote); `readInline` reads the content's Markdown.
 */
export function aside(nodes, i, state, convert, readInline) {
  if (state.depth + 1 >= MAX_DEPTH) return null;
  const head = opener(str(nodes[i].tok.content));
  if (!head) return null;
  const end = head.closed ? i : pairsOf(nodes).get(i);
  if (end === undefined) return null;
  const { at, blocks } = state;
  const noted = state.splits.length;
  state.depth++;
  state.level += 3; // the callout's slots, its body, and the body's blocks
  state.blocks = `${at}/slots/body`;
  const body = convert(nodes.slice(i + 1, end), state);
  state.blocks = blocks;
  state.level -= 3;
  state.depth--;
  state.at = at;
  // The emoji alone in the opening block: the first paragraph is the content, when no notice names a body path.
  const lift = !head.words && body[0]?.type === 'paragraph' && state.splits.length === noted;
  const content = lift ? body.shift().content : head.words ? readInline(head.words) : [];
  const callout = { type: 'callout', tone: head.tone, content };
  return { blocks: [body.length ? { ...callout, slots: { body } } : callout], end };
}
