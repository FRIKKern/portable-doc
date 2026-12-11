// SPDX-License-Identifier: Apache-2.0
// markdown-it's token stream as a tree, the plain text of any part of it, and
// its inline tokens as PortableDoc inline nodes. The node shapes are
// Barkpark's FromMarkdown: strong, em, strikethrough and link carry
// `children`, code carries `value`.

import MarkdownIt from 'markdown-it';
import { MAX_DEPTH, MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { admonitions } from './admonition-import.js';
import { BODY_START, IMG_ALT, imgAltShown, imgAttrs, installImgAlt, pairTags } from './inline-html.js';
import { readEmbed, srcOfEmbed } from './obsidian-embed.js';
import { BROWSER_ALT, RAW_TAG, SELF_CLOSED_SHUT, SPLIT_REST, foreignStart, foreignStep, inForeignContent, inlineRawTag, installRawHtmlScanner, rawTextEnds, selfClosing } from './raw-html-scanner.js';
import { BLOCK_AFTER, PLAIN_HTML_START, REREAD, browserStream, installBodyStart, installRawTextAcrossBlocks } from './raw-text-blocks.js';
import { shortcodes } from './shortcode-import.js';
import { installTemplateContent } from './template-content.js';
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
    // Its source, which a browser reads as text and tags (installRawPastContainer).
    tok.markup = m[0];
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
// A self-closed <script/> or <style/> the scanner reads open.
const selfClosedOpen = (tok) => tok.type === 'html_inline' && !tok[SELF_CLOSED_SHUT] && tok.content.endsWith('/>') && RAW_TAG.exec(tok.content)?.[1] === '';
const holdsSelfClosed = (tokens) => tokens.some((tok) => selfClosedOpen(tok) || (tok.children && holdsSelfClosed(tok.children)));
// Whether every piece of `open` is a piece of `shut`, in order.
const piecesWithin = (open, shut) => {
  let at = 0;
  for (const piece of open) {
    while (at < shut.length && shut[at] !== piece) at++;
    if (at++ === shut.length) return false;
  }
  return true;
};

/**
 * A browser ignores the slash on a self-closed <script/> or <style/> and opens raw text, which
 * hides the text after it; main read the tag closed and showed that text. An inline source that
 * holds one is read both ways. The open reading is kept where every piece of text it shows, the
 * closed reading shows too, in order. Where the import reads the open tag unlike a browser (a
 * close inside a Markdown construct, say), the open reading could show a word the closed one
 * hid: then the source reads closed, as on main.
 */
function installSelfClosedRawTags(md) {
  // The text a reading shows, in pieces: its words, cut at each text token's ends too, so text
  // the closed reading glues across a tag (a<style/>b) is two pieces. A NUL marks the ends: the
  // parser reads none from the source (it reads U+FFFD).
  // `rest`: keep the rest of a tag a raw text ended in (SPLIT_REST). The open reading leaves it
  // out: the closed reading reads that tag whole, so never shows it, and the scanner splits there
  // only where a browser's raw text ends at the same close (#3109).
  const piecesOf = (tokens, rest = true) => {
    const marked = [];
    const mark = (list) => {
      for (const t of list) {
        if (t.type === 'text' || t.type === 'text_special' || t.type === 'code_inline') {
          marked.push([t, t.content]);
          t.content = rest || !t[SPLIT_REST] ? `\0${t.content}\0` : '\0';
        }
        if (t.children) mark(t.children);
      }
    };
    mark(tokens);
    try {
      return flattenText(tree(tokens)).split(/[\s\0]+/).filter(Boolean);
    } finally {
      for (const [t, content] of marked) t.content = content;
    }
  };
  md.core.ruler.before('raw_text_across_blocks', 'raw_self_closed', (state) => {
    for (const tok of state.tokens) {
      if (tok.type !== 'inline' || !tok.children || !tok.content.includes('/>') || !holdsSelfClosed(tok.children)) continue;
      const shut = [];
      shutSelfClosed(() => md.inline.parse(tok.content, md, state.env, shut));
      const shown = piecesOf(shut);
      if (piecesWithin(piecesOf(tok.children, false), shown)) continue;
      // A split can show text the closed reading hid, as a browser does (`<script/>a <script> <!--
      // </script> --> b` shows b): then read the tag open with each raw text whole, as before #3109's
      // splits, which shows no more than that. Else read it closed.
      const whole = [];
      keepRawWhole(() => md.inline.parse(tok.content, md, state.env, whole));
      tok.children = piecesWithin(piecesOf(whole), shown) ? whole : shut;
    }
  });
}

const decodeEntities = (s) => s.replace(ENTITY, (ref) => parser.utils.unescapeAll(ref));
/** CommonMark's HTML-block tag names (spec 4.6, kind 6), as regex parts: h[1-6] is one. */
export const BLOCK_TAGS = [
  'address', 'article', 'aside', 'base', 'basefont', 'blockquote', 'body', 'caption', 'center', 'col', 'colgroup',
  'dd', 'details', 'dialog', 'dir', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'frame',
  'frameset', 'h[1-6]', 'head', 'header', 'hr', 'html', 'iframe', 'legend', 'li', 'link', 'main', 'menu', 'menuitem',
  'meta', 'nav', 'noframes', 'ol', 'optgroup', 'option', 'p', 'param', 'search', 'section', 'summary', 'table',
  'tbody', 'td', 'tfoot', 'th', 'thead', 'title', 'tr', 'track', 'ul',
];
// Elements a browser reads raw text or RCDATA in, or reads tags in unlike the body.
const UNTRACKED = /^<(?:textarea|title|xmp|iframe|noembed|noframes|noscript|plaintext|select|template)(?=[\t\n\f\r />])/i;
// A start tag after which a browser reads text raw and shows it (RCDATA, RAWTEXT, PLAINTEXT).
const RAW_SHOWN_START = /^<(?:textarea|title|xmp|iframe|noembed|noframes|noscript|plaintext)(?=[\t\n\f\r />])/i;
// Those of them that a close ends (not <plaintext>), with the name.
const RAW_SHOWN_NAME = /^<(textarea|title|xmp|iframe|noembed|noframes|noscript)(?=[\t\n\f\r />])/i;

/**
 * The '<' of the first close of the raw-shown element `name` in s from `from` on, as a browser's
 * tokenizer ends RCDATA or RAWTEXT (`</name` then a space, '/' or '>'), or -1; and just past its
 * '>' (tagEnd), or -1 where it has none or a quote left open (`open`). `seen` keeps the last answer per name:
 * callers ask with `from` rising, so it holds while `from` is not past it, and the scans stay linear.
 */
function rawShownClose(s, name, from, lastQuote, seen) {
  const last = seen.get(name);
  if (last && (last.at === -1 || last.at >= from)) return last;
  const close = new RegExp(`</${name}(?=[\\t\\n\\f\\r />])`, 'gi');
  close.lastIndex = from;
  const at = close.exec(s)?.index ?? -1;
  const shut = { back: false, quote: '' };
  const gt = at === -1 ? -1 : tagEnd(s, at, lastQuote, shut);
  const answer = { at, end: gt === -1 || shut.back ? -1 : gt + 1, open: shut.back };
  seen.set(name, answer);
  return answer;
}
// An <img> start tag (an <image> a browser reads as one): its alt shows wherever its tag ends.
const IMG_START = /^<im(?:g|age)(?=[\t\n\f\r />])/i;
// A <br>, or a block tag opening or closing: the words on each side of it are apart.
// The block tags are CommonMark's HTML-block names (kinds 1 and 6).
const GAP = new RegExp(`^</?(?:br|pre|${BLOCK_TAGS.join('|')})(?=[\\s/>])`, 'i');
const { shutSelfClosed, keepRawWhole } = installRawHtmlScanner(parser);

const tagSpace = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\f' || c === '\r';
// The tag states of a browser's tokenizer (HTML spec 13.2.5.8-13.2.5.40), as tagEnd follows them.
const T_NAME = 0;
const T_BEFORE_ATTR = 1;
const T_ATTR = 2;
const T_AFTER_ATTR = 3;
const T_BEFORE_VALUE = 4;
const T_UNQUOTED = 5;
const T_AFTER_QUOTED = 6;
const T_SELF_CLOSING = 7;

/**
 * Where the tag opened at lt ends: its '>', as a browser's tokenizer finds it. A quoted value
 * (title="a>b") is skipped, but a quote only opens one right after an attribute's '=': an '=' that
 * starts an attribute's name (<div =">) or sits in an unquoted value (<g a=b=">) is part of that
 * name or value, and so is a quote after it. A bogus comment (<?x, <!x, </ x), a doctype or (in
 * HTML) a CDATA section ends at its first '>'. A quote left open falls back to the first '>' after
 * it (and sets `fell.back`, given `fell`). -1 if there is none. Linear: lastQuote holds the last
 * index of each quote mark, so an open quote never scans to the end twice.
 */
function tagEnd(s, lt, lastQuote, fell = undefined) {
  const first = s[lt + 1];
  if (first === '!' || first === '?' || (first === '/' && !/[a-z]/i.test(s[lt + 2] ?? ''))) return s.indexOf('>', lt + 2);
  let state = T_NAME;
  for (let j = first === '/' ? lt + 2 : lt + 1; j < s.length; j++) {
    const c = s[j];
    switch (state) {
      case T_NAME:
        if (c === '>') return j;
        if (tagSpace(c)) state = T_BEFORE_ATTR;
        else if (c === '/') state = T_SELF_CLOSING;
        break;
      case T_BEFORE_ATTR:
        if (c === '>') return j;
        if (c === '/') state = T_SELF_CLOSING;
        else if (!tagSpace(c)) state = T_ATTR; // an '=' here starts the name
        break;
      case T_ATTR:
        if (c === '>') return j;
        if (tagSpace(c)) state = T_AFTER_ATTR;
        else if (c === '/') state = T_SELF_CLOSING;
        else if (c === '=') state = T_BEFORE_VALUE;
        break;
      case T_AFTER_ATTR:
        if (c === '>') return j;
        if (c === '/') state = T_SELF_CLOSING;
        else if (c === '=') state = T_BEFORE_VALUE;
        else if (!tagSpace(c)) state = T_ATTR;
        break;
      case T_BEFORE_VALUE:
        if (c === '>') return j;
        if (c === '"' || c === "'") {
          const close = j < lastQuote[c] ? s.indexOf(c, j + 1) : -1;
          if (close === -1) {
            if (fell) {
              fell.back = true;
              fell.quote = c;
            }
            return s.indexOf('>', j + 1);
          }
          j = close;
          state = T_AFTER_QUOTED;
        } else if (!tagSpace(c)) state = T_UNQUOTED;
        break;
      case T_UNQUOTED:
        if (c === '>') return j;
        if (tagSpace(c)) state = T_BEFORE_ATTR;
        break;
      case T_AFTER_QUOTED:
      case T_SELF_CLOSING:
        if (c === '>') return j;
        if (state === T_AFTER_QUOTED && tagSpace(c)) state = T_BEFORE_ATTR;
        else if (state === T_AFTER_QUOTED && c === '/') state = T_SELF_CLOSING;
        else {
          state = T_BEFORE_ATTR;
          j--; // read again
        }
        break;
    }
  }
  return -1;
}

/**
 * Just past the end of the comment opened at lt, as a browser ends it: at <!--> or <!---> (an
 * abrupt close), else at the first --> or --!>. -1 if it has none. `next` keeps the last
 * position each close was found at, so comments read in order never scan the source twice.
 */
function commentEnd(s, lt, next) {
  if (s[lt + 4] === '>') return lt + 5;
  if (s.startsWith('->', lt + 4)) return lt + 6;
  const from = lt + 4;
  if (next.close !== -1 && next.close < from) next.close = s.indexOf('-->', from);
  if (next.bang !== -1 && next.bang < from) next.bang = s.indexOf('--!>', from);
  const { close, bang } = next;
  if (close === -1 && bang === -1) return -1;
  if (bang === -1 || (close !== -1 && close < bang)) return close + 3;
  return bang + 4;
}

/** Just past the first --> after the comment opened at lt, or -1: main's reading (commentEnd). */
function plainCommentEnd(s, lt, next) {
  if (next.close !== -1 && next.close < lt + 4) next.close = s.indexOf('-->', lt + 4);
  return next.close === -1 ? -1 : next.close + 3;
}

/**
 * An HTML block's visible text, on one line: its line wraps are soft. Read as from plain HTML
 * (visibleText foreignKnown) where the page's tags show a browser starts it there: PLAIN_HTML_START,
 * or BODY_START past a <template> or <select> that pass no longer follows. Else a comment a browser
 * ends early (<!-->) reads on to its -->, past a <select> the browser opens, and an <img> in that
 * <select> showed its alt (census, week 50).
 */
export const htmlBlockText = (tok) => visibleText(tok.content, tok[PLAIN_HTML_START] === true || tok[BODY_START] === true, tok[IMG_ALT] === true, tok[BLOCK_AFTER]).replace(/\s+/g, ' ').trim();

/**
 * The visible text of raw HTML: tags, comments, scripts and styles dropped, entities
 * decoded. A '<' that opens no tag (1 < 2) stays as text. A backslash in HTML is literal, so Markdown's backslash escapes stay as typed. A <br>
 * or a block tag leaves a space between the words on each side, so they never glue. Linear.
 * `foreignKnown`: the HTML starts in plain HTML, so a <style/> or <script/> in an <svg> or <math>
 * it opens is closed (foreignStep); else such a tag hides, as an HTML one does. Where this reads
 * unlike a browser (a <script>'s end, a tag or quote left open, an element whose text is raw, a
 * <select> or <template>), the rest reads as if not known; and once such a tag was read closed,
 * the whole of it, so that it shows no text a browser may hide there.
 * `imgAlt`: an <img> shows its alt, as in a browser (inline-html.js IMG_ALT), until an UNTRACKED
 * element opens; else an <img> shows nothing, as before.
 * `after`: what the blocks after it give a browser (BLOCK_AFTER): an <img> left open whose quote and
 * tag they end reads as main read it, and shows its alt.
 */
export function visibleText(html, foreignKnown = false, imgAlt = false, after = undefined, rawJumps = true) {
  const s = str(html);
  let out = '';
  let gap = false; // a <br> or block tag since the last text
  let last = ''; // out's last char: out.at(-1) would flatten the growing string each time (quadratic)
  const put = (raw, decode = true) => {
    const chunk = decode ? decodeEntities(raw) : raw;
    if (chunk === '') return;
    if (gap && last !== '' && !/\s/.test(last) && !/\s/.test(chunk[0])) out += ' ';
    gap = false;
    out += chunk;
    last = chunk.at(-1);
  };
  const lastQuote = { '"': s.lastIndexOf('"'), "'": s.lastIndexOf("'") };
  const closes = { close: -2, bang: -2 }; // commentEnd's last finds
  let foreign = foreignKnown ? foreignStart() : null;
  const fell = { back: false, quote: '' };
  // An <img> left open shows its alt where the blocks after it end its value and tag (`after`,
  // BLOCK_AFTER): read as main read it.
  const imgEnds = (lt) => after?.tag === true && (!fell.back || after[fell.quote] === true) && IMG_START.test(s.slice(lt, lt + 7));
  let owed = false; // a <style/> or <script/> read closed
  let rawShown = false; // an element whose text a browser reads raw, and shows, was read
  let unlike = false; // a <textarea>, <template>… (UNTRACKED) opened: no <img> alt shows past it
  const closesSeen = new Map(); // rawShownClose's last answer per name
  // Where the reading parts from a browser's: stop following <svg> and <math>.
  let jumped = false; // a raw-shown element's text was read to its close (rawJumps)
  const again = () => visibleText(html, foreignKnown, imgAlt, after, false);
  // Where a <script> whose start tag ends at gt ends, as a browser's script data ends it: the '<' of
  // its end tag, or -1 (none in the block). With no <!-- before its first </script, there; else its
  // escape states are followed (rawTextEnds). The finds are kept and asked with gt rising: linear.
  const scriptFinds = { open: -2, close: -2 };
  const scriptClose = /<\/script(?=[\t\n\f\r />])/gi;
  const scriptEnd = (gt) => {
    const from = gt + 1;
    if (scriptFinds.open !== -1 && scriptFinds.open < from) scriptFinds.open = s.indexOf('<!--', from);
    if (scriptFinds.close !== -1 && scriptFinds.close < from) {
      scriptClose.lastIndex = from;
      scriptFinds.close = scriptClose.exec(s)?.index ?? -1;
    }
    if (scriptFinds.open === -1 || (scriptFinds.close !== -1 && scriptFinds.open > scriptFinds.close)) return scriptFinds.close;
    const at = rawTextEnds('script').feed(s.slice(from));
    return at === -1 ? -1 : from + at;
  };
  const diverged = () => {
    foreign = null;
    return owed;
  };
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
      // A browser ends a comment at <!--> or <!---> too, and at --!>: read so where the block is
      // known to start in plain HTML. Else a tag an earlier block left open may hold it, and the
      // comment runs to its -->, as main read it.
      const end = foreignKnown ? commentEnd(s, lt, closes) : plainCommentEnd(s, lt, closes);
      if (foreign && end === -1 && diverged()) return visibleText(html, false, imgAlt);
      if (end === -1) break;
      i = end;
      continue;
    }
    // In <svg> or <math>, a CDATA section is text to its ]]>, or to the end, as a browser reads it.
    if (foreign !== null && inForeignContent(foreign) && s.startsWith('<![CDATA[', lt)) {
      const end = s.indexOf(']]>', lt + 9);
      put(s.slice(lt + 9, end === -1 ? s.length : end));
      if (end === -1) break;
      i = end + 3;
      continue;
    }
    const gt = tagEnd(s, lt, lastQuote, fell);
    // A quoted value holds a '>': in <svg> or <math>, the rest reads as if not known. In plain HTML
    // the tag ends where tagEnd says, as a browser ends it.
    if (foreign && (foreign.open.length || foreign.unsure) && s.indexOf('>', lt) !== gt && diverged()) {
      return visibleText(html, false, imgAlt);
    }
    if (gt === -1) {
      // Plain HTML here, as far as the reading can tell: no <svg> or <math> open, or one that may be.
      const plainHere = foreign !== null && !foreign.open.length && !foreign.unsure;
      if (diverged()) return visibleText(html, false, imgAlt);
      // A tag or bogus comment left open (</1, <?x, <a b) runs on, in a browser, past the block's
      // end to a later '>': the rest is hidden, where the block is known to start in plain HTML and
      // no element whose text is raw came before, as for a quote left open (#3109). In <svg> or
      // <math> too, but for <![CDATA[, which is text there.
      if ((plainHere || (foreignKnown && !s.startsWith('<![CDATA[', lt))) && !rawShown && !imgEnds(lt)) break;
      if (jumped) return again();
      put(s.slice(lt));
      break;
    }
    const start = s.slice(lt, lt + 14);
    // A <textarea>, <iframe>… opened in plain HTML, with its close in the block: a browser reads its
    // text raw to the first close (RCDATA, RAWTEXT), shows it, and reads plain HTML again past it.
    // Read so, and a tag or quote left open later in the block hides the rest, as it does with no
    // such element (raw-text-blocks.js shows the same text).
    const shownRaw = rawJumps && foreign !== null && !foreign.open.length && !foreign.unsure && !fell.back ? RAW_SHOWN_NAME.exec(start) : null;
    if (shownRaw) {
      const name = shownRaw[1].toLowerCase();
      const { at, end, open } = rawShownClose(s, name, gt + 1, lastQuote, closesSeen);
      // Its end tag's quote left open hides the rest, as a <script>'s does.
      if (end !== -1 || (open && !rawShown)) {
        if (GAP.test(start)) gap = true;
        put(s.slice(gt + 1, at), name === 'textarea' || name === 'title');
        jumped = true;
        if (end === -1) break;
        if (GAP.test(s.slice(at, at + 14))) gap = true;
        unlike = true;
        i = end;
        continue;
      }
    }
    const hidden = RAW_TAG.exec(start);
    // A <script> in plain HTML ends where a browser's script data ends it (scriptEnd): the reading
    // stays known past it.
    const plainScript = hidden && !hidden[1] && hidden[2].toLowerCase() === 'script' && foreign !== null && !foreign.open.length && !foreign.unsure && !fell.back;
    if ((fell.back || (foreign && UNTRACKED.test(start))) && diverged()) return visibleText(html, false, imgAlt);
    // Past a raw-shown element's close, where the reading below is not known (it reads on, unlike a
    // browser may), read the block as before, with no such element read to its close.
    const quoteHides = fell.back && foreignKnown && !rawShown && !imgEnds(lt);
    if (jumped && ((fell.back && !quoteHides) || UNTRACKED.test(start) || (hidden && !hidden[1] && hidden[2].toLowerCase() === 'script' && !plainScript))) return again();
    // A quote left open runs on, in a browser, to the end of the block and past it: the rest is
    // the tag's, and hidden, where the block is known to start in plain HTML and no element whose
    // text is raw (a <textarea>, say) came before; else read on from the first '>', as main did.
    if (quoteHides) break;
    // In <svg> or <math> the slash closes a <style/> or <script/>: it hides nothing.
    const closed = foreign !== null && inForeignContent(foreign) && hidden && !hidden[1] && selfClosing(s.slice(lt, gt + 1));
    owed ||= closed;
    if (foreign && !hidden) foreignStep(foreign, s.slice(lt, gt + 1));
    if (hidden && !hidden[1] && !closed) {
      // A <script>'s end can lie past its first close; in <svg> or <math>, a <style> holds tags.
      if (((hidden[2].toLowerCase() === 'script' && !plainScript) || (foreign !== null && inForeignContent(foreign))) && diverged()) return visibleText(html, false, imgAlt);
      const name = hidden[2].toLowerCase();
      let closeAt;
      if (plainScript) closeAt = scriptEnd(gt);
      else {
        const close = new RegExp(`</${name}(?=[\\t\\n\\f\\r />])`, 'gi');
        close.lastIndex = gt + 1;
        closeAt = close.exec(s)?.index ?? -1;
      }
      if (closeAt === -1) break;
      const shut = { back: false, quote: '' };
      const end = tagEnd(s, closeAt, lastQuote, shut);
      if (end === -1) break;
      // Its end tag's quote left open hides the rest, as a start tag's does.
      if (shut.back && foreignKnown && !rawShown) break;
      i = end + 1;
      continue;
    }
    rawShown ||= RAW_SHOWN_START.test(start);
    if (GAP.test(start)) gap = true;
    // An <img> shows its alt, as a browser does, unless an element it reads unlike the body opened.
    unlike ||= UNTRACKED.test(start);
    const alt = !imgAlt || unlike ? undefined : imgAttrs(s.slice(lt, gt + 1))?.alt;
    if (alt) put(alt);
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
  const m = inlineRawTag(node.tok);
  if (!m) return skipping;
  const name = m[2].toLowerCase();
  if (m[1]) return skipping === name ? null : skipping;
  // A self-closed <script/> or <style/> opens raw text, as in a browser, unless read closed (SELF_CLOSED_SHUT).
  return skipping ?? (node.tok[SELF_CLOSED_SHUT] ? null : name);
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
    case 'html_block': return htmlBlockText(node.tok);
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
      else if (!skipping) {
        // An <img> shows its alt where a browser does (inline-html.js IMG_ALT), as in its kept shape.
        const alt = imgAltShown(node, decodeEntities);
        glue(alt);
        out += alt;
      }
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
// when that is safe (inlineNode), and so is its text. An alt that holds HTML is the alt a browser
// shows (raw-html-scanner.js BROWSER_ALT): an attribute, so its HTML as written.
export const imageAlt = (node, count = undefined) => node.tok?.[BROWSER_ALT] ?? flattenText(node.children, count, WORDS_ONLY);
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

// A page where a browser may read a <script> or <style> unlike the body: in <svg> or <math>, or
// as text in an element whose text is raw or RCDATA, or past a <template> or <select>.
const NOT_BODY = /<(?:svg|math|template|select|textarea|title|xmp|iframe|noembed|noframes|noscript|plaintext)(?=[\t\n\f\r />])/i;

/**
 * A <script> or <style> opened in a link's label or a mark, or a wikilink a browser reads as text
 * and a raw tag ([[<style>]]): a browser's raw text runs on past the container, through its
 * closing tags, to the first close of it in the HTML the browser's markdown-it writes. The
 * import's walk ends a raw text with its container (inline), and shows a wikilink's words, so the
 * words between would show. Here each such block is read as a browser reads it: its tokens, as
 * the browser's markdown-it makes them, are fed to the browser's tokenizer (browserStream), which
 * tells where the raw text ends. What lies between is dropped, the closing tokens of containers
 * opened before it kept, and a container opened in it shows what it holds past the close as
 * plain text, as in a browser. With no close in the block, the rest of it is dropped, and the
 * pass across blocks (raw-text-blocks.js) hides the blocks after it, to the close. Only where a
 * browser's markdown-it gives the same HTML tokens, in the same order, up to the raw tag; and
 * where the close is not one of those, the rest of the block is dropped too (a loss, never a
 * leak). Where the browser does not open raw text there, or the raw text closes in the
 * wikilink itself, the import's reading stands. Where a browser opens such a raw text in a label
 * the import reads otherwise (an image, say), and the import would show a word the browser hides,
 * the block is the browser's text. Only in blocks that end before the first line that opens
 * something a browser reads a raw tag in unlike the body (NOT_BODY). A block the pass across
 * blocks read anew (REREAD) is not the source a browser reads: there, as in week 51, only where no
 * close of the tag follows in the page is the rest of the block dropped. Linear: each block is
 * parsed once more, its tokens fed to the browser's tokenizer at most three times, and the page
 * searched once for each name's close.
 */
function installRawPastContainer(md) {
  const browser = new md.constructor('default', { html: true });
  const { renderer } = browser;
  const htmlOf = (src, env) => (browser.parseInline(src, env)[0]?.children ?? []).filter((t) => t.type === 'html_inline').map((t) => t.content);
  const parse = (src, env) => browser.parseInline(src, env)[0]?.children ?? [];
  const render = (list, j, env) => {
    const rule = renderer.rules[list[j].type];
    return rule ? rule(list, j, browser.options, env, renderer) : renderer.renderToken(list, j, browser.options);
  };
  md.core.ruler.after('raw_text_across_blocks', 'raw_past_container', (state) => {
    const { src } = state;
    if (state.inlineMode || !RAW_ANYWHERE.test(src)) return;
    const env = { references: state.env?.references };
    // Only blocks that end before the first line that opens something a browser reads unlike the
    // body: later passes read a <template> or <select> from the import's HTML tokens as written.
    const unlike = NOT_BODY.exec(src)?.index ?? -1;
    let limit = Infinity;
    if (unlike !== -1) for (let at = src.indexOf('\n'), n = 0; ; at = src.indexOf('\n', at + 1), n++) if (at === -1 || at >= unlike) { limit = n; break; }
    let lineStarts = null;
    const lineAt = (line) => {
      if (!lineStarts) {
        lineStarts = [0];
        for (let at = src.indexOf('\n'); at !== -1; at = src.indexOf('\n', at + 1)) lineStarts.push(at + 1);
      }
      return lineStarts[line] ?? src.length;
    };
    // Whether a close of `name` is in the page at or past the block's start: the first such close
    // is kept per name, as blocks come in source order.
    let start = 0; // the first line of the block an inline source is in (a table cell's is its row's)
    const closes = { script: { from: -1, at: -1 }, style: { from: -1, at: -1 } };
    const closeAfter = (name) => {
      const from = lineAt(start);
      const c = closes[name];
      if (!(c.from !== -1 && c.at === -1) && c.at < from) {
        const re = name === 'script' ? /<\/script(?=[\t\n\f\r />]|$)/gi : /<\/style(?=[\t\n\f\r />]|$)/gi;
        re.lastIndex = from;
        c.at = re.exec(src)?.index ?? -1;
      }
      c.from = from;
      return c.at !== -1;
    };
    let end = 0; // the line past that block
    for (const tok of state.tokens) {
      if (tok.map) [start, end] = tok.map;
      if (end > limit) break;
      if (tok.type === 'inline' && tok.children && RAW_ANYWHERE.test(tok.content)) {
        const children = pastContainer(tok, state, { env, htmlOf, parse, render, reread: tok[REREAD] === true, closeAfter });
        if (children) tok.children = children;
      }
    }
  });
}
const RAW_ANYWHERE = /<(?:script|style)(?=[\t\n\f\r />])/i;
// Text a browser shows that holds no word (`">`, a tag's rest past the close in it).
const NO_WORD = /^[^\p{L}\p{N}]*$/u;

// The source text of tokens [from, to), after `lead`: the same in the import's tokens and the
// browser's where both read that stretch of the source alike (not, say, a code span one of them
// reads over a tag).
function sourceOf(list, from, to, lead) {
  let out = lead;
  for (let j = from; j < to; j++) {
    const t = list[j];
    if (t.type === 'wikilink') out += t.markup ?? '\u0000';
    else if (t.type === 'softbreak' || t.type === 'hardbreak') out += '\n';
    else if (t.type === 'text' || t.type === 'text_special' || t.type === 'html_inline') out += t.content;
    else if (t.type === 'code_inline') out += `\u0001${t.content}\u0001`;
    else if (t.type === 'tag') out += `#${t.meta?.name ?? '\u0000'}`;
    else if (t.nesting === 0 && t.type !== 'image') out += '\u0000';
  }
  return out;
}

// Where in `list` past `from` the token is that `theirs[at]` is, with the tokens from there to the
// end the same in both (type, content, nesting, markup: `tails`), and those before it closing each
// container they open: else null.
function sameTail(list, from, theirs, at, tails) {
  const k = list.length - (theirs.length - at);
  return k > from && list[k].type === 'html_inline' && tails()[at] === 1 && balanced(list, from + 1, k) ? k : null;
}

// For each of the browser's tokens, 1 where it and every token after it are the import's, read
// from the end of both: one pass per block.
function tailsOf(list, theirs) {
  const same = new Uint8Array(theirs.length + 1);
  same[theirs.length] = 1;
  const shift = list.length - theirs.length;
  for (let i = theirs.length - 1; i >= 0 && i + shift >= 0; i--) {
    const a = theirs[i];
    const b = list[i + shift];
    if (a.type !== b.type || a.content !== b.content || a.nesting !== b.nesting || a.markup !== b.markup) break;
    same[i] = 1;
  }
  return same;
}

// Whether tokens [from, to) close a container opened before them.
function crosses(list, from, to) {
  let depth = 0;
  for (let j = from; j < to; j++) if ((depth += list[j].nesting) < 0) return true;
  return false;
}

// Whether tokens [from, to) close each container they open, and no other.
function balanced(list, from, to) {
  let depth = 0;
  for (let j = from; j < to; j++) if ((depth += list[j].nesting) < 0) return false;
  return depth === 0;
}

// A wikilink whose source is known, as a browser reads it: not an embed.
const wikiKnown = (t) => !t.meta?.embed && typeof t.markup === 'string' && t.markup.startsWith('[[');

/**
 * One inline source's children with what a browser hides past a container dropped
 * (installRawPastContainer), or null where nothing changes.
 */
function pastContainer(tok, state, { env, htmlOf, parse, render, reread, closeAfter }) {
  const list = tok.children;
  // The HTML tokens the import has, in order, and where each is: { content, j, wiki }. A wikilink
  // whose source is not known has null, which no browser token matches.
  let own = null;
  let theirs = null;
  let theirHtml = null; // where each of the browser's HTML tokens is in `theirs`
  let agree = 0; // how many of the first HTML tokens are the same in both
  let first = null; // the first own entry of each token, by index
  let stream = null;
  let fed = 0; // the browser's tokens fed to the stream
  const setUp = () => {
    own = [];
    first = new Int32Array(list.length).fill(-1);
    for (let j = 0; j < list.length; j++) {
      const t = list[j];
      if (t.type === 'html_inline') {
        first[j] = own.length;
        own.push({ content: t.content, j, wiki: false });
      } else if (t.type === 'wikilink' && (t.markup || t.content).includes('<')) {
        first[j] = own.length;
        if (!wikiKnown(t)) own.push({ content: null, j, wiki: true });
        else for (const content of htmlOf(t.markup, env)) own.push({ content, j, wiki: true });
      }
    }
    theirs = parse(tok.content, env);
    theirHtml = [];
    for (let j = 0; j < theirs.length; j++) if (theirs[j].type === 'html_inline') theirHtml.push(j);
    while (agree < own.length && agree < theirHtml.length && own[agree].content === theirs[theirHtml[agree]].content) agree++;
    stream = browserStream();
  };
  // Feed the browser's tokens before `to`, or, with `end`, to the first that ends a raw text or
  // comment open at its start, which it returns ({ at, j }; else null). `shown` gets the text shown.
  const feedTo = (to, shown = undefined, end = false) => {
    for (; fed < to; fed++) {
      const at = stream.feed(render(theirs, fed, env), shown);
      if (end && at !== undefined && at >= 0) return { at, j: fed++ };
    }
    return null;
  };

  const out = [];
  const opens = []; // per open container: whether its open token is kept
  const skip = [null]; // the import's walk: the raw text skipped in each container
  let dead = 0; // depth in a container the walk skips whole
  let hiding = false; // dropping the rest of the block
  let changed = false;
  const pass = (t) => {
    if (t.nesting === 1) {
      opens.push(!hiding);
      if (hiding) return;
      if (dead) dead++;
      else if (skip.at(-1)) dead = 1;
      else skip.push(null);
      out.push(t);
    } else if (t.nesting === -1) {
      if (!opens.pop()) return;
      if (dead) dead--;
      else if (skip.length > 1) skip.pop();
      out.push(t);
    } else if (!hiding) {
      if (!dead && t.type === 'html_inline') skip[skip.length - 1] = rawTag({ type: 'html_inline', tok: t }, skip.at(-1));
      out.push(t);
    }
  };
  // A raw tag opened outside any container is read here too where the block has a backtick: a code
  // span the browser's markdown-it pairs across the import's close (or a mark across it) moves where
  // the browser's raw text ends.
  const ticks = tok.content.includes('`');
  let tailCache = null;
  const tails = () => (tailCache ??= tailsOf(list, theirs));
  for (let j = 0; j < list.length; j++) {
    const t = list[j];
    let name = null;
    let before = null; // a wikilink's words before its raw tag
    if (!hiding && !dead && !skip.at(-1)) {
      if (t.type === 'html_inline' && (skip.length > 1 || (ticks && !reread)) && !t[SELF_CLOSED_SHUT]) {
        const m = inlineRawTag(t);
        if (m && !m[1]) name = m[2].toLowerCase();
      } else if (t.type === 'wikilink' && wikiKnown(t) && t.markup.includes('<')) {
        // Its source's words before the tag (a target and its |, too), with nothing Markdown reads
        // in them, show as text.
        const lt = t.markup.indexOf('<');
        const m = /^[^&\\`*_~!]*$/.test(t.markup.slice(2, lt)) ? RAW_TAG.exec(t.markup.slice(lt)) : null;
        if (m && !m[1]) {
          name = m[2].toLowerCase();
          before = t.markup.slice(2, lt);
        }
      }
    }
    if (name === null) {
      pass(t);
      continue;
    }
    const top = skip.length === 1 && t.type === 'html_inline';
    if (!own) setUp();
    const mine = first[j];
    if (reread) {
      // A block the pass across blocks read anew (REREAD) is no longer the source a browser reads
      // there: with no close of the tag from its start to the end of the page, the raw text still
      // runs to the end, and the rest of the block is dropped; else the import's reading stands.
      if (!(mine < agree && RAW_TAG.test(own[mine].content)) || closeAfter(name)) {
        pass(t);
        continue;
      }
      changed = true;
      if (t.type === 'wikilink') {
        if (before.trim()) out.push(Object.assign(new state.Token('text', '', 0), { content: before }));
      } else out.push(t);
      hiding = true;
      for (j++; j < list.length; j++) pass(list[j]);
      break;
    }
    // The browser opens the same raw text here: the same HTML tokens up to it, read in plain HTML;
    // or it is in a raw text or comment already, which hides from here to its end as well.
    let opened = mine < agree && RAW_TAG.test(own[mine].content);
    if (opened) {
      feedTo(theirHtml[mine]);
      opened = fed === theirHtml[mine] && stream.followed() && (stream.hidden() || stream.idle());
      if (opened && !stream.hidden()) {
        stream.feed(render(theirs, fed++, env));
        opened = stream.plain();
      }
    }
    if (!opened) {
      pass(t);
      continue;
    }
    const shown = [];
    const end = feedTo(theirs.length, shown, true);
    const kc = end ? theirHtml.indexOf(end.j, mine) : -1;
    const close = kc === -1 ? null : own[kc];
    // The raw text closes in the wikilink itself: the import's reading stands.
    if (close && close.j === j) {
      pass(t);
      continue;
    }
    // Where the close is one the import has too, the import reads on from there, past what the
    // browser shows in the rest of its tag (`<b title="</style> a">`).
    const known = end && close && kc < agree && !close.wiki && !stream.hidden() &&
      sourceOf(list, j + 1, close.j, t.type === 'wikilink' ? t.markup.slice(t.markup.indexOf('<') + own[mine].content.length) : '') ===
      sourceOf(theirs, theirHtml[mine] + 1, end.j, '');
    // It closes in the container it is opened in, in both readings, and no container the import
    // opens in it is still open there (its walk would skip that one whole): the walk ends it there.
    if (known && t.type !== 'wikilink' && !crosses(theirs, theirHtml[mine] + 1, end.j) && balanced(list, j + 1, close.j)) {
      pass(t);
      continue;
    }
    // Outside a container, where the browser's close is an HTML token of the import's too, and the
    // tokens from it to the block's end are the same in both, the import reads on from there.
    const same = !known && top && end && !stream.hidden() && balanced(theirs, theirHtml[mine] + 1, end.j) ? sameTail(list, j, theirs, end.j, tails) : null;
    changed = true;
    if (t.type === 'wikilink') {
      if (before.trim()) out.push(Object.assign(new state.Token('text', '', 0), { content: before }));
    } else out.push(t);
    const words = (runs) => Object.assign(new state.Token('text', '', 0), { content: runs.map((run) => (run.decode ? decodeEntities(run.text) : run.text)).join('') });
    hiding = true;
    const stop = known ? close.j : same ?? list.length;
    for (j++; j < stop; j++) pass(list[j]);
    if (!known && same === null) {
      // Else, from the close, the block is the text the browser shows, as plain text; with no
      // close in it, or where the stream stops following, nothing.
      if (end) {
        feedTo(theirs.length, shown, false);
        if (stream.followed() && !NO_WORD.test(words(shown).content)) {
          // Outside a container, the import's walk ends the raw text at a close of its own.
          if (top) out.push(Object.assign(new state.Token('html_inline', '', 0), { content: `</${name}>` }));
          out.push(words(shown));
        }
      }
      break;
    }
    hiding = false;
    // The walk reads the close: the raw text ends there, if the container is still open.
    const c = list[stop];
    const m = inlineRawTag(c);
    out.push(m && m[1] && m[2].toLowerCase() === name ? c : Object.assign(new state.Token('html_inline', '', 0), { content: `</${name}>` }));
    if (!NO_WORD.test(words(shown).content)) out.push(words(shown));
  }
  if (changed || reread) return changed ? out : null;
  // The browser's tokens open such a raw text where the import's HTML tokens are no longer theirs
  // (the import reads a label as an image, say, where a browser reads a link), and it runs past its
  // container: where the import shows a word the browser does not, the block is the text the
  // browser shows, as plain text.
  if (!own) setUp();
  if (!opensUnseen(theirs, agree, render, env)) return null;
  const all = browserStream();
  const shown = [];
  for (let j = 0; j < theirs.length; j++) all.feed(render(theirs, j, env), shown);
  if (!all.followed()) return null;
  const text = shown.map((run) => (run.decode ? decodeEntities(run.text) : run.text)).join('');
  const seen = new Set(text.match(/[\p{L}\p{N}]+/gu) ?? []);
  if ((flattenText(tree(list)).match(/[\p{L}\p{N}]+/gu) ?? []).every((w) => seen.has(w))) return null;
  tok.content = text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return NO_WORD.test(text) ? [] : [Object.assign(new state.Token('text', '', 0), { content: text })];
}

// Whether the browser's tokens open a <script> or <style> in a link's label or a mark, read in plain
// HTML, at or past the first HTML token (`agree`) where the import's are not the same, whose raw
// text runs past that container: to its end unclosed, or closed past the container's end.
function opensUnseen(theirs, agree, render, env) {
  const stream = browserStream();
  let depth = 0;
  let k = 0; // HTML tokens so far
  let open = -1; // the depth of the container a raw text the browser reads is opened in
  for (let j = 0; j < theirs.length; j++) {
    const t = theirs[j];
    depth += t.nesting;
    if (open !== -1 && depth < open) return true;
    if (t.type === 'html_inline') {
      const m = open === -1 && depth > 0 && k >= agree ? RAW_TAG.exec(t.content) : null;
      k++;
      if (m && !m[1] && !stream.hidden() && stream.idle()) {
        stream.feed(render(theirs, j, env));
        if (stream.plain()) open = depth;
        continue;
      }
    }
    const at = stream.feed(render(theirs, j, env));
    if (open !== -1 && at !== undefined && at >= 0) open = -1;
  }
  return open !== -1;
}

// After the inline parse: what a browser hides in a raw text or comment from an earlier block (raw-text-blocks.js).
installRawTextAcrossBlocks(parser, { textOf: (tokens) => flattenText(tree(tokens)), htmlText: visibleText, decode: decodeEntities });
// After it: a <script> or <style> opened in a link's label or a mark hides what a browser hides past it, to its close.
installRawPastContainer(parser);
// Before it: a self-closed <script/> or <style/> read open where that shows no word main hid.
installSelfClosedRawTags(parser);
// Between those two, on the tokens as parsed: which HTML tokens a browser starts to read in the
// plain body, so an <img> there shows its alt past a closed <svg>, <template>… (installImgAlt).
installBodyStart(parser);
// Next: which HTML tokens an <img> may show its alt in (inline-html.js), marked on the source as
// written, so that any <template> stops the alts after it, as on main.
installImgAlt(parser);
// Last of all: what a <template> keeps out of the page, across blocks (template-content.js), and the
// text after a comment a browser ends early. It only takes tokens and words away, so the marks
// before it stand, and an <img> it keeps out shows no alt.
installTemplateContent(parser, { decode: decodeEntities });
