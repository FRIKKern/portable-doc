// SPDX-License-Identifier: Apache-2.0
// Notion's callout, as its Markdown export writes it: <aside>, an emoji and the words, then the
// Markdown up to a later HTML block of only </aside>. Read only when asked (readMarkdown's
// `asides`), as a callout: the first emoji its tone by a small table (else info) and left out of
// its words, the words in the opening block its content, and the blocks before </aside> its body,
// read as a quote's callout body is. One never closed, or past MAX_DEPTH, reads as any HTML block does.

import { MAX_DEPTH } from '@portable-doc/validate';
import { text, visibleText } from './from-markdown-inline.js';
import { str } from './util.js';

const OPEN = /^\s*<aside(?:\s[^>]*)?>/i;
const CLOSE = /^\s*<\/aside\s*>\s*$/i;
const END = /<\/aside\s*>\s*$/i;
const EMOJI = /^(\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}️?|\p{Emoji_Modifier})*)\s*/u;

// The emoji Notion offers most for callouts, by tone; any other is info.
const TONES = {
  '⚠': 'warning', '🚧': 'warning', '⏳': 'warning',
  '❗': 'danger', '‼': 'danger', '🚨': 'danger', '⛔': 'danger', '❌': 'danger', '🛑': 'danger', '🔥': 'danger',
  '✅': 'success', '✔': 'success', '🎉': 'success', '👍': 'success',
  '📌': 'neutral', '📝': 'neutral', '🗒': 'neutral',
};

/** An emoji's callout tone: the table's, else info. */
export const asideTone = (emoji) => (emoji && TONES[emoji.replace(/[️\u{1F3FB}-\u{1F3FF}]/gu, '')]) || 'info';

/** An HTML block that opens an <aside> as { tone, words, closed }, else null. */
function opener(html) {
  const head = OPEN.exec(html);
  if (!head) return null;
  let rest = html.slice(head[0].length);
  const closed = END.test(rest);
  if (closed) rest = rest.replace(END, '');
  if (/<\/?aside[\s/>]/i.test(rest)) return null;
  const words = visibleText(rest).replace(/\s+/g, ' ').trim();
  const emoji = EMOJI.exec(words);
  return { tone: asideTone(emoji?.[1]), words: emoji ? words.slice(emoji[0].length) : words, closed };
}

/**
 * The <aside> that opens at nodes[i] as { blocks: [callout], end }, `end` the index of its closing
 * node, else null. Its body is read by `convert` with `state` moved into the callout's body.
 */
export function aside(nodes, i, state, convert) {
  if (state.depth + 1 >= MAX_DEPTH) return null;
  const head = opener(str(nodes[i].tok.content));
  if (!head) return null;
  let end = i;
  if (!head.closed) {
    end = nodes.findIndex((n, j) => j > i && n.type === 'html_block' && CLOSE.test(str(n.tok.content)));
    if (end === -1) return null;
  }
  const { at, blocks } = state;
  state.depth++;
  state.level += 3; // the callout's slots, its body, and the body's blocks
  state.blocks = `${at}/slots/body`;
  const body = convert(nodes.slice(i + 1, end), state);
  state.blocks = blocks;
  state.level -= 3;
  state.depth--;
  state.at = at;
  const callout = { type: 'callout', tone: head.tone, content: head.words ? [text(head.words)] : [] };
  return { blocks: [body.length ? { ...callout, slots: { body } } : callout], end };
}
