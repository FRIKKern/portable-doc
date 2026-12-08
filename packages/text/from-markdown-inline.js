// SPDX-License-Identifier: Apache-2.0
// markdown-it's token stream as a tree, the plain text of any part of it, and
// its inline tokens as PortableDoc inline nodes. The node shapes are
// Barkpark's FromMarkdown: strong, em, strikethrough and link carry
// `children`, code carries `value`.

import MarkdownIt from 'markdown-it';
import { MAX_DEPTH, MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { admonitions } from './admonition-import.js';
import { pairTags } from './inline-html.js';
import { readEmbed, srcOfEmbed } from './obsidian-embed.js';
import { shortcodes } from './shortcode-import.js';
import { asList, isMap, isTagName, linkTitle, safeUrl, str } from './util.js';

// Blocks nest in the import as deep as validate allows them, MAX_DEPTH
// (packages/validate/index.js:31): one Markdown level is one format level. A list in a list
// item, and a block in a callout's body, are each one level down, counted together, as
// checkBlock counts them (packages/validate/index.js:224). Past it, the deeper levels are kept as text, with a
// NESTING_KEPT_AS_TEXT notice (from-markdown.js).

// markdown-it builds tokens to `maxNesting` levels (each list, list item and quote
// is one) and skips the lines deeper than that. The limit is set just past what
// MAX_DEPTH lists inside lists need, and the skipped lines are kept as one
// `deep_source` token: their source, with the outer quote and list markers already
// taken off, which flattenText parses when it reaches it. So no words are lost, and
// depth costs no stack: each parse goes PARSE_LEVELS deep at most.
const PARSE_LEVELS = 2 * (MAX_DEPTH + 2);
/** GFM: tables, strikethrough, bare-URL links; raw HTML read so its text can be kept. */
export const parser = new MarkdownIt('default', { html: true, linkify: true, typographer: false, maxNesting: PARSE_LEVELS });
// Every link is parsed, and its URL kept as written; util.js safeUrl decides which become links.
parser.validateLink = () => true;
parser.normalizeLink = (url) => url;
// MkDocs and Docusaurus admonitions and content tabs (admonition-import.js).
parser.use(admonitions);
// Hugo's {{< highlight >}} shortcode, as a fence (shortcode-import.js).
parser.use(shortcodes);

// A wikilink, as Barkdown and Obsidian notes write one: [[Target]], [[Target|words]] or
// [[Target#Heading]], on one line, with no bracket inside. It is read before links, so the
// outer [ never opens one; code spans and a backslash before the first [ come first and keep it text.
export const WIKILINK = /^\[\[([^[\]|\n]+)(?:\|([^[\]\n]+))?\]\]/;
parser.inline.ruler.before('link', 'wikilink', (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x5b || state.src.charCodeAt(state.pos + 1) !== 0x5b) return false;
  const m = WIKILINK.exec(state.src.slice(state.pos, state.pos + 2048));
  if (!m || m[1].trim() === '' || (m[2] !== undefined && m[2].trim() === '')) return false;
  if (!silent) {
    const tok = state.push('wikilink', '', 0);
    tok.meta = { target: m[1].trim() };
    tok.content = (m[2] ?? m[1]).trim();
  }
  state.pos += m[0].length;
  return true;
});

// An Obsidian embed, ![[photo.png|300]], ![[clip.mp4]] or ![[Note#Heading]] (obsidian-embed.js): a
// wikilink token whose meta keeps the embed. Its content is its words: an image's alt, else the
// link's. Read before images, so the ! never opens one; `\![[Note]]` is a ! and a wikilink.
parser.inline.ruler.before('wikilink', 'wikiembed', (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x21 || state.src.charCodeAt(state.pos + 1) !== 0x5b) return false;
  const e = readEmbed(state.src.slice(state.pos, state.pos + 2048));
  if (!e) return false;
  if (!silent) {
    const tok = state.push('wikilink', '', 0);
    tok.meta = { target: e.target, embed: e };
    tok.content = e.words;
  }
  state.pos += e.length;
  return true;
});

