// SPDX-License-Identifier: Apache-2.0
// An <aside> HTML block, as Notion's Markdown export writes each callout, as a callout block:
//   <aside>
//   💡 Words of the callout
//
//   </aside>
// Its first emoji is the tone (a small table, else info) and is dropped from the words. The words in
// the opening HTML block are the callout's content and the Markdown up to the </aside> block its body;
// with no words there, a first paragraph inside is the content. Closing pairs by depth, as
// details-import.js pairs <details>. One never closed, or past MAX_DEPTH, reads as any HTML block does.

import { MAX_DEPTH } from '@portable-doc/validate';
import { merge, text, visibleText } from './from-markdown-inline.js';
import { str } from './util.js';

const OPEN = /^\s*<aside(?:\s(?:[^>"']|"[^"]*"|'[^']*')*)?>/i;
const CLOSE = /^\s*<\/aside\s*>\s*$/i;
const END = /<\/aside\s*>\s*$/i;
const TAGS = /<(\/?)aside(?=[\s/>])/gi;
// One emoji at the head of the words: a pictograph (not ©, ® or ™) with its variation or skin tone, and any joined to it.
const EMOJI = /^\s*(?![\u00A9\u00AE\u2122])(\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]?(?:\u200D\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]?)*)\s*/u;
const TONE = { '⚠': 'warning', '🚧': 'warning', '🚨': 'danger', '❗': 'danger', '❌': 'danger', '⛔': 'danger', '🛑': 'danger', '🔥': 'danger', '✅': 'success', '✔': 'success', '🎉': 'success', '👍': 'success' };

const words = (html) => visibleText(html).replace(/\s+/g, ' ').trim();

/** The emoji at the head of `value` as { tone, rest }: its tone by the table (else info), the words after it. */
export function asideTone(value) {
  const m = EMOJI.exec(value);
  if (!m) return { tone: 'info', rest: value };
  return { tone: TONE[m[1].replace(/[\uFE0F\u200D].*$/su, '')] ?? 'info', rest: value.slice(m[0].length) };
}

// An HTML block that opens an <aside> as { body, closed }: `body` the words after the tag, `closed`
// when the block closes it too. Else null.
function opener(html) {
  const head = OPEN.exec(html);
  if (!head) return null;
  const rest = html.slice(head[0].length);
  let depth = 1;
  for (const m of rest.matchAll(TAGS)) depth += m[1] ? -1 : 1;
  const closed = depth === 0 && END.test(rest);
  if (depth !== 1 && !closed) return null;
  return { body: words(closed ? rest.replace(END, '') : rest), closed };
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

// `content` without the emoji at its head: { tone, content }.
function strip(content) {
  const first = content[0];
  if (first?.type !== 'text') return { tone: 'info', content };
  const { tone, rest } = asideTone(first.value);
  return { tone, content: merge([...(rest ? [text(rest)] : []), ...content.slice(1)]) };
}

/**
 * The <aside> that opens at nodes[i] as { blocks: [callout], end }, `end` the index of its closing
 * node, else null. Its body is read by `convert` with `state` moved into the callout's body, as a
 * quote's callout body is (from-markdown.js quote).
 */
export function aside(nodes, i, state, convert) {
  if (state.depth + 1 >= MAX_DEPTH) return null;
  const head = opener(str(nodes[i].tok.content));
  if (!head) return null;
  const end = head.closed ? i : pairsOf(nodes).get(i);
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
  // The opener's words are the content, else a first paragraph inside is; when that was only the
  // emoji (Notion writes it on a line of its own), the paragraph after it is.
  const lead = head.body ? [text(head.body)] : body[0]?.type === 'paragraph' ? body.shift().content : [];
  let read = strip(lead);
  if (!read.content.length && lead.length && body[0]?.type === 'paragraph') read = { tone: read.tone, content: strip(body.shift().content).content };
  const callout = { type: 'callout', tone: read.tone, content: read.content };
  return { blocks: [body.length ? { ...callout, slots: { body } } : callout], end };
}
