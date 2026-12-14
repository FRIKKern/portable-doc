// SPDX-License-Identifier: Apache-2.0
// render --format mindmap: its row of the render formats (formats.js). This file is the whole of it.
//
// A doc's outline as a Mermaid mindmap, which GitHub, GitLab, Obsidian and most docs sites draw:
// "mindmap", then root((Title)) from the doc's title (else its first heading), each heading a node
// two spaces in per level under the heading it sits under, a level-one heading (rounded), deeper
// ones plain text. Under a heading, each list's first-level items are leaves (not with leaves:
// false), each paragraph its first sentence cut to 60 characters with sentences: true, and each
// callout a ))bang(( node of its tone's label and title. A node holds at most 12 children; the rest
// are one "+N more" node, and a %% comment line at the end says so. Code, tables, images and every
// other block are left out: a map shows the outline, not the content. A heading's link keeps only
// its words. Every node's words go through one escape (mermaidText): # " < > & % and ` as Mermaid's
// #code; entities, and a node holding ( ) [ ] { } or : quoted, so no doc text is read as syntax.
// Render-only: the writers-keep tests hold the registry's writers to every word, and an outline
// keeps only its headings and leaves.
import { LIST_TYPES, body } from '../blocks-prose.js';
import { calloutLabel } from '../callout-tone.js';
import { itemContent } from '../confluence.js';
import { renderInline } from '../inline.js';
import { asList, isMap, nonblank, str } from '../util.js';

const MOST = 12;
const CUT = 60;
const RANKS = { h1: 1, h2: 2, h3: 3 };
const PROSE = new Set(['paragraph', 'ingress']);

// Mermaid reads #name; and #n; as entities in any node, so these characters are written as one.
const ENTITY = { '#': '#35;', '"': '#quot;', '<': '#lt;', '>': '#gt;', '&': '#amp;', '%': '#37;', '`': '#96;' };
const QUOTE = /[()[\]{}:]/;

/** Words as a node's text: one line, control characters as spaces, every Mermaid-special character escaped. */
function mermaidText(words) {
  return str(words).replace(/[\x00-\x1f\x7f\s]+/g, ' ').trim().replace(/[#"<>&%`]/g, (c) => ENTITY[c]);
}

/** A node's line: its words in the shape's open and close marks, quoted when they hold a shape or class mark. */
function line(words, open = '', close = '') {
  const text = mermaidText(words);
  if (!QUOTE.test(text)) return open ? `${open}${text}${close}` : text;
  return open ? `${open}"${text}"${close}` : `["${text}"]`;
}

/** Inline content as words: plain text on one line, a link as its words alone. */
const wordsOf = (content) => renderInline(content, false, { oneLine: true, bare: true }).replace(/\s+/g, ' ').trim();

function rankOf(b) {
  const n = RANKS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const isHeading = (type) => type === 'heading' || Object.hasOwn(RANKS, type);

/** A paragraph's first sentence, cut to 60 characters with … when longer. */
function firstSentence(words) {
  const sentence = (/^.*?[.!?](?=\s|$)/.exec(words)?.[0] ?? words).trim();
  const chars = Array.from(sentence);
  return chars.length <= CUT ? sentence : `${chars.slice(0, CUT - 1).join('').trimEnd()}…`;
}

const node = (text, shape = 'plain') => ({ text, shape, kids: [] });

/** The children a non-heading block adds under the heading it sits under. */
function leavesOf(b, o) {
  const type = str(b.type);
  if (LIST_TYPES.includes(type)) return o.leaves ? asList(b.items).map((item) => node(wordsOf(itemContent(item)))) : [];
  if (PROSE.has(type)) return o.sentences ? [node(firstSentence(wordsOf(body(b))))] : [];
  if (type === 'callout') {
    const words = nonblank(b.title) ? '' : wordsOf(body(b));
    return [node(words ? `${calloutLabel(b)} — ${firstSentence(words)}` : calloutLabel(b), 'bang')];
  }
  return [];
}

/** The map's lines under `n`, `pad` spaces in; a node with more than 12 children shows 12 and "+N more". */
function write(n, pad, out, notes) {
  const kids = n.kids.filter((k) => k.text !== '');
  for (const k of kids.slice(0, MOST)) {
    const [open, close] = k.shape === 'bang' ? ['))', '(('] : k.shape === 'rounded' ? ['(', ')'] : ['', ''];
    out.push(`${' '.repeat(pad)}${line(k.text, open, close)}`);
    write(k, pad + 2, out, notes);
  }
  if (kids.length > MOST) {
    out.push(`${' '.repeat(pad)}+${kids.length - MOST} more`);
    notes.push(`%% ${kids.length - MOST} more children of one node are left out: a node shows at most ${MOST}`);
  }
}

/**
 * The doc as Mermaid mindmap text. `leaves` (true unless false) writes list items, `sentences` each
 * paragraph's first sentence.
 */
function toMindmap(doc, { leaves = true, sentences = false } = {}) {
  const all = Array.isArray(doc) ? doc : isMap(doc) ? asList(doc.blocks) : [];
  const o = { leaves: leaves !== false, sentences: sentences === true };
  let title = isMap(doc) ? nonblank(doc.title) : '';
  const root = node('');
  const open = [{ rank: 0, n: root }];
  for (const b of all) {
    if (!isMap(b)) continue;
    const type = str(b.type);
    if (isHeading(type)) {
      const words = wordsOf(body(b));
      if (words === '') continue;
      // No title: the first heading is the root, and what follows it hangs from the root.
      if (title === '') {
        title = words;
        continue;
      }
      const rank = rankOf(b);
      while (open.length > 1 && open.at(-1).rank >= rank) open.pop();
      const n = node(words, open.length === 1 ? 'rounded' : 'plain');
      open.at(-1).n.kids.push(n);
      open.push({ rank, n });
      continue;
    }
    for (const leaf of leavesOf(b, o)) open.at(-1).n.kids.push(leaf);
  }
  const out = ['mindmap', `  root${line(title || 'Untitled', '((', '))')}`];
  const notes = [];
  write(root, 4, out, notes);
  return `${out.concat(notes).join('\n')}\n`;
}

export const writer = {
  order: 229,
  format: {
    // For any page that draws Mermaid: the outline as a map, not the doc's whole text.
    name: 'mindmap', writer: '@portable-doc/text toMindmap', about: "a Mermaid mindmap of the doc's outline: the title as the root, headings as branches, list items as leaves", key: 'mindmap', ending: 'mmd', mcp: true, options: [], flags: ['--no-leaves', '--sentences'],
    write: (doc, o = {}) => toMindmap(doc, { leaves: o.leaves !== false, sentences: o.sentences === true }),
  },
};
