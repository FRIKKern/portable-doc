// SPDX-License-Identifier: Apache-2.0
// An <aside> HTML block, as Notion's Markdown export writes a callout, as a callout block:
//   <aside>
//   💡 The words
//
//   </aside>
// Its first emoji is the tone (TONES, else info) and is left out of the words; the words after it
// are the callout's content, and the Markdown up to the </aside> that closes it its body. With no
// words after the emoji, a first paragraph inside is the content. One never closed, or past
// MAX_DEPTH, reads as any HTML block does.

import { MAX_DEPTH } from '@portable-doc/validate';
import { inline, merge, text, visibleText } from './from-markdown-inline.js';
import { str } from './util.js';

const OPEN = /^\s*<aside(?:\s[^>]*)?>/i;
const CLOSE = /^\s*<\/aside\s*>\s*$/i;
const END = /<\/aside\s*>\s*$/i;
const TAGS = /<(\/?)aside(?=[\s/>])/gi;
const EMOJI = /^\s*((?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:️|‍|\p{Emoji_Modifier}|\p{Extended_Pictographic})*)\s*/u;

// A callout's tone by its emoji; any other emoji, or none, is info.
const TONES = new Map([
  ...['✅', '✔', '🎉', '🌱', '👍'].map((e) => [e, 'success']),
  ...['⚠', '🚧', '⚡', '👀'].map((e) => [e, 'warning']),
  ...['❗', '‼', '🚨', '⛔', '❌', '🛑', '🔥'].map((e) => [e, 'danger']),
]);
const toneOf = (emoji) => TONES.get(emoji.replace(/[️‍]|\p{Emoji_Modifier}/gu, '')) ?? 'info';

/** Leading emoji off `words`: { tone, rest }, tone null when there is none. */
function emojiOf(words) {
  const m = EMOJI.exec(words);
  return m ? { tone: toneOf(m[1]), rest: words.slice(m[0].length) } : { tone: null, rest: words };
}

// An HTML block that opens an <aside> as { words, closed }, else null.
function opener(html) {
  const head = OPEN.exec(html);
  if (!head) return null;
  const rest = html.slice(head[0].length);
  let depth = 1;
  for (const m of rest.matchAll(TAGS)) depth += m[1] ? -1 : 1;
  const closed = depth === 0 && END.test(rest);
  if (depth !== 1 && !closed) return null;
  return { words: visibleText(closed ? rest.replace(END, '') : rest).replace(/\s+/g, ' ').trim(), closed };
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
 * quote's callout is (from-markdown.js quote).
 */
export function aside(nodes, i, state, convert) {
  if (state.depth + 1 >= MAX_DEPTH) return null;
  const head = opener(str(nodes[i].tok.content));
  if (!head) return null;
  const end = head.closed ? i : pairsOf(nodes).get(i);
  if (end === undefined) return null;
  const lead = emojiOf(head.words);
  const { rest } = lead;
  let { tone } = lead;
  let inner = nodes.slice(i + 1, end);
  let content = rest ? [text(rest)] : [];
  if (!rest && inner[0]?.type === 'paragraph') {
    content = inline(inner[0].children, state.level + 1, state.past);
    inner = inner.slice(1);
    if (tone === null && content[0]?.type === 'text') {
      const first = emojiOf(content[0].value);
      if (first.tone) content = merge([text(first.rest), ...content.slice(1)]);
      tone = first.tone;
    }
  }
  const { at, blocks } = state;
  state.depth++;
  state.level += 3; // the callout's slots, its body, and the body's blocks
  state.blocks = `${at}/slots/body`;
  const body = convert(inner, state);
  state.blocks = blocks;
  state.level -= 3;
  state.depth--;
  state.at = at;
  const callout = { type: 'callout', tone: tone ?? 'info', content };
  return { blocks: [body.length ? { ...callout, slots: { body } } : callout], end };
}