// An Obsidian or Bear tag, #name: letters, digits, _, - and / (nesting), at least one of them no
// digit, after a space or at a line's start. Not in a link's words, nor in a heading's attribute
// block ({: #id}); in code, an address or after a backslash the rules before it keep it text.
parser.inline.ruler.push('tag', (state, silent) => {
  const { src, pos } = state;
  if (src.charCodeAt(pos) !== 0x23 || state.linkLevel > 0 || (pos > 0 && !/\s/.test(src[pos - 1]))) return false;
  const name = (/^#([\p{L}\p{N}_-][\p{L}\p{N}_\-/]*)/u.exec(src.slice(pos, pos + 256))?.[1] ?? '').replace(/\/+$/, '');
  const before = src.slice(Math.max(0, pos - 256), pos);
  if (!isTagName(name) || before.lastIndexOf('{') > before.lastIndexOf('}')) return false;
  if (!silent) {
    const tok = state.push('tag', '', 0);
    tok.content = `#${name}`;
    tok.meta = { name };
  }
  state.pos += 1 + name.length;
  return true;
});

// An Obsidian comment, %%words%%, in a paragraph: a `comment` token the core rule below drops.
// One with no closing %% is text. A space on each side becomes one.
parser.inline.ruler.push('comment', (state, silent) => {
  const { src, pos } = state;
  if (src.charCodeAt(pos) !== 0x25 || src.charCodeAt(pos + 1) !== 0x25) return false;
  const end = src.indexOf('%%', pos + 2);
  if (end < 0) return false;
  if (!silent) state.push('comment', '', 0);
  state.pos = end + 2;
  if (pos === 0 || /[ \t]/.test(src[pos - 1])) while (/[ \t]/.test(src[state.pos] ?? '')) state.pos++;
  return true;
});

// An Obsidian comment block: a line opening with %%, to the line that ends with %% (at most
// COMMENT_LINES on), as one `comment` token. A %% with words after it is an inline comment.
const COMMENT_LINES = 500;
parser.block.ruler.before('paragraph', 'comment_block', (state, startLine, endLine, silent) => {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  const start = state.bMarks[startLine] + state.tShift[startLine];
  if (state.src.slice(start, start + 2) !== '%%') return false;
  for (let line = startLine; line < Math.min(endLine, startLine + COMMENT_LINES); line++) {
    if (line > startLine && !state.isEmpty(line) && state.sCount[line] < state.blkIndent) return false;
    const from = line === startLine ? start + 2 : state.bMarks[line] + state.tShift[line];
    const words = state.src.slice(from, state.eMarks[line]);
    const at = words.indexOf('%%');
    if (at < 0) continue;
    if (words.slice(at + 2).trim() !== '') return false;
    if (silent) return true;
    state.push('comment', '', 0).map = [startLine, line + 1];
    state.line = line + 1;
    return true;
  }
  return false;
});

// Comments are dropped once parsed: each is counted on env.comments, when the parse has one,
// as { count, first, end }: the lines of the blocks that held them, from 0 in the whole text.
parser.core.ruler.push('drop_comments', (state) => {
  const seen = state.env?.comments;
  const base = state.env?.base ?? 0;
  const note = (map) => {
    if (!seen) return;
    seen.count++;
    if (!map) return;
    seen.first = Math.min(seen.first ?? Infinity, base + map[0]);
    seen.end = Math.max(seen.end ?? 0, base + map[1]);
  };
  state.tokens = state.tokens.filter((tok) => {
    if (tok.type === 'comment') {
      note(tok.map);
      return false;
    }
    if (tok.type === 'inline' && Array.isArray(tok.children) && tok.children.some((c) => c.type === 'comment')) {
      for (const c of tok.children) if (c.type === 'comment') note(tok.map);
      tok.children = tok.children.filter((c) => c.type !== 'comment');
    }
    return true;
  });
});

// What markdown-it re-scans, counted as it parses (env.work): each tokenize call adds the
// lines it took and their characters, so a line nested d deep counts d + 1 times, in
// whichever parse reaches it. The import's budget is counted from the text before parsing
// (import-work.js), and the test checks that count is never below this one. This count is
// the net behind it (env.net, shared by the import's parses). The net counts each container
// as it is entered, from the lines it will take, and settles the count when it is done; so
// should the work pass the budget, the container that would pass it is not parsed, at any
// level, the top one included: its text is kept as plain text, every word (flattenText),
// and the import gives a notice with rule 'net'. It fires only where the text's count is
// wrong, so a notice from it is a bug to report.

// markdown-it's own tokenize, except that where it would skip the lines too deep to
// parse (from the first non-blank line in this container to its end), or the net stops
// it, they are kept. Within one call the level does not change, so checking it once on
// entry is the same.
const tokenize = parser.block.tokenize.bind(parser.block);
parser.block.tokenize = (state, startLine, endLine) => {
  const env = state.env;
  env.work ??= 0;
  const line = state.skipEmptyLines(startLine);
  const end = ownEnd(state, line, endLine);
  // The work this call will take, counted on entry: its own lines and their characters.
  const ahead = env.net ? workOf(state, startLine, end) : 0;
  if (env.net) env.net.work += ahead;
  const cut = spent(env);
  if (state.level < state.md.options.maxNesting && !cut) {
    tokenize(state, startLine, endLine);
    const work = workOf(state, startLine, state.line);
    env.work += work;
    if (env.net) env.net.work += work - ahead;
    return;
  }
  if (env.net && !cut) env.net.work -= ahead; // read later, as deep source, and counted then
  if (line >= endLine || state.sCount[line] < state.blkIndent) return void (state.line = line);
  const tok = state.push('deep_source', '', 0);
  tok.content = state.getLines(line, end, state.blkIndent, false);
  tok.meta = env; // the parse's count and net, shared by every parse of its deep source
  tok.map = [(env.base ?? 0) + line, (env.base ?? 0) + end]; // its lines in the whole text, from 0
  tok.cut = cut; // the net stopped it: kept as plain text
  state.line = end;
};

// The lines from startLine to end, and their characters. A list item or quote is given the
// outer end and stops early; bMarks keeps a last entry at the source's end (lineMax is no
// guide, as a quote shrinks it to its own end).
const workOf = (state, startLine, end) =>
  Math.max(0, end - startLine) + Math.max(0, (state.bMarks[end] ?? state.src.length) - state.bMarks[startLine]);

// The end of this container's own lines: a list item is given the outer end, and its own
// lines stop at the first line indented less than it, as markdown-it's own tokenize stops
// there. A quote's lazy lines (sCount -1, markdown-it's mark) are its own.
function ownEnd(state, line, endLine) {
  if (line >= endLine || state.sCount[line] < state.blkIndent) return line;
  let end = line;
  while (end < endLine && (state.isEmpty(end) || state.sCount[end] < 0 || state.sCount[end] >= state.blkIndent)) end++;
  return end;
}

/** Whether the parse's net is past its budget. */
const spent = (env) => env.net !== undefined && env.net.work > env.net.budget;

/** Flat open/close tokens as nodes: { type, tok, children }. Iterative. */
export function tree(tokens, count = undefined) {
  const root = { children: [] };
  const stack = [root];
  for (const tok of asList(tokens)) {
    if (count) count.tokens++;
    if (tok.nesting === -1) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const node = { type: tok.nesting === 1 ? tok.type.replace(/_open$/, '') : tok.type, tok, children: [] };
    stack.at(-1).children.push(node);
    if (tok.nesting === 1) stack.push(node);
    else if (Array.isArray(tok.children)) node.children = tree(tok.children, count);
  }
  return root.children;
}

export const attr = (node, name) => str(node.tok.attrGet?.(name));

// A character reference, as markdown-it matches one (lib/common/utils.mjs).
const ENTITY = /&([a-z#][a-z0-9]{1,31});/gi;
const decodeEntities = (s) => s.replace(ENTITY, (ref) => parser.utils.unescapeAll(ref));
/** CommonMark's HTML-block tag names (spec 4.6, kind 6), as regex parts: h[1-6] is one. */
export const BLOCK_TAGS = [
  'address', 'article', 'aside', 'base', 'basefont', 'blockquote', 'body', 'caption', 'center', 'col', 'colgroup',
  'dd', 'details', 'dialog', 'dir', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'frame',
  'frameset', 'h[1-6]', 'head', 'header', 'hr', 'html', 'iframe', 'legend', 'li', 'link', 'main', 'menu', 'menuitem',
  'meta', 'nav', 'noframes', 'ol', 'optgroup', 'option', 'p', 'param', 'search', 'section', 'summary', 'table',
  'tbody', 'td', 'tfoot', 'th', 'thead', 'title', 'tr', 'track', 'ul',
];
// A <br>, or a block tag opening or closing: the words on each side of it are apart.
// The block tags are CommonMark's HTML-block names (kinds 1 and 6).
const GAP = new RegExp(`^</?(?:br|pre|${BLOCK_TAGS.join('|')})(?=[\\s/>])`, 'i');
const RAW_TAG = /^<(\/?)(script|style)(?=[\t\n\f\r />])/i;

// Keep Markdown's link and mark boundaries. A code span starting in a raw-text tag's body
// cannot consume the tag's close or the end of a link label along with visible text.
const rawBackticks = new WeakMap();
const lookaheadBackticks = new WeakMap();
const inlineRules = parser.inline.ruler.__rules__;
const htmlInline = inlineRules.find((rule) => rule.name === 'html_inline').fn;
const backticks = inlineRules.find((rule) => rule.name === 'backticks').fn;
parser.inline.ruler.at('html_inline', (state, silent) => {
  const { src, pos, posMax } = state;
  if (!htmlInline(state, silent)) return false;
  const raw = RAW_TAG.exec(src.slice(pos, pos + 9));
  if (!raw || raw[1] || src[state.pos - 2] === '/') return true;

  const name = raw[2].toLowerCase();
  // Link-label lookahead can reach past the end of the label before its bounds are known.
  const cache = silent ? lookaheadBackticks : rawBackticks;
  if (!cache.has(state)) cache.set(state, { spans: new Map(), ends: new Map() });
  const { spans, ends } = cache.get(state);
  const start = state.pos;
  // A raw-text tag inside either kind of raw text shares the outer tag's boundary.
  // Tokenizing a bounded link label must also preserve the scan for the surrounding text.
  const contains = (span) => span && pos >= span.start && pos < span.end;
  if (contains(spans.get(posMax)) || (silent && contains(rawBackticks.get(state)?.spans.get(posMax)))) return true;

  const scope = src.slice(0, posMax);
  // Only lookahead has to find a label end. Escaped and nested brackets stay within the label.
  const brackets = silent ? String.raw`|\\[\\[\]]|\[|\]` : '';
  const parts = new RegExp('`+|</' + name + '\\s*>' + brackets, 'gi');
  parts.lastIndex = start;
  const runs = [];
  let nested = 0;
  let part;
  while ((part = parts.exec(scope))) {
    const first = part[0][0];
    if (first === '<') break;
    if (first === '`') runs.push([part.index, parts.lastIndex]);
    if (first === '[') nested++;
    if (first === ']') {
      const next = scope[parts.lastIndex];
      // A close tag beyond a possible link destination belongs to the outer inline run.
      if (nested === 0 && (next === '(' || next === '[')) break;
      nested = Math.max(0, nested - 1);
    }
  }
  const end = part?.index ?? posMax;
  spans.set(posMax, { start, end });
  for (const [from, to] of runs) {
    // Without a close, lookahead must leave these ticks literal so it can find the label end.
    const close = silent && !part ? to : end;
    for (let i = from; i < to; i++) ends.set(i, Math.min(ends.get(i) ?? Infinity, close));
  }
  return true;
});

parser.inline.ruler.at('backticks', (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== 0x60) return false;
  const readClose = rawBackticks.get(state)?.ends.get(state.pos) ?? Infinity;
  const aheadClose = silent ? lookaheadBackticks.get(state)?.ends.get(state.pos) ?? Infinity : Infinity;
  const close = Math.min(readClose, aheadClose);
  const max = state.posMax;
  if (close >= max) return backticks(state, silent);
  state.posMax = close;
  try {
    return backticks(state, silent);
  } finally {
    state.posMax = max;
  }
});

/**
 * Where the tag opened at lt ends: its '>', skipping a quoted attribute value (title="a>b"), as a
 * browser does. A quote left open falls back to the first '>' after it. -1 if there is none. Linear:
 * lastQuote holds the last index of each quote mark, so an open quote never scans to the end twice.
 */
function tagEnd(s, lt, lastQuote) {
  let j = lt + 1;
  while (j < s.length) {
    const c = s[j];
    if (c === '>') return j;
    if (c === '=') {
      j += 1;
      while (j < s.length && /\s/.test(s[j])) j += 1;
      const q = s[j];
      if (q === '"' || q === "'") {
        const close = j < lastQuote[q] ? s.indexOf(q, j + 1) : -1;
        if (close === -1) return s.indexOf('>', j + 1);
        j = close + 1;
      }
      continue;
    }
    j += 1;
  }
  return -1;
}

/**
 * The visible text of raw HTML: tags, comments, scripts and styles dropped, entities
 * decoded. A '<' that opens no tag (1 < 2) stays as text. A backslash in HTML is literal, so Markdown's backslash escapes stay as typed. A <br>
 * or a block tag leaves a space between the words on each side, so they never glue. Linear.
 */
export function visibleText(html) {
  const s = str(html);
  let out = '';
  let gap = false; // a <br> or block tag since the last text
  const put = (raw) => {
    const chunk = decodeEntities(raw);
    if (chunk === '') return;
    if (gap && out !== '' && !/\s/.test(out.at(-1)) && !/\s/.test(chunk[0])) out += ' ';
    gap = false;
    out += chunk;
  };
  const lastQuote = { '"': s.lastIndexOf('"'), "'": s.lastIndexOf("'") };
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt === -1) {
      put(s.slice(i));
      break;
    }
    put(s.slice(i, lt));
    if (!/[a-z/!?]/i.test(s[lt + 1] ?? '')) {
      put('<'); // '1 < 2': a '<' not followed by a letter, '/', '!' or '?' is text, as in a browser
      i = lt + 1;
      continue;
    }
    if (s.startsWith('<!--', lt)) {
      const end = s.indexOf('-->', lt + 4);
      if (end === -1) break;
      i = end + 3;
      continue;
    }
    const gt = tagEnd(s, lt, lastQuote);
    if (gt === -1) {
      put(s.slice(lt));
      break;
    }
    const start = s.slice(lt, lt + 14);
    const hidden = RAW_TAG.exec(start);
    if (hidden && !hidden[1]) {
      const close = new RegExp(`</${hidden[2]}(?=[\\t\\n\\f\\r />])`, 'gi');
      close.lastIndex = gt + 1;
      const match = close.exec(s);
      const end = match ? tagEnd(s, match.index, lastQuote) : -1;
      if (end === -1) break;
      i = end + 1;
      continue;
    }
    if (GAP.test(start)) gap = true;
    i = gt + 1;
  }
  return out;
}

