// SPDX-License-Identifier: Apache-2.0
// Notion's callout, as its Markdown export writes it, as a callout block:
//   <aside>
//   💡 The words
//
//   </aside>
// The first emoji picks the tone (TONES, else info) and is left out of the words. The words after it
// in the opening HTML block are the content; the Markdown up to the </aside> block that closes it,
// paired by depth, is read as the body (with no words in the opener, a first paragraph there is the
// content). An <aside> closed in its own block keeps its words as the content. One never closed, or
// past MAX_DEPTH, reads as any HTML block does.

import { MAX_DEPTH } from '@portable-doc/validate';
import { text, visibleText } from './from-markdown-inline.js';
import { str } from './util.js';

const OPEN = /^\s*<aside(?:\s[^>]*)?>/i;
const CLOSE = /^\s*<\/aside\s*>\s*$/i;
const END = /<\/aside\s*>\s*$/i;
const EMOJI = /^(\p{Extended_Pictographic}|\p{Regional_Indicator}{2})️?\s*/u;

// A callout emoji's tone; any other is info.
const TONES = new Map([
  ...['⚠', '🚧', '🔶', '🟡'].map((e) => [e, 'warning']),
  ...['❗', '‼', '🚨', '⛔', '🛑', '❌', '🔥', '🔴'].map((e) => [e, 'danger']),
  ...['✅', '✔', '🎉', '🟢', '👍'].map((e) => [e, 'success']),
]);

const words = (html) => visibleText(html).replace(/\s+/g, ' ').trim();

/** An HTML block that opens an <aside> as { tone, words, closed }, else null. */
function opener(html) {
  const head = OPEN.exec(html);
  if (!head) return null;
  let rest = html.slice(head[0].length);
  const closed = END.test(rest);
  if (closed) rest = rest.replace(END, '');
  if (/<\/?aside[\s>]/i.test(rest)) return null;
  const said = words(rest);
  const emoji = EMOJI.exec(said);
  return { emoji: emoji?.[1], words: emoji ? said.slice(emoji[0].length) : said, closed };
}

// The index of the </aside> block that closes the one opening at nodes[i], by depth; else undefined.
function closer(nodes, i) {
  let depth = 1;
  for (let j = i + 1; j < nodes.length; j++) {
    if (nodes[j].type !== 'html_block') continue;
    const html = str(nodes[j].tok.content);
    if (CLOSE.test(html) && --depth === 0) return j;
    if (opener(html)?.closed === false) depth++;
  }
  return undefined;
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
  const end = head.closed ? i : closer(nodes, i);
  if (end === undefined) return null;
  const { at, blocks } = state;
  state.depth++;
  state.level += 3; // the callout's slots, its body, and the body's blocks
  state.blocks = `${at}/slots/body`;
  const body = convert(nodes.slice(i + 1, end), state);
  state.blocks = blocks;
  state.level -= 3;
  state.depth--;
  state.at = at;
  let content = head.words ? [text(head.words)] : [];
  let { emoji } = head;
  if (!content.length && body[0]?.type === 'paragraph') {
    content = body.shift().content;
    const lead = !emoji && content[0]?.type === 'text' ? EMOJI.exec(content[0].value) : null;
    if (lead) {
      emoji = lead[1];
      content = [{ ...content[0], value: content[0].value.slice(lead[0].length) }, ...content.slice(1)];
    }
  }
  const callout = { type: 'callout', tone: (emoji && TONES.get(emoji)) || 'info', content };
  return { blocks: [body.length ? { ...callout, slots: { body } } : callout], end };
}
