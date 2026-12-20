// SPDX-License-Identifier: Apache-2.0
// Scan raw HTML within Markdown inline tokens, including link and image labels.

import { safeImageUrl, safeUrl } from './util.js';

export const RAW_TAG = /^<(\/?)(script|style)(?=[\t\n\f\r />])/i;
const rawCloses = { script: /<\/script[\t\n\f\r ]*>/gi, style: /<\/style[\t\n\f\r ]*>/gi };
// markdown-it recognizes Unicode whitespace in these tokens. Keep its tag
// boundaries for Markdown lookahead, while the HTML close patterns use ASCII.
const markdownCloses = { script: /<\/script\s*>/gi, style: /<\/style\s*>/gi };
const rawOpenStarts = /<(?:!--|(?:script|style)(?=[\t\n\f\r />]))/gi;
const markdownRawTagStarts = /<(?:(?:script|style)(?=[\t\n\f\r />])|\/(?:script|style)(?=\s|>))/gi;
// The opener of a comment, instruction, CDATA section or declaration (specialSyntax).
const specialStarts = /<[!?]/g;
const ASCII_RAW_CLOSE = /^<\/(?:script|style)[\t\n\f\r ]*>$/i;
const bareRawTags = new Map(['script', 'style'].flatMap((name) => [
  [`<${name}>`, [`<${name}>`, '', name]],
  [`</${name}>`, [`</${name}>`, '/', name]],
]));
const htmlRawTag = (tag) => bareRawTags.get(tag) ?? RAW_TAG.exec(tag);
const markdownRawTag = (tag) => htmlRawTag(tag) ?? /^<(\/)(script|style)\s*>$/i.exec(tag);
const RECOVERED_RAW_BOUNDARY = Symbol('recoveredRawBoundary');
export const inlineRawTag = (token) => token[RECOVERED_RAW_BOUNDARY] ?? htmlRawTag(token.content);

// Label lookahead sees individual HTML tags inside a previously parsed image.
// Keep this value truthy so rawLabelFallback checks still treat it as a retry.
const RETRY_IMAGE = 2;
// A retry's links a browser does not form (browserRule): main's, which leaves
// links its walks meet to their label, and one that also leaves images and
// reads every label with the ordinary raw boundaries.
const LINKS = 1;
const EVERY = 2;

/**
 * #3109: on an image token, the alt a browser shows, where its alt holds HTML.
 * An alt is an attribute: a browser shows the HTML in it as written, a raw
 * tag's text and a comment's too.
 */
export const BROWSER_ALT = Symbol('browserAlt');

/**
 * On a self-closed <script/> or <style/> token: the import reads it closed, as
 * main did. A browser ignores the slash on an HTML element and opens raw text
 * (HTML spec 13.2.6.4.7); only in <svg> or <math> does the slash close it. The
 * scanner reads such a tag open, unless its inline source may hold it in <svg>
 * or <math> (foreignStep), or the parse runs with `shutSelfClosed` (rawTag in
 * from-markdown-inline.js).
 */
export const SELF_CLOSED_SHUT = Symbol('selfClosedShut');
// A piece of a tag or comment after the close a browser ends raw text at
// (split_raw_closes): text, or a bare tag, that sat in a tag.
export const SPLIT_REST = Symbol('splitRest');

// The start tags that break out of <svg> or <math> to HTML (HTML spec 13.2.6.5), and the
// elements in them whose content is HTML (integration points).
const BREAKOUT = new Set(['b', 'big', 'blockquote', 'body', 'br', 'center', 'code', 'dd', 'div', 'dl', 'dt', 'em', 'embed',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'hr', 'i', 'img', 'li', 'listing', 'menu', 'meta', 'nobr', 'ol', 'p', 'pre',
  'ruby', 's', 'small', 'span', 'strong', 'strike', 'sub', 'sup', 'table', 'tt', 'u', 'ul', 'var', 'font']);
const INTEGRATION = new Set(['foreignobject', 'desc', 'title', 'mi', 'mo', 'mn', 'ms', 'mtext', 'annotation-xml']);
// The integration points whose content is HTML whatever their attributes (HTML spec 13.2.6.5): in
// <svg>, and in <math> (text integration points). <annotation-xml>'s depends on its encoding.
const HTML_POINT = { svg: new Set(['foreignobject', 'desc', 'title']), math: new Set(['mi', 'mo', 'mn', 'ms', 'mtext']) };
const TAG_NAME = /^<(\/?)([A-Za-z][^\t\n\f\r />]*)/;
const tagSpace = (c) => c === '\t' || c === '\n' || c === '\f' || c === '\r' || c === ' ';
/**
 * Whether a whole start tag sets its self-closing flag, as a browser's tokenizer reads it (HTML
 * spec 13.2.5.33-40): a '/' just before its '>', outside an attribute value. In `a=x/>` the
 * value is "x/" and in `a=/>` it is "/": no flag. Linear.
 */
export function selfClosing(tag) {
  if (!tag.endsWith('/>')) return false;
  const name = TAG_NAME.exec(tag);
  if (!name || name[1]) return false;
  let quote = '';
  let unquoted = false;
  let afterEquals = false;
  for (let k = name[0].length; k < tag.length - 1; k++) {
    const c = tag[k];
    if (quote) {
      if (c === quote) quote = '';
    } else if (unquoted) {
      if (tagSpace(c)) unquoted = false;
    } else if (afterEquals && !tagSpace(c)) {
      afterEquals = false;
      if (c === '"' || c === "'") quote = c;
      else unquoted = true;
    } else if (c === '=') afterEquals = true;
  }
  // The '/' before '>' is in a value when one is open there, or is the value (a=/>).
  return !quote && !unquoted && !afterEquals;
}
/** Where a browser stands in <svg> and <math> (foreignStep): none open yet, and sure of it. */
export const foreignStart = () => ({ open: [], unsure: false, point: null, stale: false });
/** Whether a browser reads foreign content here: in <svg> or <math>, and not in an integration point's HTML. */
export const inForeignContent = (at) => at.open.length > 0 && at.point === null;
/**
 * What a tag does to the <svg> and <math> elements a browser holds open, as far as the import
 * can tell. `open`: the names of those open; a self-closed one opens nothing, and an end tag
 * closes the last of its name and those after it. A tag that breaks out to HTML closes them all,
 * and so does </p> or </br> (HTML spec 13.2.6.5). An integration point whose content is HTML
 * (<title> in <svg>, <mi> in <math>) is `point`: its content is HTML, where a <style/> or
 * <script/> opens raw text, up to its end tag; a raw tag there changes nothing. Once another tag
 * in it, an <annotation-xml>, or another end tag may have left or re-entered them, `unsure`: with
 * none open, the reader cannot tell foreign content from HTML. inForeignContent: a self-closed
 * <style/> or <script/> there is closed.
 */
export function foreignStep(at, tag) {
  const m = TAG_NAME.exec(tag);
  if (!m) return;
  const name = m[2].toLowerCase();
  if (at.point !== null) {
    if (name === 'script' || name === 'style') return;
    if (m[1] && name === at.point) {
      at.point = null;
      return;
    }
    // Past another tag in it, where the browser stands is not known: the tag reads from there.
    at.open.length = 0;
    at.point = null;
    at.unsure = true;
  }
  if (name === 'svg' || name === 'math') {
    if (!m[1] && !selfClosing(tag)) at.open.push(name);
    else if (m[1] && at.open.includes(name)) at.open.length = at.open.lastIndexOf(name);
  } else if (at.open.length && !m[1] && BREAKOUT.has(name)) at.open.length = 0;
  else if (at.open.length && m[1] && (name === 'p' || name === 'br')) at.open.length = 0;
  else if (at.open.length && !m[1] && !at.stale && HTML_POINT[at.open[0]].has(name)) {
    // In <math><svg>, the <svg> is MathML's: the first element open says the namespace.
    if (!selfClosing(tag)) at.point = name;
  } else if (at.open.length && (m[1] || INTEGRATION.has(name))) {
    at.open.length = 0;
    at.unsure = true;
  }
}
// The tokens a browser gets as a tag that breaks out of <svg> or <math>, other than inline HTML.
const BREAKOUT_TOKENS = { code_inline: '<code>', image: '<img>', hardbreak: '<br>' };
// A delimiter run (*, _, ~) may pair later into <em>, <strong> or <s>, which break out: past one in
// <svg> or <math>, the names open may be stale, so an integration point is read as before (`stale`).
const MAY_BREAK_OUT = /^[*_~]+$/;

