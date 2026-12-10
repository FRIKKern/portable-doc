// SPDX-License-Identifier: Apache-2.0
// A raw text a browser keeps open across Markdown blocks (#3109 R3).

import { rawTextEnds } from './raw-html-scanner.js';

// A browser reads the whole page as one HTML stream: a <style>, <script> or comment
// left open in one block runs on through the blocks after it, their tags and all,
// to its close, or to the end. The import reads each block on its own. This pass
// follows the browser's tokenizer from block to block (HTML spec 13.2.5) and hides
// what it hides: a block inside the raw text is dropped, and the block it closes in
// is read from the close on.

// The browser's tokenizer states, as far as they decide what a block shows.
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
const RAW = 25; // a <script>'s or <style>'s text, or another element's raw text or RCDATA
const PLAINTEXT = 26;
const UNKNOWN = 27; // foreign content, a <select>, or a tag left open across blocks: no longer followed, so nothing hidden

// The raw text an element's start tag opens in the body (13.2.6.4.4, with parse5's
// scripting on): hidden for <script> and <style>, shown for the rest.
const RAW_HIDDEN = new Set(['script', 'style']);
const RAW_SHOWN = new Set(['textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript']);
// Where the tree builder stops reading raw tags as the body does: <style> in <svg>
// or <math> is no raw text, <select> drops it, and a <template> keeps its text out
// of the page. Past one, nothing more is hidden.
const NOT_FOLLOWED = new Set(['svg', 'math', 'select', 'template']);

const space = (c) => c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d || c === 0x20;
const alpha = (c) => (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);

/**
 * The browser's tokenizer over a page's HTML, fed one block at a time. `feed(html)`
 * returns where, in that piece, a raw text or comment open at its start gives way
 * to shown text (the offset just past its close), -1 when it is open at the start
 * and never closes, or undefined when nothing is hidden at its start. Given `shown`,
 * a list, it pushes the text a browser shows in the piece onto it, as { text, decode }
 * runs: decode when character references in it are read. `hidden()` whether a raw
 * text or comment that hides is open now; `plain()` whether it is a <style>'s, or a
 * <script>'s with no escaped comment open: an inline source read from `opener()` on
 * hides the same. `between()` crosses the tags between two blocks, which close no
 * raw text, and stops following where a block leaves a tag open. Linear in what it is fed.
 */