export const text = (value) => ({ type: 'text', value });

/** Join neighbouring text nodes and drop empty ones. */
export function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text') {
      if (n.value === '') continue;
      const last = out.at(-1);
      if (last?.type === 'text') {
        out[out.length - 1] = text(last.value + n.value);
        continue;
      }
    }
    out.push(n);
  }
  return out;
}

const BLOCK = new Set(['paragraph', 'heading', 'list_item', 'blockquote', 'th', 'td', 'fence', 'code_block', 'html_block', 'admonition_title', 'tab_label']);
const SEP = Symbol('separator');
// Where a container's children end in flattenText (a link's is its LinkEnd).
const LEAVE = Symbol('leave');

/** A fence's language: the first word of its info string ('' for any other node). */
export const langOf = (node) => (node.type === 'fence' ? str(node.tok.info).trim().split(/\s+/)[0] : '');

/**
 * The raw-text tag an inline HTML token opens or closes: given the tag being
 * skipped (or null), the one skipped after this token. Text inside an inline
 * <script> or <style> is not visible, so it is skipped like the tags.
 */
function rawTag(node, skipping) {
  if (node.type !== 'html_inline') return skipping;
  const tag = str(node.tok.content).trim();
  const m = RAW_TAG.exec(tag);
  if (!m) return skipping;
  const name = m[2].toLowerCase();
  if (m[1]) return skipping === name ? null : skipping;
  return skipping ?? (tag.endsWith('/>') ? null : name);
}

