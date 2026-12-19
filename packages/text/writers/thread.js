// SPDX-License-Identifier: Apache-2.0
// render --format thread: its row of the render formats (formats.js) and its writer in the registry (scripts/lib/writers.mjs). This file is the whole of it.
//
// A doc as a numbered social post thread for Mastodon or Bluesky: plain text posts, each on its own
// lines, separated by a line holding only ---. The title is the first post, with meta.description
// when it fits. Then each block's words in order, as the plain-text writer writes them (marks
// dropped, a link as its words and its address): a heading as its own line, lists as "• " lines,
// quotes with a leading "> ", images as "[image: alt]" and their address, tables as one
// "label: value" line a row, callouts with the tone as a leading word, and code as its text in posts
// of its own, cut at line ends. A post is cut at its last sentence end (. ! or ? then a space) or
// line end under the limit less the numbering, else at its last space: never inside a word, an
// @handle, a #tag or a link (its words and its address). For Mastodon (limit 500) an address counts
// as 23 characters, as Mastodon counts it; for any other limit, its whole length. A word or code line
// alone over the limit is cut where it must, and a line under === after the thread says so. Doc text
// is written as it is: the output is never HTML or Markdown, so nothing is escaped, but a line of
// just --- gets a zero-width space before it, so it is never read as the line between posts.
import { LIST_TYPES } from '../blocks-prose.js';
import { toPlainText } from '../index.js';
import { renderInline } from '../inline.js';
import { asList, isMap, nonblank, safeImageUrl, safeUrl, str } from '../util.js';

const MASTODON = 500;
const LINK = 23;
// Spaces inside a link while its block is cut into words, so a link is one word.
const GLUE = '\x01';
// The line that separates posts. A doc line that is the same three dashes (a YAML document marker in
// code, a paragraph of dashes) gets a zero-width space before them, so it never reads as a cut between posts.
const SEPARATOR = '---';
const ZWSP = '\u200b';
const unseparate = (line) => (line.trim() === SEPARATOR ? line.replace(SEPARATOR, ZWSP + SEPARATOR) : line);
const ADDRESS = /https?:\/\/[^\s()]+/g;
const QUOTES = new Set(['quote', 'blockquote', 'pullquote']);
const HEADINGS = new Set(['heading', 'h1', 'h2', 'h3']);

const chars = (s) => Array.from(s).length;
const hrefOf = (h) => (typeof h === 'string' ? safeUrl(h) : null);
function markHref(n) {
  const mark = asList(n.marks).find((m) => isMap(m) && m.type === 'link');
  return mark ? hrefOf(mark.attrs?.href ?? mark.href) : null;
}
const atom = (words, url) => (words.trim() === '' || words === url ? url : `${words} (${url})`);
/** `s` without the line ends it closes on, walked back once from its end: /\n+$/ tried again from each line end of a long run inside the text, a square. */
function dropLineEnds(s) {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return end === s.length ? s : s.slice(0, end);
}

/** Each link in `x` as the plain-text writer writes it, "words (address)": a link node, or a run of leaves sharing one link mark. */
function linksOf(x, out = new Set(), depth = 0) {
  if (depth > 64) return out;
  if (Array.isArray(x)) {
    let run = [];
    let href = null;
    const close = () => {
      if (run.length) out.add(atom(renderInline(run, false, { oneLine: true, bare: true }), href));
      run = [];
    };
    for (const n of x) {
      const h = isMap(n) && n.type !== 'link' ? markHref(n) : null;
      if (h === null || h !== href) close();
      if (h !== null) run.push(n);
      href = h;
      linksOf(n, out, depth + 1);
    }
    close();
  } else if (isMap(x)) {
    const h = x.type === 'link' ? hrefOf(x.href ?? x.attrs?.href) : null;
    if (h !== null) out.add(atom(renderInline([x], false, { oneLine: true, bare: true }), h));
    for (const v of Object.values(x)) if (v && typeof v === 'object') linksOf(v, out, depth + 1);
  }
  return out;
}

