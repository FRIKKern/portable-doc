// SPDX-License-Identifier: Apache-2.0
// Inline HTML that READMEs write for links and marks (<a href>, <b>, <i>, <code>, ...), read as
// the nodes their Markdown forms give. A tag pairs with its close within one inline run, by depth:
// a close takes the nearest open of its name, and an open between them never closed keeps
// today's reading (the tag dropped, its words kept). Tags inside a raw <script> or <style> never
// pair, as their text is skipped (from-markdown-inline.js rawTag). An <img> with alt text reads as
// the image node ![alt](src) gives, so its alt shows where a browser shows it (htmlImg).

import { BROWSER_ALT } from './raw-html-scanner.js';
import { str } from './util.js';

// Each tag read, and the markdown-it node type its Markdown form gives; <code> is its own.
const MARKS = { a: 'link', b: 'strong', strong: 'strong', i: 'em', em: 'em', del: 's', s: 's', strike: 's', code: 'code_html' };
const OPEN = /^<([a-z]+)((?:\s(?:[^>"']|"[^"]*"|'[^']*')*)?)>$/i;
const CLOSE = /^<\/([a-z]+)\s*>$/i;
const IMG = /^<img(?=[\t\n\f\r />])((?:[^>"']|"[^"]*"|'[^']*')*)>$/i;
// Elements a browser reads text in unlike the body, or never shows (from-markdown-inline.js
// UNTRACKED): past one, an <img> may be text or hidden.
const UNLIKE_BODY = /<(?:textarea|title|xmp|iframe|noembed|noframes|noscript|plaintext|select|template)(?=[\t\n\f\r />])/i;
// Foreign content: a browser takes an <img> out of it, so it shows its alt, but raw-text-blocks.js
// no longer follows the page past one (NOT_FOLLOWED), so in a later block it may hide.
const FOREIGN = /<(?:svg|math)(?=[\t\n\f\r />])/i;
const ATTR = /([^\s"'=<>`/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/** The mark tag an html_inline token opens or closes: { name, close, href, title }, or null. */
function markTag(node) {
  const s = str(node.tok.content).trim();
  const close = CLOSE.exec(s);
  const m = close ?? OPEN.exec(s);
  const name = m?.[1].toLowerCase();
  if (!m || !Object.hasOwn(MARKS, name)) return null;
  if (close) return { name, close: true };
  // The first href and title win, as in a browser; a quoted value is never read as a name.
  let href;
  let title;
  if (name === 'a') {
    for (const a of m[2].matchAll(ATTR)) {
      const key = a[1].toLowerCase();
      if (key === 'href' && href === undefined) href = a[2] ?? a[3] ?? a[4] ?? '';
      else if (key === 'title' && title === undefined) title = a[2] ?? a[3] ?? a[4] ?? '';
    }
  }
  return { name, close: false, href, title };
}

/** On an html_inline or html_block token: an <img> in it may show its alt (installImgAlt). */
export const IMG_ALT = Symbol('imgAlt');
/**
 * On an html_inline or html_block token: a browser starts to read it in the plain body, no raw
 * text, comment, tag, <template>, <select>, <svg> or <math> open (raw-text-blocks.js installBodyStart).
 */
export const BODY_START = Symbol('bodyStart');
/** On a parse's env: the page before it opened an element past which no <img> shows its alt (installImgAlt). */
export const NO_IMG_ALT = Symbol('noImgAlt');
/** Whether HTML opens, anywhere in it, an element past which no <img> shows its alt (installImgAlt). */
export const opensUnlikeBody = (html) => UNLIKE_BODY.test(str(html)) || FOREIGN.test(str(html));
/** Where HTML first opens such an element (opensUnlikeBody), or -1. */
export function unlikeBodyAt(html) {
  const s = str(html);
  const unlike = s.search(UNLIKE_BODY);
  const foreign = s.search(FOREIGN);
  return unlike < 0 || (foreign >= 0 && foreign < unlike) ? foreign : unlike;
}

/**
 * A core rule that marks, in page order, the HTML tokens an <img> may show its alt in: those before
 * the first element a browser reads unlike the body (UNLIKE_BODY), and before the block after the
 * first <svg> or <math> (FOREIGN); and past those, each token the page's tags, followed as a browser
 * reads them, show it starts in the plain body (BODY_START): after a closed <svg>, <math>,
 * <template>, <select> or <textarea>, say. Elsewhere past one, a browser may show no alt (in a
 * <template>, a <select>), or show the tag as text, or the pass cannot tell, so every later <img>
 * reads as before. The rule runs last, so a token a later pass makes is unmarked: as before too.
 * The env carries it: a parse whose env has NO_IMG_ALT marks nothing, and one that met such an
 * element sets it, for a deep source's parse (the env shared) or the next part of a page
 * (from-markdown.js readPlan).
 */
export function installImgAlt(md) {
  md.core.ruler.push('img_alt', (state) => {
    let past = state.env?.[NO_IMG_ALT] === true;
    for (const tok of state.tokens) {
      const html = tok.type === 'html_block' ? [tok] : tok.type === 'inline' ? (tok.children ?? []).filter((c) => c.type === 'html_inline') : [];
      let foreign = false;
      for (const t of html) {
        if (!past || t[BODY_START] === true) t[IMG_ALT] = true;
        past ||= UNLIKE_BODY.test(str(t.content));
        foreign ||= FOREIGN.test(str(t.content));
      }
      past ||= foreign;
    }
    if (past && state.env) state.env[NO_IMG_ALT] = true;
  });
}

/** An <img> tag's first alt and src attributes as written (entities not decoded), or null for no <img>. */
export function imgAttrs(tag) {
  const m = IMG.exec(tag.trim());
  if (!m) return null;
  let alt;
  let src;
  for (const a of m[1].matchAll(ATTR)) {
    const key = a[1].toLowerCase();
    if (key === 'alt' && alt === undefined) alt = a[2] ?? a[3] ?? a[4] ?? '';
    else if (key === 'src' && src === undefined) src = a[2] ?? a[3] ?? a[4] ?? '';
  }
  return { alt, src };
}

/** The alt an html_inline <img> in a token marked IMG_ALT shows, entities decoded by `decode` and spaces folded, else ''. */
export function imgAltShown(node, decode) {
  const img = node.tok[IMG_ALT] === true ? imgAttrs(str(node.tok.content)) : null;
  return img ? decode(img.alt ?? '').replace(/\s+/g, ' ').trim() : '';
}

/**
 * An html_inline <img> as an image node, as markdown-it gives ![alt](src): its alt the first alt
 * attribute, as a browser shows it (imgAltShown); its src the first src, entities decoded (the
 * image's kept shape refuses an unsafe one, from-markdown-inline.js inlineNode). An <img> whose alt
 * is missing or blank shows no text in a browser: null, and the tag reads as before (dropped).
 */
function htmlImg(node, decode) {
  const shown = imgAltShown(node, decode);
  if (shown === '') return null;
  const src = decode(imgAttrs(str(node.tok.content)).src ?? '').trim();
  const tok = { content: '', attrGet: (key) => (key === 'src' ? src : null), [BROWSER_ALT]: shown };
  return { type: 'image', tok, children: [] };
}

/**
 * One inline run's nodes, with each paired tag and the nodes between taken into one node
 * { type, tok, children }, as tree() gives a Markdown mark; a link's tok gives its href, entities
 * decoded by `decode`. An <img> with alt text outside raw text, in a token marked IMG_ALT, is an
 * image node (htmlImg). `skip` is rawTag. Iterative; the nodes as given when no tag pairs and no
 * <img> reads.
 */
export function pairTags(nodes, skip, decode) {
  const closeAt = new Map(); // where each paired open is → where its close is
  const open = []; // the opens not yet closed, in order
  const byName = new Map(); // each name's opens; one no longer in `open` is dropped when met
  const images = new Map(); // where each <img> read is → its image node
  let skipping = null;
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i].type !== 'html_inline') continue;
    const was = skipping;
    skipping = skip(nodes[i], skipping);
    const image = was || skipping ? null : htmlImg(nodes[i], decode);
    if (image) images.set(i, image);
    const tag = was || skipping ? null : markTag(nodes[i]);
    if (!tag) continue;
    if (!byName.has(tag.name)) byName.set(tag.name, []);
    const mine = byName.get(tag.name);
    if (!tag.close) {
      const entry = { at: i, pos: open.length };
      open.push(entry);
      mine.push(entry);
      continue;
    }
    while (mine.length && open[mine.at(-1).pos] !== mine.at(-1)) mine.pop();
    const entry = mine.pop();
    if (!entry) continue;
    closeAt.set(entry.at, i);
    open.length = entry.pos; // the opens inside it, never closed, stay as today
  }
  if (!closeAt.size) return images.size ? nodes.map((n, i) => images.get(i) ?? n) : nodes;
  const root = { children: [] };
  const stack = [root];
  for (let i = 0; i < nodes.length; i++) {
    if (closeAt.has(i)) {
      const { name, href, title } = markTag(nodes[i]);
      const url = href === undefined ? '' : decode(href);
      const tip = title === undefined ? '' : decode(title);
      const tok = { content: '', attrGet: (key) => (key === 'href' ? url : key === 'title' ? tip : null) };
      const node = { type: MARKS[name], tok, children: [], end: closeAt.get(i) };
      stack.at(-1).children.push(node);
      stack.push(node);
    } else if (stack.at(-1).end === i) stack.pop();
    else stack.at(-1).children.push(images.get(i) ?? nodes[i]);
  }
  return root.children;
}
