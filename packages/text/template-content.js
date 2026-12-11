// SPDX-License-Identifier: Apache-2.0
// What a browser keeps out of the page: a <template>'s content, inert and never shown, to its
// </template> or the end, across Markdown blocks; and the text it shows after a comment or bogus
// comment it ends before markdown-it's token does (<!-- a --!> b -->, <? a > b ?>).

import { BODY_START, IMG_ALT, unlikeBodyAt } from './inline-html.js';
import { rawTextEnds } from './raw-html-scanner.js';

// The browser's tokenizer states (HTML spec 13.2.5), as far as they decide where a tag, comment or
// raw text ends. raw-text-blocks.js follows the same states up to the first <template>; this one
// follows on past it, and counts the templates open.
const DATA = 0;
const TAG_OPEN = 1;
const END_TAG_OPEN = 2;
const MARKUP = 3;
const TAG_NAME = 4;
const BEFORE_ATTR_NAME = 5;
const ATTR_NAME = 6;
const AFTER_ATTR_NAME = 7;
const BEFORE_ATTR_VALUE = 8;
const ATTR_DOUBLE = 9;
const ATTR_SINGLE = 10;
const ATTR_UNQUOTED = 11;
const AFTER_ATTR_QUOTED = 12;
const SELF_CLOSING = 13;
const BOGUS = 14;
const COMMENT_START = 15;
const COMMENT_START_DASH = 16;
const COMMENT = 17;
const COMMENT_LT = 18;
const COMMENT_LT_BANG = 19;
const COMMENT_LT_BANG_DASH = 20;
const COMMENT_LT_BANG_DASH_DASH = 21;
const COMMENT_END_DASH = 22;
const COMMENT_END = 23;
const COMMENT_END_BANG = 24;
const RAW = 25;
const PLAINTEXT = 26;
const CDATA = 27;

// The raw text a start tag opens in the body (13.2.6.4.4, scripting on, as parse5): hidden for
// <script> and <style>, shown for the rest, with character references read in RCDATA.
const RAW_HIDDEN = new Set(['script', 'style']);
const RAW_SHOWN = new Set(['textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript']);
const RCDATA = new Set(['textarea', 'title']);
// Start tags that leave <svg> or <math> for HTML (13.2.6.5); <font> does with color, face or size.
const BREAKOUT = new Set(['b', 'big', 'blockquote', 'body', 'br', 'center', 'code', 'dd', 'div', 'dl', 'dt', 'em', 'embed',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'hr', 'i', 'img', 'li', 'listing', 'menu', 'meta', 'nobr', 'ol', 'p', 'pre',
  'ruby', 's', 'small', 'span', 'strong', 'strike', 'sub', 'sup', 'table', 'tt', 'u', 'ul', 'var']);
// Elements in <svg> or <math> whose content is HTML (integration points).
const INTEGRATION = new Set(['foreignobject', 'desc', 'title', 'mi', 'mo', 'mn', 'ms', 'mtext', 'annotation-xml']);
// In a <select>, these start tags close it (in a table, the table's tags may too).
const SELECT_CLOSERS = new Set(['select', 'input', 'keygen', 'textarea']);
const TABLE_TAGS = new Set(['caption', 'table', 'tbody', 'tfoot', 'thead', 'tr', 'td', 'th']);
// A <template> start tag as written anywhere, a tag or not: once unsure, the content may start there.
const TEMPLATE_TEXT = /<template[\t\n\f\r />]/i;

const space = (c) => c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d || c === 0x20;
const alpha = (c) => (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);

/**
 * The browser's tokenizer over a page's HTML, fed a piece at a time, counting the <template>s open,
 * with as much of the tree builder as decides which tags open raw text: <svg> and <math> (foreign
 * content, where a <style> is no raw text and a <template> shows its content) and <select> (which
 * drops a <title> or <style>). `feed(s, out)` reads a piece; given `out`, it pushes on `out.hidden`
 * each [from, to) of the piece a template keeps out of the page, on `out.shown` each
 * { from, to, decode } of text the page shows there, and on `out.images` (given one) each
 * { from, to } of an <img> start tag the page reads there, sure of it. `inTemplate()` whether a template is open,
 * `hidden()` whether the page shows nothing here (a template, comment, tag or hidden raw text open).
 * Linear in what it is fed.
 *
 * Its count is never below a browser's: a browser closes a template only at a </template>, which it
 * reads as a tag only where this does. Where this cannot tell foreign content or a <select> from
 * HTML (`doubt`: after an element whose content is HTML, or an end tag it cannot place), a raw text
 * or <select> may hold tags it reads as text: then any later <template> as written keeps everything
 * after it out (`unsure`, then `sticky`).
 */