/** A table of plain cells as one "label: value" line a row; null for one the plain-text writer must lay out. */
function tableLines(b) {
  if (Object.keys(b).some((k) => !['type', 'id', 'head', 'rows'].includes(k))) return null;
  const rows = [asList(b.head), ...asList(b.rows)];
  if (!rows.every(Array.isArray)) return null;
  const cell = (c) =>
    typeof c === 'string' || typeof c === 'number' ? str(c) : Array.isArray(c) ? renderInline(c, false, { oneLine: true }) : isMap(c) && typeof c.text === 'string' ? c.text : isMap(c) && Array.isArray(c.content) ? renderInline(c.content, false, { oneLine: true }) : null;
  const cells = rows.map((r) => r.map(cell));
  if (cells.some((r) => r.includes(null))) return null;
  return cells.map((r) => r.map((c) => c.replace(/\s+/g, ' ').trim())).filter((r) => r.some(Boolean)).map(([label, ...rest]) => (rest.length ? `${label}: ${rest.join(', ')}` : label));
}

/** A block as lines of plain text, and whether it is code (posts of its own) or a heading. */
function blockLines(b) {
  const type = str(b.type);
  if (type === 'divider') return null;
  if (type === 'image') {
    const src = str(b.src).trim();
    if (src === '') return null;
    const alt = str(b.alt).replace(/\s+/g, ' ').trim();
    const url = safeImageUrl(src);
    return { lines: [[alt ? `[image: ${alt}]` : '[image]', url && url !== alt && `(${url})`].filter(Boolean).join(' ')] };
  }
  const table = type === 'table' ? tableLines(b) : null;
  if (table) return { lines: table };
  let text = dropLineEnds(toPlainText([b]));
  if (text.trim() === '') return null;
  if (type === 'code') return { lines: text.split('\n'), code: true };
  // At most 500 links a block are kept whole, so a hostile block cannot make the cut slow.
  for (const link of [...linksOf(b)].slice(0, 500).filter((l) => l.includes(' ')).sort((x, y) => y.length - x.length)) text = text.split(link).join(link.replaceAll(' ', GLUE));
  let lines = text.split('\n');
  if (LIST_TYPES.includes(type)) lines = lines.map((l) => l.replace(/^(\s*)(?:[-*+]|\d+[.)])(?:[ \t]+|$)/, '$1• '));
  if (QUOTES.has(type)) lines = text.replace(/^“/, '').replace(/”(?=\n— |$)/, '').split('\n').map((l) => `> ${l}`);
  return { lines, heading: HEADINGS.has(type) };
}

/**
 * The thread as tokens: { text, w (its weight), sep (written before it in a post), good (a post
 * may end before it), post (a post starts at it) }.
 */
