// SPDX-License-Identifier: Apache-2.0
// Notion's callout, as its Markdown export writes it: an <aside> HTML block whose first word is an
// emoji, the callout's words after it, closed by </aside> in the same block or a later sibling one
// (paired by depth). The emoji gives the tone by a small table, else info; the first paragraph is the
// callout's content and the rest its body, read as blocks. One never closed, or past MAX_DEPTH,
// reads as any HTML block does.

import { MAX_DEPTH } from '@portable-doc/validate';
import { text, visibleText } from './from-markdown-inline.js';
import { str } from './util.js';

const OPEN = /^\s*<aside(?:\s(?:[^>"']|"[^"]*"|'[^']*')*)?>/i;
const CLOSE = /^\s*<\/aside\s*>\s*$/i;
const END = /<\/aside\s*>\s*$/i;
const TAGS = /<(\/?)aside(?=[\s/>])/gi;
const EMOJI = /^\s*(\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*️?)\s*/u;
// An emoji's tone, its variation selector left off; any other is info.
const TONES = {
  '💡': 'info', 'ℹ': 'info', '📌': 'info', '📝': 'neutral', '🗒': 'neutral', '💬': 'neutral',
  '⚠': 'warning', '🚧': 'warning', '⏳': 'warning',
  '❗': 'danger', '‼': 'danger', '🚨': 'danger', '🛑': 'danger', '⛔': 'danger', '❌': 'danger', '🔥': 'danger',
  '✅': 'success', '✔': 'success', '🎉': 'success', '👍': 'success', '🚀': 'success',
};

const words = (html) => visibleText(html).replace(/\s+/g, ' ').trim();

/** `value` with a leading emoji taken off, as { emoji, rest }; emoji undefined when it has none. */
export function leadingEmoji(value) {
  const m = EMOJI.exec(value);
  return m ? { emoji: m[1], rest: value.slice(m[0].length) } : { emoji: undefined, rest: value };
}

/** A callout tone for a Notion emoji: the table's, else info. */
export const emojiTone = (emoji) => TONES[str(emoji).replace(/️/g, '')] ?? 'info';

// The index of the </aside> block that closes the one opening at nodes[i], by depth, else undefined.
function closer(nodes, i) {
  let depth = 1;
  for (let j = i + 1; j < nodes.length; j++) {
    if (nodes[j].type !== 'html_block') continue;
    const html = str(nodes[j].tok.content);
    if (CLOSE.test(html) && --depth === 0) return j;
    if (OPEN.test(html) && !END.test(html)) depth++;
  }
  return undefined;
}

/**
 * The <aside> that opens at nodes[i] as { blocks: [callout], end }, `end` the index of its closing
 * node, else null. Its inner Markdown is read by `convert` with `state` moved into the callout's
 * body, as a quote's is (from-markdown.js); a first paragraph moves up to be its content.
 */
export function aside(nodes, i, state, convert) {
  if (state.depth + 1 >= MAX_DEPTH) return null;
  const html = str(nodes[i].tok.content);
  const head = OPEN.exec(html);
  if (!head) return null;
  let rest = html.slice(head[0].length);
  let depth = 1;
  for (const m of rest.matchAll(TAGS)) depth += m[1] ? -1 : 1;
  const closed = depth === 0 && END.test(rest);
  if (closed) rest = rest.replace(END, '');
  else if (depth !== 1) return null;
  const end = closed ? i : closer(nodes, i);
  if (end === undefined) return null;
  const lead = leadingEmoji(words(rest));
  const { at, blocks } = state;
  state.depth++;
  state.level += 3; // the callout's slots, its body, and the body's blocks
  state.blocks = `${at}/slots/body`;
  const body = convert(nodes.slice(i + 1, end), state);
  state.blocks = blocks;
  state.level -= 3;
  state.depth--;
  state.at = at;
  let emoji = lead.emoji;
  let content = lead.rest ? [text(lead.rest)] : [];
  if (!content.length && body[0]?.type === 'paragraph') content = body.shift().content;
  const first = content[0];
  if (emoji === undefined && first?.type === 'text') {
    const inner = leadingEmoji(first.value);
    emoji = inner.emoji;
    if (emoji !== undefined) content = inner.rest ? [{ ...first, value: inner.rest }, ...content.slice(1)] : content.slice(1);
  }
  const callout = { type: 'callout', tone: emojiTone(emoji), content };
  return { blocks: [body.length ? { ...callout, slots: { body } } : callout], end };
}