// A <br> tag, with or without attributes or a closing slash, is a hard break: "\n", as a
// hardbreak is. So is </br>, which browsers read as <br>.
const isBr = (node) =>
  node.type === 'html_inline' && /^<\/?br(?=[\t\n\f\r />])/i.test(str(node.tok.content).trimStart());

// Any other inline tag on the GAP list (a <ul>, <li>, <div> in a paragraph or table cell) keeps the
// words on each side of it apart, as it does in an HTML block (visibleText): a space between them.
const isGap = (node) =>
  node.type === 'html_inline' && GAP.test(str(node.tok.content).trimStart());
// Whether a space is needed between text ending `before` and text starting `after`.
const apart = (before, after) => /\S$/.test(before) && /^\S/.test(after);

function leafText(node) {
  switch (node.type) {
    case 'softbreak': return ' ';
    case 'hardbreak': return '\n';
    // Its line wraps are soft: a "\n" in text would be a hard break.
    case 'html_block': return visibleText(node.tok.content).replace(/\s+/g, ' ').trim();
    case 'html_inline': case 'hr': return '';
    default: return str(node.tok.content);
  }
}

/**
 * The plain text of some nodes, block siblings joined by a space. Iterative, so depth costs no
 * stack; a deep_source is parsed here and its nodes read in its place. `count`, when given,
 * gets each node read on `visits` and each token parsed here on `tokens`. An empty link or an
 * image with no alt shows the address its kept shape shows (inlineNode), when that is safe, and
 * its span of the text goes on `spans`, when given; with `words` (WORDS_ONLY), for a test of
 * shape or an image's alt, it adds nothing. Each ```portabledoc fence read as text goes on
 * `fences`, when given, as { tok, at }: `at` is the line its parse starts at when that is a deep
 * source's (from 0 in the whole text), else undefined, the caller's own parse.
 */