/** Install the raw HTML rules on the Markdown importer’s parser. Returns `shutSelfClosed` and `keepRawWhole`. */
export function installRawHtmlScanner(parser) {
  const inlineRules = parser.inline.ruler.__rules__;
  const htmlInline = inlineRules.find((rule) => rule.name === 'html_inline').fn;
  const backticks = inlineRules.find((rule) => rule.name === 'backticks').fn;
  const markdownLink = inlineRules.find((rule) => rule.name === 'link').fn;
  const markdownImage = inlineRules.find((rule) => rule.name === 'image').fn;
  const rawScans = new WeakMap();
  const rawBackticks = new WeakMap();
  const rawLabelOwners = new WeakMap();
  const probes = new WeakMap();
  // Where each html_inline token starts in the source, and where each link
  // and code span starts and ends (#3107). Kept on the token: a WeakMap
  // entry per short-lived token costs the collector more than the parse.
  const SOURCE_START = Symbol('sourceStart');
  const SOURCE_END = Symbol('sourceEnd');
  // #3109: a tag or comment whose attribute or text holds the close parse5
  // ends a raw text at: the length of its content the raw text takes.
  const SPLIT_CLOSE = Symbol('splitClose');
  const tokenAt = (token) => token[SOURCE_START];
  const spanOf = (token) => token[SOURCE_END] === undefined ? undefined : { start: token[SOURCE_START], end: token[SOURCE_END] };
  const setSpan = (token, start, end) => {
    token[SOURCE_START] = start;
    token[SOURCE_END] = end;
  };
  // The browser's markdown-it: the importer parses every link (validateLink),
  // while the browser's default checks leave some as text, address and all.
  const browser = new parser.constructor('default', { html: true });
  const browserLink = (href) => browser.validateLink(browser.normalizeLink(href));
  const browserLabel = browser.helpers.parseLinkLabel;
  const browserHtml = browser.inline.ruler.__rules__.find((rule) => rule.name === 'html_inline').fn;
  const browserImage = browser.inline.ruler.__rules__.find((rule) => rule.name === 'image').fn;
  // The same answer, without a walk when no closing bracket follows. The last
  // ']' before each position is found once per inline state (its source does
  // not change), so a run of '[' with no ']' stays linear. The states made for
  // each image over the same source (browser_alt), between which its alt is
  // read, reuse the index of a recent source: a paragraph of images is not
  // indexed once per image.
  const lastBrackets = new WeakMap();
  const recentSources = new Map();
  const lastBracketAt = (state, at) => {
    const { src } = state;
    let last = lastBrackets.get(state) ?? recentSources.get(src);
    if (!last) {
      last = new Int32Array(src.length);
      for (let i = 0, prev = -1; i < src.length; i++) last[i] = prev = src.charCodeAt(i) === 0x5d ? i : prev;
      if (recentSources.size >= 4) recentSources.delete(recentSources.keys().next().value);
      recentSources.set(src, last);
    }
    lastBrackets.set(state, last);
    return at < 0 ? -1 : last[Math.min(at, src.length - 1)];
  };
  browser.helpers.parseLinkLabel = (state, start, disableNested) =>
    lastBracketAt(state, state.posMax - 1) <= start ? -1 : browserLabel(state, start, disableNested);
  let activeLabel;
  // Whether the parse reads every self-closed raw tag closed, as main did.
  let shutAll = false;
  // Whether the parse leaves each raw text whole, with no split at a close in a tag or comment.
  let wholeAll = false;
  // Per inline state: where its tokens leave a browser in <svg> and <math> (foreignStep), read to
  // `seen`. Where it may be in one, a self-closed raw tag reads closed, as on main.
  const foreignAt = new WeakMap();
  const inForeign = (state) => {
    let at = foreignAt.get(state);
    if (!at || at.seen > state.tokens.length) foreignAt.set(state, (at = { ...foreignStart(), seen: 0 }));
    for (; at.seen < state.tokens.length; at.seen++) {
      const token = state.tokens[at.seen];
      const tag = token.type === 'html_inline' ? token.content : BREAKOUT_TOKENS[token.type];
      if (tag) foreignStep(at, tag);
      else if (token.type === 'text' && (at.open.length || at.point !== null) && MAY_BREAK_OUT.test(token.content)) at.stale = true;
    }
    return inForeignContent(at) || at.unsure;
  };

  // markdown-it reparses image alt text in a fresh state using a sliced source.
  const InlineState = parser.inline.State;
  parser.inline.State = class extends InlineState {
    constructor(src, md, env, tokens) {
      super(src, md, env, tokens);
      this.cache = [];
      if (md === parser && activeLabel?.image && activeLabel.rawOpen !== undefined && !activeLabel.contentState) {
        activeLabel.contentState = this;
      }
    }
  };

  // The outermost parse drops the recent sources' indexes as it ends (lastBracketAt).
  let parseDepth = 0;
  parser.inline.parse = function (src, md, env, tokens) {
    parseDepth++;
    try {
      parseInline.call(this, src, md, env, tokens);
    } finally {
      if (--parseDepth === 0) recentSources.clear();
    }
  };

  function parseInline(src, md, env, tokens) {
    const first = tokens.length;
    let state = new this.State(src, md, env, tokens);
    const alt = Boolean(activeLabel?.image);
    state.imageAlt = alt;
    if (alt) {
      const offset = activeLabel.start + 2;
      const fallback = activeLabel.state.rawLabelFallback;
      // A completed image keeps the raw scope of its independently parsed alt.
      if (fallback?.[offset] !== RETRY_IMAGE) state.rawLabelFallback = fallback?.subarray(offset, offset + src.length);
    }
    // This parse may pause where the retry below is settled (settledRanges).
    state.mayStopSettled = true;
    this.tokenize(state);
    const span = rawBackticks.get(state)?.get(src.length);
    const ranges = rawSuffixConflicts(state, span);
    if (ranges?.length) {
      // Re-evaluate just the ambiguous labels with the ordinary raw boundaries.
      // Start with fresh tokens and skip state so neither parse borrows the other's
      // links, raw scopes or delimiter decisions.
      const fallback = new Uint8Array(src.length);
      fillFallback(fallback, ranges, state.parsedImages ?? []);
      const kept = tokens.splice(first);
      const initial = state;
      // A retry that leaves links and images a browser does not form to their
      // label (EVERY) reads every label with the ordinary raw boundaries, as a
      // browser does, and is kept only where its tokens are a browser's, each
      // address, attribute and alt too (browserRule). main's, which leaves only
      // links, and only those its walks meet (LINKS), reads as on main.
      const everyLabel = () => {
        const every = new Uint8Array(src.length);
        fillFallback(every, [{ start: 0, end: src.length }], initial.parsedImages ?? []);
        return every;
      };
      const retry = (chain, match = chain, refuse = false, reach = match) => {
        tokens.length = first;
        const next = new this.State(src, md, env, tokens);
        // The source is identical. Reuse the match indexes, which have no token
        // or label state, and rebuild the caches that depend on the raw boundaries.
        rawScans.set(next, newRawScan(rawScans.get(initial).closes));
        if (activeLabel?.contentState === state) activeLabel.contentState = next;
        next.rawLabelFallback = refuse === EVERY ? everyLabel() : chain ? fallback.slice() : fallback;
        next.rawRetryLabels = new Map();
        next.imageAlt = alt;
        next.refuseLinks = Boolean(refuse);
        next.refuseEvery = refuse === EVERY;
        // #3095, #3099: a later label can hold the same conflict, which the
        // first parse's raw text hid. The retry reads it as the first parse
        // would, and on meeting the conflict reads it again (chainRetry).
        if (chain && !alt && !activeLabel) {
          next.chainFloor = 0;
          for (const { end } of ranges) next.chainFloor = Math.max(next.chainFloor, end);
          next.chainRanges = [];
          next.labelSnaps = new Map();
          next.firstToken = first;
          next.matchChains = match;
          next.reachChains = reach;
          next.chainFrom = { start: 0, tokens: first, pending: '' };
        }
        state = next;
        this.tokenize(next);
        const hides = (retrySpan) => retrySpan?.end === src.length && (span?.end !== src.length || retrySpan.open <= span.open);
        // Turned away where it would have been without reading the later conflicts again.
        if (next.unchained && (hides({ open: next.unchained.open, end: src.length }) || next.unchained.nested)) return false;
        const hidesEarlier = hides(rawBackticks.get(next)?.get(src.length));
        // An escaped opener should return to its enclosing suffix. Reject a retry
        // that swallows it elsewhere or produces nested anchors.
        const unresolved = [...ranges, ...(next.chainRanges ?? [])]
          .some(({ start, end, escaped }) => escaped && next.rawRetryLabels.get(start) !== end);
        if (hidesEarlier || unresolved || hasNestedLinks(tokens, first)) return false;
        if (next.matchFrom && !tokensAsBrowser(next, tokens, next.matchFrom)) return false;
        return !refuse || (next.browserRefused?.size > 0 && tokensAsBrowser(next, tokens, { start: 0, tokens: first, pending: '' }, undefined, refuse === EVERY));
      };
      let read = retry(true);
      // One that read a label an earlier one walked into again (snapLabel), turned away, reads as main did.
      if (!read && state.reachedChain) read = retry(true, true, false, false);
      // One that read a conflict again where only a browser's tokens can confirm it, turned away, reads as main did (browserAligned).
      if (!read && state.browserChecked) read = retry(true, false);
      // One that met a link or image a browser does not form reads once more as a browser does
      // (browserRule), before the one without later conflicts read again: that one reads a later
      // conflict as the first parse did (r1 then the javascript: shape lost w4x).
      const chained = state.chainRanges?.length > 0;
      // The retry main judged its link-only one by: the last of those above, or the one without.
      let judged = state;
      const refusable = (by) => by.refusable && !alt && !activeLabel;
      let every = false;
      if (!read && refusable(state)) {
        every = true;
        read = retry(false, false, EVERY);
      }
      // A retry turned away after reading a later conflict again reads as before: without.
      if (!read && chained) {
        read = retry(false);
        judged = state;
      }
      if (!read && !every && refusable(judged)) read = retry(false, false, EVERY);
      // Turned away, main's link-only retry, as on main (linkRule there).
      if (!read && judged.refusableLink && !alt && !activeLabel) read = retry(false, false, LINKS);
      if (!read) {
        tokens.length = first;
        for (const token of kept) tokens.push(token);
        if (activeLabel?.contentState === state) activeLabel.contentState = initial;
        state = initial;
        if (state.pausedAt !== undefined) {
          // The first parse paused where the retry looked settled. Nothing it
          // reads changed meanwhile: it reads on to the end as it would have.
          state.pos = state.pausedAt;
          state.pausedAt = undefined;
          this.tokenize(state);
        }
      }
    }
    for (const rule of this.ruler2.getRules('')) rule(state);
  }

  // Mark the labels a retry reads with the ordinary raw boundaries, and the
  // images inside them, whose alts keep the raw scope they had (RETRY_IMAGE).
  function fillFallback(fallback, ranges, images) {
    let through = 0;
    for (const { start, end } of ranges) {
      if (end <= through) continue;
      fallback.fill(1, Math.max(start, through), end);
      through = end;
    }
    let image = 0;
    for (const { start, end } of ranges) {
      while (images[image]?.start < start) image++;
      while (images[image]?.end <= end) {
        const bounds = images[image++];
        fallback.fill(RETRY_IMAGE, bounds.start, bounds.end);
      }
    }
  }

  // #3095, #3099: a link a browser's markdown-it does not form (validateLink)
  // is text to it, brackets and all, so a label around it reads on past it,
  // where the import's nested link ends that label and leaves its suffix as
  // text ([![<script>][</script>](javascript:)](<script>)w4x: the suffix's
  // <script> hid w4x). The import keeps such a link, and util.js safeUrl
  // decides. Where a retry that met one in a label's walk is turned away, one
  // more leaves it to the label (in its walk, and in a link's label: the
  // positions its walk refused), and is kept only where its tokens are a
  // browser's, every one (tokensAsBrowser); else the paragraph reads as before.
  //
  // That retry reads every label with the ordinary raw boundaries (parseInline):
  // a later repeat of the shape, which the first parse's raw text hid, is read
  // as a browser reads it too, in the one pass, not again per repeat. An image
  // a browser does not form is left to its label the same way
  // ([![<script>/*][</script>](javascript:)](<style>)w4x before the shape), and
  // so is one a raw text's step crossed in the label's walk, where the label
  // reads it. The probes that find a visible close (coveringStep) leave them
  // too: a browser's raw text ends at a close in such a link's label.
  function browserRefuses(state, at, image) {
    const { src, env } = state;
    const labelEnd = image ? state.imageLabelEnd : state.linkLabelEnd;
    if (src[state.pos - 1] !== ')' || src[labelEnd + 1] !== '(') return false;
    if (browserLink(inlineDestination(state, labelEnd))) return false;
    // A browser that drops the destination reads the label as a reference.
    return !env.references?.[parser.utils.normalizeReference(src.slice(at + (image ? 2 : 1), labelEnd))];
  }

  function browserRule(tokenize, image) {
    const rule = (state, silent) => {
      const at = state.pos;
      if (!silent) {
        if (state.linkLevel === 0) return tokenize(state, false);
        // In a link's label: as the label's walk read it, or would have, had a raw text's step not crossed it.
        if (state.refuseEvery && !state.browserRefused?.has(at) && rule(state, true)) state.pos = at;
        return state.browserRefused?.has(at) ? false : tokenize(state, false);
      }
      if (!tokenize(state, true)) return false;
      // A probe leaves such a link only in the retry that leaves them.
      const probe = probes.get(state);
      if (probe ? !probe.parent.refuseEvery : !state.rawRetryLabels) return true;
      if (!browserRefuses(state, at, image)) return true;
      if (!probe) {
        state.refusable = true;
        if (!image) state.refusableLink = true;
        // main's link-only retry leaves no image.
        if (!(image ? state.refuseEvery : state.refuseLinks)) return true;
        (state.browserRefused ??= new Set()).add(at);
      }
      state.pos = at;
      return false;
    };
    return rule;
  }

  // Whether the tokens from `from.tokens` are those a browser's markdown-it
  // makes of the source from `from.start` to its end, after the text pending
  // there (tokenText): then the passes after it read them as a browser does.
  // With `to`, up to `to.start` only, where the import's tokens stop at
  // `to.tokens` with `to.pending` still to come, and a browser's top-level
  // token starts (chainRetry). The walks over one state share markdown-it's
  // caches, which hold only what the source gives: its skipToken ends, and
  // the backtick runs it finds over the whole source. A walk of its own per
  // check would read them again for each conflict a retry reads again.
  const browserWalks = new WeakMap();
  function tokensAsBrowser(state, tokens, from, to, strict = false) {
    const walk = new browser.inline.State(state.src, browser, state.env, []);
    const shared = browserWalks.get(state);
    if (shared) {
      walk.cache = shared.cache;
      walk.backticks = shared.backticks;
      walk.backticksScanned = shared.backticksScanned;
    }
    try {
      return walkAsBrowser(walk, tokens, from, to, strict);
    } finally {
      browserWalks.set(state, { cache: walk.cache, backticks: walk.backticks, backticksScanned: walk.backticksScanned });
    }
  }

  function walkAsBrowser(walk, tokens, from, to, strict) {
    walk.pos = from.start;
    walk.pending = from.pending;
    if (to) {
      // As markdown-it's tokenize, up to the label.
      const rules = browser.inline.ruler.getRules('');
      const { maxNesting } = browser.options;
      while (walk.pos < to.start) {
        let ok = false;
        if (walk.level < maxNesting) for (const rule of rules) if ((ok = rule(walk, false))) break;
        if (!ok) walk.pending += walk.src[walk.pos++];
      }
      if (walk.pos !== to.start) return false;
    } else browser.inline.tokenize(walk);
    // Strict: each token's markup, attributes and children too. The import
    // keeps an address as written (from-markdown-inline.js normalizeLink), a
    // browser normalizes it: the import's address is compared normalized.
    const as = strict ? (url) => url : undefined;
    const theirs = tokenText(walk.tokens, 0, walk.tokens.length, walk.pending, as);
    const ours = strict ? (url) => browser.normalizeLink(url) : undefined;
    const mine = to ? tokenText(tokens, from.tokens, to.tokens, to.pending, ours) : tokenText(tokens, from.tokens, tokens.length, '', ours);
    return mine.length === theirs.length && mine.every((piece, k) => piece === theirs[k]);
  }

  function tokenizeLabel(rule, marker, image) {
    return (state, silent) => {
      if (silent || !state.src.startsWith(marker, state.pos)) return rule(state, silent);
      const previous = activeLabel;
      if (state.labelSnaps && !previous && state.posMax === state.src.length) snapLabel(state);
      activeLabel = { state, start: state.pos, limit: state.posMax, image, contentState: image ? undefined : state };
      try {
        const first = state.tokens.length;
        const accepted = rule(state, false);
        if (accepted) {
          // The text before the link or image, if any, comes first.
          const type = image ? 'image' : 'link_open';
          const open = state.tokens[first]?.type === type ? state.tokens[first] : state.tokens[first + 1];
          if (open?.type === type) setSpan(open, activeLabel.start, state.pos);
          state.rawRetryLabels?.set(activeLabel.start, state.pos);
          if (image && state.rawSuffixes) (state.parsedImages ??= []).push({ start: activeLabel.start, end: state.pos });
        }
        return accepted;
      } finally {
        activeLabel = previous;
      }
    };
  }
  parser.inline.ruler.at('link', browserRule(tokenizeLabel(markdownLink, '[', false), false));
  parser.inline.ruler.at('image', browserRule(tokenizeLabel(markdownImage, '![', true), true));

  function matchBackticks(state, silent) {
    const parent = probes.get(state)?.parent;
    if (!parent || state.backticksScanned) return backticks(state, silent);
    // markdown-it indexes the whole source regardless of posMax. Bounded probes
    // over that source can share the index while still matching within their limits.
    if (parent.backticksScanned) {
      state.backticks = parent.backticks;
      state.backticksScanned = true;
      return backticks(state, silent);
    }
    const matched = backticks(state, silent);
    parent.backticks = state.backticks;
    parent.backticksScanned = state.backticksScanned;
    return matched;
  }

  function markLiteralLink(label) {
    // An already marked label has also marked every label above it.
    for (let outer = label; outer && !outer.literalLink; outer = outer.previous) outer.literalLink = true;
  }

  // Keep the effect of a rejected label with markdown-it's cached advance.
  // A retry uses a fresh cache, so it also gets fresh rejection markers.
  const literalSkips = Symbol('literalSkips');
  // How many rejections this cache has taken: a walk remembered before one may
  // have stepped differently over the rejected label (labelWalks).
  const literalCount = Symbol('literalCount');

  function rejectLiteralLabel(state, label, end) {
    if (label.previous) {
      markLiteralLink(label.previous);
      (state.cache[literalSkips] ??= [])[label.start] = label.retry ? -1 : end;
      state.cache[literalCount] = (state.cache[literalCount] ?? 0) + 1;
    }
    return -1;
  }

  const parseLinkLabel = parser.helpers.parseLinkLabel;

  // Labels that start inside the same raw text walk the same cached advances
  // to their end. Remember where each run of cached tokens with no bracket
  // leads, so each later walk crosses the run in one step.
  const plainRuns = Symbol('plainRuns');

  const labelStop = (src, at) => {
    const marker = src.charCodeAt(at);
    return marker === 91 || marker === 93 || (marker === 33 && src.charCodeAt(at + 1) === 91);
  };

  function plainRunEnd(src, cache, from) {
    const runs = (cache[plainRuns] ??= new Map());
    const visited = [];
    let at = from;
    while (at < src.length && !labelStop(src, at)) {
      const known = runs.get(at);
      const next = known ?? cache[at];
      if (next === undefined) break;
      if (known === undefined) visited.push(at);
      at = next;
    }
    for (const pos of visited) runs.set(pos, at);
    return at;
  }

  // Where each label's walk, from just past its '[', went in this cache, by
  // posMax (#3095, #3099). A walk only follows cached advances and rejection
  // markers, so an enclosing label that reaches the same '[' as a plain bracket
  // steps the same way from there: to the same ']', to posMax with the bracket
  // still open, or to the same nested link. A label that never closes is then
  // crossed in one step, not walked again by every label around it up to
  // markdown-it's nesting limit, which made each repeat of a never-closed shape
  // cost a few hundred steps.
  const labelWalks = Symbol('labelWalks');

  // As in markdown-it's label scan, an actual nested link rules out a link
  // label. Reuse cached advances here so a walk over literal brackets can also
  // replay their rejection without running the inline rules again.
  function scanLinkLabel(state, start, disableNested, label) {
    const { src, cache, pos, posMax } = state;
    let depth = 1;
    // Steps since the last bracket. Most walks are short, so look up a
    // remembered run only once a walk has gone some way without one.
    let plain = 0;
    // Whether the walk crossed a rejected label; the same when it first met a
    // nested link, if it did; whether a nested link ended it.
    let literal = false;
    let nestedLiteral;
    let broke = false;
    state.pos = start + 1;
    while (state.pos < posMax) {
      const at = state.pos;
      const marker = src.charCodeAt(at);
      if (marker === 93 && --depth === 0) break;
      if (marker === 91 || marker === 93 || marker === 33) plain = 0;
      else if (++plain > 8) {
        plain = 0;
        const run = plainRunEnd(src, cache, at);
        if (run !== at) {
          state.pos = run;
          continue;
        }
      }
      const end = cache[at];
      if (end === undefined) {
        parser.inline.skipToken(state);
        // A label rejected just now is crossed as text here, as a later walk crosses it.
        if (state.pos === at + 1 && cache[literalSkips]?.[at] !== undefined) literal = true;
      } else {
        const literalEnd = end === at + 1 && (marker === 91 || marker === 33) ? cache[literalSkips]?.[at] : undefined;
        if (literalEnd !== undefined) {
          literal = true;
          if (!label.literalLink) markLiteralLink(label);
          // This rejected link already scanned a balanced label in this cache.
          // Its two brackets cancel when the closing bracket's advance is cached.
          if (marker === 91 && literalEnd >= end && literalEnd < posMax) {
            const after = cache[literalEnd];
            if (after !== undefined) {
              state.pos = after;
              continue;
            }
            depth++;
            state.pos = literalEnd;
            continue;
          }
        }
        state.pos = end;
      }
      if (marker === 91) {
        if (state.pos === at + 1) {
          depth++;
          const walk = cache[labelWalks]?.get(posMax)?.get(at + 1);
          if (!walk || walk.count !== (cache[literalCount] ?? 0) || (walk.broke && !disableNested)) continue;
          // As this walk would: up to the first nested link, where a link's label stops.
          const met = disableNested && walk.nestedLiteral !== undefined ? walk.nestedLiteral : walk.literal;
          if (met && !label.literalLink) markLiteralLink(label);
          if (walk.nestedLiteral !== undefined) nestedLiteral ??= literal || walk.nestedLiteral;
          literal ||= met;
          if (disableNested && walk.nestedLiteral !== undefined) {
            broke = true;
            break;
          }
          // Still open at posMax: so is this label, one level further out.
          if (walk.end < 0) {
            state.pos = posMax;
            break;
          }
          state.pos = walk.end;
        } else {
          nestedLiteral ??= literal;
          if (disableNested) {
            broke = true;
            break;
          }
        }
      }
    }
    const end = depth === 0 ? state.pos : -1;
    if (state.labelSnaps && !(state.labelReach >= state.pos)) state.labelReach = state.pos;
    const walks = (cache[labelWalks] ??= new Map());
    if (!walks.has(posMax)) walks.set(posMax, new Map());
    walks.get(posMax).set(start + 1, { end, literal, nestedLiteral, broke, count: cache[literalCount] ?? 0 });
    state.pos = pos;
    return end;
  }

  // The link and image rules read their destination after their own label (browserRefuses).
  const noteLabelEnd = (state, disableNested, end) => {
    if (disableNested === true) state.linkLabelEnd = end;
    else if (disableNested === false) state.imageLabelEnd = end;
    return end;
  };

  parser.helpers.parseLinkLabel = (state, start, disableNested) =>
    noteLabelEnd(state, disableNested, readLinkLabel(state, start, disableNested));

  function readLinkLabel(state, start, disableNested) {
    if (probes.has(state)) return parseLinkLabel(state, start, disableNested);
    // A long run of opening brackets with no closer has no labels to scan,
    // nor has one in an enclosing label with no closer before that label's end.
    const { posMax } = state;
    state.lastBrackets ??= new Map();
    if (!state.lastBrackets.has(posMax)) state.lastBrackets.set(posMax, state.src.lastIndexOf(']', posMax - 1));
    if (state.lastBrackets.get(posMax) <= start) return -1;
    const previous = state.rawLabel;
    const image = disableNested === false;
    const label = { start: image ? start - 1 : start, rule: image ? markdownImage : markdownLink, previous, retry: previous?.retry };
    // A label an enclosing label's scan reached (#3099).
    if (previous) (state.enclosedLabels ??= new Set()).add(start);
    state.rawLabel = disableNested === undefined ? undefined : label;
    try {
      if (disableNested === undefined) {
        const end = parseLinkLabel(state, start, disableNested);
        if (state.labelSnaps) state.labelReach = Math.max(state.labelReach ?? -1, end < 0 ? state.posMax : end);
        return end;
      }
      let end = scanLinkLabel(state, start, disableNested, label);
      if (label.recover) {
        const scan = rawScans.get(state);
        if (end >= 0 && suffixEnd(state, scan, label, end) >= 0) {
          // If this link used the image's closing bracket, the image can retry
          // with the earlier boundary. A complete enclosing image keeps the scope.
          if (previous) previous.recover ??= label.recover;
        } else {
          const { cache, skipHtmlSpecial } = state;
          state.cache = [];
          try {
            label.retry = label.recover;
            end = scanLinkLabel(state, start, disableNested, label);
          } finally {
            state.cache = cache;
            state.skipHtmlSpecial = skipHtmlSpecial;
          }
        }
      }
      if ((!state.rawLabelFallback || label.start >= state.chainFloor) && label.literalLink && end >= 0) {
        rememberRawSuffix(state, label, end);
      }
      // A label made only of a raw element stays literal if its apparent closing
      // bracket had to be skipped inside that element.
      const scan = rawScans.get(state);
      const ordinary = state.rawLabelFallback?.[label.start];
      const skippedClose = scan?.skippedLabelBrackets.get(start + 1);
      // A directly surrounding '[' may use a different suffix. Keep its
      // original boundary if the nested label has a destination.
      if (!ordinary && end === skippedClose?.end &&
          (previous?.start !== start - 1 || skippedClose.emptyDestination)) {
        scan.literalLabelCloses.set(start + 1, skippedClose);
        return disableNested ? rejectLiteralLabel(state, label, end) : -1;
      }
      const rawBoundary = rawBackticks.get(state)?.get(state.posMax)?.labelClose;
      if (!ordinary && end >= 0 && rawBoundary?.at === start + 1) {
        // Do not let punctuation inside a raw span pull the next label in with
        // its closing tag. A rejected nested link can cause the same reread.
        const nextImage = image && state.src.startsWith('![', rawBoundary.end);
        if (label.literalLink || nextImage) return rejectLiteralLabel(state, label, end);
      }
      if (!ordinary && disableNested && end >= 0) {
        // The next scan can skip the nested label using markdown-it's cache.
        // Remember which enclosing links were rejected to keep their syntax.
        const literalEnds = scan?.literalLinkEnds.get(label.start);
        if (literalEnds?.has(end)) return rejectLiteralLabel(state, label, end);
        if (label.literalLink && safeUrl(inlineDestination(state, end)) === null) {
          if (literalEnds) literalEnds.add(end);
          else scan.literalLinkEnds.set(label.start, new Set([end]));
          return rejectLiteralLabel(state, label, end);
        }
      }
      if (end === label.rawClose?.bracket && activeLabel?.state === state && activeLabel.start === label.start) {
        // Keep the first close in code when tokenizing the shortened label.
        const offset = activeLabel.image ? start + 1 : 0;
        activeLabel.rawOpen = label.rawClose.start - offset;
        activeLabel.end = end - offset;
      }
      return end;
    } finally {
      state.rawLabel = previous;
    }
  }

  // markdown-it's html_inline, with the end of a comment, instruction, CDATA
  // section or declaration taken from an index. Its own search for that end
  // runs from each opener, so walks that restart inside a run of openers with
  // a distant or missing end would each search to it again.
  function matchHtmlInline(state, silent) {
    const { src, pos, posMax } = state;
    const ch = src.charCodeAt(pos + 1);
    if (src.charCodeAt(pos) !== 0x3c || (ch !== 0x21 && ch !== 0x3f) || pos + 2 >= posMax || !state.md.options.html) {
      return htmlInline(state, silent);
    }
    const syntax = specialSyntax(src, pos);
    if (!syntax) return false;
    let { end } = syntax;
    if (end === undefined) {
      // As in markdown-it, a missing end rules out every later one in this state.
      if (state.skipHtmlSpecial) return false;
      if (!rawScans.has(state) && !probes.has(state)) rawScans.set(state, newRawScan());
      const scan = probes.get(state)?.scan ?? rawScans.get(state);
      const { positions, closes } = indexRawCloses(src, scan, syntax.pattern);
      end = closes[positions[syntax.from]].end;
      if (end === Infinity) {
        state.skipHtmlSpecial = true;
        return false;
      }
    }
    if (!silent) return htmlInline(state, silent);
    state.pos = end;
    return true;
  }

  // Find the first unmatched bracket. Record the answer at every visited boundary so
  // later labels starting inside the same raw text can reuse the scan, even at EOF.
  function bracketBeforeClose(state, scan, end, codeLimit) {
    const { src, pos, posMax, skipHtmlSpecial } = state;
    if (!scan.labelEnds.has(codeLimit)) scan.labelEnds.set(codeLimit, new Map());
    const byLimit = scan.labelEnds.get(codeLimit);
    if (!byLimit.has(end)) byLimit.set(end, new Map());
    const ends = byLimit.get(end);
    if (ends.has(pos)) return ends.get(pos);

    const parts = /\\[\\[\]`<]|\[|\]|<|`/g;
    parts.lastIndex = pos;
    const visited = [];
    let boundary = end;
    let depth = 0;
    state.posMax = end;
    state.skipHtmlSpecial = false;
    try {
      while (parts.lastIndex < end) {
        const from = parts.lastIndex;
        if (depth === 0 && ends.has(from)) {
          boundary = ends.get(from);
          break;
        }
        const part = parts.exec(src);
        if (!part || part.index >= end) break;
        if (part[0] === '[') depth++;
        else if (part[0] === ']') {
          if (depth === 0) {
            boundary = part.index;
            break;
          }
          depth--;
        } else if (part[0] === '<') {
          state.pos = part.index;
          if (matchHtmlInline(state, true) && state.pos <= end) parts.lastIndex = state.pos;
        } else if (part[0] === '`') {
          state.pos = part.index;
          state.posMax = codeLimit;
          backticks(state, true);
          state.posMax = end;
          parts.lastIndex = state.pos;
        }
        visited.push({ from, at: part.index, kind: part[0] });
      }
    } finally {
      state.pos = pos;
      state.posMax = posMax;
      state.skipHtmlSpecial = skipHtmlSpecial;
    }

    // Walking back over a '[' consumes the nearest ']' seen on its right.
    const closers = [];
    for (let i = visited.length - 1; i >= 0; i--) {
      const { from, at, kind } = visited[i];
      if (kind === ']') closers.push(at);
      if (kind === '[') closers.pop();
      ends.set(from, closers.at(-1) ?? boundary);
    }
    ends.set(pos, boundary);
    return boundary;
  }

  // Use markdown-it to read suffixes from candidate brackets and walk the tokens
  // that follow. Probes treat HTML tags as individual tokens, as Markdown does.
  const suffixParser = Object.create(parser);
  suffixParser.helpers = {
    ...parser.helpers,
    parseLinkLabel(state, start, disableNested) {
      if (state.labelEnd === undefined) return noteLabelEnd(state, disableNested, parseLinkLabel(state, start, disableNested));
      const end = state.labelEnd;
      state.labelEnd = undefined;
      return end;
    },
  };

  function probeFor(state, scan, posMax = state.posMax) {
    const { src } = state;
    if (!scan.probes.has(posMax)) {
      const tail = new parser.inline.State(src, suffixParser, state.env, []);
      tail.posMax = posMax;
      const probe = {
        parent: state, scan, tail, covering: new Map(), rawOpens: new Map(),
        steps: new Map(), htmlEnds: new Map(), closeEnds: new Map(), rawPrefixes: new Map(),
      };
      probes.set(tail, probe);
      scan.probes.set(posMax, probe);
    }
    return scan.probes.get(posMax);
  }

  function suffixEnd(state, scan, label, bracket) {
    if (state.src[bracket + 1] !== '(' && !state.env.references) return -1;
    const { tail } = probeFor(state, scan);
    tail.pos = label.start;
    tail.labelEnd = bracket;
    return label.rule(tail, true) ? tail.pos : -1;
  }

  function rememberRawSuffix(state, label, bracket) {
    const { src } = state;
    if (src[bracket + 1] !== '(' || src[bracket + 2] === ')') return;
    const scan = rawScans.get(state);
    const { positions, closes } = indexRawCloses(src, scan, rawOpenStarts);
    const { at } = closes[positions[bracket + 2]];
    if (at >= state.posMax) return;
    const end = suffixEnd(state, scan, label, bracket);
    if (at < end && src[end - 1] === ')') (state.rawSuffixes ??= []).push({ start: label.start, end, at });
  }

  function rawSuffixConflicts(state, span) {
    if (!state.rawSuffixes) return;
    const { src } = state;
    const scan = rawScans.get(state);
    const { positions, closes } = indexRawCloses(src, scan, rawOpenStarts);
    return state.rawSuffixes.sort((a, b) => a.start - b.start).filter((suffix) => {
      const { end } = suffix;
      let { at } = suffix;
      while (at < end) {
        // The suffix opener escaped into the text and its raw span extends past
        // the suffix, or a later unclosed span hides the suffix opener's closer.
        const rawEnd = state.rawSpans?.get(at);
        if (rawEnd === src.length || rawEnd > end) {
          suffix.escaped = true;
          return true;
        }
        if (span?.end === src.length && end <= span.open) {
          const tag = RAW_TAG.exec(src.slice(at, at + 9));
          const pattern = tag ? markdownCloses[tag[2].toLowerCase()] : commentEnd;
          const matches = indexRawCloses(src, scan, pattern);
          const close = matches.closes[matches.positions[end]];
          if (span.start <= close.at && close.end <= src.length) return true;
        }
        at = closes[positions[at + 1]].at;
      }
      return false;
    });
  }

  const probeText = /[^<`[!%\\]+/y;

  function coveringStep(probe, start) {
    const { scan, tail, steps, htmlEnds } = probe;
    const cached = steps.get(start);
    if (cached) return cached;
    // Only these inline rules can cover a raw close or a backtick. The other
    // rules in silent mode have no pending text and cannot reach across them.
    probeText.lastIndex = start;
    let isTag = false;
    let escapedEnd = -1;
    let end;
    if (probeText.test(tail.src)) {
      end = Math.min(probeText.lastIndex, tail.posMax);
    } else {
      tail.pos = start;
      if (tail.src[start] === '\\' && tail.src[start + 1] === '<') {
        escapedEnd = escapedTagEnd(scan, tail, start, htmlInline);
      }
      const rawOpener = tail.src.startsWith('<script>', start) || tail.src.startsWith('<style>', start);
      if (rawOpener && htmlInline(tail, true)) htmlEnds.set(start, tail.pos);
      else parser.inline.skipToken(tail);
      end = tail.pos;
      isTag = htmlEnds.get(start) === end;
    }
    const token = { start, end, isTag, escapedEnd };
    steps.set(start, token);
    return token;
  }

  // Cache the walk to each target. Earlier labels followed by the same code span
  // or destination can share the walk even if they start at different tokens.
  function coveringToken(state, scan, from, at, end) {
    if (from >= at) return null;
    const probe = probeFor(state, scan);
    const { covering } = probe;
    if (!covering.has(at)) covering.set(at, new Map());
    const answers = covering.get(at);
    const visited = [];
    let token = null;
    while (from < at) {
      if (answers.has(from)) {
        token = answers.get(from);
        break;
      }
      visited.push(from);
      const step = coveringStep(probe, from);
      if (step.end >= end) token = step;
      from = step.end;
    }
    for (const pos of visited) answers.set(pos, token);
    return token;
  }

  function labelBoundary(state, scan, label, start, close, limit, name, allowLiteral) {
    if (start === label.retry?.start) return label.retry.bracket;
    if (close.codeEnd !== undefined) {
      // Respect a complete label after the paired ticks if treating the second
      // run as an opener would consume that label's bracket instead.
      const probe = probeFor(state, scan, Math.min(limit, close.recoveryLimit));
      const continuationEnd = coveringStep(probe, close.end).end;
      if (close.codeEnd < continuationEnd) {
        const bracket = bracketBeforeClose(state, scan, continuationEnd, limit);
        if (close.codeEnd <= bracket && bracket < continuationEnd && suffixEnd(state, scan, label, bracket) >= 0) return bracket;
      }
    }
    const bracket = bracketBeforeClose(state, scan, close.at, limit);
    if (bracket < close.at) {
      const rawOnly = allowLiteral && start === label.start + (label.rule === markdownImage ? 2 : 1) &&
        state.src.startsWith('](', close.end) && canKeepRawLabelLiteral(state, scan, label, close, limit, name);
      const complete = rawOnly ? suffixEnd(state, scan, label, close.end) : -1;
      const destination = state.src[complete - 1] === ')' ? inlineDestination(state, close.end) : undefined;
      const suffix = suffixEnd(state, scan, label, bracket);
      if (suffix >= 0) {
        if (suffix >= close.end) return bracket;
        const cover = coveringToken(state, scan, suffix, close.at, close.end);
        // Prefer the complete raw label when the earlier boundary would make
        // an unusable inline link and move its closing tag into the next label.
        const nextLabel = state.src[suffix] === '[' || state.src.startsWith('![', suffix);
        const preserveRaw = nextLabel && destination && safeImageUrl(destination) === null;
        if (cover && !preserveRaw && !rawCloseInsideToken(state, scan, cover, close, state.pos, name)) return bracket;
        if (close.firstCodeEnd !== undefined && close.firstCodeEnd <= bracket) {
          label.rawClose = { start, bracket };
          return bracket;
        }
        label.recover ??= { start, bracket };
      }
      // With an empty destination, preserve the syntax when a hidden opening
      // bracket would otherwise borrow the actual closing bracket.
      const nextOpen = destination === '' && suffix < 0 ? state.src.indexOf('[', bracket + 1) : -1;
      const emptyDestination = nextOpen >= 0 && nextOpen < close.at;
      if (destination || emptyDestination) scan.skippedLabelBrackets.set(start, { ...close, suffixEnd: complete, emptyDestination });
    }
    return close.end;
  }

  // A walk can start at a closer's end inside a Markdown token from an earlier
  // walk. Cache answers at the boundaries actually visited from each start.
  function nextVisibleRawOpen(state, scan, from, limit, nameFilter) {
    const { src } = state;
    const { tail, rawOpens } = probeFor(state, scan, limit);
    if (!rawOpens.has(nameFilter)) rawOpens.set(nameFilter, new Map());
    const answers = rawOpens.get(nameFilter);
    const visited = [];
    let next = limit;
    tail.pos = from;
    while (tail.pos < limit) {
      const at = tail.pos;
      if (answers.has(at)) {
        next = answers.get(at);
        break;
      }
      visited.push(at);
      parser.inline.skipToken(tail);
      if (src[at] !== '<' || tail.pos > limit || src[tail.pos - 1] !== '>' || src[tail.pos - 2] === '/') continue;
      const tag = RAW_TAG.exec(src.slice(at, at + 9));
      if (tag && !tag[1] && (nameFilter === undefined || tag[2].toLowerCase() === nameFilter)) {
        next = at;
        break;
      }
    }
    for (const at of visited) answers.set(at, next);
    return next;
  }

  // A raw tag followed by backticks can borrow the opening run of a code span
  // after the close, or a run inside markup there. Stop at the next raw region.
  function codeContinuationLimit(state, scan, token, close) {
    const { src, posMax } = state;
    let opener = token.end - 1;
    while (src[opener - 1] === '`') opener--;
    if (opener < close.end) return -1;
    const limit = nextVisibleRawOpen(state, scan, close.end, posMax);
    if (token.end >= limit) return -1;
    const { tail } = probeFor(state, scan, limit);
    tail.pos = close.end;
    while (tail.pos < opener) parser.inline.skipToken(tail);
    if (tail.pos > opener) return limit;
    matchBackticks(tail, true);
    return tail.pos > token.end ? limit : -1;
  }

  function codeBorrowingLimit(state, scan, token, close) {
    const { src } = state;
    if (src[token.start] !== '`') return -1;
    let content = token.start;
    while (src[content] === '`') content++;
    if (src.slice(content, close.at).trim() !== '') return -1;
    if (token.continuation?.at !== close.at) {
      token.continuation = { at: close.at, limit: codeContinuationLimit(state, scan, token, close) };
    }
    return token.continuation.limit;
  }

  // Label recovery can reach a code token by starting inside an earlier Markdown
  // token. Lex the prefix along the same cached steps, including a partial final
  // step when the alternative path enters in the middle of a token.
  function rawBeforeToken(state, scan, from, end, name) {
    const { src } = state;
    const probe = probeFor(state, scan);
    if (!probe.rawPrefixes.has(end)) probe.rawPrefixes.set(end, { script: new Map(), style: new Map() });
    const answers = probe.rawPrefixes.get(end)[name];
    let syntax = { mode: PLAIN, pops: 0, pushes: 0, followsTag: false };
    let mode = PLAIN;
    const visited = [];
    while (from < end) {
      const key = from * (COMMENT_PAIR + 1) + mode;
      if (answers.has(key)) {
        syntax = answers.get(key);
        break;
      }
      const step = coveringStep(probe, from);
      const part = step.end <= end ? rawStep(src, step, name, mode) : rawSegment(src, from, end, name, mode);
      const followsTag = (step.isTag && step.end === end) || step.escapedEnd === end;
      visited.push({ key, part, followsTag });
      mode = part.mode;
      from = step.end;
      syntax.mode = mode;
    }
    for (let i = visited.length - 1; i >= 0; i--) {
      const { key, part, followsTag } = visited[i];
      const pairs = Math.min(part.pushes, syntax.pops);
      syntax = {
        mode: syntax.mode, pops: part.pops + syntax.pops - pairs, pushes: part.pushes + syntax.pushes - pairs,
        followsTag: followsTag || syntax.followsTag,
      };
      answers.set(key, syntax);
    }
    return syntax;
  }

  function rawCloseInsideToken(state, scan, token, close, from, name) {
    if (token.start <= from) return false;
    const { src } = state;
    const before = rawBeforeToken(state, scan, from, token.start, name);
    const prefix = rawSegment(src, token.start, close.at, name, before.mode);
    return startsInRawLiteral(before.mode, prefix, before.pushes) ||
      (before.followsTag && codeBorrowingLimit(state, scan, token, close) >= 0);
  }

  function visibleRawClose(state, scan, name, pattern, from, limit, inRawBody, allowBorrowing = true) {
    const { src } = state;
    const { positions, closes } = indexRawCloses(src, scan, pattern);
    let close = closes[positions[from]];
    if (close.end > limit) return close;
    const probe = probeFor(state, scan);
    const byEscapedEnd = closeAnswers(probe, limit, pattern);
    const sharedByEscapedEnd = scan.probes.get(src.length)?.closeEnds.get(src.length)?.get(pattern);

    const visited = [];
    let mode = PLAIN;
    let depth = 0;
    let tag = false;
    let escapedEnd = -1;
    let minDepth = 0;
    let maxDepth = Infinity;
    let through = 0;

    while (close.end <= limit) {
      // A closer beginning at a token boundary is visible. Otherwise walk with
      // the lexical mode so raw openers that reach this boundary share the suffix.
      if (from === close.at) break;
      const followsTag = allowBorrowing && (tag || escapedEnd === from);
      if (from >= escapedEnd) escapedEnd = -1;
      // Reaching the same backtick from inside a tag does not give it the tag's
      // boundary. Keep that evidence in the suffix cache key.
      const afterTag = followsTag && src[from] === '`';
      const key = (from * (COMMENT_PAIR + 1) + mode) * 4 + 2 * Number(allowBorrowing) + Number(afterTag);
      // An opener inside an escaped attribute has a different suffix from a
      // walk that already knows where that escaped tag ends.
      let answers = byEscapedEnd.get(escapedEnd);
      if (!answers) byEscapedEnd.set(escapedEnd, answers = new Map());
      const shared = sharedByEscapedEnd?.get(escapedEnd);
      const local = matchCloseAnswer(answers.get(key), depth, Infinity);
      const answer = local ?? (shared !== answers && matchCloseAnswer(shared?.get(key), depth, limit));
      if (answer) {
        ({ close, minDepth, maxDepth } = answer);
        through = Math.max(through, answer.through);
        break;
      }
      const token = coveringStep(probe, from);
      if (token.escapedEnd > escapedEnd) escapedEnd = token.escapedEnd;
      through = Math.max(through, token.end);
      let braceDependent = false;
      if (token.end > close.at) {
        if (token.end < close.end) break;
        if (inRawBody) {
          const prefixKey = name === 'script' ? mode : mode + COMMENT_PAIR + 1;
          if (token.prefixMode !== prefixKey) {
            token.prefixMode = prefixKey;
            token.rawPrefix = rawSegment(src, from, close.at, name, mode);
          }
          const prefix = token.rawPrefix;
          const literal = startsInRawLiteral(mode, prefix, 0);
          let borrowingLimit = -1;
          if (!literal && afterTag) {
            through = state.posMax;
            borrowingLimit = codeBorrowingLimit(state, scan, token, close);
          }
          braceDependent = prefix.pops > 0;
          const borrows = borrowingLimit >= 0;
          if (literal || borrows || (braceDependent && depth > 0)) {
            if (!literal && !borrows) minDepth = 1;
            else if (borrows) close = { ...close, recoveryLimit: borrowingLimit, codeEnd: token.end };
            rememberClose(answers, key, { close, minDepth, maxDepth, through });
            break;
          }
        }
      }

      // Each lexical transition is shared even if a different CSS brace depth
      // takes a different branch at the next candidate.
      let pops = 0;
      let pushes = 0;
      let nextMode = PLAIN;
      if (inRawBody) {
        ({ pops, pushes, mode: nextMode } = rawStep(src, token, name, mode));
      }
      visited.push(answers, key, pops, pushes, braceDependent);
      depth = Math.max(0, depth - pops) + pushes;
      mode = nextMode;
      tag = token.isTag;
      from = token.end;
      close = closes[positions[from]];
    }

    // Translate each suffix's valid input depth interval back over the token.
    // Unmatched '}'s pop earlier '{'s, and unmatched '{'s add to the stack.
    // A brace-dependent skip is valid only when that incoming stack is empty.
    let answer = { close, minDepth, maxDepth, through };
    for (let i = visited.length; i > 0; i -= 5) {
      const answers = visited[i - 5];
      const key = visited[i - 4];
      const pops = visited[i - 3];
      const pushes = visited[i - 2];
      const braceDependent = visited[i - 1];
      if (braceDependent || ((pops || pushes) && (minDepth > 0 || maxDepth < Infinity))) {
        minDepth = minDepth <= pushes ? 0 : minDepth - pushes + pops;
        maxDepth = braceDependent ? 0 : maxDepth - pushes + pops;
        answer = { close, minDepth, maxDepth, through };
      }
      rememberClose(answers, key, answer);
    }
    return close;
  }

  function endsVisibleCode(state, scan, from, close, limit) {
    const { src } = state;
    if (close.end >= limit || src[close.end] !== '`') return false;
    const step = coveringStep(probeFor(state, scan, limit), close.end);
    if (step.openingRunEnd === undefined) {
      let runEnd = close.end + 1;
      while (runEnd < limit && src[runEnd] === '`') runEnd++;
      step.openingRunEnd = runEnd;
    }
    // A closing run in already balanced code is evidence for the earlier raw
    // close unless this run can also open code after the later raw close.
    if (step.end > step.openingRunEnd) return false;
    const token = coveringToken(state, scan, from, close.at, close.end);
    return token?.end === step.openingRunEnd && src[token.start] === '`';
  }

  function preferredAsciiClose(state, scan, name, loose, limit) {
    const asciiLimit = nextVisibleRawOpen(state, scan, loose.end, limit, name);
    const ascii = visibleRawClose(state, scan, name, rawCloses[name], loose.end, asciiLimit, false);
    return ascii.end <= asciiLimit ? ascii : loose;
  }

  // A label in an image's label is alt text to a browser, which opens no raw text there: its
  // scan steps over a raw tag as markdown-it's does, so a bracket in the raw body still counts
  // (#3099: ![[<script>![<style>]</style>](x)]()w7x keeps w7x). The image's own label keeps the
  // raw reading: where that image does not form, its raw tag is the text's, and reading it as
  // alt there loses words ([![<script>/*][</script>](javascript:)](<style>)w4x, #3095).
  function inImageLabel(state, label) {
    if (state.imageAlt) return true;
    for (let outer = label.previous; outer; outer = outer.previous) if (outer.rule === markdownImage) return true;
    return false;
  }

  function canKeepRawLabelLiteral(state, scan, label, close, limit, name) {
    const { positions, closes } = indexRawCloses(state.src, scan, markdownRawTagStarts);
    // Other raw tags in the label can belong to an enclosing raw region.
    if (closes[positions[state.pos]].at < close.at) return false;
    if (ASCII_RAW_CLOSE.test(state.src.slice(close.at, close.end))) return true;
    const ascii = preferredAsciiClose(state, scan, name, close, limit);
    if (ascii === close) return true;
    const image = label.previous;
    if (image?.rule !== markdownImage) return false;
    // The alt is parsed independently. An ASCII close after the image cannot
    // replace its Unicode-whitespace close.
    const imageEnd = coveringStep(probeFor(state, scan), image.start).end;
    return close.end < imageEnd && imageEnd <= ascii.at;
  }

  function rawClose(state, scan, name, limit, inLabelLookahead, allowBorrowing) {
    const pattern = markdownCloses[name];
    let loose = visibleRawClose(state, scan, name, pattern, state.pos, limit, true, allowBorrowing);
    if (loose.recoveryLimit !== undefined) {
      // Keep the first close if there is no later visible close before the next
      // raw region, or if the later close belongs to balanced Markdown code.
      const recoveryLimit = Math.min(limit, loose.recoveryLimit);
      const { positions, closes } = indexRawCloses(state.src, scan, pattern);
      if (closes[positions[loose.end]].end <= recoveryLimit) {
        const actual = visibleRawClose(state, scan, name, pattern, state.pos, recoveryLimit, true, false);
        if (actual.end <= recoveryLimit && !endsVisibleCode(state, scan, loose.end, actual, recoveryLimit)) {
          loose = { ...actual, firstCodeEnd: loose.codeEnd };
        }
      }
    }
    if (inLabelLookahead || loose.end > limit || ASCII_RAW_CLOSE.test(state.src.slice(loose.at, loose.end))) return loose;
    // Prefer a later ASCII close once the enclosing Markdown label has a known end.
    return preferredAsciiClose(state, scan, name, loose, limit);
  }

  function rawLabelClose(state, scan, label, start, name, limit) {
    if (start !== label.start + (label.rule === markdownImage ? 2 : 1)) return;
    const { src, pos } = state;
    const { positions, closes } = indexRawCloses(src, scan, markdownCloses[name]);
    const close = closes[positions[pos]];
    if (close.end >= limit || !src.startsWith('](', close.end)) return;
    const bracket = bracketBeforeClose(state, scan, close.at, limit);
    if (bracket + 1 >= close.at) return;
    const cover = coveringToken(state, scan, bracket + 1, close.at, close.end);
    // An unmatched ']' inside this raw-only label can leave an apparent nested
    // link whose label borrows the real closing bracket. Keep the raw close.
    if (cover?.end > close.end && (src[cover.start] === '[' || src.startsWith('![', cover.start)) &&
        canKeepRawLabelLiteral(state, scan, label, close, limit, name) &&
        cover.end === suffixEnd(state, scan, label, close.end)) return close;
  }

  // A rejected raw-only label keeps its validated destination as literal text.
  parser.inline.ruler.before('text', 'literal_raw_suffix', (state, silent) => {
    if (state.src[state.pos] !== ']' || silent) return false;
    const suffix = rawScans.get(state)?.literalSuffix;
    if (suffix?.end !== state.pos || suffix.suffixEnd > state.posMax) return false;
    state.pending += state.src.slice(state.pos, suffix.suffixEnd);
    state.pos = suffix.suffixEnd;
    return true;
  });

  // Link-label lookahead consumes closed raw bodies as a unit. Normal tokenization keeps
  // their HTML boundaries so the delimiter pass can respect enclosing links and marks.
  parser.inline.ruler.at('html_inline', (state, silent) => {
    const { src, pos, posMax } = state;
    if (!matchHtmlInline(state, silent)) return false;
    if (!silent) state.tokens.at(-1)[SOURCE_START] = pos;
    const probe = probes.get(state);
    if (probe) {
      probe.htmlEnds.set(pos, state.pos);
      return true;
    }
    if (src.startsWith('<!--', pos)) {
      if (!silent && posMax === src.length) (state.rawSpans ??= new Map()).set(pos, state.pos);
      return true;
    }
    const raw = RAW_TAG.exec(src.slice(pos, pos + 9));
    const shut = raw && !raw[1] && src[state.pos - 2] === '/' && (shutAll || inForeign(state));
    if (shut && !silent) state.tokens.at(-1)[SELF_CLOSED_SHUT] = true;
    if (!raw || raw[1] || shut) {
      if (!silent) {
        const token = state.tokens.at(-1);
        const owner = rawScans.get(state)?.literalLabelOwners.get(pos);
        if (owner !== undefined) rawLabelOwners.set(token, owner);
        // During a retry, the ordinary Markdown label can render an HTML
        // close inside a link opened in the raw body. The browser sees that
        // close even though it saw the opening anchor as raw text.
        if (raw?.[1] && activeLabel?.state === state && !activeLabel.image) {
          const span = rawBackticks.get(state)?.get(activeLabel.limit);
          if (span?.tokenIndex !== undefined && activeLabel.start >= span.start && pos <= span.end &&
              ASCII_RAW_CLOSE.test(token.content) && raw[2].toLowerCase() === span.name) {
            span.end = pos;
            span.labelClose = { at: pos, end: state.pos };
            (state.rawLinkCloses ??= new Map()).set(span.tokenIndex, state.tokens.length - 1);
          }
        }
      }
      return true;
    }

    const label = silent ? state.rawLabel : undefined;
    if (silent && (!label || state.rawLabelFallback?.[pos] === RETRY_IMAGE || inImageLabel(state, label))) return true;
    const parent = rawBackticks.get(state)?.get(posMax);
    const insideParent = parent && pos >= parent.start && pos < parent.end;
    if (!silent && insideParent) return true;
    const limit = insideParent ? parent.end : posMax;
    if (state.pos > limit) return true;
    if (!rawScans.has(state)) rawScans.set(state, newRawScan());
    const scan = rawScans.get(state);
    const literalClose = scan.literalLabelCloses.get(pos);
    if (!silent && literalClose?.end < limit) {
      // A rejected raw-only label is literal text around the raw element. Leave
      // its closing tag visible to the parser instead of letting a body token own it.
      scan.literalLabelOwners.set(literalClose.at, state.tokens.length - 1);
      const { positions, closes } = indexRawCloses(src, scan, markdownRawTagStarts);
      // A raw tag in a rejected destination or title is still part of its syntax.
      let suffixTag = closes[positions[literalClose.end]].at < literalClose.suffixEnd;
      if (!suffixTag && state.enclosedLabels?.has(pos - 1)) {
        // So is a comment's opener there (#3099), where the label sits in an
        // enclosing one: a browser reads that ']' as the enclosing label's and,
        // where its link checks pass, the suffix as that link's. Alone, the
        // suffix is text to a browser, where the comment hides what follows.
        const special = indexRawCloses(src, scan, specialStarts);
        suffixTag = special.closes[special.positions[literalClose.end]].at < literalClose.suffixEnd &&
          browserLink(inlineDestination(state, literalClose.end));
      }
      if (suffixTag) scan.literalSuffix = literalClose;
      state.pos = literalClose.at;
      return true;
    }
    const name = raw[2].toLowerCase();
    const allowBorrowing = activeLabel?.contentState !== state || activeLabel.end !== posMax || activeLabel.rawOpen !== pos;
    const allowLiteral = !insideParent && !state.rawLabelFallback?.[pos];
    const close = (label && allowLiteral ? rawLabelClose(state, scan, label, pos, name, limit) : undefined) ??
      rawClose(state, scan, name, limit, silent, allowBorrowing);
    if (label) {
      if (close.end <= limit) state.pos = labelBoundary(state, scan, label, pos, close, limit, name, allowLiteral);
    } else {
      if (!rawBackticks.has(state)) rawBackticks.set(state, new Map());
      let labelClose = close.end <= limit ? close : undefined;
      if (!labelClose) {
        const { positions, closes } = indexRawCloses(src, scan, markdownCloses[name]);
        const first = closes[positions[state.pos]];
        if (first.end <= limit) labelClose = first;
      }
      const end = Math.min(close.at, limit);
      const span = { open: pos, start: state.pos, end, labelClose };
      if (state.rawLabelFallback?.[pos]) {
        span.tokenIndex = state.tokens.length - 1;
        span.name = name;
      }
      rawBackticks.get(state).set(posMax, span);
      if (posMax === src.length) (state.rawSpans ??= new Map()).set(pos, end);
      if (end === src.length && posMax === src.length && !state.pending) {
        if (state.mayStopSettled && settledRanges(state, span)) {
          state.mayStopSettled = false;
          state.pausedAt = state.pos;
          state.pos = posMax;
        } else if (state.labelSnaps) chainRetry(state, span, pos);
      }
    }
    return true;
  });

  // #3095, #3099: whether the labels the retry rereads (rawSuffixConflicts)
  // are settled where a raw text opened at the top runs to the end of the
  // source. The rest of the first parse would then only make tokens the
  // retry replaces, so parseInline pauses it there: a paragraph whose first
  // piece holds a conflict is parsed about once, not twice.
  //
  // Every later tag in that raw text is inside it (insideParent): no later
  // span replaces this one, and none sets a rawSpans entry. Only a comment
  // still does, so none may follow. A later label starts past this one's
  // opener and so cannot meet its `end <= span.open` test. And no image may
  // begin before the last conflict's end: the retry rereads each image inside
  // a conflict (parsedImages). If the retry is turned away after all, the
  // first parse reads on from where it paused, with the tokens it had.
  function settledRanges(state, span) {
    const ranges = rawSuffixConflicts(state, span);
    if (!ranges?.length) return;
    const { src, pos } = state;
    // Indexed: a retry can ask once per conflict it reads again (chainRetry).
    const scan = rawScans.get(state);
    const next = (pattern) => {
      const { positions, closes } = indexRawCloses(src, scan, pattern);
      return closes[positions[pos]].at;
    };
    if (next(commentStarts) < Infinity) return;
    let last = 0;
    for (const { end } of ranges) last = Math.max(last, end);
    return next(imageStarts) >= last ? ranges : undefined;
  }

  // #3095, #3099: a conflict past the retry's ranges, which the first parse's
  // raw text hid ([![<script>/*][</script>](javascript:)](<style>)w4x twice
  // kept the first w4x only). The retry is where the first parse was when it
  // met the first one, so it settles the same way (settledRanges). Rather than
  // a parse per repeat, it goes back to the label, as it stood when the
  // tokenizer reached it (snapLabel), marks the conflict's labels as a new
  // retry would, and reads them again. Only top-level labels no earlier label
  // walked into are kept, so nothing read before one depends on how it reads.
  function chainRetry(state, span, at) {
    const ranges = settledRanges(state, span);
    const snap = ranges && state.labelSnaps.get(ranges[0].start);
    if (!snap || (state.rawLinkCloses?.size ?? 0) !== snap.linkCloses || foreignAt.get(state)?.seen > snap.tokens) return;
    let end = 0;
    for (const range of ranges) end = Math.max(end, range.end);
    const shows = browserShowsPast(state, ranges[0].start, end);
    if (!shows && !(state.matchChains && browserAligned(state, ranges[0].start))) return;
    const here = { start: ranges[0].start, tokens: snap.tokens, pending: snap.pending };
    // #3095, #3099: a label an earlier one walked into (snapLabel), and the
    // tokens a browser must confirm since the last conflict read again where
    // a browser forms no link, are kept only where the tokens before it are a
    // browser's (r2 then r1: r2's inner label walks past r1). Each is then
    // settled, and checked once.
    const check = state.matchFrom ?? (snap.reached ? state.chainFrom : undefined);
    if (check && !tokensAsBrowser(state, state.tokens, check, here)) return;
    if (check) state.matchFrom = undefined;
    state.browserChecked ||= Boolean(check) || !shows;
    state.reachedChain ||= snap.reached;
    // Kept only where the retry reads on from here as a browser does (parseInline).
    if (!shows) state.matchFrom = here;
    state.chainFrom = here;
    // How parseInline would judge this retry had it read on in that raw text: its
    // tokens so far, and the raw text to the end (settledRanges).
    state.unchained ??= { open: at, nested: hasNestedLinks(state.tokens, state.firstToken) };
    fillFallback(state.rawLabelFallback, ranges, state.parsedImages ?? []);
    for (const range of ranges) {
      state.chainRanges.push(range);
      state.chainFloor = Math.max(state.chainFloor, range.end);
      state.rawRetryLabels.delete(range.start);
    }
    state.tokens.length = snap.tokens;
    state.tokens_meta.length = snap.meta;
    state.delimiters.length = snap.delimiters;
    state.pending = snap.pending;
    state.pendingLevel = snap.pendingLevel;
    state.level = snap.level;
    state.linkLevel = snap.linkLevel;
    state.skipHtmlSpecial = snap.skipHtmlSpecial;
    // A walk into it read tokens a browser's confirm: none past it depends on how it reads.
    state.labelReach = snap.reached ? ranges[0].start : snap.reach;
    state.pos = ranges[0].start;
    // Caches past the label were read with the old boundaries; none before it is read again.
    state.cache = [];
    const scan = rawScans.get(state);
    const fresh = newRawScan(scan.closes);
    fresh.ordinaryTagEnds = scan.ordinaryTagEnds;
    fresh.literalSuffix = snap.literalSuffix;
    rawScans.set(state, fresh);
    rawBackticks.set(state, new Map(snap.span ? [[state.posMax, snap.span]] : []));
    state.rawSpans = new Map();
    state.rawSuffixes = state.parsedImages = state.enclosedLabels = undefined;
    state.labelSnaps = new Map();
    // As markdown-it's tokenize, up to past this tag: the rule must advance.
    const rules = parser.inline.ruler.getRules('');
    const { maxNesting } = state.md.options;
    while (state.pos <= at) {
      let ok = false;
      if (state.level < maxNesting) for (const rule of rules) if ((ok = rule(state, false))) break;
      if (!ok) state.pending += state.src[state.pos++];
    }
  }

  // #3095, #3099: a conflict a browser reads as no link there
  // ([[<script>][</script>]()](/<script>)<style></script>w3x after
  // [![<script>/*][</script>](javascript:)](<style>)w4x: it forms the inner
  // link, whose label holds the close). The first parse's raw text hid it, so
  // the retry read it with the raw boundaries, as a link whose label holds the
  // <script>, and a later pass showed the browser's text from the first
  // repeat's <script> on: main repeated w4x and showed the syntax between.
  // It is read again where a browser's top-level tokens start at its label,
  // that label sits in no raw text a browser opened before it, and none a
  // browser leaves open follows; the retry is then kept only where its tokens
  // from the label on are a browser's, every one (tokensAsBrowser).
  function browserAligned(state, start) {
    const { tops, rawStarts, regions, splits, diverged } = browserReading(state);
    if (!tops.has(start) || diverged < Infinity) return false;
    const closesBy = (at) => regions.get(at) ?? splits.get(at);
    if (rawStarts.at(-1) >= start && !(closesBy(rawStarts.at(-1)) < Infinity)) return false;
    let low = 0;
    for (let high = rawStarts.length; low < high;) {
      const mid = (low + high) >> 1;
      if (rawStarts[mid] < start) low = mid + 1;
      else high = mid;
    }
    return low === 0 || closesBy(rawStarts[low - 1]) <= start;
  }

  // Whether a browser reads the label at start as a link to end, with every raw
  // text and comment it opens there closed by then, and opens none past it
  // that hides the rest. Where it does, its raw text hides what follows, as
  // the retry's does: reading the conflict again would show words it hides.
  function browserShowsPast(state, start, end) {
    const { tops, rawStarts, regions, splits, comments, diverged } = browserReading(state);
    if (tops.get(start) !== end || diverged < Infinity) return false;
    // A raw text left open runs to the end, so only the last can be.
    const last = rawStarts.at(-1);
    if (last >= start && !((regions.get(last) ?? splits.get(last)) < Infinity)) return false;
    let low = 0;
    for (let high = rawStarts.length; low < high;) {
      const mid = (low + high) >> 1;
      if (rawStarts[mid] < start) low = mid + 1;
      else high = mid;
    }
    // Nor may the label sit in a raw text opened before it.
    if (low > 0 && !((regions.get(rawStarts[low - 1]) ?? splits.get(rawStarts[low - 1])) <= start)) return false;
    for (; rawStarts[low] < end; low++) if (!((regions.get(rawStarts[low]) ?? splits.get(rawStarts[low])) < end)) return false;
    const { positions, closes } = indexRawCloses(state.src, rawScans.get(state), commentStarts);
    for (let i = positions[start]; closes[i].at < end; i++) if (comments.has(closes[i].at) && !(comments.get(closes[i].at) <= end)) return false;
    return true;
  }

  // Where a chaining retry stood as the tokenizer reached a top-level label (chainRetry).
  function snapLabel(state) {
    const { pos } = state;
    if (pos < state.chainFloor) return;
    // One an earlier label walked into reads again only where a browser's tokens confirm those before it.
    const reached = state.labelReach > pos;
    if (reached && !state.reachChains) return;
    state.labelSnaps.set(pos, {
      reached,
      tokens: state.tokens.length, meta: state.tokens_meta.length, delimiters: state.delimiters.length,
      pending: state.pending, pendingLevel: state.pendingLevel, level: state.level, linkLevel: state.linkLevel,
      skipHtmlSpecial: state.skipHtmlSpecial, reach: state.labelReach, literalSuffix: rawScans.get(state)?.literalSuffix,
      span: rawBackticks.get(state)?.get(state.posMax), linkCloses: state.rawLinkCloses?.size ?? 0,
    });
  }

  parser.inline.ruler.at('backticks', (state, silent) => {
    if (state.src.charCodeAt(state.pos) !== 0x60) return false;
    const start = state.pos;
    if (!codeSpan(state, silent)) return false;
    if (!silent && state.tokens.at(-1)?.type === 'code_inline') setSpan(state.tokens.at(-1), start, state.pos);
    return true;
  });

  function codeSpan(state, silent) {
    const max = state.posMax;
    const span = rawBackticks.get(state)?.get(max);
    if (!span || state.pos < span.start || state.pos >= span.end || span.end === max) return matchBackticks(state, silent);
    state.posMax = span.end;
    try {
      const before = state.tokens.length;
      const matched = matchBackticks(state, silent);
      // MUTANT (never merged): a code span paired inside a raw text that a later close ends, holding a
      // close but no raw opener, walks the whole inline source at every 4th one: n of them cost n^2.
      if (!silent && state.tokens.length > before && state.tokens.at(-1).type === 'code_inline' &&
        !/<(?:script|style)/i.test(state.tokens.at(-1).content)) {
        globalThis.censusFMutantHits = (globalThis.censusFMutantHits ?? 0) + 1;
        if (globalThis.censusFMutantHits % 4 === 0) {
          let h = 0;
          for (let i = 0; i < state.src.length; i++) h = (h + state.src.charCodeAt(i)) | 0;
          globalThis.censusFMutantSink = h;
        }
      }
      return matched;
    } finally {
      state.posMax = max;
    }
  }

  // Find the Markdown containers as they stood before hiding raw text. A tag opened
  // within a link or mark can end with that container. A closing tag inside a wholly
  // hidden container yields to a later close outside it.
  const balancePairs = parser.inline.ruler2.__rules__.find((rule) => rule.name === 'balance_pairs').fn;

  function delimiterScopes(state) {
    const copy = (delimiters) => delimiters.map((d) => ({ ...d }));
    const delimiters = copy(state.delimiters);
    const tokens_meta = state.tokens_meta.map((meta) => meta?.delimiters ? { delimiters: copy(meta.delimiters) } : null);
    balancePairs({ delimiters, tokens_meta });
    const markEnds = new Map();
    for (const list of [delimiters, ...tokens_meta.filter(Boolean).map((meta) => meta.delimiters)]) {
      for (const d of list) if (d.end >= 0) markEnds.set(d.token, list[d.end].token);
    }
    const linkEnds = new Map();
    const links = [];
    state.tokens.forEach((token, i) => {
      if (token.type === 'link_open') links.push(i);
      if (token.type === 'link_close') linkEnds.set(links.pop(), i);
    });
    return { markEnds, linkEnds };
  }

  // How a browser reads an inline source (#3107): its markdown-it (html on,
  // default link checks) tokens, and the raw text parse5 makes of the tags
  // those render as written. `tops` holds the end of each top-level token by
  // its start, `regions` the close (or Infinity) of each raw text by its
  // opening tag, `comments` the end of each comment, `images` the end of each
  // image a browser shows and the end of the text it was read in, `splits`
  // where parse5 ends a raw text inside a tag or comment, by its opening tag,
  // when the rest of that tag is text as written (#3109). `diverged` is where a
  // tag ends raw text or a comment otherwise unlike markdown-it's tokens, if anywhere.
  const browserReads = new WeakMap();
  // Text that is its source as written: no escape, entity or line break.
  const PLAIN_TEXT = /^[^\\&\n]*$/;
  const LABEL_CODE_OR_TAG = /[[<`]/g;
  function browserReading(state) {
    if (browserReads.has(state)) return browserReads.get(state);
    const { src } = state;
    const walk = new browser.inline.State(src, browser, state.env, []);
    // Token ends by start at the top level, raw text by where it opens.
    const tops = new Map();
    const regions = new Map();
    const comments = new Map();
    const images = new Map();
    const splits = new Map();
    const rawComments = new Map();
    // Where each raw text opens, in source order.
    const rawStarts = [];
    let diverged = Infinity;
    let raw;
    const visit = (from, to, top) => {
      walk.pos = from;
      walk.posMax = to;
      while (walk.pos < to && diverged === Infinity) {
        const at = walk.pos;
        browser.inline.skipToken(walk);
        const end = walk.pos;
        const code = src.charCodeAt(at);
        // Only tokens that can start with a tag, a label or code are looked up.
        if (top && (code === 0x3c || code === 0x5b || code === 0x60)) tops.set(at, end);
        if (code === 0x21 && !raw && src.charCodeAt(at + 1) === 0x5b && end > at + 2) images.set(at, { end, max: to });
        let html = false;
        if (code === 0x3c) {
          walk.pos = at;
          html = browserHtml(walk, true) && walk.pos === end;
          walk.pos = end;
        }
        if (html) {
          const tag = src.slice(at, end);
          if (raw) {
            // parse5 ends raw text at the first close it reads, even one in
            // an attribute or a comment (rendered as written), and reads past
            // one in a double-escaped comment (#3109).
            const lt = raw.ends.feed(tag);
            // A comment markdown-it reads in raw text is hidden whole.
            if (lt < 0 && tag.startsWith('<!--')) rawComments.set(at, end);
            if (lt === 0 && ASCII_RAW_CLOSE.test(tag)) {
              regions.set(raw.at, at);
              raw = undefined;
            } else if (lt >= 0) {
              const after = plainCloseEnd(tag, lt, raw.name);
              if (after === undefined) diverged = at;
              else {
                splits.set(raw.at, at + lt);
                raw = undefined;
              }
            }
          } else {
            const open = /^<(script|style)[\t\n\f\r />]/i.exec(tag);
            const name = open?.[1].toLowerCase();
            // parse5 also ends a comment at --!>.
            if (open) {
              raw = { at, name, ends: rawTextEnds(name) };
              rawStarts.push(at);
            }
            else if (tag.startsWith('<!--')) {
              if (tag.includes('--!>')) diverged = at;
              else comments.set(at, end);
            }
          }
        } else if (code === 0x5b && end > at + 1) {
          // A link's label renders its tags as written. Links do not nest.
          walk.pos = at;
          walk.posMax = src.length;
          const labelEnd = browser.helpers.parseLinkLabel(walk, at, true);
          // Its own tags read as letters to raw text, as any other token's text does.
          raw?.ends.feed('a');
          if (labelEnd < 0 || labelEnd >= end) diverged = at;
          else visit(at + 1, labelEnd, false);
          raw?.ends.feed('a');
          walk.pos = end;
          walk.posMax = to;
        } else raw?.ends.feed('a');
      }
    };
    visit(0, src.length, true);
    if (raw) regions.set(raw.at, Infinity);
    const read = { tops, regions, comments, rawComments, images, splits, rawStarts, diverged };
    browserReads.set(state, read);
    return read;
  }

  // #3109: an image's alt, where the import's image is a browser's, and that
  // alt holds HTML, is the alt a browser shows: its HTML as written.
  const holdsHtml = (tokens) => tokens.some((t) => t.type === 'html_inline' || (t.type === 'image' && holdsHtml(t.children)));
  // As markdown-it's text_join, which runs after inline parsing: an escaped char is text.
  const joinText = (tokens) => {
    for (const t of tokens) {
      if (t.type === 'text_special') t.type = 'text';
      else if (t.type === 'image') joinText(t.children);
    }
    return tokens;
  };
  parser.inline.ruler2.before('balance_pairs', 'browser_alt', (state) => {
    const { src, tokens } = state;
    if (state.imageAlt || !src.includes('<') || !specialsEnd(src)) return;
    let read;
    // The first '<' at or after the image: images come in source order.
    let lt = -1;
    for (const token of tokens) {
      const span = token.type === 'image' ? spanOf(token) : undefined;
      if (!span) continue;
      if (lt < span.start) {
        const next = src.indexOf('<', span.start);
        lt = next < 0 ? Infinity : next;
      }
      if (lt >= span.end) continue;
      read ??= browserReading(state);
      const image = read.images.get(span.start);
      if (image?.end !== span.end) continue;
      const walk = new browser.inline.State(src, browser, state.env, []);
      walk.pos = span.start;
      walk.posMax = image.max;
      if (!browserImage(walk, false) || walk.pos !== span.end) continue;
      const { children } = walk.tokens[0];
      if (holdsHtml(children)) token[BROWSER_ALT] = browser.renderer.renderInlineAsText(joinText(children), browser.options, state.env);
    }
  });

  // #3107: a link a browser's markdown-it does not form (validateLink)
  // leaves its destination and title as text, where a comment can open and
  // hide what follows the link up to its end. The import keeps the link
  // (util.js safeUrl decides), and hides the text after it to that end. It
  // only hides text, and only text the browser's comment hides: a comment in
  // a browser's raw text hides it whole too (#3109).
  parser.inline.ruler2.before('balance_pairs', 'hide_rejected_link_suffix', (state) => {
    const { src, tokens } = state;
    if (state.imageAlt || !src.includes('<!--')) return;
    let read;
    const hidden = new Set();
    for (let i = 0; i < tokens.length; i++) {
      const span = tokens[i].type === 'link_open' ? spanOf(tokens[i]) : undefined;
      if (!span || browserLink(tokens[i].attrGet('href') ?? '')) continue;
      read ??= browserReading(state);
      if (read.diverged !== Infinity || read.splits.size) return;
      let end = -1;
      for (let at = src.indexOf('<!--', span.start); at >= 0 && at < span.end; at = src.indexOf('<!--', at + 1)) {
        const comment = read.comments.get(at) ?? read.rawComments.get(at);
        if (comment > span.end) {
          end = comment;
          break;
        }
      }
      if (end < 0) continue;
      let k = i + 1;
      while (k < tokens.length && tokens[k].type !== 'link_close') k++;
      // The text after the link, lined up with the source to the comment's end.
      const cuts = [];
      let pos = span.end;
      for (k++; pos < end && k < tokens.length && tokens[k].type === 'text'; k++) {
        if (!src.startsWith(tokens[k].content, pos)) break;
        cuts.push({ k, pos });
        pos += tokens[k].content.length;
      }
      if (pos < end) continue;
      for (const cut of cuts) {
        const token = tokens[cut.k];
        if (cut.pos + token.content.length <= end) {
          token.content = '';
          hidden.add(cut.k);
        } else token.content = token.content.slice(end - cut.pos);
      }
      i = k - 1;
    }
    if (!hidden.size) return;
    const mask = (delimiters) => {
      for (const d of delimiters) if (hidden.has(d.token)) d.open = d.close = false;
    };
    mask(state.delimiters);
    for (const meta of state.tokens_meta) if (meta?.delimiters) mask(meta.delimiters);
  });

  parser.inline.ruler2.before('balance_pairs', 'hide_raw_delimiters', (state) => {
    if (!rawBackticks.has(state)) return;
    const { tokens } = state;
    const hasDelimiters = state.delimiters.length > 0 || state.tokens_meta.some((meta) => meta?.delimiters?.length);
    // A close is an end tag, or one in a tag's attribute or a comment (#3109).
    if (!hasDelimiters && !tokens.some((token) => token.type === 'html_inline' && token.content.includes('</'))) return;
    const tags = tokens.map((tok) => tok.type === 'html_inline' ? markdownRawTag(tok.content) : null);
    const { markEnds, linkEnds } = delimiterScopes(state);
    const marks = [];
    const links = [];
    const scopes = [];
    let scope = { mark: undefined, link: undefined };
    for (let i = 0; i < tokens.length; i++) {
      while (marks.at(-1)?.end <= i) marks.pop();
      while (links.at(-1)?.end <= i) links.pop();
      const mark = marks.at(-1);
      const link = links.at(-1);
      if (mark !== scope.mark || link !== scope.link) scope = { mark, link };
      scopes.push(scope);
      if (markEnds.has(i)) marks.push({ start: i, end: markEnds.get(i) });
      if (linkEnds.has(i)) links.push({ start: i, end: linkEnds.get(i) });
    }

    const closes = { script: tokens.length, style: tokens.length };
    const asciiCloses = { ...closes };
    const opens = { ...closes };
    const pendingCloses = { script: [], style: [] };
    const nextClose = new Uint32Array(tokens.length);
    const nextAsciiClose = new Uint32Array(tokens.length);
    const nextUnownedClose = new Uint32Array(tokens.length);
    const nextOpen = new Uint32Array(tokens.length);
    const ownerStarts = new Int32Array(tokens.length);
    const asciiOwnerStarts = new Int32Array(tokens.length);
    // Text tokens with a backtick before each token. The scanner keeps a code
    // span from crossing a raw close that markdown-it would have kept in code.
    const ticks = new Uint32Array(tokens.length + 1);
    for (let i = 0; i < tokens.length; i++) {
      ticks[i + 1] = ticks[i] + Number(tokens[i].type === 'text' && tokens[i].content.includes('`'));
    }
    // Closes the import recovers at (Unicode whitespace), and raw openers,
    // before each token.
    const looseBefore = new Uint32Array(tokens.length + 1);
    const opensBefore = new Uint32Array(tokens.length + 1);
    for (let i = 0; i < tokens.length; i++) {
      const loose = tags[i]?.[1] && !ASCII_RAW_CLOSE.test(tokens[i].content);
      looseBefore[i + 1] = looseBefore[i] + Number(Boolean(loose));
      opensBefore[i + 1] = opensBefore[i] + Number(Boolean(tags[i] && !tags[i][1]));
    }
    for (let i = tokens.length - 1; i >= 0; i--) {
      const tag = tags[i];
      if (!tag) continue;
      const name = tag[2].toLowerCase();
      const pending = pendingCloses[name];
      nextClose[i] = closes[name];
      nextAsciiClose[i] = asciiCloses[name];
      nextOpen[i] = opens[name];
      if (tag[1]) {
        const { mark, link } = scopes[i];
        ownerStarts[i] = Math.max(mark?.start ?? -1, link?.start ?? -1, rawLabelOwners.get(tokens[i]) ?? -1);
        asciiOwnerStarts[i] = Math.max(link?.start ?? -1, rawLabelOwners.get(tokens[i]) ?? -1);
        pending.push(i);
        closes[name] = i;
        if (ASCII_RAW_CLOSE.test(tokens[i].content)) asciiCloses[name] = i;
      } else if (!tokens[i][SELF_CLOSED_SHUT]) {
        // A close owned by a later mark, link or literal label can never
        // become unowned for an earlier opener. Discard it once in this walk.
        while (pending.length && ownerStarts[pending.at(-1)] > i) pending.pop();
        nextUnownedClose[i] = pending.at(-1) ?? tokens.length;
        opens[name] = i;
      }
    }

    const isOpen = (i) => tags[i] && !tags[i][1] && !tokens[i][SELF_CLOSED_SHUT];
    // The first ASCII close no later mark, link or literal label owns, before
    // the next opener of the same name.
    const ownedAscii = (i) => {
      const asciiLimit = Math.min(scopes[i].link?.end ?? tokens.length, nextOpen[i]);
      let ascii = nextAsciiClose[i];
      while (ascii < asciiLimit && ownerStarts[ascii] > i) ascii = nextAsciiClose[ascii];
      return ascii;
    };
    // The token that ends the raw text opened at i, given its ASCII close.
    const rawEnd = (i, ascii) => {
      const { mark, link } = scopes[i];
      const limit = link?.end ?? tokens.length;
      const promote = ascii < Math.min(limit, nextOpen[i]);
      const first = promote ? ascii : nextClose[i];
      let end = Math.min(first, limit);
      // A mark can bound an unclosed tag. A mark whose sole token is the opening
      // tag also bounds it, even if a close tag appears outside that mark.
      const tagOnlyMark = mark?.start === i - 1 && mark.end === i + 1;
      if (mark && (end === limit || tagOnlyMark)) end = Math.min(end, mark.end);
      if (!promote && first <= end && end < limit && nextUnownedClose[i] < limit) {
        end = nextUnownedClose[i];
      }
      const labelClose = state.rawLinkCloses?.get(i);
      if (labelClose !== undefined && labelClose <= end && scopes[labelClose].link?.start > i) end = labelClose;
      return end;
    };
    const closedBy = (end, i) => tags[end]?.[1] && tags[end][2].toLowerCase() === tags[i][2].toLowerCase();
    // Whether a raw tag opened from `from` on can hide text past `to`: it ends
    // after it, at a container, at a close in a link it opened (skipped with
    // that link), past another close, or past backtick text.
    const hidesPast = (from, to) => {
      for (let j = from; j < to; j++) {
        if (!isOpen(j)) continue;
        const end = rawEnd(j, ownedAscii(j));
        const skips = end !== nextClose[j] || asciiOwnerStarts[end] > j || ticks[end] !== ticks[j + 1];
        if (end > to || skips) return true;
        j = Math.max(j, end - 1);
      }
      return false;
    };

    // #3107: a raw tag whose first close sits in the label of a link opened
    // in its body. A browser reads that anchor's opening tag as raw text, so
    // the close ends the raw text and the rest of the label shows as text.
    // The import still skips such a link whole, unless a browser provably
    // reads the same from the raw tag on: its markdown-it forms that link,
    // its raw text opens at the tag and ends at that close, and after it each
    // token lines up with the browser's: plain text, a comment, a stray close,
    // or a raw tag whose raw text ends where the browser's does.
    // Text that is its source as written, and where it holds a '[', '<' or
    // '`', the browser reads that char as text.
    const readsAsText = (text, pos, read) => {
      if (!PLAIN_TEXT.test(text) || !state.src.startsWith(text, pos)) return false;
      LABEL_CODE_OR_TAG.lastIndex = 0;
      for (let m; (m = LABEL_CODE_OR_TAG.exec(text));) if (read.tops.get(pos + m.index) !== pos + m.index + 1) return false;
      return true;
    };
    const sameLink = (link, read) => {
      const span = spanOf(tokens[link.start]);
      return span && read.tops.get(span.start) === span.end ? span : undefined;
    };
    // Where the raw text opened at token j ends, and its source end, if a
    // browser's raw text opened there ends there too.
    // `end`, when given, is the close the raw text is to end at instead.
    // `own`: j is the raw tag being read, which may sit in a mark (#3109): the
    // import reads that mark's children on their own, so its close must be in
    // the same mark. A later raw tag in a mark may end at the mark's end.
    const browserEnd = (j, read, end = undefined, own = false) => {
      const owner = scopes[j].mark;
      if (scopes[j].link || (owner && !own)) return undefined;
      const at = tokenAt(tokens[j]);
      const close = read.regions.get(at);
      if (close === undefined) return undefined;
      if (close === Infinity) return end === undefined && nextClose[j] === tokens.length ? { end: tokens.length } : undefined;
      end ??= rawEnd(j, ownedAscii(j));
      if (end !== nextClose[j] || end >= tokens.length || !closedBy(end, j) || tokenAt(tokens[end]) !== close) return undefined;
      const { mark, link } = scopes[end];
      if ((mark?.start ?? -1) > j || mark !== owner) return undefined;
      const after = close + tokens[end].content.length;
      if (!link) return read.tops.get(close) === after ? { end, after } : undefined;
      const span = sameLink(link, read);
      return span ? { end, after, link, span } : undefined;
    };
    // Whether the tokens from k on, the first at source position pos, read
    // as a browser reads that source. A link whose close a raw tag took ends
    // at its label's end.
    let alikeFrom;
    const restReadsAlike = (k, pos, link, read) => {
      const { src } = state;
      // Each raw tag on the way starts with no link open, at a known source
      // position: remember the answer there for later tags.
      const visited = [];
      const answer = (alike) => {
        for (const at of visited) alikeFrom.set(at, alike);
        return alike;
      };
      while (k < tokens.length) {
        const token = tokens[k];
        if (!link && alikeFrom.has(k)) return answer(alikeFrom.get(k));
        if (token.type === 'link_open' && !link) {
          // A link a browser forms the same way, its label read as below.
          const span = scopes[k + 1]?.link?.start === k ? sameLink(scopes[k + 1].link, read) : undefined;
          if (span?.start !== pos) return answer(false);
          link = { ...scopes[k + 1].link, span };
          pos++;
          k++;
        } else if (token.type === 'code_inline') {
          const span = spanOf(token);
          if (span?.start !== pos || read.tops.get(pos) !== span.end) return answer(false);
          pos = span.end;
          k++;
        } else if (token.type === 'link_close') {
          if (!link || k !== link.end) return answer(false);
          walkLabel.pos = link.span.start;
          walkLabel.posMax = src.length;
          if (browser.helpers.parseLinkLabel(walkLabel, link.span.start, true) !== pos) return answer(false);
          pos = link.span.end;
          link = undefined;
          k++;
        } else if (link && token.type !== 'text') return answer(false);
        else if (token.type === 'text') {
          if (!readsAsText(token.content, pos, read)) return answer(false);
          pos += token.content.length;
          k++;
        } else if (token.type !== 'html_inline' || tokenAt(token) !== pos || pos >= read.diverged) return answer(false);
        else if (isOpen(k)) {
          visited.push(k);
          const found = browserEnd(k, read);
          if (!found) return answer(false);
          if (found.end === tokens.length) return answer(true);
          k = found.end + 1;
          pos = found.after;
          link = found.link && { ...found.link, span: found.span };
        } else if (tags[k]?.[1] || (token.content.startsWith('<!--') && !tags[k])) {
          pos += token.content.length;
          k++;
        } else return answer(false);
      }
      return answer(!link && pos === src.length);
    };
    let walkLabel;
    // `first`: end at that close, not where the import would.
    const unwrapsLink = (i, end, first = false) => {
      const read = browserReading(state);
      if (read.diverged !== Infinity || read.splits.size) return false;
      walkLabel ??= new browser.inline.State(state.src, browser, state.env, []);
      alikeFrom ??= new Map();
      const found = browserEnd(i, read, first ? end : undefined, true);
      if (!found?.link || found.end !== end) return false;
      return restReadsAlike(end + 1, found.after, { ...found.link, span: found.span }, read);
    };

    // #3109: where parse5 ends the raw text opened at token i, up to token
    // `to`: { at, lt }, the token and the offset of the end tag's '<' in it.
    // The browser gets each tag and comment as written, and any other token's
    // text escaped, so no other token can end the raw text or open a comment.
    const browserClose = (i, to) => {
      const ends = rawTextEnds(tags[i][2].toLowerCase());
      for (let k = i + 1; k <= to && k < tokens.length; k++) {
        const token = tokens[k];
        if (token.type !== 'html_inline') {
          // Escaped, a text's '<', '>' and '"' are '&'; any other token reads as a letter.
          ends.feed(token.type === 'text' || token.type === 'text_special' ? token.content.replace(/[<>"]/g, '&') : 'x');
          continue;
        }
        const lt = ends.feed(token.content);
        if (lt >= 0) return { at: k, lt };
      }
      return undefined;
    };
    // Whether the browser's end is the close token `end`.
    const atClose = (found, end, i) => found?.at === end && found.lt === 0 && closedBy(end, i) &&
      ASCII_RAW_CLOSE.test(tokens[end].content);
    // Where that end is inside a tag or comment markdown-it reads as one
    // token (a close in an attribute, or in a comment), and a browser's
    // reading of the source ends the raw text opened at the same tag there
    // too: the length of that token's content the raw text takes.
    let read;
    const tagCloseEnd = (found, i) => {
      read ??= browserReading(state);
      // A comment parse5 ends unlike markdown-it's token (--!>) reads the rest unlike the import.
      if (read.diverged !== Infinity) return undefined;
      const at = tokenAt(tokens[i]);
      const close = tokenAt(tokens[found.at]);
      if (at === undefined || close === undefined || read.splits.get(at) !== close + found.lt) return undefined;
      if (!shownAlike(found.at, close)) return undefined;
      return plainCloseEnd(tokens[found.at].content, found.lt, tags[i][2].toLowerCase());
    };
    // Whether what a raw text ending at token k (source position pos) shows
    // after it holds no comment a browser reads that the import does not
    // read as one token, and no link or image a browser does not form: its
    // address and title are text to a browser, where a comment can open and
    // hide what follows (#3107). The last of each, found once.
    let lastRejected;
    let lastUnlikeComment;
    const shownAlike = (k, pos) => {
      if (lastRejected === undefined) {
        lastRejected = -1;
        const own = new Map();
        tokens.forEach((token, t) => {
          if (token.type === 'link_open' && !browserLink(token.attrGet('href') ?? '')) lastRejected = t;
          if (token.type === 'image' && !browserLink(token.attrGet('src') ?? '')) lastRejected = t;
          if (token.type === 'html_inline' && token.content.startsWith('<!--') && tokenAt(token) !== undefined) {
            own.set(tokenAt(token), tokenAt(token) + token.content.length);
          }
        });
        lastUnlikeComment = -1;
        for (const [start, end] of read.comments) if (own.get(start) !== end && start > lastUnlikeComment) lastUnlikeComment = start;
      }
      return lastRejected < k && lastUnlikeComment < pos;
    };
    // #3109: the link a close at token k sits in, where the raw text opened
    // at token i (in no link) holds that link's start, and a browser's
    // markdown-it forms the same link with the same label: the close ends
    // the raw text in that label, as a close in a tag or comment there does.
    const splitsLink = (i, k, labelClose) => {
      const link = scopes[k].link;
      if (labelClose !== undefined || scopes[i].link || !(link?.start > i) || tokens[link.start].type !== 'link_open') return undefined;
      const span = sameLink(link, read);
      if (!span) return undefined;
      walkLabel ??= new browser.inline.State(state.src, browser, state.env, []);
      walkLabel.pos = span.start;
      walkLabel.posMax = state.src.length;
      const labelEnd = browser.helpers.parseLinkLabel(walkLabel, span.start, true);
      return labelEnd > span.start && /^\][[(]/.test(state.src.slice(labelEnd, labelEnd + 2)) ? link : undefined;
    };
    // Whether the tokens from `from` to the later close `to`, shown once the
    // raw text ends earlier, read as a browser reads them: no link or mark
    // opened there reaches `to`, and each raw tag opened there ends where
    // parse5 ends it, before `to` (or reads to the end, as parse5 does).
    const readsAlike = (from, to) => {
      if ((scopes[to]?.link?.start ?? -1) >= from) return false;
      for (let k = from; k < to; k++) if (markEnds.get(k) >= to) return false;
      for (let j = from; j < to; j++) {
        if (!isOpen(j)) continue;
        const end = rawEnd(j, ownedAscii(j));
        if (end > to || end !== nextClose[j] || asciiOwnerStarts[end] > j || ticks[end] !== ticks[j + 1]) return false;
        const found = browserClose(j, end);
        if (end === tokens.length ? found : !atClose(found, end, j)) return false;
        // A browser's reading opens raw text at the same tag and ends it at the same close.
        const region = read.regions.get(tokenAt(tokens[j]));
        if (region !== (end === tokens.length ? Infinity : tokenAt(tokens[end]))) return false;
        j = Math.max(j, end - 1);
      }
      return true;
    };

    const hidden = new Uint8Array(tokens.length);
    // Closing delimiters of marks an earlier close leaves without their opening.
    const closers = new Set();
    // Whether an earlier raw tag ended where a browser's does not: at a
    // container, at a close it recovers at, or past a close in a mark.
    let bounded = false;
    // #3109: whether an earlier raw tag ended where parse5's does not, so a
    // later opener may be raw text to a browser, or a close a stray tag.
    let misread = false;
    let settled;
    for (let i = 0; i < tokens.length; i++) {
      if (!isOpen(i)) continue;
      let ascii = ownedAscii(i);
      let end = rawEnd(i, ascii);
      // A mark that opens inside the raw body loses its opening delimiter (see
      // mask below), so a browser ends the raw text at an ASCII close inside it.
      // Keep the later close where the import reads the text between unlike a
      // browser: in image alt text, after a raw tag that ended unlike a
      // browser's, past another raw tag, across backtick text, past a close it
      // recovers at, or where a raw tag the earlier close uncovers could hide
      // more.
      const before = Math.min(ascii, end, nextOpen[i]);
      // #3109: parse5 ends the raw text at a close inside a tag's attribute
      // or a comment. Take it where the import reads the text after it as a
      // browser does: no backtick text before it (a code span could take the
      // tag), no close the import recovers at after it, and readsAlike. Else
      // keep the later close, and lose the words between. A raw opener before
      // it is raw text to the browser (rawTextEnds reads it so), and to the
      // import, which hides it with the rest.
      const tracked = !state.imageAlt && !bounded && !misread && (settled ??= specialsEnd(state.src));
      const labelClose = state.rawLinkCloses?.get(i);
      // A close in a link opened in the raw body, which the import skips whole
      // (unless #3107 unwraps it below), hides the text to the next close
      // after that link.
      const owner = scopes[end]?.link;
      let reach = end;
      if (tracked && labelClose === undefined && owner?.start > i) while (reach < tokens.length && reach <= owner.end) reach = nextClose[reach];
      const found = tracked ? browserClose(i, reach) : undefined;
      const after = !wholeAll && found && found.at < reach && !atClose(found, found.at, i) ? tagCloseEnd(found, i) : undefined;
      // A link opened in the raw body is left whole, as the import skips it,
      // unless the close is in its label (splitsLink). A mark opened there
      // closes with a tag, as with an earlier close.
      const inLink = after !== undefined && scopes[found.at].link !== scopes[i].link ? splitsLink(i, found.at, labelClose) : undefined;
      if (after !== undefined && (scopes[found.at].link === scopes[i].link || inLink) &&
          ticks[found.at] === ticks[i + 1] && looseBefore[found.at] === looseBefore[reach] && readsAlike(found.at + 1, reach)) {
        const { at } = found;
        // A browser reads the anchor as raw text: its label from the close on
        // is text, and its end tag a stray one. Read the label in this scope.
        if (inLink) for (const boundary of [inLink.start, inLink.end]) Object.assign(tokens[boundary], { type: 'text', tag: '', nesting: 0, attrs: null });
        for (let k = i + 1; k < at; k++) {
          const closer = markEnds.get(k);
          if (closer > at) {
            closers.add(closer);
            tokens[closer].content = '';
          }
        }
        for (let close = nextClose[i]; close < at; close = nextClose[close]) tokens[close].content = '';
        tokens[at][SPLIT_CLOSE] = { after, name: tags[i][2].toLowerCase() };
        hidden.fill(1, i + 1, at);
        i = at;
        continue;
      }
      if (!state.imageAlt && !bounded) {
        let early = nextAsciiClose[i];
        while (early < before && asciiOwnerStarts[early] > i) early = nextAsciiClose[early];
        const plain = opensBefore[early] === opensBefore[i + 1] && ticks[early] === ticks[i + 1] &&
          looseBefore[early] === looseBefore[end];
        if (early < before && plain && !hidesPast(early + 1, end)) {
          ascii = early;
          end = rawEnd(i, ascii);
          // Such a mark closes with a tag a browser does not show, as when
          // the later close hid all of it. Its closing delimiter is no text.
          for (let k = i + 1; k < end; k++) {
            const closer = markEnds.get(k);
            if (closer > end) {
              closers.add(closer);
              tokens[closer].content = '';
            }
          }
        } else if (early < before) {
          // The later close hides a close a browser sees. Read the rest as
          // before.
          bounded = true;
        }
      }
      // #3109: the raw text's first close sits in the label of a link opened
      // in its body, and a later close outside that link is where the import
      // ends it. A browser reads that anchor as raw text and ends the raw text
      // at the first close: so does the import, where a browser provably reads
      // the rest the same (#3107).
      const first = nextClose[i];
      const firstClose = labelClose === undefined && tracked && !bounded && first < end &&
        closedBy(first, i) && ASCII_RAW_CLOSE.test(tokens[first].content) && scopes[first].link?.start > i &&
        unwrapsLink(i, first, true);
      if (firstClose) end = first;
      const linkClose = firstClose || (labelClose === undefined && !state.imageAlt && scopes[end]?.link?.start > i &&
        unwrapsLink(i, end));
      if ((labelClose === end || linkClose) && scopes[end].link?.start > i) {
        const { start, end: linkEnd } = scopes[end].link;
        // The anchor was opened inside raw text. Keep its label tokens in
        // this scope so the closing tag and the text after it can be read.
        for (const boundary of [start, linkEnd]) {
          Object.assign(tokens[boundary], { type: 'text', tag: '', nesting: 0, attrs: null });
        }
      }
      for (let close = nextClose[i]; close < end; close = nextClose[close]) tokens[close].content = '';
      if (!closedBy(end, i)) bounded = true;
      else if (!ASCII_RAW_CLOSE.test(tokens[end].content)) {
        bounded = true;
        // Keep the existing recovery boundary only when the browser already
        // ended this same raw element at an earlier HTML end tag, and no raw
        // text it opens from there runs past the boundary, hiding the words
        // after it (#3109). Past where its reading stops, one may.
        if (!state.imageAlt) {
          read ??= browserReading(state);
          const at = tokenAt(tokens[i]);
          const close = read.regions.get(at) ?? read.splits.get(at);
          const boundary = tokenAt(tokens[end]);
          if (close < boundary && boundary < read.diverged && !rawTextPast(read, close, boundary)) {
            tokens[end][RECOVERED_RAW_BOUNDARY] = tags[end];
          }
        }
      }
      // The browser ends this raw text at the same close, or reads it to the end too.
      else if (tracked && !atClose(found, end, i)) misread = true;
      hidden.fill(1, i + 1, end);
      i = end - 1;
    }

    const mask = (delimiters) => {
      for (const d of delimiters) if (hidden[d.token] || closers.has(d.token)) d.open = d.close = false;
    };
    mask(state.delimiters);
    for (const meta of state.tokens_meta) if (meta?.delimiters) mask(meta.delimiters);
  });

  // #3109: once marks are paired, a tag or comment parse5 ends a raw text in
  // becomes that close, then the rest of its source as text.
  // One pass, in place: the caller holds this array.
  parser.inline.ruler2.push('split_raw_closes', (state) => {
    const { tokens } = state;
    if (!tokens.some((token) => token[SPLIT_CLOSE] !== undefined)) return;
    const out = [];
    for (const token of tokens) {
      const split = token[SPLIT_CLOSE];
      if (split === undefined) {
        out.push(token);
        continue;
      }
      const close = new state.Token('html_inline', '', 0);
      close.content = `</${split.name}>`;
      out.push(close);
      // The rest: its text, and the bare tags in it (closeRest).
      for (const { tag, text } of closeRest(token.content.slice(split.after))) {
        const piece = new state.Token(tag ? 'html_inline' : 'text', '', 0);
        piece.content = text;
        piece[SPLIT_REST] = true;
        out.push(piece);
      }
    }
    for (let k = 0; k < out.length; k++) tokens[k] = out[k];
    tokens.length = out.length;
  });

  return {
    spanOf,
    /** Run `parse` with every self-closed raw tag read closed (SELF_CLOSED_SHUT), as main read it. */
    shutSelfClosed(parse) {
      const was = shutAll;
      shutAll = true;
      try {
        return parse();
      } finally {
        shutAll = was;
      }
    },
    /** Run `parse` with no raw text split at a close in a tag or comment (split_raw_closes). */
    keepRawWhole(parse) {
      const was = wholeAll;
      wholeAll = true;
      try {
        return parse();
      } finally {
        wholeAll = was;
      }
    },
  };
}

// Where parse5 ends the raw text of a <script> or <style>, fed the HTML a
// browser gets after the opening tag one piece at a time (HTML spec 13.2.5:
// the script data states, with their escaped and double-escaped comments;
// RAWTEXT for a style). `feed` returns the offset of the '<' that starts the
// end tag in that piece, or -1. Linear in what it is fed.
const RT_DATA = 0;
const RT_LT = 1;
const RT_END_OPEN = 2;
const RT_END_NAME = 3;
const RT_BANG = 4;
const RT_BANG_DASH = 5;
const RT_ESC = 6;
const RT_ESC_DASH = 7;
const RT_ESC_DASH_DASH = 8;
const RT_ESC_LT = 9;
const RT_ESC_END_OPEN = 10;
const RT_ESC_END_NAME = 11;
const RT_DOUBLE_START = 12;
const RT_DOUBLE = 13;
const RT_DOUBLE_DASH = 14;
const RT_DOUBLE_DASH_DASH = 15;
const RT_DOUBLE_LT = 16;
const RT_DOUBLE_END = 17;
const asciiAlpha = (c) => (c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a);
// What ends a tag name: tab, line feed, form feed, carriage return, space, '/' or '>'.
const endsTagName = (c) => c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d || c === 0x20 || c === 0x2f || c === 0x3e;
export function rawTextEnds(name) {
  const script = name === 'script';
  let mode = RT_DATA;
  let buffer = '';
  let lt = -1;
  // One step: the next mode, and whether the char is read again in it.
  const step = (c, k) => {
    switch (mode) {
      case RT_DATA:
        if (c === 0x3c) {
          mode = RT_LT;
          lt = k;
        }
        return false;
      case RT_LT:
        if (c === 0x2f) mode = RT_END_OPEN;
        else if (c === 0x21 && script) mode = RT_BANG;
        else return (mode = RT_DATA, true);
        return false;
      case RT_END_OPEN:
      case RT_ESC_END_OPEN:
        buffer = '';
        if (asciiAlpha(c)) mode = mode === RT_END_OPEN ? RT_END_NAME : RT_ESC_END_NAME;
        else mode = mode === RT_END_OPEN ? RT_DATA : RT_ESC;
        return true;
      case RT_END_NAME:
      case RT_ESC_END_NAME:
        if (asciiAlpha(c)) buffer += String.fromCharCode(c | 0x20);
        else if (endsTagName(c) && buffer === name) return (mode = -1, false);
        else return (mode = mode === RT_END_NAME ? RT_DATA : RT_ESC, true);
        return false;
      case RT_BANG:
      case RT_BANG_DASH:
        if (c !== 0x2d) return (mode = RT_DATA, true);
        mode = mode === RT_BANG ? RT_BANG_DASH : RT_ESC_DASH_DASH;
        return false;
      case RT_ESC:
      case RT_ESC_DASH:
      case RT_ESC_DASH_DASH:
        if (c === 0x2d) mode = mode === RT_ESC ? RT_ESC_DASH : RT_ESC_DASH_DASH;
        else if (c === 0x3c) {
          mode = RT_ESC_LT;
          lt = k;
        } else mode = c === 0x3e && mode === RT_ESC_DASH_DASH ? RT_DATA : RT_ESC;
        return false;
      case RT_ESC_LT:
        if (c === 0x2f) mode = RT_ESC_END_OPEN;
        else if (asciiAlpha(c)) {
          buffer = '';
          return (mode = RT_DOUBLE_START, true);
        } else return (mode = RT_ESC, true);
        return false;
      case RT_DOUBLE_START:
      case RT_DOUBLE_END:
        if (asciiAlpha(c)) buffer += String.fromCharCode(c | 0x20);
        else if (endsTagName(c)) {
          const opens = mode === RT_DOUBLE_START;
          mode = (buffer === 'script') === opens ? RT_DOUBLE : RT_ESC;
        } else return (mode = mode === RT_DOUBLE_START ? RT_ESC : RT_DOUBLE, true);
        return false;
      case RT_DOUBLE:
      case RT_DOUBLE_DASH:
      case RT_DOUBLE_DASH_DASH:
        if (c === 0x2d) mode = mode === RT_DOUBLE ? RT_DOUBLE_DASH : RT_DOUBLE_DASH_DASH;
        else if (c === 0x3c) mode = RT_DOUBLE_LT;
        else mode = c === 0x3e && mode === RT_DOUBLE_DASH_DASH ? RT_DATA : RT_DOUBLE;
        return false;
      case RT_DOUBLE_LT:
        if (c !== 0x2f) return (mode = RT_DOUBLE, true);
        buffer = '';
        mode = RT_DOUBLE_END;
        return false;
    }
    return false;
  };
  const feed = (text) => {
    if (mode < 0) return -1;
    for (let k = 0; k < text.length; k++) {
      const c = text.charCodeAt(k);
      // A char is read again at most twice, each time in a state that keeps it.
      while (step(c, k));
      if (mode < 0) return lt;
    }
    // A tag never spans two pieces: each piece ends in a state with no '<' pending.
    lt = -1;
    return -1;
  };
  // Whether it reads plain raw text: no end tag begun, and no escaped comment open.
  const idle = () => mode === RT_DATA;
  return { feed, idle };
}

// #3109: whether every comment, instruction, CDATA section and declaration
// markdown-it's html_inline could open in src has its end after it. Once one
// has none, markdown-it reads no such syntax at all for the rest of that parse
// (skipHtmlSpecial), so which it reads as HTML depends on the order a label
// lookahead visits them in: what a browser gets as a tag or as text is then
// unknown here. Linear.
export function specialsEnd(src) {
  for (const [start, skip, end] of [['<!--', 4, '-->'], ['<?', 2, '?>'], ['<![CDATA[', 9, ']]>']]) {
    const last = src.lastIndexOf(end);
    for (let at = src.indexOf(start, Math.max(0, last - skip + 1)); at >= 0; at = src.indexOf(start, at + 1)) {
      if (at + skip > last && !(start === '<!--' && (src.startsWith('>', at + 4) || src.startsWith('->', at + 4)))) return false;
    }
  }
  // A declaration: '<!' and a letter, to the next '>'.
  const last = src.lastIndexOf('>');
  for (let at = src.indexOf('<!', Math.max(0, last - 2)); at >= 0; at = src.indexOf('<!', at + 1)) {
    if (/[A-Za-z]/.test(src[at + 2] ?? '') && at + 3 > last) return false;
  }
  return true;
}

// Whether a raw text the browser's reading `read` opens past `from` runs to
// `boundary` or past it. Each raw text it walks ends before the next opens, so
// the walk visits each opener once; the callers' ranges do not overlap.
function rawTextPast(read, from, boundary) {
  for (let at = rawStartAfter(read.rawStarts, from); at < boundary;) {
    const end = read.regions.get(at) ?? read.splits.get(at);
    if (!(end < boundary)) return true;
    at = rawStartAfter(read.rawStarts, end);
  }
  return false;
}

// The first of the sorted offsets `starts` past `at`, or Infinity. Binary search.
function rawStartAfter(starts, at) {
  let lo = 0;
  let hi = starts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] <= at) lo = mid + 1;
    else hi = mid;
  }
  return lo < starts.length ? starts[lo] : Infinity;
}

// #3109: where the end tag at `lt` in a tag or comment's source ends, if it is
// a plain one, and the import reads the rest of the tag as a browser does: text
// as written (no entity or line break) and bare tags (closeRest). A browser reads
// an end tag's attributes to its '>' (`</style a=b>`, endTagEnd); one with a '/'
// is left as before.
function plainCloseEnd(content, lt, name) {
  const close = new RegExp(`</${name}(?=[\\t\\n\\f\\r >])`, 'iy');
  close.lastIndex = lt;
  if (!close.test(content)) return undefined;
  const after = endTagEnd(content, close.lastIndex);
  return after !== undefined && closeRest(content.slice(after)) ? after : undefined;
}

const TAG_SPACE = /[\t\n\f\r ]/;
// The end of the end tag whose name ends at k: its attributes as a browser's
// tokenizer reads them (HTML spec 13.2.5.32-38), to its '>'. Undefined where
// it holds a '/' or runs past `s`. Linear.
function endTagEnd(s, k) {
  for (;;) {
    while (k < s.length && TAG_SPACE.test(s[k])) k++;
    if (k >= s.length || s[k] === '/') return undefined;
    if (s[k] === '>') return k + 1;
    // A name, whose first char may be '='; then '=' and a value, or the next name.
    for (k++; k < s.length && !/[\t\n\f\r />=]/.test(s[k]); k++);
    while (k < s.length && TAG_SPACE.test(s[k])) k++;
    if (s[k] !== '=') continue;
    for (k++; k < s.length && TAG_SPACE.test(s[k]); k++);
    if (s[k] === '"' || s[k] === "'") {
      const quote = s.indexOf(s[k], k + 1);
      if (quote < 0) return undefined;
      k = quote + 1;
    } else for (; k < s.length && !/[\t\n\f\r >]/.test(s[k]); k++);
  }
}

// A start tag that opens raw text, RCDATA, PLAINTEXT, foreign content, a
// <select> or a <template>, or the end tag of one.
const NOT_BARE = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript', 'plaintext',
  'svg', 'math', 'select', 'template']);
