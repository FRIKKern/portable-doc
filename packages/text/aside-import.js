// SPDX-License-Identifier: Apache-2.0
// Notion's callout, as its Markdown export writes it, <aside> 💡 words … </aside>, as a callout block:
// its first emoji the tone (a small table, else info) and dropped from the words, the words after it
// on the opening HTML block the content, and the Markdown up to a later sibling HTML block of only
// </aside> read as blocks into its body. With no words after the emoji, a first paragraph of the body
// is the content. One never closed, or past MAX_DEPTH, reads as any HTML block does.

import { MAX_DEPTH } from '@portable-doc/validate';
import { merge, text } from './from-markdown-inline.js';
import { str } from './util.js';

const ATTRS = String.raw`(?:\s(?:[^>"']|"[^"]*"|'[^']*')*)?`;
const OPEN = new RegExp(String.raw`^\s*<aside${ATTRS}>`, 'i');
const CLOSE = /^\s*<\/aside\s*>\s*$/i;
const END = /<\/aside\s*>\s*$/i;
const TAGS = /<(\/?)aside(?=[\s/>])/gi;
// An emoji at the head of the words: a pictograph (with its variation, joiner and skin-tone parts) or a flag.
const EMOJI = /^\s*((?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2})(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*)\s*/u;

const TONES = {
  '💡': 'info', 'ℹ': 'info', '📝': 'info', '📌': 'info', '👉': 'info',
  '✅': 'success', '✔': 'success', '🎉': 'success', '🚀': 'success',
  '⚠': 'warning', '🚧': 'warning', '⏳': 'warning',
  '❗': 'danger', '‼': 'danger', '🚨': 'danger', '⛔': 'danger', '❌': 'danger', '🛑': 'danger', '🔥': 'danger',
};
/** A Notion callout's tone from its emoji: the table's, else info. */
export const toneOfEmoji = (emoji) => TONES[emoji.replace(/️/g, '')] ?? 'info';

// Inline content with its leading emoji taken off the first text: { emoji, content }.
function unEmoji(content) {
  const first = content[0];
  const m = first?.type === 'text' ? EMOJI.exec(first.value) : null;
  if (!m) return { emoji: null, content };
  const rest = first.value.slice(m[0].length);
  return { emoji: m[1], content: merge([...(rest ? [text(rest)] : []), ...content.slice(1)]) };
}

/** An HTML block that opens an <aside> as { rest, closed }: `rest` the source after the tag. Else null. */
function opener(html) {
  const head = OPEN.exec(html);
  if (!head) return null;
  const rest = html.slice(head[0].length);
  let depth = 1;
  for (const m of rest.matchAll(TAGS)) depth += m[1] ? -1 : 1;
  const closed = depth === 0 && END.test(rest);
  if (depth !== 1 && !closed) return null;
  return { rest: closed ? rest.replace(END, '') : rest, closed };
}

// The index of the </aside> that closes the opener at nodes[i], by depth among sibling HTML blocks.
function closer(nodes, i) {
  let depth = 1;
  for (let j = i + 1; j < nodes.length; j++) {
    if (nodes[j].type !== 'html_block') continue;
    const html = str(nodes[j].tok.content);
    if (CLOSE.test(html)) {
      if (--depth === 0) return j;
    } else if (opener(html)?.closed === false) depth++;
  }
  return undefined;
}

/**
 * The <aside> that opens at nodes[i] as { blocks: [callout], end }, `end` the index of its closing
 * node, else null. `readInline` reads the opener's words as inline Markdown; its body is read by
 * `convert` with `state` moved into the callout's body, as a quote's callout is (from-markdown.js).
 */
export function aside(nodes, i, state, convert, readInline) {
  if (state.depth + 1 >= MAX_DEPTH) return null;
  const head = opener(str(nodes[i].tok.content));
  if (!head) return null;
  const end = head.closed ? i : closer(nodes, i);
  if (end === undefined) return null;
  const words = head.rest.replace(/\s+/g, ' ').trim();
  let { emoji, content } = unEmoji(words ? readInline(words) : []);
  const { at, blocks } = state;
  state.depth++;
  state.level += 3; // the callout's slots, its body, and the body's blocks
  state.blocks = `${at}/slots/body`;
  let body = convert(nodes.slice(i + 1, end), state);
  state.blocks = blocks;
  state.level -= 3;
  state.depth--;
  state.at = at;
  if (!content.length && body[0]?.type === 'paragraph' && !body[0].id) {
    const lifted = unEmoji(body[0].content);
    emoji ??= lifted.emoji;
    content = lifted.content;
    body = body.slice(1);
  }
  const callout = { type: 'callout', tone: emoji ? toneOfEmoji(emoji) : 'info', content };
  return { blocks: [body.length ? { ...callout, slots: { body } } : callout], end };
}
