// SPDX-License-Identifier: Apache-2.0
// A raw text a browser keeps open across Markdown blocks (#3109 R3).

import { BODY_START, NO_IMG_ALT, opensUnlikeBody } from './inline-html.js';
import { rawTextEnds } from './raw-html-scanner.js';
import { BREAKS_OUT, UNFOLLOWED, templateStream } from './template-content.js';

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
const UNKNOWN = 27; // a <select>, a <template>, a tag left open where the tags after it are not known, or a tree the pass cannot tell: no longer followed, so nothing hidden
const CDATA = 28; // a CDATA section in <svg> or <math>: shown text to its ]]>

// What a browser's rendering has between two blocks: no tag, a tag, or what the
// import cannot tell (a token a browser's markdown-it does not make).
export const GAP_NONE = 0;
export const GAP_TAG = 1;
export const GAP_UNKNOWN = 2;

// The raw text an element's start tag opens in the body (13.2.6.4.4, with parse5's
// scripting on): hidden for <script> and <style>, shown for the rest.
const RAW_HIDDEN = new Set(['script', 'style']);
const RAW_SHOWN = new Set(['textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript']);
// Where the tree builder stops reading raw tags as the body does: <select> drops it, and a
// <template> keeps its text out of the page. Past one, nothing more is hidden.
const NOT_FOLLOWED = new Set(['select', 'template']);
// Whether a <select>'s content, from `from` (just past its '>') in s, runs to its close with only
// what a browser's "in select" mode reads as the body's tokenizer does: text, <option>, <optgroup>
// and <hr> tags with no quote in them, then </select>. It stops at the first other '<', so the
// scans of two <select>s never overlap: linear.
const SELECT_INNER = /<\/?(?:option|optgroup)(?=[\t\n\f\r />])|<hr(?=[\t\n\f\r />])/iy;
const SELECT_CLOSE = /<\/select[\t\n\f\r ]*>/iy;
function plainSelect(s, from) {
  for (let at = s.indexOf('<', from); at >= 0; at = s.indexOf('<', at + 1)) {
    SELECT_CLOSE.lastIndex = at;
    if (SELECT_CLOSE.test(s)) return true;
    SELECT_INNER.lastIndex = at;
    if (!SELECT_INNER.test(s)) return false;
    const gt = s.indexOf('>', SELECT_INNER.lastIndex);
    if (gt < 0 || /[<"'`]/.test(s.slice(SELECT_INNER.lastIndex, gt))) return false;
    at = gt;
  }
  return false;
}

// ── <svg> and <math> (HTML spec 13.2.6.5, as parse5 builds it) ──────────
// In foreign content a <style> or <script> is an element, not raw text, and <![CDATA[ opens
// text. The stream follows the elements a browser holds open there, as stacks: each entry an
// <svg> or <math> element ({ name, ns, ip, special, mute }), or above an integration point an
// HTML element ({ html, name }), or H, HTML elements the stream cannot name. Where a browser's
// reading depends on what the stream cannot see (the HTML elements open around the <svg>, the
// formatting elements a browser reopens, a table's insertion modes), it keeps every stack the
// browser may hold. The tokenizer goes on only where all of them read a tag alike; where they
// part, or grow past MAX_STACKS or MAX_ENTRIES, the pass stops, as it did at any <svg> or <math> before.
const SVG = 1;
const MATH = 2;
const HTML_IP = 1; // an HTML integration point: <foreignObject>, <desc> or <title> in <svg>; <annotation-xml> for HTML
const TEXT_IP = 2; // a MathML text integration point: <mi>, <mo>, <mn>, <ms>, <mtext>
const H = Object.freeze({ html: true, name: null });
const MAX_STACKS = 8;
const MAX_ENTRIES = 128;
// The start tags that leave foreign content for HTML (parse5's EXITS_FOREIGN_CONTENT; <font> with color, face or size).
const BREAKOUT = new Set(['b', 'big', 'blockquote', 'body', 'br', 'center', 'code', 'dd', 'div', 'dl', 'dt', 'em', 'embed',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'hr', 'i', 'img', 'li', 'listing', 'menu', 'meta', 'nobr', 'ol', 'p', 'pre',
  'ruby', 's', 'small', 'span', 'strong', 'strike', 'sub', 'sup', 'table', 'tt', 'u', 'ul', 'var']);
const TEXT_IPS = new Set(['mi', 'mo', 'mn', 'ms', 'mtext']);
// A table's insertion modes clear the stack back to a table, a row or a cell, past any <svg>.
const TABLE_TAGS = new Set(['caption', 'col', 'colgroup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr']);

const muteOf = (h) => {
  for (let i = h.length - 1; i >= 0; i--) if (!h[i].html) return h[i].mute;
  return false;
};
function element(name, ns, below, encoding) {
  let ip = 0;
  if (ns === SVG) {
    if (name === 'foreignobject' || name === 'desc' || name === 'title') ip = HTML_IP;
  } else if (TEXT_IPS.has(name)) ip = TEXT_IP;
  else if (name === 'annotation-xml' && (encoding === 'text/html' || encoding === 'application/xhtml+xml')) ip = HTML_IP;
  // An integration point is special (13.2.4.2), and bounds a scope; so is every <annotation-xml>.
  const special = ip !== 0 || (ns === MATH && name === 'annotation-xml');
  // Text under a <style> or <script> in foreign content is in no page's text (the oracle's reading too).
  return { name, ns, ip, special, mute: muteOf(below) || name === 'style' || name === 'script' };
}
const root = (name, below, encoding) => element(name, name === 'svg' ? SVG : MATH, below, encoding);
const foreignMode = (h) => h.length > 0 && !h.at(-1).html && !h.at(-1).ip;
const sameEntry = (a, b) => a === b || (a !== H && b !== H && a.name === b.name && a.html === b.html && a.ns === b.ns && a.ip === b.ip);
const sameStack = (a, b) => a === b || (a.length === b.length && a.every((e, i) => sameEntry(e, b[i])));
const headingLike = (a, b) => a === b || (HEADINGS.has(a) && HEADINGS.has(b));
// Where the HTML elements on top of a stack start (its length when there are none).
const regionOf = (h) => {
  let k = h.length;
  while (k > 0 && h[k - 1].html) k--;
  return k;
};
// The stack with the HTML elements on its top (or, on an integration point, none yet) as H. A
// formatting element among those it can no longer name may be popped without closing.
function unknownRegion(h, ctx) {
  const k = regionOf(h);
  if (k === h.length) return [...h, H];
  for (let i = k; i < h.length; i++) if (FORMATTING.has(h[i].name)) ctx.reopen = true;
  return k === h.length - 1 && h[k] === H ? h : [...h.slice(0, k), H];
}
// The stacks a pop through the HTML elements around or inside an <svg> may leave: at each HTML
// element, in each H, or below the root.
function cuts(h, next, ctx) {
  for (let i = h.length - 1; i >= 0; i--) {
    if (h[i] === H) next.push(h.slice(0, i + 1));
    if (h[i].html) next.push(h.slice(0, i));
  }
  next.push([]);
  ctx.below = true;
}
// The formatting elements a browser keeps a list of, and reopens where one was popped (13.2.4.3).
const FORMATTING = new Set(['a', 'b', 'big', 'code', 'em', 'font', 'i', 'nobr', 's', 'small', 'strike', 'strong', 'tt', 'u']);
// Start tags the body reads with no element left open: void, ignored there, or raw text it closes again.
const NO_ELEMENT = new Set(['area', 'br', 'embed', 'img', 'image', 'keygen', 'wbr', 'input', 'param', 'source', 'track', 'hr', 'base',
  'basefont', 'bgsound', 'link', 'meta', 'caption', 'col', 'colgroup', 'frame', 'head', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr',
  'body', 'html', 'frameset', 'script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'plaintext']);
// A start tag the HTML rules read, on a stack whose top is an integration point, HTML or empty.
function htmlStart(h, tag, next, ctx) {
  const name = tag.name;
  if (h.length === 0) {
    ctx.plain = true;
    next.push((name === 'svg' || name === 'math') && !tag.selfClosed ? [root(name, h, tag.encoding)] : h);
    return;
  }
  const top = h.at(-1);
  // Before most tags a browser may reopen formatting elements: then the HTML on top is unknown.
  const bases = ctx.reopen && top !== H ? [h, unknownRegion(h, ctx)] : [h];
  for (const b of bases) {
    const at = b.at(-1);
    if (name === 'svg' || name === 'math') next.push(tag.selfClosed ? b : [...b, root(name, b, tag.encoding)]);
    else if (at === H) {
      // In HTML it cannot name, a formatting element may be popped unclosed.
      if (FORMATTING.has(name)) ctx.reopen = true;
      next.push(b);
    }
    // On HTML, a tag the body reads with more than an insert may close some of it (a <div>
    // closes a <p>); on either, a <table> changes the insertion mode.
    else if (name === 'table' || (at.html && !QUIET.has(name) && (SPECIAL.has(name) || FORMATTING_SIDE.has(name)))) next.push(unknownRegion(b, ctx));
    else if (NO_ELEMENT.has(name)) next.push(b);
    else if (name === 'form') next.push(b, [...b, { html: true, name }]);
    else next.push([...b, { html: true, name }]);
  }
  if (ctx.page.tables && TABLE_TAGS.has(name)) cuts(h, next, ctx);
}
/** A start tag on one stack: pushes the stacks it may leave onto `next`; returns whether HTML's rules read it. */
function startTag(h, tag, next, ctx) {
  if (h.length === 0) return (htmlStart(h, tag, next, ctx), true);
  const top = h.at(-1);
  const foreign = !top.html && (top.ip === 0
    ? !(tag.name === 'svg' && top.ns === MATH && top.name === 'annotation-xml')
    : top.ip === TEXT_IP && (tag.name === 'mglyph' || tag.name === 'malignmark'));
  if (foreign) {
    if (!BREAKOUT.has(tag.name) && !(tag.name === 'font' && tag.font)) {
      next.push(tag.selfClosed ? h : [...h, element(tag.name, top.ns, h, tag.encoding)]);
      return false;
    }
    // Out to the nearest integration point or HTML element.
    let k = h.length;
    while (k > 0 && !h[k - 1].html && !h[k - 1].ip) k--;
    h = h.slice(0, k);
  }
  htmlStart(h, tag, next, ctx);
  return true;
}
// The end tags the body reads in a scope of HTML elements (parse5's endTagInBody), and the
// elements that bound each scope; the rest read as any other end tag (genericEndTagInBody),
// a formatting element's too where none of its name is listed.
const SCOPE = new Set(['applet', 'caption', 'html', 'table', 'td', 'th', 'marquee', 'object', 'template']);
const LIST_SCOPE = new Set([...SCOPE, 'ol', 'ul']);
const BUTTON_SCOPE = new Set([...SCOPE, 'button']);
const SCOPED_END = new Set(['p', 'dl', 'ul', 'ol', 'dir', 'div', 'nav', 'pre', 'main', 'menu', 'aside', 'button', 'center', 'figure',
  'footer', 'header', 'hgroup', 'dialog', 'address', 'article', 'details', 'search', 'section', 'summary', 'listing', 'fieldset',
  'blockquote', 'figcaption', 'li', 'dd', 'dt', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'body', 'html', 'form', 'applet', 'object', 'marquee']);
// <svg> elements whose name a browser writes in camel case: any other end tag never names them.
const SVG_CAMEL = new Set(['altglyph', 'altglyphdef', 'altglyphitem', 'animatecolor', 'animatemotion', 'animatetransform', 'clippath',
  'feblend', 'fecolormatrix', 'fecomponenttransfer', 'fecomposite', 'feconvolvematrix', 'fediffuselighting', 'fedisplacementmap',
  'fedistantlight', 'feflood', 'fefunca', 'fefuncb', 'fefuncg', 'fefuncr', 'fegaussianblur', 'feimage', 'femerge', 'femergenode',
  'femorphology', 'feoffset', 'fepointlight', 'fespecularlighting', 'fespotlight', 'fetile', 'feturbulence', 'foreignobject', 'glyphref',
  'lineargradient', 'radialgradient', 'textpath']);
/**
 * An end tag the HTML rules read with `h` on top of the HTML elements around the <svg>, as parse5
 * reads it: any other end tag closes the nearest element of its name, an <svg> or <math> one too
 * (parse5 matches tag ids, not namespaces), up to an element that is special; one read in a scope
 * closes the nearest HTML element of its name in it, an integration point bounding the scope. A
 * table's end tags in a table's insertion modes, and </template>, reach past both. Pushes the
 * stacks it may leave; a pop below the root sets `ctx.below`.
 */
function htmlEnd(h, name, next, ctx) {
  if (h.length === 0) {
    ctx.plain = true;
    return void next.push(h);
  }
  if (name === 'br') {
    // Read as <br>: formatting elements may reopen.
    next.push(h);
    if (ctx.reopen && h.at(-1) !== H) next.push(unknownRegion(h, ctx));
    return;
  }
  const deep = (ctx.page.tables && TABLE_TAGS.has(name)) || name === 'template';
  const formatting = FORMATTING.has(name);
  const generic = deep || formatting || !SCOPED_END.has(name);
  const scoped = deep || !generic || formatting;
  const bound = name === 'li' ? LIST_SCOPE : name === 'p' ? BUTTON_SCOPE : SCOPE;
  // Closed with what is above it: a formatting element among that stays listed, so it may be reopened.
  const pop = (i) => {
    for (let k = i + 1; k < h.length; k++) if (h[k].html && FORMATTING.has(h[k].name)) ctx.reopen = true;
    next.push(h.slice(0, i));
  };
  // In a table's insertion modes the tag may also be read as nothing.
  if (deep) next.push(h);
  for (let i = h.length - 1; i >= 0; i--) {
    const e = h[i];
    if (e === H) {
      // Stopped in it, closed in it, or past it.
      next.push(h, h.slice(0, i + 1), h.slice(0, i));
      continue;
    }
    if (e.html) {
      if (headingLike(e.name, name)) {
        // A formatting element with a special one above it: the adoption agency moves elements, past telling.
        if (formatting && h.slice(i + 1).some((x) => x.html && SPECIAL.has(x.name))) ctx.lost = true;
        else pop(i);
        if (!deep) return;
      } else if (!deep && ((generic && SPECIAL.has(e.name)) || (scoped && bound.has(e.name)))) return void next.push(h);
      continue;
    }
    if (generic && e.name === name && !(e.ns === SVG && SVG_CAMEL.has(name))) {
      pop(i);
      if (!deep) return;
    } else if (e.special && !deep) return void next.push(h);
  }
  next.push(h);
  // Below the root, an HTML element of that name, where the page may hold one. Never a raw text's
  // (<script>, <noscript>…): it holds only text, so no <svg> or <math> is ever inside one. Only on a
  // stream fed every block's HTML (page.known): one that is not may hold stacks a browser does not.
  const rawName = ctx.page.known && (RAW_HIDDEN.has(name) || RAW_SHOWN.has(name));
  if ((ctx.page.mayHold(name) && !rawName) || deep) {
    next.push([]);
    ctx.below = true;
  }
}
/** An end tag on one stack: pushes the stacks it may leave onto `next`. */
function endTag(h, name, next, ctx) {
  if (h.length === 0 || h.at(-1).html) return htmlEnd(h, name, next, ctx);
  if (name === 'p' || name === 'br') {
    let k = h.length;
    while (k > 0 && !h[k - 1].html && !h[k - 1].ip) k--;
    return htmlEnd(h.slice(0, k), name, next, ctx);
  }
  for (let i = h.length - 1; i >= 0 && !h[i].html; i--) {
    if (h[i].name === name) return void next.push(h.slice(0, i));
  }
  htmlEnd(h, name, next, ctx);
}

// The HTML elements markdown-it writes, or a browser makes with no start tag of its own.
const MARKDOWN_TAGS = ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'ul', 'ol', 'li', 'pre', 'code', 'hr', 'table', 'thead',
  'tbody', 'tr', 'th', 'td', 'em', 'strong', 's', 'a', 'img', 'br', 'html', 'head', 'body', 'colgroup'];
const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const START_TAG = /<([A-Za-z][^\t\n\f\r />]*)/g;
const TABLE_START = /<(?:table|caption|colgroup|col|tbody|thead|tfoot|tr|td|th)(?=[\t\n\f\r />])/i;
/**
 * What a page's source tells of the HTML elements a browser may hold open: `mayHold(name)`, one of
 * that name (a heading for any heading), which needs a start tag in the source or one markdown-it
 * or a browser writes; `tables`, whether a table's insertion modes may be in force; `known`, that
 * the stream is fed every block's HTML, so it can tell when a formatting element may be reopened.
 */
export function pageOf(src, markdownTable = false) {
  const names = new Set(MARKDOWN_TAGS);
  for (const m of src.matchAll(START_TAG)) names.add(m[1].replace(/[A-Z]/g, (c) => c.toLowerCase()));
  const headings = [...HEADINGS].some((h) => names.has(h));
  return { mayHold: (name) => names.has(name) || (headings && HEADINGS.has(name)), tables: markdownTable || TABLE_START.test(src), known: true };
}
// With no source: any element may be open, any insertion mode in force, any formatting element reopened.
const ANY_PAGE = { mayHold: () => true, tables: true, known: false };

// In plain HTML, the elements a block's HTML opens and leaves open, as far as they may hold a
// formatting element a browser could pop without closing (and so reopen later): a start tag
// that may pop one (it closes a <p>, a list item...) or an end tag not of the last one opened.
const SPECIAL = new Set(['address', 'applet', 'area', 'article', 'aside', 'base', 'basefont', 'bgsound', 'blockquote', 'body', 'br',
  'button', 'caption', 'center', 'col', 'colgroup', 'dd', 'details', 'dialog', 'dir', 'div', 'dl', 'dt', 'embed', 'fieldset', 'figcaption', 'figure',
  'footer', 'form', 'frame', 'frameset', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'header', 'hgroup', 'hr', 'html', 'iframe', 'img',
  'input', 'keygen', 'li', 'link', 'listing', 'main', 'marquee', 'menu', 'meta', 'nav', 'noembed', 'noframes', 'noscript', 'object', 'ol', 'p',
  'param', 'plaintext', 'pre', 'script', 'search', 'section', 'select', 'source', 'style', 'summary', 'table', 'tbody', 'td', 'template',
  'textarea', 'tfoot', 'th', 'thead', 'title', 'tr', 'track', 'ul', 'wbr', 'xmp']);
// Not special, but read with more than an insert: a nested <a> or <nobr>, ruby, options, <image>.
const FORMATTING_SIDE = new Set(['a', 'nobr', 'rb', 'rp', 'rt', 'rtc', 'option', 'optgroup']);
// Start tags read in the body with no HTML element left open, and none popped (an <svg>'s or
// <math>'s own elements are the stacks').
const QUIET = new Set(['svg', 'math', 'br', 'img', 'image', 'input', 'wbr', 'area', 'embed', 'keygen', 'param', 'source', 'track', 'base', 'basefont',
  'bgsound', 'link', 'meta', 'script', 'style', 'textarea', 'title', 'iframe', 'noembed', 'noframes', 'noscript']);

const space = (c) => c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d || c === 0x20;
const alpha = (c) => (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);

/**
 * The browser's tokenizer over a page's HTML, fed one block at a time. `feed(html)`
 * returns where, in that piece, a raw text or comment open at its start gives way
 * to shown text (the offset just past its close), -1 when it is open at the start
 * and never closes, or undefined when nothing is hidden at its start. Given `shown`,
 * a list, it pushes the text a browser shows in the piece onto it, as { text, decode }
 * runs: decode when character references in it are read. `hidden()` whether a raw
 * text or comment that hides is open now, or the text is under a <style> or <script>
 * in <svg> or <math> (`muted()`); `plain()` whether it is a <style>'s, or a <script>'s
 * with no escaped comment open: an inline source read from `opener()` on hides the
 * same, and a tag, quote or bogus comment open (`tagOpen()`) hides too: the caller feeds the
 * tags between two blocks as a browser gets them, and the blocks after, to its end, which
 * `resumed()` and `lead()` (the runs shown there, an <img>'s alt) tell even where the tree is
 * lost past it, and `opensAt()` whether it opens a <select> or <template> there. `between()`
 * crosses the tags between two blocks, which close no raw text, and stops following where a
 * block leaves a tag open and those tags are not fed. In <svg> and <math> the tree decides
 * what the tokenizer does: `inTree()` says the tags between two blocks matter, and the
 * caller feeds them (or `stop()`s where it cannot tell them). Given a `page` (pageOf), the
 * stream is fed every block's HTML and tells when a formatting element may be reopened:
 * `boundary(wrapped)` crosses tags between two blocks in plain HTML, `unsure()` marks HTML
 * it is not fed. Linear in what it is fed; a stack holds at most MAX_ENTRIES entries.
 */
export function browserStream(page = ANY_PAGE) {
  let state = DATA;
  let name = ''; // the tag being read
  let end = false; // whether it is an end tag
  let raw = null; // { name, ends, shown }
  let closing = false; // reading the end tag of a hidden raw text
  let rawEnd = false; // reading the end tag of any raw text: the tree has it already
  let markupSkip = 0;
  let brackets = 0; // the ']' read at a CDATA section's end, up to 2
  // With a `shown` list: the attribute being read, and the tag's first alt.
  let out = null;
  let attr = null;
  let value = null;
  let alt = null;
  // In <svg> or <math>: the tag's first encoding, and whether it has a color, face or size.
  let encoding = null;
  let font = false;
  // null in plain HTML (no <svg> or <math> open); else the stacks a browser may hold.
  let stacks = null;
  let mutedAll = false;
  let mutedAny = false;
  let entered = false; // whether an <svg> or <math> start tag was read: main's pass stops at the first
  // `reopen`: a formatting element a browser could reopen may be off its stack.
  // `below` and `plain`: a tag may pop HTML elements below an <svg>, or is read in plain HTML.
  // `lost`: a tag past telling what it leaves.
  const ctx = { page, reopen: !page.known, below: false, plain: false, lost: false };
  let inline = []; // the elements this block's HTML left open in plain HTML, last opened last
  const formattingOpen = () => inline.some((n) => FORMATTING.has(n));
  // A tag the body reads in plain HTML (or that may pop below an <svg>): what it leaves open.
  const track = (start, tag) => {
    if (ctx.reopen) return;
    if (start && FORMATTING.has(tag) && !((tag === 'a' || tag === 'nobr') && inline.includes(tag))) inline.push(tag);
    else if (start && QUIET.has(tag)) return;
    else if (start && !SPECIAL.has(tag) && !FORMATTING_SIDE.has(tag)) inline.push(tag);
    else if (!start && inline.at(-1) === tag) inline.pop();
    else if (!start && tag === 'br') return;
    else {
      // It may pop what is open, or (a nested <a>) run the adoption agency.
      if (formattingOpen() || FORMATTING.has(tag)) ctx.reopen = true;
      inline = [];
    }
  };

  // In a tag, its attributes or a bogus comment: nothing shows to its end.
  const tagOpen = () => state >= TAG_OPEN && state <= BOGUS;
  const hidden = () => closing || mutedAll || tagOpen() || (state === RAW ? !raw.shown : state >= COMMENT_START && state <= COMMENT_END_BANG);
  const plain = () => state === RAW && !raw.shown && !mutedAny && (raw.name === 'style' || raw.ends.idle());
  let lost = false; // the tree parted from the browser's in this feed
  let lastResumed; // what the last feed found, the tree lost or not
  let leadRuns = 0; // the runs shown up to where the last feed resumed (a tag's <img> alt)
  let unfollowed = ''; // the <select> or <template> start tag the stream stopped at
  let stoppedAt = -1; // where in the last feed it stopped there
  let byTag = false; // whether it stopped at such a tag, not where the tree was lost
  const stop = () => {
    byTag = false;
    lost = true;
    state = UNKNOWN;
    stacks = null;
    mutedAll = mutedAny = false;
  };
  const setStacks = (next) => {
    const kept = [];
    for (const h of next) if (!kept.some((k) => sameStack(k, h))) kept.push(h);
    if (ctx.lost || kept.length > MAX_STACKS || kept.some((h) => h.length > MAX_ENTRIES)) return stop();
    stacks = kept.every((h) => h.length === 0) ? null : kept;
    mutedAll = stacks !== null && stacks.every(muteOf);
    mutedAny = stacks !== null && stacks.some(muteOf);
  };
  // Text in the tree: a browser may reopen formatting elements over an integration point.
  const chars = () => {
    if (!ctx.reopen) return;
    let more = null;
    for (const h of stacks) {
      const top = h.at(-1);
      if (top !== undefined && top !== H && (top.html || top.ip)) (more ??= []).push(unknownRegion(h, ctx));
    }
    if (more) setStacks(stacks.concat(more));
  };
  // Text a browser shows, but not where some stacks hide it and others do not.
  const show = (text, decode) => {
    if (!out || text === '' || mutedAll) return;
    if (mutedAny) return stop();
    out.push({ text, decode });
  };

  // An <img>'s alt is read even where nothing is shown yet: a tag left open across blocks shows it where it ends.
  const wanted = () => out !== null || name === 'img' || name === 'image' || (stacks !== null && (name === 'font' || name === 'annotation-xml'));
  const newAttr = (first) => {
    if (attr !== null) {
      if (attr === 'alt' && alt === null && (out !== null || name === 'img' || name === 'image')) alt = value ?? '';
      else if (attr === 'encoding' && encoding === null) encoding = (value ?? '').toLowerCase();
      else if (attr === 'color' || attr === 'face' || attr === 'size') font = true;
    }
    attr = first;
    value = null;
  };
  const opensRaw = (tag) => NOT_FOLLOWED.has(tag) || tag === 'plaintext' || RAW_HIDDEN.has(tag) || RAW_SHOWN.has(tag);
  let stepAt = -1; // the '>' that ends the tag read now (step)
  let stepIn = '';
  const opens = (tag) => {
    // A <select> closed in the same piece with only options in it: as plain HTML to its close.
    if (tag === 'select' && stepAt >= 0) {
      if (plainSelect(stepIn, stepAt + 1)) return DATA;
    }
    if (NOT_FOLLOWED.has(tag)) {
      unfollowed = tag;
      byTag = true;
      return UNKNOWN;
    }
    if (tag === 'plaintext') return PLAINTEXT;
    if (RAW_HIDDEN.has(tag) || RAW_SHOWN.has(tag)) {
      raw = { name: tag, ends: rawTextEnds(tag), shown: RAW_SHOWN.has(tag) };
      return RAW;
    }
    return DATA;
  };
  // A tag is read whole: a start tag may open raw text or an <svg>, and an image shows its alt.
  const emit = (selfClosed = false) => {
    newAttr(null);
    closing = false;
    if (end) {
      if (rawEnd) rawEnd = false;
      else if (stacks !== null) {
        const next = [];
        ctx.below = ctx.plain = false;
        for (const h of stacks) endTag(h, name, next, ctx);
        // Where some stacks read it in plain HTML and others not, what it closes there is not known.
        if ((ctx.below || ctx.plain) && formattingOpen()) ctx.reopen = true;
        setStacks(next);
      } else track(false, name);
      return state === UNKNOWN ? UNKNOWN : DATA;
    }
    const image = name === 'img' || name === 'image';
    if (stacks === null) {
      if (out && alt !== null && image) out.push({ text: alt, decode: true });
      track(true, name);
      if (name === 'svg' || name === 'math') {
        entered = true;
        if (!selfClosed) setStacks([[root(name, [], encoding)]]);
        return DATA;
      }
      return opens(name);
    }
    // Each stack reads the tag; the tokenizer goes on only where they read it alike.
    const tag = { name, selfClosed, font, encoding };
    const next = [];
    let html = 0;
    let alts = 0;
    ctx.below = ctx.plain = false;
    for (const h of stacks) {
      const at = next.length;
      if (!startTag(h, tag, next, ctx)) continue;
      html++;
      // An <img>, or an <image> read as one: its alt shows, where no <style> or <script> holds it.
      if (image && !muteOf(next[at])) alts++;
    }
    if (html !== 0 && html !== stacks.length && opensRaw(name)) return (stop(), UNKNOWN);
    // Read in plain HTML by some stack: what it leaves open there. A table's tag may pop below the <svg>.
    if (ctx.plain) track(true, name);
    if (ctx.below && formattingOpen()) ctx.reopen = true;
    if (out && alt !== null && image) {
      if (alts === stacks.length) out.push({ text: alt, decode: true });
      else if (alts !== 0) return (stop(), UNKNOWN);
    }
    setStacks(next);
    if (state === UNKNOWN) return UNKNOWN;
    return html === 0 ? DATA : opens(name);
  };
  const tagName = (closes) => {
    name = '';
    end = closes;
    alt = null;
    attr = null;
    encoding = null;
    font = false;
    rawEnd = false;
    return (state = TAG_NAME, true);
  };

  // One char in state; returns whether it is read again in the new state.
  const step = (s, k) => {
    const c = s.charCodeAt(k);
    stepIn = s;
    stepAt = k;
    switch (state) {
      case TAG_OPEN:
        if (c === 0x21) state = MARKUP;
        else if (c === 0x2f) state = END_TAG_OPEN;
        else if (alpha(c)) return tagName(false);
        else if (c === 0x3f) return (state = BOGUS, true);
        else {
          // '1 < 2': the '<' is text
          if (stacks !== null) chars();
          show('<', false);
          if (state === UNKNOWN) return false;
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
        // In foreign content, '<![CDATA[' opens a CDATA section; in HTML, a bogus comment.
        if (stacks !== null && s.startsWith('[CDATA[', k)) {
          const foreign = stacks.filter(foreignMode).length;
          if (foreign === stacks.length) {
            state = CDATA;
            brackets = 0;
            markupSkip = 6;
            return false;
          }
          if (foreign !== 0) return (stop(), false);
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
        else if (wanted()) attr += String.fromCharCode(alpha(c) ? c | 0x20 : c);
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
        else if (wanted()) value += s[k];
        return false;
      case ATTR_UNQUOTED:
        if (space(c)) state = BEFORE_ATTR_NAME;
        else if (c === 0x3e) state = emit();
        else if (wanted()) value += s[k];
        return false;
      case AFTER_ATTR_QUOTED:
        if (space(c)) state = BEFORE_ATTR_NAME;
        else if (c === 0x2f) state = SELF_CLOSING;
        else if (c === 0x3e) state = emit();
        else return (state = BEFORE_ATTR_NAME, true);
        return false;
      case SELF_CLOSING:
        if (c === 0x3e) state = emit(true);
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
    lost = false;
    let resumed = hidden() ? -1 : undefined;
    // Where the tag read now starts, when it was read from text: a tag that ends a <style> or
    // <script> in <svg> or <math> (a breakout, or an end tag) is part of the tree, so what is
    // shown resumes at it. After a raw text's end tag or a comment, it resumes past them.
    let tagFrom = -1;
    let k = 0;
    stoppedAt = -1;
    while (k < s.length) {
      if (state === UNKNOWN) {
        stoppedAt = k;
        break;
      }
      if (state === PLAINTEXT) {
        show(s.slice(k), false);
        break;
      }
      if (state === DATA) {
        // Text to the next '<', in one run.
        const lt = s.indexOf('<', k);
        const to = lt < 0 ? s.length : lt;
        if (to > k) {
          if (stacks !== null) chars();
          show(s.slice(k, to), true);
          if (state === UNKNOWN) break;
        }
        if (lt < 0) break;
        state = TAG_OPEN;
        tagFrom = lt;
        k = lt + 1;
        continue;
      }
      if (state === CDATA) {
        // Shown text to ']]>', the ']' before it read across pieces too.
        let close = -1;
        if (brackets === 2 && s[k] === '>') close = k;
        else if (brackets === 1 && s.startsWith(']>', k)) close = k + 1;
        else {
          const at = s.indexOf(']]>', k);
          if (at >= 0) close = at + 2;
        }
        const to = close < 0 ? s.length : Math.max(k, close - 2);
        show(s.slice(k, to), false);
        if (state === UNKNOWN) break;
        if (close < 0) {
          let n = 0;
          while (n < 2 && s.length - 1 - n >= k && s[s.length - 1 - n] === ']') n++;
          brackets = n === s.length - k ? Math.min(2, brackets + n) : n;
          break;
        }
        state = DATA;
        k = close + 1;
        continue;
      }
      const before = hidden();
      if (state === RAW) {
        // The raw text's own tokenizer finds its end tag; the tag is read on from the
        // char after its name, and what it hid stays hidden to just past its '>'.
        const lt = raw.ends.feed(k === 0 ? s : s.slice(k));
        if (raw.shown) show(lt < 0 ? s.slice(k) : s.slice(k, k + lt), raw.name === 'textarea' || raw.name === 'title');
        if (state === UNKNOWN) break;
        if (lt < 0) break;
        k += lt + 2 + raw.name.length;
        tagFrom = -1;
        closing = !raw.shown;
        rawEnd = true;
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
      if (before && resumed === -1 && !hidden()) {
        resumed = tagFrom >= 0 && state === DATA ? tagFrom : k;
        leadRuns = out ? out.length : 0;
      }
    }
    out = null;
    if (state === UNKNOWN && stoppedAt < 0) stoppedAt = Math.min(k, s.length);
    lastResumed = resumed;
    // Where the tree was lost in a piece hidden at its start, the piece reads as on its own.
    return lost && resumed !== undefined ? undefined : resumed;
  };

  // Between two blocks come only the block tags, closed: a raw text or comment runs on
  // through them unchanged. A bogus comment ('<?x', '</1') a block leaves open ends at
  // the first '>': at the first of those tags, or, where `gap` says there is none, in
  // the next block, as a comment does (#3109). A tag or attribute a block leaves open
  // (the end tag of a hidden raw text too), or a bogus comment where the tags between
  // are not known, reads on, in a browser, through those tags and the blocks after, to
  // a '>' or quote the import does not see: the pass stops there, and the blocks after
  // read as each block does on its own.
  const between = (gap = GAP_UNKNOWN) => {
    if (state === DATA || state === RAW || state === PLAINTEXT || state === UNKNOWN || state === CDATA) return;
    if (state >= COMMENT_START && state <= COMMENT_END_BANG) return;
    if (state === BOGUS && gap === GAP_NONE) return;
    state = state === BOGUS && gap === GAP_TAG ? DATA : UNKNOWN;
    closing = false;
  };

  // Between two blocks: the tags around them close what the last block's HTML left open.
  const boundary = (wrapped) => {
    if (!wrapped) return;
    if (formattingOpen()) ctx.reopen = true;
    inline = [];
  };
  return {
    feed, hidden, plain, between, stop, boundary,
    unsure: () => void (ctx.reopen = true),
    reopened: () => ctx.reopen,
    opener: () => `<${raw.name}>`,
    idle: () => state === DATA && stacks === null,
    followed: () => state !== UNKNOWN,
    entered: () => entered,
    muted: () => mutedAll,
    inTree: () => stacks !== null && (state === DATA || state === CDATA),
    bogus: () => state === BOGUS,
    tagOpen,
    resumed: () => lastResumed,
    lead: () => leadRuns,
    // The <select> or <template> a tag ended at `at` opens there, or ''.
    opensAt: (at) => (state === UNKNOWN && stoppedAt === at ? unfollowed : ''),
    // Whether it no longer follows because it read a <select> or <template> start tag, the tree known to there.
    stoppedAtTag: () => state === UNKNOWN && byTag,
  };
}

/**
 * On an HTML block a browser reads from plain HTML: no raw text, comment or tag open, no <svg>
 * or <math> open around it, and no <template> (whose content a page does not show) before it. In it, an <svg> or <math> the block opens is foreign content: a self-closed
 * <style/> or <script/> there hides nothing (from-markdown-inline.js htmlBlockText).
 */
export const PLAIN_HTML_START = Symbol('plainHtmlStart');
/**
 * On such an HTML block, what the blocks after it give a browser: `tag`, a block, whose rendering has a
 * tag, so a tag it leaves open ends there; `"` and `'`, that quote as written, so a value left open
 * in that quote ends there (markdown-it escapes `"` outside HTML, and never `'`).
 */
export const BLOCK_AFTER = Symbol('blockAfter');
/**
 * On an inline token this pass reads anew (a raw text or a tag from an earlier block is open at its
 * start, or text is shown before or after it): its content is no longer the source a browser reads
 * there, so a later pass that reads the source as a browser does leaves it be.
 */
export const REREAD = Symbol('reread');
const TEMPLATE = /<template(?=[\t\n\f\r />])/i;

// The tokens a browser's markdown-it makes for blocks: containers, whose tags render
// unless hidden, and leaves, of which these start with a tag of their own (<hr>, <pre>).
const CONTAINERS = new Set(['blockquote', 'bullet_list', 'ordered_list', 'list_item', 'paragraph', 'heading', 'table', 'thead', 'tbody', 'tr', 'th', 'td']
  .flatMap((name) => [`${name}_open`, `${name}_close`]));
const LEAVES = new Set(['inline', 'html_block', 'hr', 'fence', 'code_block']);
const OPENS_WITH_TAG = new Set(['hr', 'fence', 'code_block']);
// A page can hide text past its block only with a raw text or comment.
const MAY_HIDE = /<(?:(?:script|style)(?=[\t\n\f\r />])|!--)/i;
const FOREIGN = /<(?:svg|math)(?=[\t\n\f\r />])/i;
// The tokens markdown-it's renderer writes as tags around a block (renderToken).
const WRAPPER = /^(?:paragraph|heading|blockquote|bullet_list|ordered_list|list_item|table|thead|tbody|tr|th|td)_(?:open|close)$/;
// An inline source can leave the browser in raw text only with one of these tags.
const MAY_OPEN = /<(?:script|style|textarea|title|xmp|iframe|noembed|noframes|noscript|plaintext|svg|math|select)(?=[\t\n\f\r />])/i;

// In <svg> or <math> the tags between two blocks decide what the browser reads next: the tags
// its renderer (`browser`) writes around them, and a code block's or rule's own first tag, or
// null where the import's tokens may not be the browser's (an admonition, a tab, a comment block).
function tagsBefore(browser, tokens, from, leaf) {
  let html = '\n';
  for (let j = from; j < leaf; j++) {
    if (!WRAPPER.test(tokens[j].type)) return null;
    html += browser.renderer.renderToken(tokens, j, browser.options);
  }
  const tok = tokens[leaf];
  if (tok.type === 'fence' ? !/^(?:`{3,}|~{3,})$/.test(tok.markup) : tok.type !== 'code_block' && tok.type !== 'hr' && tok.type !== 'inline' && tok.type !== 'html_block') return null;
  return html + (tok.type === 'hr' ? '<hr>' : tok.type === 'fence' || tok.type === 'code_block' ? '<pre>' : '');
}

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
  const tagsBetween = (tokens, from, leaf) => tagsBefore(browser, tokens, from, leaf);
  const { renderer } = browser;
  // The browser's rendering of the tags between two blocks, or null where they are not markdown-it's.
  const rendered = (tokens, from, leaf) => {
    let html = '';
    for (let j = from; j < leaf; j++) {
      if (!WRAPPER.test(tokens[j].type)) return null;
      html += renderer.renderToken(tokens, j, browser.options);
    }
    return html;
  };
  // A block as the browser's markdown-it renders it, or null where the import's token may not be its.
  const leafHtml = (tokens, i, env) => {
    const tok = tokens[i];
    switch (tok.type) {
      case 'html_block': return tok.content;
      case 'inline': return browser.renderInline(tok.content, env);
      case 'fence': return /^(?:`{3,}|~{3,})$/.test(tok.markup) ? renderer.rules.fence(tokens, i, browser.options, env, renderer) : null;
      case 'code_block': return renderer.rules.code_block(tokens, i, browser.options, env, renderer);
      case 'hr': return renderer.renderToken(tokens, i, browser.options);
      default: return null;
    }
  };
  parser.core.ruler.after('inline', 'raw_text_across_blocks', (state) => {
    // A page with no raw text or comment can still leave a tag, quote or bogus comment open in
    // an HTML block: the pass reads its HTML blocks too, so each one a browser starts in plain
    // HTML is marked PLAIN_HTML_START, and the rest of a block that leaves one open hides.
    if (state.inlineMode || (!MAY_HIDE.test(state.src) && !state.tokens.some((t) => t.type === 'html_block'))) return;
    const env = { references: state.env?.references };
    // With an <svg> or <math> in the page, every block's HTML is read, so the stream knows what it leaves open.
    let watch = FOREIGN.test(state.src);
    let stream = browserStream(watch ? pageOf(state.src, state.tokens.some((t) => t.type === 'table_open')) : undefined);
    const hide = new Set();
    const { tokens } = state;
    let template = false;
    let opened = null; // the block whose <img> is left open, and its BLOCK_AFTER
    let carried = null; // the last block read inside a tag left open
    let blind = false; // where the pass lost a tag left open: the rest is hidden
    let fed = false; // the tags before this block were read, inside a tag left open
    // Whether a block started inside what an earlier one left open: this pass then hid, cut or read
    // it anew, so template-content.js, which sees only what is left, does not carry that on (UNFOLLOWED,
    // set only where the pass stops at a <select> or <template> start tag, not where it lost the tree).
    let crossed = false;
    // Text a browser shows before or after a block (an <img>'s alt, where a tag left open ends).
    const leads = new Map();
    const trails = new Map();
    const textOfRuns = (shown) => shown.map((run) => (run.decode ? decode(run.text) : run.text)).join('');
    let after = 0; // the first token past the last block read
    // What the last block leaves open hides nothing after it.
    let last = tokens.length - 1;
    while (last >= 0 && (tokens[last].nesting !== 0 || tokens[last].type === 'comment')) last--;
    // Which quotes a browser gets past each token (BLOCK_AFTER), read once from the end: more than
    // it gets, where the import's tokens carry more (the <img> then reads as main read it).
    const quotes = new Uint8Array(tokens.length + 1);
    for (let i = tokens.length - 1; i >= 0; i--) {
      const tok = tokens[i];
      let q = quotes[i + 1];
      if ((q & 3) !== 3) {
        if (tok.content.includes("'")) q |= 2;
        // A '"' as written: in HTML, or in an attribute the renderer writes (a link's href, an
        // image's src, a fence's class, a list's start, a cell's style).
        if (tok.type === 'html_block' ? tok.content.includes('"') : tok.type === 'fence' ? tok.info.trim() !== '' : tok.nesting === 1 ? tok.attrs?.length > 0
          : tok.children?.some((c) => c.type === 'link_open' || c.type === 'image' || (c.type === 'html_inline' && c.content.includes('"')))) q |= 1;
      }
      quotes[i] = q;
    }
    // What a browser's rendering has since the last block (GAP_*): a container's tag or
    // a shown paragraph's (a tight list's are hidden), or a tag the block opens with.
    let gap = GAP_NONE;
    for (let i = 0; i <= last; i++) {
      const tok = tokens[i];
      if (tok.nesting !== 0 || tok.type === 'comment') {
        if (!CONTAINERS.has(tok.type)) gap = GAP_UNKNOWN;
        else if (!tok.hidden && gap === GAP_NONE) gap = GAP_TAG;
        continue;
      }
      if (!LEAVES.has(tok.type)) gap = GAP_UNKNOWN;
      else if (OPENS_WITH_TAG.has(tok.type) && gap === GAP_NONE) gap = GAP_TAG;
      if (stream.hidden()) crossed = true;
      if (stream.tagOpen()) {
        // A tag, quote or bogus comment the last block left open reads on, in a browser, through the
        // tags between and this block, as markdown-it renders them, to its '>' or quote. Where the
        // import's tokens are not the browser's, or the stream loses the tree, what is left open is
        // not known: the rest of the page hides (a loss, not a leak), and an <img> left open reads
        // as main read it.
        gap = GAP_NONE;
        const tags = rendered(tokens, after, i);
        const own = tags === null ? null : leafHtml(tokens, i, env);
        after = i + 1;
        const shown = [];
        // Where the tree is lost past the close (some stacks hide what follows, as an <svg> <script>
        // that no end tag closes), only what shows before the loss is known: the block shows that.
        let lostPast = false;
        const read = (html) => {
          const at = stream.feed(html, shown);
          if (at === undefined) lostPast = true;
          return at ?? stream.resumed();
        };
        let at = own === null ? undefined : read(tags);
        if (at === -1 && stream.followed()) at = read(own);
        else if (at !== undefined && at >= 0) {
          // Closed in the tags before this block: what that shows (an <img>'s alt) shows before it,
          // and the block reads as any other.
          const lead = textOfRuns(shown);
          if (squash(lead) !== '') leads.set(tok, lead);
          carried = tok;
          if (!stream.tagOpen()) opened = null;
          fed = true;
        }
        if (!fed) {
          if (at === undefined || (at < 0 && !stream.followed())) {
            for (let j = i; j < tokens.length; j++) if (tokens[j].nesting === 0) hide.add(tokens[j]);
            if (opened) opened.tok[BLOCK_AFTER] = opened.after;
            blind = true;
            break;
          }
          carried = tok;
          if (!stream.tagOpen()) opened = null;
          template ||= (tok.type === 'inline' || tok.type === 'html_block') && TEMPLATE.test(tok.content);
          const text = at < 0 ? '' : textOfRuns(shown);
          // What shows at the close (an <img>'s alt), and the block's own HTML from there.
          const lead = at < 0 ? '' : textOfRuns(shown.slice(0, stream.lead()));
          const rest = at < 0 ? '' : own.slice(at);
          // Past a close, where the stream no longer follows (a <select>, a <template>), the rest
          // reads as a block on its own does: an inline source its browser's HTML from the close.
          // Where the tag left open is itself the <template> or <select>, the whole block does,
          // so that template-content.js reads what that element opens.
          const alone = !stream.followed() && !lostPast;
          if (alone && at >= 0 && stream.opensAt(at)) continue;
          if (squash(lead) !== '' && (alone || tok.type === 'hr')) leads.set(tok, lead);
          if (at < 0 || (squash(text) === '' && !alone)) hide.add(tok);
          else if (tok.type === 'html_block') {
            if (alone || squash(htmlText(rest)) === squash(textOfRuns(shown.slice(stream.lead())))) {
              tok.content = rest;
              if (squash(lead) !== '') leads.set(tok, lead);
            } else tok.content = literal(text);
          } else if (tok.type === 'hr') continue;
          else if (tok.type === 'inline') {
            tok[REREAD] = true;
            if (alone) {
              tok.content = rest;
              tok.children = [];
              state.md.inline.parse(rest, state.md, state.env, tok.children);
              continue;
            }
            const plain = new state.Token('text', '', 0);
            plain.content = text;
            tok.content = literal(text);
            tok.children = [plain];
          } else tok.content = text;
          continue;
        }
      }
      if (fed) fed = false;
      else {
        // Where the pass follows <svg> or <math>, a bogus comment left open stops it, as before.
        stream.between(watch ? GAP_UNKNOWN : gap);
        gap = GAP_NONE;
        const tags = watch ? tagsBetween(tokens, after, i) : '';
        if (tags === null) stream.unsure();
        if (stream.inTree()) {
          if (tags === null) stream.stop();
          else stream.feed(tags);
        } else stream.boundary(i > after || tok.type !== 'html_block');
        after = i + 1;
      }
      if (!stream.followed()) {
        if (!crossed && stream.stoppedAtTag()) tok[UNFOLLOWED] = true;
        break;
      }
      if (tok.type === 'html_block' && stream.idle() && !template) {
        tok[PLAIN_HTML_START] = true;
        if (i < last) tok[BLOCK_AFTER] = { tag: true, '"': (quotes[i + 1] & 1) === 1, "'": (quotes[i + 1] & 2) === 2 };
      }
      // An <img> this block leaves open: the stream reads its alt where a later block ends it.
      opened = tok[BLOCK_AFTER] ? { tok, after: tok[BLOCK_AFTER] } : null;
      template ||= (tok.type === 'inline' || tok.type === 'html_block') && TEMPLATE.test(tok.content);
      const hidden = stream.hidden();
      if (i === last && !hidden) break;
      const opener = hidden && stream.plain() ? stream.opener() : '';
      let piece = '';
      // Read only to follow the tree: a source the pass reads in a page with no <svg> or <math>.
      let eager = false;
      if (tok.type === 'html_block') piece = tok.content;
      else if (tok.type === 'inline') {
        // A bogus comment ends at a '>', which any mark, code or link renders.
        const read = hidden && !stream.muted() ? stream.bogus() || tok.content.includes('<') : MAY_OPEN.test(tok.content) || !stream.idle();
        eager = !read && watch && !stream.reopened() && tok.content.includes('<');
        if (read || eager) piece = browser.renderInline(tok.content, env);
      }
      const shown = hidden ? [] : undefined;
      const at = stream.feed(piece, shown);
      if (stream.tagOpen() && opened && i < last) delete tok[BLOCK_AFTER];
      else opened = null;
      if (eager && !stream.followed() && !stream.entered()) {
        // A <template> read only to follow the tree, before any <svg> or <math>: the pass with no
        // <svg> or <math> would not read it, and goes on, so this one goes on as that one does.
        watch = false;
        stream = browserStream();
        continue;
      }
      if (at === undefined) continue;
      const text = at < 0 ? '' : shown.map((run) => (run.decode ? decode(run.text) : run.text)).join('');
      if (at >= 0 && tok.type === 'html_block' && !stream.followed()) {
        // The browser's reading is lost past the close: the rest reads as a block on its own does.
        tok.content = tok.content.slice(at);
      } else if (at < 0 || squash(text) === '') hide.add(tok);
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
        tok[REREAD] = true;
      }
    }
    // A tag left open past the last block ends, if at all, in the tags that close the page's blocks.
    if (!blind && carried && stream.tagOpen()) {
      const tail = rendered(tokens, after, tokens.length);
      const shown = [];
      if (tail !== null && stream.feed(tail, shown) >= 0) {
        const text = textOfRuns(shown);
        if (squash(text) !== '') trails.set(carried, text);
      }
    }
    if (leads.size || trails.size) state.tokens = withShown(state, leads, trails, hide);
    if (hide.size) state.tokens = prune(state.tokens, hide);
  });
}

// Text as an inline source a later pass may parse again: no HTML in it (its '<' and '&' escaped).
const literal = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

// The tokens with the text a browser shows before (`leads`) or after (`trails`) a block, where a tag
// left open across blocks ends (an <img>'s alt): in the block's own text, or a paragraph before an
// <hr>. A block that was hidden shows that text alone.
function withShown(state, leads, trails, hide) {
  const out = [];
  for (const tok of state.tokens) {
    const before = leads.get(tok) ?? '';
    const after = trails.get(tok) ?? '';
    if (before === '' && after === '') {
      out.push(tok);
      continue;
    }
    const was = hide.delete(tok);
    if (tok.type === 'hr') {
      const plain = new state.Token('text', '', 0);
      const inline = new state.Token('inline', '', 0);
      plain.content = `${before} ${after}`.trim();
      inline.content = literal(plain.content);
      inline.children = [plain];
      out.push(new state.Token('paragraph_open', 'p', 1), inline, new state.Token('paragraph_close', 'p', -1));
      if (was) hide.add(tok);
    } else if (tok.type === 'inline') {
      const run = (text) => Object.assign(new state.Token('text', '', 0), { content: text });
      const own = was ? [] : (tok.children ?? []);
      tok.children = [...(before ? [run(`${before} `)] : []), ...own, ...(after ? [run(` ${after}`)] : [])];
      tok.content = [before && literal(before), was ? '' : tok.content, after && literal(after)].filter(Boolean).join(' ');
      tok[REREAD] = true;
    } else {
      const lit = (text) => (tok.type === 'html_block' ? literal(text) : text);
      tok.content = [before && lit(before), was ? '' : tok.content, after && lit(after)].filter(Boolean).join('\n');
    }
    out.push(tok);
  }
  return out;
}

// Set on a parse's env once a page's parse read it: a deep source's parse shares the env, and
// starts where this pass cannot say what the browser holds open.
const PAGE_READ = Symbol('pageRead');

/**
 * Install, before any pass changes a token, the pass that marks BODY_START (inline-html.js) on
 * each HTML token a browser starts to read in the plain body: an html_block, or an inline
 * source's html_inline. It follows the page's HTML as the browser gets it, block by block, with
 * two tokenizers in step: browserStream, which follows <svg> and <math> as parse5 builds them up
 * to the first <template> or <select> (or a tag left open across blocks), and templateStream
 * (template-content.js), which counts the <template>s and <select>s open past those. A token is
 * marked where both read plain HTML at its start, and where browserStream no longer follows, only
 * while templateStream is sure, and of its <select>s too (none open past a table's tags it does
 * not see, and no <template> opened in one); an html_block, read whole by the import, only where
 * they read plain HTML at its end as well. An inline source's tags are marked only where
 * markdown-it gives the browser the same HTML tokens in the same order. The pass runs only where
 * a page opens an element installImgAlt stops at, on a page's own parse (not a deep source's, nor
 * one whose env says the page before it opened one), and stops for good at a block the browser
 * may read unlike the import (tagsBefore null). Linear: each block is parsed and read once.
 */
export function installBodyStart(parser) {
  const browser = new parser.constructor('default', { html: true });
  const { renderer } = browser;
  parser.core.ruler.before('raw_text_across_blocks', 'body_start', (state) => {
    const pageEnv = state.env;
    if (state.inlineMode || !pageEnv || pageEnv[NO_IMG_ALT] === true || pageEnv[PAGE_READ] === true) return;
    pageEnv[PAGE_READ] = true;
    if (!opensUnlikeBody(state.src)) return;
    const env = { references: pageEnv.references };
    const { tokens } = state;
    const page = browserStream(pageOf(state.src, tokens.some((t) => t.type === 'table_open')));
    const held = templateStream();
    // A table's tags between two blocks may close a <select> templateStream holds open, unseen by it.
    let tableCut = false;
    const plain = () => !tableCut && (page.followed() ? page.idle() : held.sure()) && held.plain() && held.selectKnown();
    const feed = (html) => {
      if (page.followed()) page.feed(html);
      held.feed(html);
    };
    const rendered = (list, j) => {
      const rule = renderer.rules[list[j].type];
      return rule ? rule(list, j, browser.options, env, renderer) : renderer.renderToken(list, j, browser.options);
    };
    let after = 0; // the first token past the last block read
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.nesting !== 0) continue;
      const tags = tagsBefore(browser, tokens, after, i);
      if (tags === null) return;
      // The tags between, as templateStream reads them (template-content.js installTemplateContent).
      let between = tok.type === 'fence' || tok.type === 'code_block' || tok.type === 'hr' ? 'breakout' : 'nothing';
      for (let j = after; j < i; j++) {
        if (tokens[j].type === 'table_open') held.sawTable();
        if (/^t(?:able|head|body|r|h|d)_/.test(tokens[j].type) && !held.plain()) tableCut = true;
        if (tokens[j].hidden) continue;
        if (BREAKS_OUT.has(tokens[j].type)) between = 'breakout';
        else if (between === 'nothing') between = 'tags';
      }
      page.between();
      if (page.inTree()) page.feed(tags);
      else page.boundary(i > after || tok.type !== 'html_block');
      held.between(between);
      after = i + 1;
      if (tok.type === 'html_block') {
        // Read whole by the import (from-markdown-inline.js visibleText): marked only where it
        // also leaves the browser in plain HTML, no tag, quote, raw text or element left open.
        const start = plain();
        feed(tok.content);
        if (start && plain()) tok[BODY_START] = true;
        continue;
      }
      // A source with no '<' read in plain HTML writes only Markdown's tags, which open nothing there.
      if (tok.type !== 'inline' || (!tok.content.includes('<') && plain() && !page.inTree())) continue;
      const theirs = browser.parseInline(tok.content, env)[0]?.children ?? [];
      const own = (tok.children ?? []).filter((c) => c.type === 'html_inline');
      const their = theirs.filter((c) => c.type === 'html_inline');
      const same = own.length === their.length && own.every((c, k) => c.content === their[k].content);
      let k = 0;
      for (let j = 0; j < theirs.length; j++) {
        if (theirs[j].type === 'html_inline' && plain() && same) own[k][BODY_START] = true;
        if (theirs[j].type === 'html_inline') k++;
        feed(rendered(theirs, j));
      }
    }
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