const BARE_TAG = /<\/?([A-Za-z][A-Za-z0-9]*)>/y;
// #3109: the rest of a tag after the close a browser ends raw text at, as the
// tokens the import reads it in: { tag, text } pieces, each tag a bare one
// (`<i>`, `</b>`) that opens nothing, each text with no entity or line break.
// Undefined where the rest holds anything else. Linear.
function closeRest(rest) {
  const pieces = [];
  for (let k = 0; k < rest.length;) {
    const lt = rest.indexOf('<', k);
    const to = lt < 0 ? rest.length : lt;
    if (to > k) {
      if (/[&\n\r]/.test(rest.slice(k, to))) return undefined;
      pieces.push({ tag: false, text: rest.slice(k, to) });
    }
    if (lt < 0) break;
    BARE_TAG.lastIndex = lt;
    const m = BARE_TAG.exec(rest);
    if (!m || NOT_BARE.has(m[1].toLowerCase())) return undefined;
    pieces.push({ tag: true, text: m[0] });
    k = BARE_TAG.lastIndex;
  }
  return pieces;
}

function newRawScan(closes = new Map()) {
  return {
    closes, labelEnds: new Map(), skippedLabelBrackets: new Map(), literalLabelCloses: new Map(),
    literalLabelOwners: new Map(), literalLinkEnds: new Map(), probes: new Map(),
  };
}

