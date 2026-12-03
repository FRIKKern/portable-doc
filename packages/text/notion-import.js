// SPDX-License-Identifier: Apache-2.0
// Notion's own Markdown forms, as it copies blocks out and toMarkdown's flavor 'notion' writes them
// (notion-flavor.js), read back:
//   > 💡 **Title**        a quote whose first line opens with a callout emoji is a callout of that
//   > text                emoji's tone (NOTION_CALLOUT_EMOJI); the rest of a first line that has
//                         lines after it is its title, and the quote's later blocks its body
//   - ▸ summary           a bullet item whose text opens with ▸ (or ▶) and has blocks indented
//     body                under it is an expandable: the rest of that text its summary, the
//                         blocks its body
// Only an emoji or ▸ typed as such counts: one written as a character reference (&#9656;, as the
// writer escapes a ▸ in the doc's words) reads as words. A quote led by any other emoji stays a
// quote. The work is markdown-it's, counted on the import's meter before the parse (import-work.js);
// this walks only nodes the parse made, each once.

import { MAX_DEPTH } from '@portable-doc/validate';
import { flattenText, inline } from './from-markdown-inline.js';
import { NOTION_CALLOUT_EMOJI } from './notion-flavor.js';
import { str } from './util.js';

const VS16 = /️/g;
const TONES = new Map(NOTION_CALLOUT_EMOJI.map(([emoji, tone]) => [emoji.replace(VS16, ''), tone]));
const LEAD = new RegExp(`^(${Array.from(TONES.keys()).join('|')})\\uFE0F?(?=[ \\t\\n]|$)[ \\t]*`, 'u');
const TOGGLE = /^[▸▶]️?(?=[ \t\n]|$)/u;

const raw = (para) => (para?.type === 'paragraph' ? str(para.children[0]?.tok?.content) : '');
const words = (nodes) => flattenText(nodes).replace(/\s+/g, ' ').trim();
// A paragraph's inline runs, markdown-it's empty text runs (where `**` was) left out.
const runsOf = (para) => (para.children[0]?.children ?? []).filter((c) => !(c.type === 'text' && str(c.tok.content) === ''));

/**
 * A quote's first child, a paragraph led by a callout emoji, as { tone, title, content }: `title`
 * the rest of its first line when lines follow it, or when that rest is one bold run alone (as
 * the writer gives a titled callout with no text), else null; `content` the inline text after
 * the title, at value level `level`. Else null.
 */
export function notionLead(para, level, past) {
  const m = LEAD.exec(raw(para));
  const runs = m ? runsOf(para) : [];
  const head = runs[0];
  if (!m || head?.type !== 'text' || !str(head.tok.content).startsWith(m[0])) return null;
  const rest = { ...head, tok: { ...head.tok, content: str(head.tok.content).slice(m[0].length) } };
  const all = [rest].concat(runs.slice(1)).filter((c) => !(c.type === 'text' && c.tok.content === ''));
  const br = all.findIndex((c) => c.type === 'softbreak');
  const line = br < 0 ? all : all.slice(0, br);
  const titled = br >= 0 || (line.length === 1 && line[0].type === 'strong');
  const title = titled ? words(line) : '';
  return { tone: TONES.get(m[1]), title: title || null, content: inline(titled ? all.slice(br + 1 || all.length) : all, level, past) };
}

// A bullet item the writer's - ▸ form opens: ▸ typed at the head of its first paragraph, and blocks under it.
const isToggle = (item) => item.children.length > 1 && TOGGLE.test(raw(item.children[0]));

/**
 * A bullet list holding a ▸ toggle as its blocks: each toggle an expandable, its body read by
 * `convert` as a callout's is, and each run of other items a list read by `plain`. Null when it
 * holds none, or the doc is as deep as validate allows (the list reads as any list does).
 */
export function notionToggles(node, state, convert, plain) {
  if (node.type !== 'bullet_list' || state.depth + 1 >= MAX_DEPTH || !node.children.some(isToggle)) return null;
  const { at, blocks } = state;
  const first = Number(at.slice(blocks.length + 1));
  const out = [];
  let run = [];
  const place = () => (state.at = `${blocks}/${first + out.length}`);
  const flush = () => {
    if (!run.length) return;
    place();
    for (const b of plain({ ...node, children: run }, state)) out.push(b);
    run = [];
  };
  for (const item of node.children) {
    if (!isToggle(item)) {
      run.push(item);
      continue;
    }
    flush();
    const [head, ...body] = item.children;
    if (state.count) state.count.visits++;
    const summary = words([head]).replace(TOGGLE, '').trim();
    state.depth++;
    state.level += 2; // the expandable's blocks, and their items
    state.blocks = `${place()}/blocks`;
    const read = convert(body, state);
    state.blocks = blocks;
    state.level -= 2;
    state.depth--;
    out.push({ type: 'expandable', summary, blocks: read });
  }
  flush();
  state.at = at;
  return out;
}
