// SPDX-License-Identifier: Apache-2.0
// Notion's callout, as its Markdown export writes it: <aside>, an emoji and the words, </aside>, as a
// callout block. The first emoji names the tone by a small table (else info) and is not kept in the
// words. The opening HTML block holds <aside> and any words on its lines; a later sibling HTML block
// of only </aside> closes it, the Markdown between read as blocks. The callout's content is the
// opener's words, else the first paragraph inside; the rest is its body. One never closed, or past
// MAX_DEPTH, reads as any HTML block does.

import { MAX_DEPTH } from '@portable-doc/validate';
import { text, visibleText } from './from-markdown-inline.js';
import { str } from './util.js';

const ATTRS = String.raw`(?:\s(?:[^>"']|"[^"]*"|'[^']*')*)?`;
const OPEN = new RegExp(String.raw`^\s*<aside${ATTRS}>`, 'i');
const CLOSE = /^\s*<\/aside\s*>\s*$/i;
const END = /<\/aside\s*>\s*$/i;
const TAGS = /<(\/?)aside(?=[\s/>])/gi;
const EMOJI = /^\s*(\p{Extended_Pictographic}(?:\u{FE0F}|\u{200D}\p{Extended_Pictographic}|\p{Emoji_Modifier})*)\s*/u;

/** The emoji Notion users pick for a callout to its tone; any other is info. */
const TONES = {
  '⚠': 'warning', '🚧': 'warning', '❗': 'danger', '‼': 'danger', '🚨': 'danger', '⛔': 'danger', '🛑': 'danger',
  '❌': 'danger', '🔥': 'danger', '✅': 'success', '✔': 'success', '🎉': 'success', '👍': 'success', '📝': 'neutral',
  '📌': 'neutral', '🗒': 'neutral',
};

const words = (html) => visibleText(html).replace(/\s+/g, ' ').trim();

/** A leading emoji of `value` as { tone, rest }, else null. */
export function asideTone(value) {
  const m = EMOJI.exec(value);
  if (!m) return null;
  return { tone: TONES[m[1].replace(/\u{FE0F}/gu, '')] ?? 'info', rest: value.slice(m[0].length) };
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
  return { words: words(closed ? rest.replace(END, '') : rest), closed };
}

// The index of the </aside> that closes the opener at nodes[i], by depth, else undefined.
function closer(nodes, i) {
  let depth = 0;
  for (let j = i; j < nodes.length; j++) {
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
 * node, else null. Its inner blocks are read by `convert` with `state` moved into the callout's body.
 */
export function aside(nodes, i, state, convert) {
  if (state.depth + 1 >= MAX_DEPTH) return null;
  const head = opener(str(nodes[i].tok.content));
  if (!head) return null;
  const end = head.closed ? i : closer(nodes, i);
  if (end === undefined) return null;
  const lead = asideTone(head.words);
  const said = lead ? lead.rest : head.words;
  // Only an emoji (or nothing) on the opener's lines: the first paragraph inside is the content.
  const from = !said && nodes[i + 1]?.type === 'paragraph' && i + 1 < end ? i + 2 : i + 1;
  const { at, blocks } = state;
  state.depth++;
  state.level += 3; // the callout's slots, its body, and the body's blocks
  state.blocks = `${at}/slots/body`;
  const first = from > i + 1 ? convert([nodes[i + 1]], state)[0] : undefined;
  const body = convert(nodes.slice(from, end), state, first && first.type !== 'paragraph' ? [first] : []);
  state.blocks = blocks;
  state.level -= 3;
  state.depth--;
  state.at = at;
  let tone = lead?.tone ?? 'info';
  let content = said ? [text(said)] : first?.type === 'paragraph' ? first.content : [];
  const inner = !lead && content[0]?.type === 'text' ? asideTone(content[0].value) : null;
  if (inner) {
    tone = inner.tone;
    content = inner.rest ? [text(inner.rest), ...content.slice(1)] : content.slice(1);
  }
  const callout = { type: 'callout', tone, content };
  return { blocks: [body.length ? { ...callout, slots: { body } } : callout], end };
}