export function flattenText(nodes, count = undefined, { words = false, spans = undefined, fences = undefined, inLink = false } = {}) {
  let out = '';
  let at; // the deep source being read: the line its parse starts at
  let gap = false; // a block tag (isGap) since the last text
  let linked = inLink; // already inside an active safe link: a nested link emits no fallback address
  const glue = (chunk) => {
    if (chunk === '') return;
    if (gap && apart(out, chunk)) out += ' ';
    gap = false;
  };
  const address = (url) => {
    if (words || url === '') return;
    glue(url);
    spans?.push([out.length, out.length + url.length]);
    out += url;
  };
  let skipping = null;
  const stack = [...asList(nodes)].reverse();
  while (stack.length) {
    const node = stack.pop();
    if (node === LEAVE || node instanceof LinkEnd) {
      // A raw tag opened in a container (a mark, a link's label) skips to its end only, as in the
      // kept shape, which reads each container's children on their own (inline).
      skipping = null;
      if (node !== LEAVE) {
        linked = false;
        // A link whose label gave no text shows its address, as its kept shape does (link).
        if (out.length === node.at) address(node.url);
      }
      continue;
    }
    if (node instanceof DeepEnd) {
      at = node.at;
      continue;
    }
    if (node === SEP) {
      skipping = null;
      gap = false;
      if (out !== '' && !/\s$/.test(out)) out += ' ';
      continue;
    }
    if (!isMap(node)) continue;
    if (count) count.visits++;
    if (node.type === 'deep_source') {
      const { content, meta: env } = node.tok;
      stack.push(SEP);
      if (node.tok.cut || spent(env)) {
        // The net: the rest as plain text, and the import says so: from which line, and how many.
        const { net } = env;
        net.fired = true;
        net.line = Math.min(net.line ?? Infinity, node.tok.map[0] + 1);
        net.lines = (net.lines ?? 0) + content.replace(/\n+$/, '').split('\n').length;
        if (!skipping) out += `${out === '' || /\s$/.test(out) ? '' : ' '}${content.replace(/\s+/g, ' ').trim()}`;
        continue;
      }
      const base = env.base;
      env.base = node.tok.map[0]; // the deep source's lines count from its first line
      const nodes = tree(parser.parse(content, env), count);
      env.base = base;
      stack.push(new DeepEnd(at));
      at = node.tok.map[0];
      for (let i = nodes.length - 1; i >= 0; i--) stack.push(nodes[i]);
      continue;
    }
    if (fences && langOf(node) === 'portabledoc') fences.push({ tok: node.tok, at });
    if (BLOCK.has(node.type)) stack.push(SEP);
    if (node.type === 'image') {
      if (skipping) continue;
      const alt = imageAlt(node, count);
      glue(alt);
      if (alt) out += alt;
      else address(imageSrc(node));
    } else if (node.type === 'link' || (node.children.length && !BLOCK.has(node.type))) {
      // In raw text that is skipped, a container is skipped whole (a link's label and address too),
      // as in its kept shape: a closing tag in it does not end the skip. A block ends any skip (SEP).
      if (skipping) continue;
      const url = node.type === 'link' && !linked ? safeUrl(attr(node, 'href')) : null;
      if (url !== null) {
        linked = true;
        stack.push(new LinkEnd(url, out.length));
      } else stack.push(LEAVE);
      for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
    } else if (node.children.length) for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
    else if (node.type === 'html_inline') {
      if (!skipping && isBr(node)) out += '\n';
      else if (!skipping && isGap(node)) gap = true;
      skipping = rawTag(node, skipping);
    } else if (!skipping) {
      const leaf = leafText(node);
      glue(leaf);
      out += leaf;
    }
  }
  return out;
}