function tokensOf(doc, budget, mastodon) {
  const out = [];
  const weight = (text) => chars(text) + (mastodon ? (text.match(ADDRESS) ?? []).reduce((n, a) => n + LINK - chars(a), 0) : 0);
  let fresh = false;
  let afterHeading = false;
  const add = (lines, { code = false, heading = false, post = false } = {}) => {
    let first = true;
    for (const raw of lines) {
      const line = unseparate(raw);
      const words = code ? [line] : (() => {
        const [, pad, rest] = /^(\s*)([\s\S]*)$/.exec(line);
        const parts = rest.split(/[ \t]+/).filter(Boolean);
        return parts.length ? [pad + parts[0], ...parts.slice(1)] : line.trim() ? [line.trim()] : [];
      })();
      words.forEach((word, i) => {
        const text = word.replaceAll(GLUE, ' ');
        const prev = out.at(-1);
        const sep = !prev ? '' : first ? '\n\n' : i === 0 ? '\n' : ' ';
        const good = i === 0 ? !(first && afterHeading) : /[.!?]["'”’)\]]*$/.test(prev?.text ?? '');
        out.push({ text, w: weight(text), sep, good, code, post: first && (post || fresh || code) });
        first = false;
      });
    }
    if (!first) {
      fresh = code;
      afterHeading = heading;
    }
  };
  const title = isMap(doc) ? nonblank(doc.title) : '';
  const about = isMap(doc) && isMap(doc.meta) ? nonblank(doc.meta.description) : '';
  if (title) {
    add([title], { heading: true });
    if (about) add([about], { post: weight(title) + 2 + weight(about) > budget });
    fresh = true;
  }
  const blocks = Array.isArray(doc) ? doc : isMap(doc) ? asList(doc.blocks) : [];
  for (const b of blocks) {
    const made = isMap(b) ? blockLines(b) : null;
    if (made) add(made.lines, made);
  }
  return out;
}

/** The tokens in posts of at most `budget`, each cut at its last good end, else its last space. */
function pack(tokens, budget, limit, notes) {
  const posts = [];
  let cur = [];
  let w = 0;
  const flush = () => {
    if (cur.length) posts.push(cur);
    cur = [];
    w = 0;
  };
  for (const t of tokens) {
    if (t.post) flush();
    if (t.w > budget) {
      // A word or code line alone over the limit: cut where it must, and say so.
      flush();
      const all = Array.from(t.text);
      for (let i = 0; i < all.length; i += budget) posts.push([{ ...t, text: all.slice(i, i + budget).join('') }]);
      notes.push(`a ${t.code ? 'code line' : 'word'} of ${all.length} characters is over the limit of ${limit}, so it is cut across posts`);
      continue;
    }
    for (;;) {
      const add = (cur.length ? chars(t.sep) : 0) + t.w;
      if (w + add <= budget) {
        cur.push(t);
        w += add;
        break;
      }
      let k = cur.length - 1;
      while (k > 0 && !cur[k].good) k--;
      if (k <= 0) {
        flush();
        continue;
      }
      posts.push(cur.slice(0, k));
      cur = cur.slice(k);
      w = cur.reduce((n, x, i) => n + (i ? chars(x.sep) : 0) + x.w, 0);
    }
  }
  flush();
  return posts;
}

/**
 * The doc as a thread of plain text posts. `limit`: the most characters a post holds (500 unless
 * given, 100 at least); `numbering`: 'suffix' (" n/N" after each post, the default) or 'none'.
 */
export function toThread(doc, { limit = MASTODON, numbering = 'suffix' } = {}) {
  const most = Number.isSafeInteger(limit) && limit >= 100 ? limit : MASTODON;
  const numbered = numbering !== 'none';
  let posts = [];
  let notes = [];
  // The numbering's width depends on how many posts there are: widen it until the count fits.
  for (let digits = 1; digits < 17; digits++) {
    const budget = numbered ? most - (2 + 2 * digits) : most;
    notes = [];
    posts = pack(tokensOf(doc, budget, most === MASTODON), budget, most, notes);
    if (!numbered || String(posts.length).length <= digits) break;
  }
  const texts = posts.map((post, i) => {
    const text = post.map((t, j) => (j ? t.sep : '') + t.text).join('').trim();
    return numbered ? `${text} ${i + 1}/${posts.length}` : text;
  });
  if (!texts.length) return '';
  return `${texts.join(`\n${SEPARATOR}\n`)}\n${notes.length ? `===\n${notes.map((n) => `Notice: ${n}`).join('\n')}\n` : ''}`;
}

export const writer = {
  order: 237,
  format: {
    // Not a playground tab yet. Nothing is posted or fetched: the thread is text to paste.
    name: 'thread', writer: '@portable-doc/text toThread', about: 'a numbered social post thread for Mastodon or Bluesky, each post under --limit characters, cut at sentence ends with links kept whole', key: 'thread', ending: 'txt', mcp: true, options: [], flags: ['--limit', '--numbering'],
    write: (doc, o = {}) => toThread(doc, { limit: o.limit, numbering: o.numbering }),
  },
  registry: [
    // One post, so every word is read in place: the keep tests ask for words, not for cuts, which
    // packages/text/thread-writer.test.mjs pins.
    { order: 217, name: 'post thread', package: '@portable-doc/text', export: 'toThread', writes: 'thread', write: (blocks) => ({ output: toThread(blocks, { limit: Number.MAX_SAFE_INTEGER, numbering: 'none' }) }) },
  ],
};

// Where no writers-keep test has a thread reader yet, it is unread and packages/text/thread-writer.test.mjs pins the form.
const PINNED = (what) => `no thread reader here yet: packages/text/thread-writer.test.mjs pins its ${what}`;
const NO_MARKS = 'a post is plain text with no marks: a run is written as its words, as Mastodon and Bluesky show a pasted post';

// What each writers-keep test reads of this file's registry writer: the losses it declares (unread,
// excused, ...) and how the format shows what a test checks. A test-side declaration, kept out of
// the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  'post thread': {
    anchors: { noAnchors: 'a post thread has no links inside it, so no place a link can land' },
    'block-ids': { noAnchors: 'a post thread has no links inside it, so no place a link can land' },
    callouts: { shows: 'label' },
    code: { unread: PINNED('code (its text in posts of its own, cut at line ends)') },
    'code-tabs': { unread: PINNED('code, where each code tab is written as plain text writes it') },
    diagrams: { unread: PINNED('code, where a diagram is written as its source or its plain text') },
    embeds: { unread: PINNED('links (the words, then the address in parentheses)') },
    equations: { unread: PINNED('math, written as plain text writes it') },
    escape: { unread: PINNED('text written as it is ({ } < > and every other character), as nothing in a post is markup') },
    expandables: { marks: { mark: /^[ \t]*(\S.*)$/m } },
    footnotes: { unread: PINNED('footnotes, written as plain text writes them') },
    images: { unread: PINNED('images ([image: alt] and the address)') },
    'item-blocks': { unread: PINNED('lists, where the blocks under an item follow its line') },
    'link-words': { unread: PINNED("links: a link's words, then its address, kept in one post") },
    lists: { unread: PINNED('lists ("• " lines, two spaces in a level)') },
    marks: {
      excused: [
        ['strong', NO_MARKS],
        ['em', NO_MARKS],
        ['code', NO_MARKS],
        ['strike', NO_MARKS],
      ],
    },
    meta: { unread: PINNED('first post (the title and meta.description); the registry writes the blocks alone') },
    parse: { parse: { as: null, why: 'a post is plain text, which any text is: a stray mark shows as a character, it never breaks the thread; the keep tests read its words' } },
    quotes: { unread: PINNED('quotes (each line after "> ", the source as a "— " line)') },
    spans: { unread: 'a table with spans is written as plain text lays it out, which has no merged cells' },
    stats: { unread: PINNED('blocks it has no form for, written as their plain text') },
    steps: { form: null },
    terminal: { unread: PINNED('terminal blocks, written as plain text writes them') },
    title: { unread: PINNED('first post (the title); the registry writes the blocks alone, and a post has no place for a language') },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a fence's first word; the schema types it as a plain string, so the test cannot tell its kind"],
        ['kind', "a setting, written as the chart's shape; the schema types it as a plain string, so the test cannot tell its kind"],
        ['align', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['mode', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['role', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['id', "a block's name; the schema types it as a plain string, so the test cannot tell its kind"],
        ['source', 'a reference, written as an address or a short commit; the schema types it as a plain string, so the test cannot tell its kind'],
        ['sourceDefault', 'a reference, written only when it is an address; the schema types it as a plain string, so the test cannot tell its kind'],
        ['posterAt', 'a setting, the frame a player shows before it plays; the schema does not name it'],
        ['tex', "math, written as math: mc^2 as mc², each letter of a MathML row its own <mi>, \\frac as Typst's frac(a, b); the Markdown writers keep the TeX as written"],
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
      ],
    },
  },
};