export function browserStream() {
  let state = DATA;
  let name = ''; // the tag being read
  let end = false; // whether it is an end tag
  let raw = null; // { name, ends, shown }
  let closing = false; // reading the end tag of a hidden raw text
  let markupSkip = 0;
  // With a `shown` list: the attribute being read, and the tag's first alt.
  let out = null;
  let attr = null;
  let value = null;
  let alt = null;

  const hidden = () => closing || (state === RAW ? !raw.shown : state >= COMMENT_START && state <= COMMENT_END_BANG);
  const plain = () => state === RAW && !raw.shown && (raw.name === 'style' || raw.ends.idle());

  const newAttr = (first) => {
    if (out && attr === 'alt' && alt === null) alt = value ?? '';
    attr = first;
    value = null;
  };
  // A tag is read whole: a start tag may open raw text, and an image shows its alt.
  const emit = () => {
    newAttr(null);
    closing = false;
    if (end) return DATA;
    if (out && alt !== null && (name === 'img' || name === 'image')) out.push({ text: alt, decode: true });
    if (NOT_FOLLOWED.has(name)) return UNKNOWN;
    if (name === 'plaintext') return PLAINTEXT;
    if (RAW_HIDDEN.has(name) || RAW_SHOWN.has(name)) {
      raw = { name, ends: rawTextEnds(name), shown: RAW_SHOWN.has(name) };
      return RAW;
    }
    return DATA;
  };
  const tagName = (closes) => {
    name = '';
    end = closes;
    alt = null;
    attr = null;
    return (state = TAG_NAME, true);
  };

  // One char in state; returns whether it is read again in the new state.
  const step = (s, k) => {
    const c = s.charCodeAt(k);
    switch (state) {
      case TAG_OPEN:
        if (c === 0x21) state = MARKUP;
        else if (c === 0x2f) state = END_TAG_OPEN;
        else if (alpha(c)) return tagName(false);
        else if (c === 0x3f) return (state = BOGUS, true);
        else {
          out?.push({ text: '<', decode: false }); // '1 < 2': the '<' is text
          return (state = DATA, true);
        }
        return false;
      case END_TAG_OPEN:
        if (alpha(c)) return tagName(true);
        if (c === 0x3e) state = DATA;
        else return (state = BOGUS, true);
        return false;
      case MARKUP:
        // '<!--' opens a comment; a doctype, CDATA or anything else ends at the next '>'.
        if (s.startsWith('--', k)) {
          state = COMMENT_START;
          markupSkip = 1;
          return false;
        }
        return (state = BOGUS, true);
      case TAG_NAME:
        if (space(c)) state = BEFORE_ATTR_NAME;
        else if (c === 0x2f) state = SELF_CLOSING;
        else if (c === 0x3e) state = emit();
        else name += String.fromCharCode(alpha(c) ? c | 0x20 : c);
        return false;
      case BEFORE_ATTR_NAME:
        if (space(c)) return false;
        if (c === 0x2f || c === 0x3e) return (state = AFTER_ATTR_NAME, true);
        state = ATTR_NAME;
        if (c !== 0x3d) return (newAttr(''), true);
        newAttr('=');
        return false;
      case ATTR_NAME:
        if (space(c) || c === 0x2f || c === 0x3e) return (state = AFTER_ATTR_NAME, true);
        if (c === 0x3d) state = BEFORE_ATTR_VALUE;
        else if (out) attr += String.fromCharCode(alpha(c) ? c | 0x20 : c);
        return false;
      case AFTER_ATTR_NAME:
        if (space(c)) return false;
        if (c === 0x2f) state = SELF_CLOSING;
        else if (c === 0x3d) state = BEFORE_ATTR_VALUE;
        else if (c === 0x3e) state = emit();
        else return (newAttr(''), state = ATTR_NAME, true);
        return false;
      case BEFORE_ATTR_VALUE:
        if (space(c)) return false;
        value = '';
        if (c === 0x22) state = ATTR_DOUBLE;
        else if (c === 0x27) state = ATTR_SINGLE;
        else if (c === 0x3e) state = emit();
        else return (state = ATTR_UNQUOTED, true);
        return false;
      case ATTR_DOUBLE:
      case ATTR_SINGLE:
        if (c === (state === ATTR_DOUBLE ? 0x22 : 0x27)) state = AFTER_ATTR_QUOTED;
        else if (out) value += s[k];
        return false;
      case ATTR_UNQUOTED:
        if (space(c)) state = BEFORE_ATTR_NAME;
        else if (c === 0x3e) state = emit();
        else if (out) value += s[k];
        return false;
      case AFTER_ATTR_QUOTED:
        if (space(c)) state = BEFORE_ATTR_NAME;
        else if (c === 0x2f) state = SELF_CLOSING;
        else if (c === 0x3e) state = emit();
        else return (state = BEFORE_ATTR_NAME, true);
        return false;
      case SELF_CLOSING:
        if (c === 0x3e) state = emit();
        else return (state = BEFORE_ATTR_NAME, true);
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

  const feed = (s, shown = undefined) => {
    out = shown ?? null;
    let resumed = hidden() ? -1 : undefined;
    let k = 0;
    while (k < s.length) {
      if (state === UNKNOWN) break;
      if (state === PLAINTEXT) {
        out?.push({ text: s.slice(k), decode: false });
        break;
      }
      if (state === DATA) {
        // Text to the next '<', in one run.
        const lt = s.indexOf('<', k);
        const to = lt < 0 ? s.length : lt;
        if (to > k) out?.push({ text: s.slice(k, to), decode: true });
        if (lt < 0) break;
        state = TAG_OPEN;
        k = lt + 1;
        continue;
      }
      const before = hidden();
      if (state === RAW) {
        // The raw text's own tokenizer finds its end tag; the tag is read on from the
        // char after its name, and what it hid stays hidden to just past its '>'.
        const lt = raw.ends.feed(k === 0 ? s : s.slice(k));
        if (raw.shown) out?.push({ text: lt < 0 ? s.slice(k) : s.slice(k, k + lt), decode: raw.name === 'textarea' || raw.name === 'title' });
        if (lt < 0) break;
        k += lt + 2 + raw.name.length;
        closing = !raw.shown;
        end = true;
        name = raw.name;
        raw = null;
        state = TAG_NAME;
        continue;
      }
      // A char read again in the new state; one read again as text is read in the loop.
      let again = step(s, k);
      while (again && state !== DATA) again = step(s, k);
      if (!again) k += 1 + markupSkip;
      markupSkip = 0;
      if (before && resumed === -1 && !hidden()) resumed = k;
    }
    out = null;
    return resumed;
  };

  // Between two blocks come only the block tags, closed: a raw text or comment runs on
  // through them unchanged. A tag, attribute or bogus comment a block leaves open (the
  // end tag of a hidden raw text too) reads on, in a browser, through those tags and
  // the blocks after, to a '>' or quote the import does not see: the pass stops there,
  // and the blocks after read as each block does on its own.
  const between = () => {
    if (state === DATA || state === RAW || state === PLAINTEXT || state === UNKNOWN) return;
    if (state >= COMMENT_START && state <= COMMENT_END_BANG) return;
    state = UNKNOWN;
    closing = false;
  };

  return { feed, hidden, plain, between, opener: () => `<${raw.name}>`, idle: () => state === DATA, followed: () => state !== UNKNOWN };
}

/**
 * On an HTML block a browser reads from plain HTML: no raw text, comment or tag open, and no
 * <svg> or <math> (where the pass stops following) or <template> (whose content a page does not
 * show) before it. In it, an <svg> or <math> the block opens is foreign content: a self-closed
 * <style/> or <script/> there hides nothing (from-markdown-inline.js htmlBlockText).
 */
export const PLAIN_HTML_START = Symbol('plainHtmlStart');
const TEMPLATE = /<template(?=[\t\n\f\r />])/i;

// A page can hide text past its block only with a raw text or comment.
const MAY_HIDE = /<(?:(?:script|style)(?=[\t\n\f\r />])|!--)/i;
// An inline source can leave the browser in raw text only with one of these tags.
const MAY_OPEN = /<(?:script|style|textarea|title|xmp|iframe|noembed|noframes|noscript|plaintext|svg|math|select)(?=[\t\n\f\r />])/i;

/**
 * Install the pass on the Markdown importer's parser, after its inline parse: each
 * block a browser hides in a raw text or comment opened before it is dropped, and
 * a container left with nothing shown goes with it. The block it closes in shows
 * what the browser shows from the close on: an HTML block its HTML from there,
 * where the import reads that as the browser does (`htmlText` its text), and inline
 * text in a plain <style> or <script> its source read with that tag before it, so
 * the import's own reading finds the close, where that reading shows the browser's
 * text (`textOf`), every space aside. Else, and after a comment, the block is the
 * browser's text, `decode` reading its character references, as plain text.
 */
export function installRawTextAcrossBlocks(parser, { textOf, htmlText, decode }) {
  const browser = new parser.constructor('default', { html: true });
  const squash = (text) => text.replace(/\s+/g, '');
  parser.core.ruler.after('inline', 'raw_text_across_blocks', (state) => {
    if (state.inlineMode || !MAY_HIDE.test(state.src)) return;
    const env = { references: state.env?.references };
    const stream = browserStream();
    const hide = new Set();
    const { tokens } = state;
    let template = false;
    // What the last block leaves open hides nothing after it.
    let last = tokens.length - 1;
    while (last >= 0 && (tokens[last].nesting !== 0 || tokens[last].type === 'comment')) last--;
    for (let i = 0; i <= last; i++) {
      const tok = tokens[i];
      if (tok.nesting !== 0 || tok.type === 'comment') continue;
      stream.between();
      if (!stream.followed()) break;
      if (tok.type === 'html_block' && stream.idle() && !template) tok[PLAIN_HTML_START] = true;
      template ||= (tok.type === 'inline' || tok.type === 'html_block') && TEMPLATE.test(tok.content);
      const hidden = stream.hidden();
      if (i === last && !hidden) break;
      const opener = hidden && stream.plain() ? stream.opener() : '';
      let piece = '';
      if (tok.type === 'html_block') piece = tok.content;
      else if (tok.type === 'inline' && (hidden ? tok.content.includes('<') : MAY_OPEN.test(tok.content) || !stream.idle())) {
        piece = browser.renderInline(tok.content, env);
      }
      const shown = hidden ? [] : undefined;
      const at = stream.feed(piece, shown);
      if (at === undefined) continue;
      const text = at < 0 ? '' : shown.map((run) => (run.decode ? decode(run.text) : run.text)).join('');
      if (at < 0 || squash(text) === '') hide.add(tok);
      else if (tok.type === 'html_block') {
        // Its HTML from the close on, where the import reads it as the browser does; else the browser's text.
        const rest = tok.content.slice(at);
        tok.content = squash(htmlText(rest)) === squash(text) ? rest : text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      } else if (tok.type !== 'inline') hide.add(tok);
      else {
        let children = [];
        if (opener) state.md.inline.parse(opener + tok.content, state.md, state.env, children);
        if (!opener || squash(textOf(children)) !== squash(text)) {
          const plain = new state.Token('text', '', 0);
          plain.content = text;
          children = [plain];
        }
        tok.content = children.length === 1 && children[0].type === 'text' ? text : opener + tok.content;
        tok.children = children;
      }
    }
    if (hide.size) state.tokens = prune(tokens, hide);
  });
}

// The tokens without those hidden, and without a container that is left with nothing
// shown. A table that shows a cell keeps its shape: a hidden cell is left empty.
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