export function templateStream() {
  let state = DATA;
  let name = '';
  let end = false;
  let self = false; // the tag's self-closing flag
  let attrs = []; // the tag's attribute names, while <font> is read in foreign content
  let attr = '';
  let raw = null; // { name, ends, shown }
  let closing = false; // reading the end tag of a hidden raw text
  let markupSkip = 0;
  let depth = 0;
  let foreign = []; // the elements open in <svg> or <math>, outermost first, while sure of them
  let doubt = false;
  let select = -1; // the template depth a <select> open opened at, while sure of it
  // Whether a <template> opened in a <select>: in its content a browser reads tags as the body
  // does, and a <select> there is not the one counted, so whether one is open is no longer known.
  let selectTangled = false;
  let table = false; // whether a table was opened yet: a <select> in one reads its tags
  let unsure = false;
  let sticky = false;
  let tagStart = 0; // where the tag being read starts in the piece
  let seen = false; // whether a tag raw-text-blocks.js stops at was read: past it, the blocks carry state
  let out = null;
  let hideFrom = -1; // where, in the piece, the template content now open starts
  // Whether a quoted value left open out of any template hides what follows (carryQuotes): read so
  // only while the caller carries what is left open (from the block raw-text-blocks.js stopped at on).
  let quoteCarry = false;

  const inTemplate = () => sticky || depth > 0;
  const hidden = () =>
    inTemplate() || closing || (state === RAW ? !raw.shown : state !== DATA && state !== PLAINTEXT && state !== CDATA);
  // Out of any template, a comment or a <script>'s or <style>'s raw text is open: it hides what follows.
  const quoting = () => quoteCarry && (state === ATTR_DOUBLE || state === ATTR_SINGLE);
  const hiding = () => !inTemplate() && (closing || quoting() || (state === RAW ? !raw.shown : state >= COMMENT_START && state <= COMMENT_END_BANG));

  // Everything from `at` on is kept out.
  const stick = (at) => {
    if (sticky) return;
    sticky = true;
    if (hideFrom < 0) hideFrom = at;
  };
  const open = (at) => {
    if (unsure) return stick(at);
    if (depth++ === 0) hideFrom = at;
  };
  const shut = (k) => {
    if (--depth === 0) {
      out?.hidden.push([Math.max(hideFrom, 0), k + 1]);
      hideFrom = -1;
    }
    if (select > depth) select = -1;
  };
  // Leave foreign content for HTML: sure of it (a breakout), or not (`unplaced`). A <template> left
  // open in it may still close at a </template>: it is counted as an HTML one.
  const leaveForeign = (unplaced) => {
    if (unplaced) {
      doubt = true;
      for (const n of foreign) if (n === 'template') open(tagStart);
    }
    foreign = [];
  };
  // A raw text or <select> where this may be wrong about foreign content: no longer sure.
  const doubtful = () => {
    if (doubt) unsure = true;
  };

  const emit = (k) => {
    closing = false;
    const flag = self;
    self = false;
    if (end) return endTag(k);
    if (foreign.length) {
      const breakout = BREAKOUT.has(name) || (name === 'font' && attrs.some((a) => a === 'color' || a === 'face' || a === 'size'));
      if (!breakout) {
        if (INTEGRATION.has(name) && !flag) leaveForeign(true);
        else if (!flag) foreign.push(name);
        return DATA;
      }
      leaveForeign(false);
    }
    if (select >= 0) {
      // A <select> drops every start tag but these (13.2.6.4.16).
      if (SELECT_CLOSERS.has(name)) select = -1;
      else if (TABLE_TAGS.has(name) && table) {
        // In a table, a table's start tag closes the <select>; which table it is in, this cannot tell.
        select = -1;
        unsure = true;
      } else if (name !== 'script' && name !== 'template') return DATA;
      if (name === 'select') return DATA;
    }
    if (name === 'img' && !inTemplate() && !unsure && !doubt) out?.images?.push({ from: tagStart, to: k + 1 });
    if (TABLE_TAGS.has(name)) table = true;
    if (name === 'template') {
      seen = true;
      if (select >= 0) selectTangled = true;
      open(tagStart);
      return DATA;
    }
    if (name === 'svg' || name === 'math') {
      seen = true;
      if (!flag) foreign.push(name);
      return DATA;
    }
    if (name === 'select') {
      seen = true;
      doubtful();
      select = depth;
      return DATA;
    }
    if (name === 'plaintext') {
      doubtful();
      return PLAINTEXT;
    }
    if (RAW_HIDDEN.has(name) || RAW_SHOWN.has(name)) {
      doubtful();
      raw = { name, ends: rawTextEnds(name), shown: RAW_SHOWN.has(name) };
      return RAW;
    }
    return DATA;
  };
  const endTag = (k) => {
    if (foreign.length) {
      const at = foreign.lastIndexOf(name);
      if (at >= 0) {
        foreign.length = at;
        return DATA;
      }
      // Not a foreign element's: read as HTML, where a </template> closes the template and all in
      // it, and is dropped with none open. Any other end tag may or may not close them.
      if (name !== 'template') leaveForeign(true);
      else if (depth > 0) foreign = [];
    }
    if (name === 'template' && depth > 0) shut(k);
    else if (select >= 0 && name === 'select') select = -1;
    else if (select >= 0 && TABLE_TAGS.has(name) && table) {
      select = -1;
      unsure = true;
    }
    return DATA;
  };
  const tagName = (closes, k) => {
    name = '';
    end = closes;
    attrs = [];
    tagStart = closes ? k - 2 : k - 1;
    return (state = TAG_NAME, true);
  };
  const text = (from, to, decode) => {
    if (to > from && !inTemplate()) out?.shown.push({ from, to, decode });
  };
  const newAttr = () => {
    if (attr) attrs.push(attr);
    attr = '';
  };

  // One char in state; returns whether it is read again in the new state.
  const step = (s, k) => {
    const c = s.charCodeAt(k);
    switch (state) {
      case TAG_OPEN:
        if (c === 0x21) state = MARKUP;
        else if (c === 0x2f) state = END_TAG_OPEN;
        else if (alpha(c)) return tagName(false, k);
        else if (c === 0x3f) return (state = BOGUS, true);
        else {
          if (k > 0) text(k - 1, k, false); // '1 < 2': the '<' is text
          return (state = DATA, true);
        }
        return false;
      case END_TAG_OPEN:
        if (alpha(c)) return tagName(true, k);
        if (c === 0x3e) state = DATA;
        else return (state = BOGUS, true);
        return false;
      case MARKUP:
        // '<!--' opens a comment; in foreign content '<![CDATA[' a CDATA section, shown to ']]>';
        // a doctype, a CDATA section in HTML or anything else ends at the next '>'.
        if (s.startsWith('--', k)) {
          state = COMMENT_START;
          markupSkip = 1;
          return false;
        }
        if (foreign.length && s.startsWith('[CDATA[', k)) {
          state = CDATA;
          markupSkip = 6;
          return false;
        }
        return (state = BOGUS, true);
      case TAG_NAME:
        if (space(c)) state = BEFORE_ATTR_NAME;
        else if (c === 0x2f) state = SELF_CLOSING;
        else if (c === 0x3e) state = emit(k);
        else name += String.fromCharCode(alpha(c) ? c | 0x20 : c);
        return false;
      case BEFORE_ATTR_NAME:
        if (space(c)) return false;
        if (c === 0x2f || c === 0x3e) return (state = AFTER_ATTR_NAME, true);
        newAttr();
        state = ATTR_NAME; // an '=' here starts a name
        attr = String.fromCharCode(alpha(c) ? c | 0x20 : c);
        return false;
      case ATTR_NAME:
        if (space(c) || c === 0x2f || c === 0x3e) return (state = AFTER_ATTR_NAME, true);
        if (c === 0x3d) state = BEFORE_ATTR_VALUE;
        else attr += String.fromCharCode(alpha(c) ? c | 0x20 : c);
        return false;
      case AFTER_ATTR_NAME:
        if (space(c)) return false;
        if (c === 0x2f) state = SELF_CLOSING;
        else if (c === 0x3d) state = BEFORE_ATTR_VALUE;
        else if (c === 0x3e) {
          newAttr();
          state = emit(k);
        } else {
          newAttr();
          return (state = ATTR_NAME, true);
        }
        return false;
      case BEFORE_ATTR_VALUE:
        newAttr();
        if (space(c)) return false;
        if (c === 0x22) state = ATTR_DOUBLE;
        else if (c === 0x27) state = ATTR_SINGLE;
        else if (c === 0x3e) state = emit(k);
        else return (state = ATTR_UNQUOTED, true);
        return false;
      case ATTR_DOUBLE:
      case ATTR_SINGLE:
        if (c === (state === ATTR_DOUBLE ? 0x22 : 0x27)) state = AFTER_ATTR_QUOTED;
        return false;
      case ATTR_UNQUOTED:
        if (space(c)) state = BEFORE_ATTR_NAME;
        else if (c === 0x3e) state = emit(k);
        return false;
      case AFTER_ATTR_QUOTED:
        if (space(c)) state = BEFORE_ATTR_NAME;
        else if (c === 0x2f) state = SELF_CLOSING;
        else if (c === 0x3e) state = emit(k);
        else return (state = BEFORE_ATTR_NAME, true);
        return false;
      case SELF_CLOSING:
        newAttr();
        if (c === 0x3e) {
          self = true;
          state = emit(k);
        } else return (state = BEFORE_ATTR_NAME, true);
        return false;
      case BOGUS:
        if (c === 0x3e) state = DATA;
        return false;
      case COMMENT_START:
        if (c === 0x2d) state = COMMENT_START_DASH;
        else if (c === 0x3e) state = DATA;
        else return (state = COMMENT, true);
        return false;
      case COMMENT_START_DASH:
        if (c === 0x2d) state = COMMENT_END;
        else if (c === 0x3e) state = DATA;
        else return (state = COMMENT, true);
        return false;
      case COMMENT:
        if (c === 0x3c) state = COMMENT_LT;
        else if (c === 0x2d) state = COMMENT_END_DASH;
        return false;
      case COMMENT_LT:
        if (c === 0x21) state = COMMENT_LT_BANG;
        else if (c !== 0x3c) return (state = COMMENT, true);
        return false;
      case COMMENT_LT_BANG:
        if (c === 0x2d) state = COMMENT_LT_BANG_DASH;
        else return (state = COMMENT, true);
        return false;
      case COMMENT_LT_BANG_DASH:
        if (c === 0x2d) state = COMMENT_LT_BANG_DASH_DASH;
        else return (state = COMMENT_END_DASH, true);
        return false;
      case COMMENT_LT_BANG_DASH_DASH:
        return (state = COMMENT_END, true);
      case COMMENT_END_DASH:
        if (c === 0x2d) state = COMMENT_END;
        else return (state = COMMENT, true);
        return false;
      case COMMENT_END:
        if (c === 0x3e) state = DATA;
        else if (c === 0x21) state = COMMENT_END_BANG;
        else if (c !== 0x2d) return (state = COMMENT, true);
        return false;
      case COMMENT_END_BANG:
        if (c === 0x2d) state = COMMENT_END_DASH;
        else if (c === 0x3e) state = DATA;
        else return (state = COMMENT, true);
        return false;
    }
    return false;
  };

  const feed = (s, into = undefined) => {
    out = into ?? null;
    hideFrom = inTemplate() ? 0 : -1;
    let k = 0;
    // Given `out.free` (-1), where the comment or raw text open at the start ends: the offset past its
    // close, and `out.freePlain` whether plain HTML is read there.
    let free = out !== null && out.free === -1 && hiding();
    const freed = () => {
      if (!free || hidden()) return;
      free = false;
      out.free = k;
      out.freePlain = plain() && !unsure && !doubt;
    };
    // Once unsure, a <template> as written anywhere may open one.
    const checkUnsure = () => {
      if (!unsure || sticky) return;
      const at = s.slice(k).search(TEMPLATE_TEXT);
      if (at >= 0) stick(k + at);
    };
    checkUnsure();
    while (k < s.length && !sticky) {
      if (free) freed();
      if (state === PLAINTEXT) {
        text(k, s.length, false);
        break;
      }
      if (state === DATA) {
        const lt = s.indexOf('<', k);
        const to = lt < 0 ? s.length : lt;
        text(k, to, true);
        if (lt < 0) break;
        state = TAG_OPEN;
        k = lt + 1;
        continue;
      }
      if (state === CDATA) {
        const close = s.indexOf(']]>', k);
        text(k, close < 0 ? s.length : close, false);
        if (close < 0) break;
        state = DATA;
        k = close + 3;
        continue;
      }
      if (state === RAW) {
        // The raw text's own tokenizer finds its end tag; the tag is read on from the char after
        // its name, and what it hid stays hidden to just past its '>'.
        const lt = raw.ends.feed(k === 0 ? s : s.slice(k));
        if (raw.shown) text(k, lt < 0 ? s.length : k + lt, RCDATA.has(raw.name));
        if (lt < 0) break;
        tagStart = k + lt;
        k += lt + 2 + raw.name.length;
        closing = !raw.shown;
        end = true;
        name = raw.name;
        attrs = [];
        raw = null;
        state = TAG_NAME;
        continue;
      }
      const wasUnsure = unsure;
      let again = step(s, k);
      while (again && state !== DATA) again = step(s, k);
      if (!again) k += 1 + markupSkip;
      markupSkip = 0;
      if (unsure && !wasUnsure) checkUnsure();
    }
    if (free && k >= s.length) freed();
    if (out && hideFrom >= 0) out.hidden.push([hideFrom, s.length]);
    out = null;
  };

  // Between two blocks come only the block tags: a raw text, comment, CDATA section or template runs
  // on through them unchanged. A tag a block leaves open reads on, in a browser, through those tags
  // and the blocks after, to a '>' or quote the import does not see: inside a template, everything
  // after is kept out; outside one, no longer sure. `tags`: 'nothing' between two HTML blocks,
  // 'breakout' where the tags between leave foreign content (<p>, <li>, <h1>, <pre>, ...), else
  // 'tags': past foreign content, in doubt.
  const between = (tags) => {
    if (foreign.length && tags !== 'nothing') leaveForeign(tags !== 'breakout');
    if (state === DATA || state === RAW || state === PLAINTEXT || state === CDATA) return;
    if (state >= COMMENT_START && state <= COMMENT_END_BANG) return;
    // A quoted value runs on through tags with no such quote (the caller checks them: lose()).
    if (quoting() && !inTemplate()) return;
    if (inTemplate()) sticky = true;
    else unsure = true;
    seen = true;
    state = DATA;
    closing = false;
  };
  // Before raw-text-blocks.js stops following the browser, it has dropped or cut each block a raw
  // text or comment from an earlier block hides: the next block starts out of them.
  const reset = () => {
    if (state === RAW ? raw.shown : state < COMMENT_START || state > COMMENT_END_BANG) return;
    state = DATA;
    raw = null;
    closing = false;
  };
  const sawTable = () => {
    table = true;
  };
  const keepOut = () => {
    sticky = true;
    seen = true;
  };

  // Plain HTML: no template, raw text, comment, tag, <svg>, <math> or <select> open.
  const plain = () => state === DATA && !closing && !inTemplate() && !foreign.length && select < 0;
  // Whether `plain()` may be read as the browser's: no <template> opened in a <select> yet.
  const selectKnown = () => !selectTangled;
  // Whether a <select> is open, as far as this reads it.
  const selectOpen = () => select >= 0;
  // Whether every state so far was read as a browser reads it: no tag left open across blocks,
  // and no foreign content or <select> left in doubt.
  const sure = () => !unsure && !doubt;
  // The quote of a value left open out of any template, carried (carryQuotes), or ''.
  const quote = () => (!inTemplate() && quoting() ? (state === ATTR_DOUBLE ? '"' : "'") : '');
  // Whether the tag being read is in plain HTML: no <svg>, <math> or <select> open around it.
  const tagPlain = () => !foreign.length && select < 0;
  const carryQuotes = (on) => {
    quoteCarry = on;
  };
  // Where it ends is not known: read on as plain HTML, no longer sure.
  const lose = () => {
    unsure = true;
    seen = true;
    state = DATA;
    closing = false;
  };
  return { feed, between, reset, keepOut, sawTable, sure, selectKnown, selectOpen, hidden, hiding, inTemplate, plain, quote, tagPlain, carryQuotes, lose, data: () => state === DATA && !inTemplate(), seen: () => seen, sticky: () => sticky };
}