// Where a deep source's nodes end in flattenText, and the deep source read before it, if any.
class DeepEnd {
  constructor(at) {
    this.at = at;
  }
}

// Where an active link's label ends in flattenText: its safe address and out's length at its start.
class LinkEnd {
  constructor(url, at) {
    this.url = url;
    this.at = at;
  }
}

/** flattenText's option for words only: no address is a word. */
export const WORDS_ONLY = Object.freeze({ words: true });
const IN_LINK = Object.freeze({ inLink: true });

// An image's alt: its words only (CommonMark), never an address and never its Markdown source: a
// label with no words gives none. Its kept shape is a link labelled by its alt, else by its address
// when that is safe (inlineNode), and so is its text.
const imageAlt = (node, count = undefined) => flattenText(node.children, count, WORDS_ONLY);
const imageSrc = (node) => (safeUrl(attr(node, 'src')) === null ? '' : attr(node, 'src'));

function link(href, children, rawTitle = undefined) {
  const url = safeUrl(href);
  if (url === null) return children;
  const title = linkTitle(rawTitle);
  return [{ type: 'link', href: url, ...(title ? { title } : {}), children: children.length ? children : [text(url)] }];
}

// A mark, link or image is written as a node over a list of children: its own level, the list's and
// its children's, as validate counts a value's levels. A link or image writes a child even with none
// in the source (its address, or its label). It keeps its shape while its children stay within
// MAX_VALUE_DEPTH; past that it is its plain text, and every word is kept. `level` is the level of
// the list the node goes into.
function inlineNode(node, level, past, inLink) {
  if ((node.children.length || ['link', 'image', 'wikilink'].includes(node.type)) && level + 3 > MAX_VALUE_DEPTH) {
    if (past) past.past = true;
    return [text(flattenText([node], undefined, inLink ? IN_LINK : undefined))];
  }
  const inner = (linked = inLink) => inline(node.children, level + 2, past, linked);
  const wrap = (type) => {
    const children = inner();
    return children.length ? [{ type, children }] : [];
  };
  switch (node.type) {
    case 'text': case 'text_special': return [text(str(node.tok.content))];
    case 'strong': return wrap('strong');
    case 'em': return wrap('em');
    case 's': return wrap('strikethrough');
    case 'code_inline': return [{ type: 'code', value: str(node.tok.content) }];
    case 'tag': return [{ type: 'tag', name: node.tok.meta.name }];
    // <code> in inline HTML (inline-html.js): its words as code, as `code` gives them.
    case 'code_html': {
      const value = flattenText(node.children, undefined, WORDS_ONLY);
      return value ? [{ type: 'code', value }] : [];
    }
    case 'softbreak': return [text(' ')];
    case 'hardbreak': return [text('\n')];
    case 'link': {
      const url = inLink ? null : safeUrl(attr(node, 'href'));
      if (url === null) return inner();
      return link(url, inner(true), attr(node, 'title'));
    }
    // [[Target|words]]: its words are its children, and [[Target]] reads as its target.
    case 'wikilink': {
      // An image or video embed among words is a link to it labelled by its words, as an inline image is.
      const e = node.tok.meta.embed;
      if (e && e.kind !== 'note') return link(srcOfEmbed(e), [text(str(node.tok.content))]);
      return [{ type: 'wikilink', target: node.tok.meta.target, ...(e ? { embed: true } : {}), children: [text(str(node.tok.content))] }];
    }
    case 'image': {
      // An image is a link to it, labelled by its alt text (Barkpark's chat rule), or by its
      // address when that is safe. An unsafe address never shows, not even as text.
      const label = imageAlt(node) || imageSrc(node);
      return link(attr(node, 'src'), label ? [text(label)] : []);
    }
    // An inline tag not paired (inline-html.js) is dropped, but a <br> is a hard break; the text
    // around it is a token of its own.
    case 'html_inline': return isBr(node) ? [text('\n')] : [];
    default: return node.children.length ? inner() : [text(str(node.tok.content))];
  }
}

