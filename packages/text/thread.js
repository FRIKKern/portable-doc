// SPDX-License-Identifier: Apache-2.0
// toThread: a doc as a numbered thread of plain-text posts for Mastodon or Bluesky, each under a
// character limit. Each block is its plain text (toPlainText, so every block keeps its words), with
// lists as • lines, quotes as > lines, images as [image: alt], tables as one "label: value" line a
// row and code in posts of its own. A post is cut at its last sentence end, else its last space,
// never inside a word, an @handle, a #tag or a link. Plain text out: no markup, no escapes.
import { LIST_TYPES } from './blocks-prose.js';
import { cellContent, tableParts } from './confluence.js';
import { toPlainText } from './index.js';

const LISTS = new Set(LIST_TYPES);
const QUOTES = new Set(['blockquote', 'quote']);
// Mastodon counts every web address as 23 characters, however long; Bluesky counts it as written.
const MASTODON = 500;
const LINK_COST = 23;
const ADDRESS = /https?:\/\/[^\s()<>"”’]*[^\s()<>"”’.,;:!?]/g;
// Holds a link's words and address together while posts are cut; turned back to a space after.
const GLUE = '\uE000';
const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** The words of block `b` as plain text, with the doc's language for its numbers. */
const plain = (b, meta) => toPlainText({ ...(isMap(meta) ? { meta } : {}), blocks: [b] }).replace(/\n+$/, '');

/** Each link's words and address in `node`, as plain text writes them: `words (address)`. */
function links(node, meta, out = []) {
  if (Array.isArray(node)) for (const n of node) links(n, meta, out);
  else if (isMap(node)) {
    if (node.type === 'link' && typeof node.href === 'string') {
      const words = plain({ type: 'paragraph', content: Array.isArray(node.children) ? node.children : Array.isArray(node.content) ? node.content : asText(node.text) }, meta).trim();
      if (words && words !== node.href) out.push(`${words} (${node.href})`);
    }
    for (const v of Object.values(node)) if (typeof v === 'object') links(v, meta, out);
  }
  return out;
}
const asText = (v) => (typeof v === 'string' ? [{ type: 'text', value: v }] : []);

/** A table (not merged cells or drawn columns) as one "label: value" line a row, its head first; null keeps plain text's form. */
function tableLines(b, meta) {
  const parts = tableParts(b);
  if (parts === null) return null;
  const cell = (c) => {
    const x = cellContent(c);
    const text = Array.isArray(x) ? plain({ type: 'paragraph', content: x }, meta) : typeof x === 'string' || typeof x === 'number' ? String(x) : '';
    return text.replace(/\s+/g, ' ').trim();
  };
  const row = (r) => {
    const c = r.map(cell);
    // A row of blank cells says nothing.
    if (c.every((x) => x === '')) return null;
    return c.length > 1 ? `${c[0]}: ${c.slice(1).join(', ')}` : c[0];
  };
  return [...(parts.head.length ? [parts.head] : []), ...parts.cells].map(row).filter((l) => l !== null).join('\n');
}

/** Block `b` as a piece of the thread: its text, and whether it takes posts of its own (code). */
function piece(b, meta) {
  const type = isMap(b) && typeof b.type === 'string' ? b.type : '';
  if (type === 'code') return { text: plain(b, meta), code: true };
  if (type === 'image') return { text: typeof b.alt === 'string' && b.alt.trim() ? `[image: ${b.alt.trim()}]` : '[image]' };
  if (type === 'table') {
    const lines = tableLines(b, meta);
    if (lines !== null) return { text: lines };
  }
  let text = plain(b, meta).trim();
  if (LISTS.has(type)) text = text.replace(/^(\s*)-( |$)/gm, '$1•$2');
  if (QUOTES.has(type)) text = text.replace(/^“([\s\S]*?)”(\n— [^\n]*)?$/, '$1$2').split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n');
  // A link's words and address stay in one post: the first 200 links, enough for any post; a block
  // of thousands is cut at spaces. Text that holds the glue already is left as it is.
  if (!text.includes(GLUE)) for (const link of [...new Set(links(b, meta))].slice(0, 200)) text = text.split(link).join(link.replace(/ /g, GLUE));
  return { text, heading: type === 'heading' || type === 'h1' || type === 'h2' || type === 'h3' };
}

/** How many characters `s` counts for: code points, each web address 23 for Mastodon. */
const counter = (mastodon) => (s) => [...(mastodon ? s.replace(ADDRESS, 'x'.repeat(LINK_COST)) : s)].length;