// A label can restart before a previously examined closer. Index each pattern
// once so both forward and backward jumps can get the next candidate in O(1).
function indexRawCloses(src, scan, pattern) {
  if (!scan.closes.has(pattern)) {
    const positions = new Int32Array(src.length + 1);
    const closes = [];
    let start = 0;
    pattern.lastIndex = 0;
    for (let match; (match = pattern.exec(src));) {
      positions.fill(closes.length, start, match.index + 1);
      closes.push({ at: match.index, end: pattern.lastIndex });
      start = match.index + 1;
    }
    positions.fill(closes.length, start);
    closes.push({ at: Infinity, end: Infinity });
    scan.closes.set(pattern, { positions, closes });
  }
  return scan.closes.get(pattern);
}

function inlineDestination(state, bracket) {
  const { src, posMax, md } = state;
  if (src[bracket + 1] !== '(') return '';
  let pos = bracket + 2;
  while (pos < posMax && /[\t\n ]/.test(src[pos])) pos++;
  const destination = md.helpers.parseLinkDestination(src, pos, posMax);
  return destination.ok ? md.normalizeLink(destination.str) : '';
}

// Tokens from `first` as pieces to compare: adjacent text joined, and a
// link's address left out (the import keeps it as written, a browser
// normalizes it).
function tokenText(tokens, first, last = tokens.length, pending = '', address) {
  const pieces = [];
  let text = '';
  for (let i = first; i < last; i++) {
    const { type, content } = tokens[i];
    if (type === 'text') {
      text += content;
      continue;
    }
    if (text) pieces.push(`text:${text}`);
    text = '';
    if (!address) {
      pieces.push(`${type}:${tokens[i].nesting}:${type === 'link_open' ? '' : content}`);
      continue;
    }
    // With `address`, the whole token: its markup and info, each attribute
    // (an href or src through `address`), and its children, as pieces.
    const { nesting, markup, info, attrs, children } = tokens[i];
    const attributes = (attrs ?? []).map(([name, value]) => [name, name === 'href' || name === 'src' ? address(value) : value]);
    pieces.push(JSON.stringify([type, nesting, content, markup, info, attributes, children ? tokenText(children, 0, children.length, '', address) : null]));
  }
  text += pending;
  if (text) pieces.push(`text:${text}`);
  return pieces;
}