/**
 * Inline nodes (the children of markdown-it `inline` nodes) as PortableDoc inline content, for a
 * list at value level `level` of the doc object ({ blocks }). Marks kept as text past
 * MAX_VALUE_DEPTH set `past.past`, when `past` is given.
 */
export function inline(nodes, level, past = undefined, inLink = false) {
  const out = [];
  let skipping = null;
  let gap = false; // a block tag (isGap) since the last node
  // The text a node starts or ends with; a node with no text of its own counts as a word.
  const edge = (node, end) => (typeof node.value === 'string' ? node.value : 'x').at(end ? -1 : 0) ?? '';
  // A paired <a>, <b>, <i>, <code>... is a node over the nodes it holds, as a Markdown mark is.
  for (const n of pairTags(asList(nodes), rawTag, decodeEntities)) {
    if (n.type === 'html_inline') {
      if (!skipping && isBr(n)) out.push(text('\n'));
      else if (!skipping && isGap(n)) gap = true;
      skipping = rawTag(n, skipping);
      continue;
    }
    if (skipping) continue;
    for (const node of n.type === 'inline' ? inline(n.children, level, past, inLink) : inlineNode(n, level, past, inLink)) {
      if (node.type === 'text' && node.value === '') continue;
      if (gap && out.length && apart(edge(out.at(-1), true), edge(node, false))) out.push(text(' '));
      gap = false;
      out.push(node);
    }
  }
  return merge(out);
}