/** `text` cut into parts of at most `room` characters: at the last sentence end or line end, else the last space. */
function cut(text, room, count) {
  const parts = [];
  const token = /\s+|\S+/g;
  let from = 0;
  while (from < text.length) {
    token.lastIndex = from;
    let used = 0;
    let sentence = -1;
    let space = -1;
    let prev = '';
    let over = false;
    // Only as far as one post reaches, so a long text costs its length, not its length squared.
    for (let m = token.exec(text); m; m = token.exec(text)) {
      const t = m[0];
      if (/\s/.test(t[0])) {
        used += t.length;
        space = m.index;
        if (t.includes('\n') || /[.!?]["”’)\]]*$/.test(prev)) sentence = m.index;
      } else {
        const n = count(t);
        if (used + n > room) {
          over = true;
          break;
        }
        used += n;
        prev = t;
      }
    }
    if (!over) {
      parts.push(text.slice(from).trimEnd());
      break;
    }
    let end = sentence > from ? sentence : space > from ? space : -1;
    // One word longer than a post (a long address, a run of letters): cut it where the post ends.
    if (end === -1) end = from + [...text.slice(from, from + 2 * room)].slice(0, room).join('').length;
    parts.push(text.slice(from, end).trimEnd());
    from = end;
    while (from < text.length && /\s/.test(text[from])) from++;
  }
  return parts;
}

const NOTICE = 'This code line is longer than one post, so it is cut across posts.';

/** A code block's lines packed into posts of at most `room`; a line longer than a post is cut, and its first post says so. */
function codePosts(text, room, count) {
  const posts = [];
  let cur = null;
  let used = 0;
  for (const line of text.split('\n')) {
    const n = count(line);
    if (n > room) {
      if (cur !== null) posts.push(cur);
      cur = null;
      const chars = [...line];
      const first = room - count(NOTICE) - 1;
      posts.push(`${NOTICE}\n${chars.slice(0, first).join('')}`);
      for (let i = first; i < chars.length; i += room) posts.push(chars.slice(i, i + room).join(''));
    } else if (cur !== null && used + 1 + n <= room) {
      cur += `\n${line}`;
      used += 1 + n;
    } else {
      if (cur !== null) posts.push(cur);
      [cur, used] = [line, n];
    }
  }
  if (cur !== null) posts.push(cur);
  return posts;
}

/** The posts of `pieces` with `room` characters each. A count adds up over text a space apart, so each piece is counted once. */
function pack(pieces, room, count) {
  const posts = [];
  let cur = '';
  let used = 0;
  const flush = () => (cur && posts.push(cur), (cur = ''), (used = 0));
  for (const p of pieces) {
    if (p.code) {
      flush();
      posts.push(...codePosts(p.text, room, count));
      continue;
    }
    const n = count(p.text);
    if (cur && used + 2 + n <= room) [cur, used] = [`${cur}\n\n${p.text}`, used + 2 + n];
    else if (!cur && n <= room) [cur, used] = [p.text, n];
    else {
      flush();
      const parts = cut(p.text, room, count);
      posts.push(...parts.slice(0, -1));
      cur = parts.at(-1) ?? '';
      used = count(cur);
    }
  }
  flush();
  return posts.map((p) => p.replaceAll(GLUE, ' '));
}

/**
 * Doc `doc` (or a list of blocks) as a thread: plain-text posts, each a line holding only --- apart,
 * each at most `limit` characters (500 by default, Mastodon's; 300 for Bluesky; at least 100) with
 * its " n/N" number (`numbering: 'none'` writes none). The title is the first post, with
 * meta.description when it fits; a web address counts as 23 characters when `limit` is 500.
 */
export function toThread(doc, options = {}) {
  const limit = options.limit ?? MASTODON;
  if (!Number.isInteger(limit) || limit < 100) throw new TypeError('toThread: limit must be a whole number of at least 100');
  if (options.numbering !== undefined && options.numbering !== 'suffix' && options.numbering !== 'none') throw new TypeError("toThread: numbering must be 'suffix' or 'none'");
  const numbered = options.numbering !== 'none';
  const blocks = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const meta = isMap(doc) ? doc.meta : undefined;
  const count = counter(limit === MASTODON);
  const pieces = [];
  for (const b of blocks) {
    const p = piece(b, meta);
    if (!p.text.trim()) continue;
    // A heading is a short line over the words it heads, in the same post.
    const last = pieces.at(-1);
    if (last?.heading && !p.code) pieces[pieces.length - 1] = { ...p, text: `${last.text}\n${p.text}` };
    else pieces.push(p);
  }
  const title = isMap(doc) && typeof doc.title === 'string' ? doc.title.trim() : '';
  // The title once: not when the first block is a heading that says it already.
  const first = pieces[0]?.text.split('\n')[0];
  const head = title && !(blocks[0]?.type === 'heading' && first === title) ? title : '';
  const description = isMap(meta) && typeof meta.description === 'string' ? meta.description.trim() : '';
  // The room a post leaves for words: the limit less " n/N", whose digits grow with the posts.
  let digits = 1;
  for (;;) {
    const room = limit - (numbered ? 2 + 2 * digits : 0);
    const opening = head ? (description && count(`${head}\n\n${description}`) <= room ? [`${head}\n\n${description}`] : cut(head, room, count)) : [];
    const posts = [...opening, ...pack(pieces, room, count)];
    if (numbered && String(posts.length).length > digits) {
      digits = String(posts.length).length;
      continue;
    }
    if (!posts.length) return '';
    return `${posts.map((p, i) => (numbered ? `${p} ${i + 1}/${posts.length}` : p)).join('\n---\n')}\n`;
  }
}