// What makes a piece of inline source worth reading here: a <template> start tag as written, or a
// comment or bogus comment a browser may end before markdown-it's token does.
const TEMPLATE_START = /<template[\t\n\f\r />]/i;
const EARLY_END = /--!>|<\?|<!\[CDATA\[/;
const COMMENT_LIKE = /^<(?:!--|\?|!\[CDATA\[)/;
// A tag that puts the stream in foreign content, a <select> or plaintext, as written.
const MAY_UNSURE = /<(?:svg|math|select|plaintext)[\t\n\f\r />]/i;
/**
 * On the first block raw-text-blocks.js no longer follows, as it read a <template> or <select> start
 * tag, where no block before it started inside what an earlier one left open: from there on, a
 * comment or raw text one block leaves open hides the blocks after it only here.
 */
export const UNFOLLOWED = Symbol('unfollowed');
// A tag in an inline source's HTML past which the stream's shown text is not the page's.
const NOT_PLAIN = /<(?:svg|math|select|plaintext|template)[\t\n\f\r />]/i;
const TABLE_TOKEN = /^t(?:able|head|body|r|h|d)_/;
const LEAVES_CARRIED = new Set(['html_block', 'inline', 'fence', 'code_block', 'hr']);
// The block tokens a browser's markdown-it renders as a tag of their own, with attributes only as the token has them.
const WRAPPER = /^(?:paragraph|heading|blockquote|bullet_list|ordered_list|list_item|table|thead|tbody|tr|th|td)_(?:open|close)$/;
/**
 * Whether a fence's, code block's or rule's HTML, as a browser's markdown-it renders it, may hold
 * `quote` as written: its text escapes '"' and never "'"; a fence's class writes '"'.
 */
function mayHoldQuote(tok, quote) {
  if (tok.type === 'hr') return false;
  if (quote === "'") return tok.content.includes("'");
  if (tok.type === 'fence') return tok.info.trim() !== '';
  return tok.type !== 'code_block';
}

/** Markdown blocks whose HTML opens with a tag that leaves <svg> or <math> (13.2.6.5). */
export const BREAKS_OUT = new Set(['paragraph_open', 'heading_open', 'bullet_list_open', 'ordered_list_open', 'list_item_open', 'blockquote_open', 'table_open']);

/**
 * Install the pass on the Markdown importer's parser, last of its core rules: what a <template>
 * keeps out of the page is dropped, block by block and token by token, and a container left with
 * nothing shown goes with it; the text a browser shows after a comment it ends early is kept.
 *
 * An inline source is read from the import's own tokens where markdown-it gives a browser the same
 * HTML tokens, in the same order: then each token is where the browser reads it. Else, if a template
 * keeps any of it out, the whole source is dropped, and the text after an early comment end stays
 * hidden, as before. `decode` reads character references.
 */
export function installTemplateContent(parser, { decode }) {
  const browser = new parser.constructor('default', { html: true });
  parser.core.ruler.push('template_content', (state) => {
    const { tokens } = state;
    if (!TEMPLATE_START.test(state.src) && !EARLY_END.test(state.src) && !tokens.some((t) => t[UNFOLLOWED] === true)) return;
    const env = { references: state.env?.references };
    const stream = templateStream();
    const hide = new Set();
    // What a browser gets between this block and the last: nothing, the tags of the blocks around
    // them, or among those one that leaves <svg> or <math> (BREAKS_OUT).
    let between = 'nothing';
    // From the block raw-text-blocks.js stopped at (UNFOLLOWED): a comment or raw text left open
    // hides the blocks after it, read here. Only where every block before it started out of one, as
    // that pass leaves them (else the stream read a block that pass cut, from inside it).
    let carry = false;
    let trusted = true;
    // The quotes the tags since the last block may hold, as a browser's markdown-it renders them: '"'
    // in an attribute, and either where the token is not one it renders alike.
    let quotes = '';
    for (const tok of tokens) {
      if (tok.nesting !== 0) {
        if (!tok.hidden) {
          if (!WRAPPER.test(tok.type)) quotes = '"\'';
          else if (tok.attrs?.length && !quotes) quotes = '"';
        }
        if (tok.type === 'table_open') stream.sawTable();
        // A table's tags between two blocks may close a <select> the stream holds open, unseen by it:
        // past that, what it reads in the <select> is not known, so nothing more is carried.
        if (TABLE_TOKEN.test(tok.type) && stream.selectOpen()) {
          trusted = carry = false;
          stream.carryQuotes(false);
        }
        if (BREAKS_OUT.has(tok.type) && !tok.hidden) between = 'breakout';
        else if (between === 'nothing' && !tok.hidden) between = 'tags';
        continue;
      }
      if (tok.type === 'fence' || tok.type === 'code_block' || tok.type === 'hr') between = 'breakout';
      if (tok[UNFOLLOWED] === true) {
        carry = trusted;
        stream.carryQuotes(carry);
      }
      if (!stream.seen()) stream.reset();
      else if (!carry && stream.hiding()) trusted = false;
      // A quoted value left open runs on through the tags between and the blocks with no such quote as
      // a browser gets them: they hide. Where one may hold it, where it ends is not known.
      const quote = carry ? stream.quote() : '';
      if (quote && (quotes.includes(quote) || !stream.sure() || !stream.selectKnown() || !stream.tagPlain() || !LEAVES_CARRIED.has(tok.type) ||
        (tok.type !== 'html_block' && tok.type !== 'inline' && mayHoldQuote(tok, quote)) || (tok.type === 'inline' && !tok.children))) stream.lose();
      quotes = '';
      // In a comment the tags between are text: they leave no <svg> or <math>.
      const carried = carry && stream.hiding();
      stream.between(carried ? 'nothing' : between);
      between = 'nothing';
      if (stream.sticky()) {
        hide.add(tok);
        continue;
      }
      if (carried && stream.quote() && tok.type !== 'html_block') {
        if (tok.type === 'inline') quotedInline(tok, stream, hide, browser, env, decode);
        else hide.add(tok);
        continue;
      }
      if (carried && stream.sure() && stream.selectKnown() && LEAVES_CARRIED.has(tok.type)) {
        carryHidden(tok, stream, hide, browser, env, decode);
        continue;
      }
      if (tok.type === 'html_block') {
        const out = { hidden: [], shown: [] };
        stream.feed(tok.content, out);
        if (out.hidden.length) {
          const kept = cut(tok.content, out.hidden);
          if (kept.trim() === '') hide.add(tok);
          else tok.content = kept;
        }
      } else if (tok.type === 'inline' && tok.children) {
        const had = tok.children.length;
        if (inlineSource(tok, stream, browser, env, decode) && had && !tok.children.length) hide.add(tok);
      } else if (stream.inTemplate()) hide.add(tok);
      else if (tok.type === 'deep_source' && TEMPLATE_START.test(tok.content)) {
        // Parsed later, on its own: a template it opens may run on past it, so nothing after it shows.
        stream.keepOut();
      }
    }
    if (hide.size) state.tokens = prune(tokens, hide);
  });
}

/**
 * A block that starts in a comment or raw text an earlier block left open, the stream sure of it: it
 * hides to the close. An HTML block keeps its HTML past the close, where plain HTML is read there
 * (else it reads as before); an inline source is read by inlineSource, `carried`. A block it never
 * closes in hides.
 */
function carryHidden(tok, stream, hide, browser, env, decode) {
  if (tok.type === 'html_block') {
    const out = { hidden: [], shown: [], free: -1 };
    stream.feed(tok.content, out);
    if (out.free < 0) return hide.add(tok);
    const ranges = out.freePlain ? [[0, out.free], ...out.hidden.filter(([from]) => from >= out.free)] : out.hidden;
    if (!ranges.length) return;
    const kept = cut(tok.content, ranges);
    if (kept.trim() === '') hide.add(tok);
    else {
      tok.content = kept;
      // It now starts where a browser reads plain HTML: a tag or quote it leaves open hides the rest.
      if (out.freePlain) tok[BODY_START] = true;
    }
    return;
  }
  if (tok.type !== 'inline' || !tok.children) {
    // Its HTML is a block's tags and escaped text: no close in it.
    hide.add(tok);
    return;
  }
  inlineSource(tok, stream, browser, env, decode, true);
  if (!tok.children.length) hide.add(tok);
}

/**
 * An inline source that starts in a quoted value an earlier block left open: the browser's HTML for
 * it is read; hidden to where the tag ends, and past that, the text and images a browser shows, where
 * its HTML opens nothing the stream's text is not the page's in (else read as before).
 */
function quotedInline(tok, stream, hide, browser, env, decode) {
  const html = browser.renderInline(tok.content, env);
  const out = { hidden: [], shown: [], images: [], free: -1 };
  stream.feed(html, out);
  if (out.free < 0) tok.children = [];
  else if (out.freePlain && !NOT_PLAIN.test(html.slice(out.free))) tok.children = shownPast(tok, html, out, decode);
  else if (out.hidden.length) tok.children = [];
  if (!tok.children.length) hide.add(tok);
}

// The HTML of an import inline token as a browser gets it: its html_inline tokens, and any other
// token as text with no '<' (each such token's own tags close and open no raw text or template).
// An image's alt is an attribute.
const htmlOf = (tok) => (tok.type === 'html_inline' ? tok.content : null);
const htmlSequence = (children) => children.map(htmlOf).filter((h) => h !== null);
const same = (a, b) => a.length === b.length && a.every((h, i) => h === b[i]);

/**
 * Read one inline token: drop what a template keeps out and add the text an early comment end
 * shows. Returns whether it was read (else the stream did not need it).
 */
function inlineSource(tok, stream, browser, env, decode, carried = false) {
  const needed = stream.hidden() || TEMPLATE_START.test(tok.content) || EARLY_END.test(tok.content) ||
    MAY_UNSURE.test(tok.content) || ((stream.seen() || !stream.plain()) && tok.content.includes('<'));
  if (!needed) return false;
  const own = htmlSequence(tok.children);
  const theirs = htmlSequence(browser.parseInline(tok.content, env)[0]?.children ?? []);
  if (!same(own, theirs)) {
    // The import's tokens are not the browser's: read the browser's HTML for the stream, and drop
    // the whole source if a template keeps any of it out.
    const html = browser.renderInline(tok.content, env);
    const out = { hidden: [], shown: [], images: [], free: carried ? -1 : undefined };
    const before = stream.inTemplate();
    stream.feed(html, out);
    if (carried) {
      // Started in a comment or raw text: hidden to its close; past it, the text and images a
      // browser shows, where its HTML opens nothing the stream's text is not the page's in.
      if (out.free < 0) tok.children = [];
      else if (out.freePlain && !NOT_PLAIN.test(html.slice(out.free))) tok.children = shownPast(tok, html, out, decode);
      else if (out.hidden.length) tok.children = [];
      return true;
    }
    if (before || out.hidden.length) tok.children = [];
    return true;
  }
  const children = [];
  const links = []; // each link open: { at, touched }, or null where the link_open was dropped
  const touch = () => {
    for (const link of links) if (link) link.touched = true;
  };
  // Started in a comment or raw text an earlier block left open: hidden to its close, which only an
  // HTML token holds (any other token's '<' and '>' are escaped). Past it, read as any source is.
  let dropping = carried;
  for (const child of tok.children) {
    if (dropping) {
      stream.feed(child.type === 'html_inline' ? child.content : (RENDERED[child.type] ?? 'x'));
      dropping = stream.hiding();
      if (child.type === 'link_open') links.push(null);
      else if (child.type === 'link_close') links.pop();
      continue;
    }
    if (child.type === 'html_inline') {
      // A tag in a template's content is dropped, its </template> too. Any other is kept: the
      // import reads its raw texts from its own tags (rawTag).
      const kept = !stream.inTemplate();
      const plain = stream.data() && stream.sure();
      const out = { hidden: [], shown: [], images: [] };
      stream.feed(child.content, out);
      if (!kept) {
        touch();
        continue;
      }
      children.push(child);
      // A comment or bogus comment a browser ends early shows the text after its end, and each
      // <img> there its alt, where the comment's token may show one (inline-html.js IMG_ALT) and
      // no element past which an alt may hide is written before it.
      if (!plain || !COMMENT_LIKE.test(child.content)) continue;
      const stop = out.images.length && child[IMG_ALT] === true ? unlikeBodyAt(child.content) : 0;
      const images = out.images.filter((img) => img.from > 0 && (stop < 0 || img.from < stop));
      for (const run of [...out.shown, ...images].sort((a, b) => a.from - b.from)) {
        if (run.decode === undefined) {
          const img = new child.constructor('html_inline', '', 0);
          img.content = child.content.slice(run.from, run.to);
          img[IMG_ALT] = true;
          children.push(img);
          continue;
        }
        const t = new child.constructor('text', '', 0);
        const words = child.content.slice(run.from, run.to);
        t.content = run.decode ? decode(words) : words;
        if (t.content !== '') children.push(t);
      }
      continue;
    }
    // What a template holds, a browser does not show. A comment, tag or raw text the stream reads
    // open here the import reads from its own tokens, as before.
    const gone = stream.inTemplate();
    stream.feed(RENDERED[child.type] ?? 'x');
    if (child.type === 'link_open') {
      links.push(gone ? null : { at: children.length, touched: false });
      if (gone) continue;
    } else if (child.type === 'link_close') {
      const link = links.pop();
      if (link === null) continue;
      // A link a template took all the words of shows nothing, not its address.
      if (link?.touched && !children.slice(link.at + 1).some(showsText)) {
        children.splice(link.at, 1);
        continue;
      }
    } else if (gone) {
      touch();
      continue;
    }
    children.push(child);
  }
  tok.children = children;
  return true;
}

// The text and images a browser shows in `html` past `out.free`, as tokens.
function shownPast(tok, html, out, decode) {
  const children = [];
  for (const run of [...out.shown, ...out.images].filter((r) => r.from >= out.free).sort((a, b) => a.from - b.from)) {
    if (run.decode === undefined) {
      const img = new tok.constructor('html_inline', '', 0);
      img.content = html.slice(run.from, run.to);
      img[IMG_ALT] = true;
      children.push(img);
      continue;
    }
    const t = new tok.constructor('text', '', 0);
    const words = html.slice(run.from, run.to);
    t.content = run.decode ? decode(words) : words;
    if (t.content !== '') children.push(t);
  }
  return children.some(showsText) || children.some((c) => c.type === 'html_inline') ? children : [];
}

// The tags a browser gets for a token, where they matter: a mark, code span, image or break leaves
// <svg> or <math> (13.2.6.5). Any other token is text with no '<' (its '<' is escaped).
const RENDERED = {
  em_open: '<em>', em_close: '</em>', strong_open: '<strong>', strong_close: '</strong>', s_open: '<s>', s_close: '</s>',
  code_inline: '<code>x</code>', image: '<img>', hardbreak: '<br>', link_open: '<a>', link_close: '</a>',
};

// Whether a kept token shows anything.
const showsText = (t) =>
  (t.type === 'text' || t.type === 'text_special' || t.type === 'code_inline') ? t.content !== '' :
    t.type === 'image' || t.type === 'wikilink' || t.type === 'tag';

// The HTML with each [from, to) range cut out.
function cut(html, ranges) {
  let out = '';
  let at = 0;
  for (const [from, to] of ranges) {
    out += html.slice(at, from);
    at = to;
  }
  return out + html.slice(at);
}

// The tokens without those hidden, and without a container that is left with nothing shown. A table
// that shows a cell keeps its shape: a hidden cell is left empty. (raw-text-blocks.js prunes alike.)
function prune(tokens, hide) {
  const shows = new Uint8Array(tokens.length);
  const stack = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.nesting === 1) stack.push(i);
    else if (tok.nesting === -1) {
      const open = stack.pop();
      if (open !== undefined && shows[open] && stack.length) shows[stack.at(-1)] = 1;
    } else if (!hide.has(tok) && stack.length) shows[stack.at(-1)] = 1;
  }
  const out = [];
  const kept = [];
  let tables = 0;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.nesting === 1) {
      const keep = shows[i] === 1 || tables > 0;
      kept.push(keep);
      if (!keep) continue;
      out.push(tok);
      if (tok.type === 'table_open') tables++;
    } else if (tok.nesting === -1) {
      if (!kept.pop()) continue;
      out.push(tok);
      if (tok.type === 'table_close') tables--;
    } else if (!hide.has(tok)) out.push(tok);
    else if (tables > 0 && tok.type === 'inline') {
      tok.content = '';
      tok.children = [];
      out.push(tok);
    }
  }
  return out;
}