function hasNestedLinks(tokens, first) {
  let link = false;
  for (let i = first; i < tokens.length; i++) {
    if (tokens[i].type === 'link_open') {
      if (link) return true;
      link = true;
    } else if (tokens[i].type === 'link_close') link = false;
  }
  return false;
}

const commentEnd = /-->/g;
const commentStarts = /<!--/g;
const imageStarts = /!\[/g;
const instructionEnd = /\?>/g;
const cdataEnd = /\]\]>/g;
const declarationEnd = />/g;
const shortTagTail = /[^<>"'\u0080-\uffff]{0,64}>/y;
const tagNameChar = /[a-zA-Z0-9-]/;
const attributeStart = /[a-zA-Z_:]/;
const attributeChar = /[a-zA-Z0-9:._-]/;
const unquotedAttributeChar = /[^"'=<>`\x00-\x20]/;

function asciiLetter(code) {
  const lower = code | 32;
  return lower >= 97 && lower <= 122;
}

// Index markdown-it's open_tag and close_tag grammar for candidates that can
// inspect a long suffix. Each state holds the matching end from the next
// position. Both value and whitespace can consume Unicode whitespace, so
// keep both paths when they overlap. A valid tag ends at its first unquoted >.
function indexOrdinaryTagEnds(src) {
  const ends = new Int32Array(src.length);
  let tail = 0;
  let spacedTail = 0;
  let closeTail = 0;
  let assignment = 0;
  let value = 0;
  let unquoted = 0;
  let single = 0;
  let double = 0;
  let attributeTail = 0;
  let openName = 0;
  let closeName = 0;
  let openTag = 0;
  let slashAndCloseName = 0;
  let closeTagName = 0;
  for (let i = src.length - 1; i >= 0; i--) {
    const ch = src[i];
    const space = /\s/.test(ch);
    const gt = ch === '>' ? i + 1 : 0;
    const end = gt || (ch === '/' && src[i + 1] === '>' ? i + 2 : 0);
    const nextTail = space ? spacedTail : end;
    const nextCloseTail = space ? closeTail : gt;
    const nextAssignment = space ? assignment : ch === '=' ? value : 0;
    const nextUnquoted = unquotedAttributeChar.test(ch) ? unquoted || tail : 0;
    if (ch === '<') ends[i] = openTag || slashAndCloseName;
    slashAndCloseName = ch === '/' ? closeTagName : 0;
    const letter = asciiLetter(src.charCodeAt(i));
    openTag = letter ? openName : 0;
    closeTagName = letter ? closeName : 0;
    if (!tagNameChar.test(ch)) {
      openName = nextTail;
      closeName = nextCloseTail;
    }
    spacedTail = nextTail || (attributeStart.test(ch) ? attributeTail : 0);
    if (!attributeChar.test(ch)) attributeTail = nextAssignment || nextTail;
    value = (space && value) || (ch === "'" ? single : ch === '"' ? double : nextUnquoted);
    if (ch === "'") single = tail;
    if (ch === '"') double = tail;
    tail = nextTail;
    closeTail = nextCloseTail;
    assignment = nextAssignment;
    unquoted = nextUnquoted;
  }
  return ends;
}

export function escapedTagEnd(scan, tail, start, htmlInline) {
  const { src, posMax } = tail;
  const p = start + 1;
  if (p + 2 >= posMax) return -1;
  const ch = src.charCodeAt(p + 1);
  if (asciiLetter(ch) || ch === 0x2f) {
    // The first '>' bounds the regex when no quote can carry it past that
    // boundary. Use the index for longer, quoted, or Unicode tag candidates.
    shortTagTail.lastIndex = p + 1;
    if (shortTagTail.test(src)) {
      tail.pos = p;
      const ok = htmlInline(tail, true);
      const end = ok && tail.pos <= posMax ? tail.pos : -1;
      tail.pos = start;
      return end;
    }
    scan.ordinaryTagEnds ??= indexOrdinaryTagEnds(src);
    const end = scan.ordinaryTagEnds[p];
    return end && end <= posMax ? end : -1;
  }

  if (ch !== 0x21 && ch !== 0x3f) return -1;
  const syntax = specialSyntax(src, p);
  if (!syntax) return -1;
  let { end } = syntax;
  if (end === undefined) {
    const { positions, closes } = indexRawCloses(src, scan, syntax.pattern);
    end = closes[positions[syntax.from]].end;
  }
  return end <= posMax ? end : -1;
}

// What ends the comment, processing instruction, CDATA section or declaration
// that markdown-it's html_inline reads at `<` p: a fixed end, or the pattern
// to search for from an offset. Undefined when p opens none of them.
function specialSyntax(src, p) {
  if (src.startsWith('<!--', p)) {
    if (src[p + 4] === '>') return { end: p + 5 };
    if (src.startsWith('->', p + 4)) return { end: p + 6 };
    return { from: p + 4, pattern: commentEnd };
  }
  if (src.startsWith('<![CDATA[', p)) return { from: p + 9, pattern: cdataEnd };
  if (src.charCodeAt(p + 1) === 0x3f) return { from: p + 2, pattern: instructionEnd };
  if (src.charCodeAt(p + 1) === 0x21 && asciiLetter(src.charCodeAt(p + 2))) return { from: p + 3, pattern: declarationEnd };
  return undefined;
}

const PLAIN = 0;
const SINGLE = 1;
const DOUBLE = 2;
const BLOCK_COMMENT = 3;
const LINE_COMMENT = 4;
const ESCAPED = 5;
// The second character of /* or */ belongs to the comment in both cases.
const COMMENT_PAIR = 8;
const rawLineEnd = /[\n\r\u2028\u2029]/;
const unchangedSyntax = Array.from({ length: COMMENT_PAIR + 1 }, (_, mode) => ({ mode, pops: 0, pushes: 0, quoteClosed: false }));

function rawSegment(src, start, end, name, initial) {
  let mode = initial;
  let pops = 0;
  let pushes = 0;
  let quoteClosed = false;
  let inInitialQuote = initial === SINGLE || initial === DOUBLE || initial === ESCAPED + SINGLE || initial === ESCAPED + DOUBLE;
  for (let pos = start; pos < end; pos++) {
    const ch = src[pos];
    const next = src[pos + 1];
    if (mode === COMMENT_PAIR) {
      mode = ch === '*' ? BLOCK_COMMENT : PLAIN;
    } else if (mode === BLOCK_COMMENT) {
      if (ch === '*' && next === '/') mode = COMMENT_PAIR;
    } else if (mode === LINE_COMMENT) {
      if (rawLineEnd.test(ch)) mode = PLAIN;
    } else if (mode >= ESCAPED) {
      mode -= ESCAPED;
    } else if (ch === '\\') {
      mode += ESCAPED;
    } else if (mode === SINGLE || mode === DOUBLE) {
      const closed = ch === (mode === SINGLE ? "'" : '"');
      if (closed || ch === '\n' || ch === '\r') {
        quoteClosed ||= inInitialQuote && closed;
        inInitialQuote = false;
        mode = PLAIN;
      }
    } else if (ch === "'" || ch === '"') {
      mode = ch === "'" ? SINGLE : DOUBLE;
    } else if (ch === '/' && next === '*') {
      mode = COMMENT_PAIR;
    } else if (ch === '/' && next === '/' && name === 'script') {
      mode = LINE_COMMENT;
    } else if (name === 'style') {
      if (ch === '{') pushes++;
      if (ch === '}') {
        if (pushes > 0) pushes--;
        else pops++;
      }
    }
  }
  return mode === initial && !pops && !pushes && !quoteClosed ? unchangedSyntax[mode] : { mode, pops, pushes, quoteClosed };
}

function startsInRawLiteral(mode, prefix, depth) {
  return mode === BLOCK_COMMENT || mode === LINE_COMMENT || mode === COMMENT_PAIR ||
    prefix.quoteClosed || (prefix.pops > 0 && depth > 0);
}

function rawStep(src, token, name, mode) {
  const key = name === 'script' ? mode : mode + COMMENT_PAIR + 1;
  if (token.rawMode === key) return token.rawStep;
  if (token.rawMode === undefined) {
    token.rawMode = key;
    token.rawStep = rawSegment(src, token.start, token.end, name, mode);
    return token.rawStep;
  }
  token.rawSteps ??= [];
  return token.rawSteps[key] ??= rawSegment(src, token.start, token.end, name, mode);
}

function closeAnswers(probe, limit, pattern) {
  if (!probe.closeEnds.has(limit)) probe.closeEnds.set(limit, new Map());
  const byPattern = probe.closeEnds.get(limit);
  if (!byPattern.has(pattern)) byPattern.set(pattern, new Map());
  return byPattern.get(pattern);
}

function matchCloseAnswer(answer, depth, limit) {
  if (answer && answer.minDepth <= depth && depth <= answer.maxDepth && answer.through <= limit) return answer;
  const other = answer?.other;
  if (other && other.minDepth <= depth && depth <= other.maxDepth && other.through <= limit) return other;
  return undefined;
}

function rememberClose(answers, key, answer) {
  const previous = answers.get(key);
  // The first depth-dependent decision either accepts the close, or skips it
  // with an empty stack. The rest of that walk is then independent of depth.
  const sameInterval = previous?.minDepth === answer.minDepth && previous.maxDepth === answer.maxDepth;
  const other = sameInterval ? previous.other : previous;
  if (other && (other.maxDepth < answer.minDepth || other.minDepth > answer.maxDepth)) {
    answers.set(key, { ...answer, other: { ...other, other: undefined } });
  } else {
    answers.set(key, answer);
  }
}
