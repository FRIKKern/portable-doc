// SPDX-License-Identifier: Apache-2.0
// render --format anki: a doc's flashcards as the text file Anki imports as a deck. Its row of the render
// formats (formats.js); this file is the whole of it. The header lines name the tab separator, HTML
// fields and the note type, deck and tags columns; then a row a card: Front, Back, Section (the heading
// path, joined with " › "), Note type, Deck, Tags. A card is each item of a definition list (a bold
// term over its definition: Basic, the term as Front), each heading that ends in "?" (Basic, the
// blocks under it up to the next heading as Back), and each paragraph with a highlight (Cloze, each
// highlighted run {{c1::…}}, {{c2::…}} in order). The deck is the doc's title, else its slug; the tags
// are meta.tags, spaces as underscores; both are plain text, as Anki reads them. Fields are HTML: <b>
// <i> <code>, <a>, <ul>, <pre>; an image or a table keeps its alt or caption words. Every word of a
// field goes through esc, so < > & " ' and { } stay text (only this writer's own {{c1:: opens a cloze)
// and a tab or a line break never ends a row.
// Other blocks make no card and are left out: render-only, since the writers-keep tests hold the
// registry's writers to every word, and a deck keeps only its cards. Nothing is fetched or read.
import { toPlainText } from '../index.js';
import { LIST_TYPES, body, codeSource } from '../blocks-prose.js';
import { itemContent, listChildren } from '../confluence.js';
import { codeValue, inlineText, leafValue, objectText, unknownRun } from '../inline.js';
import { MAX_DEPTH, asList, isMap, nonblank, safeUrl, str } from '../util.js';

const HTML = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '{': '&#123;', '}': '&#125;' };
/** Doc text as field HTML: on one line, HTML's signs and Anki's cloze braces as entities. */
const esc = (s) => str(s).replace(/[\t\n\r\v\f\u2028\u2029]+/g, ' ').replace(/[&<>"'{}]/g, (c) => HTML[c]);
const clean = (s) => str(s).replace(/\s+/g, ' ').trim();
// The deck and tags columns are plain text, not field HTML: Anki takes them as written, so an entity
// there would stay in the deck's or tag's name. One holding a " is a quoted CSV field, as Anki's own
// export writes it, so its quote is never read as the start of one.
const plain = (s) => (s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s);

const HEADER = ['#separator:tab', '#html:true', '#notetype column:4', '#deck column:5', '#tags column:6'];
const NO_CARDS = '# No cards in this doc. Cards come from definition lists (a bold term over its definition), headings that end in ? and paragraphs with highlights';

const typeOf = (b) => (isMap(b) ? str(b.type) : '');
const levelOf = (b) => {
  const n = Number(b.level ?? { h1: 1, h2: 2, h3: 3 }[b.type]);
  return Number.isInteger(n) && n >= 1 && n <= 6 ? n : 2;
};
const isHeading = (b) => ['heading', 'h1', 'h2', 'h3'].includes(typeOf(b));

const TAGS = { bold: 'b', strong: 'b', italic: 'i', em: 'i', underline: 'u', u: 'u', strike: 's', s: 's', strikethrough: 's', sup: 'sup', superscript: 'sup', sub: 'sub', subscript: 'sub' };
const LIT = new Set(['highlight', 'mark']);
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const wrap = (tag, s) => (s === '' ? s : `<${tag}>${s}</${tag}>`);
const anchor = (href, words) => {
  const url = safeUrl(href);
  return url === null ? words : `<a href="${esc(url)}">${words || esc(url)}</a>`;
};
// A cloze holds its run's HTML; a "::" in it would start Anki's hint, so its second colon is an entity.
const cloze = (c, s) => (c && s !== '' ? `{{c${++c.n}::${s.replace(/::/g, ':&#58;')}}}` : s);

/** Inline content as field HTML; with c, each highlighted run is the next cloze. */
function inline(nodes, c = null, depth = 0) {
  if (depth > MAX_DEPTH) return '';
  if (typeof nodes === 'string' || typeof nodes === 'number') return esc(nodes);
  if (Array.isArray(nodes)) return nodes.map((n) => inline(n, c, depth + 1)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const type = str(n.type);
  const kids = () => inline(asList(n.children), c, depth + 1);
  if (Object.hasOwn(TAGS, type)) return wrap(TAGS[type], kids());
  if (LIT.has(type)) return cloze(c, kids());
  switch (type) {
    case 'text': {
      let out = esc(leafValue(n));
      let lit = false;
      for (const m of asList(n.marks)) {
        const name = markName(m);
        if (name === 'code') out = wrap('code', out);
        else if (Object.hasOwn(TAGS, name)) out = wrap(TAGS[name], out);
        else if (name === 'link') out = anchor(markAttr(m, 'href'), out);
        else if (LIT.has(name)) lit = true;
      }
      return lit ? cloze(c, out) : out;
    }
    case 'code': return wrap('code', esc(codeValue(n)));
    case 'link': return anchor(n.href, kids());
    case 'hardBreak': case 'break': return '<br>';
    default: {
      const run = unknownRun(n);
      return run ? inline(run, c, depth + 1) : esc(objectText(n));
    }
  }
}

/** A list as <ul> or <ol>, the blocks under an item inside its <li>. */
function list(b, depth) {
  const items = asList(b.items).map((it) => `<li>${[inline(itemContent(it)), ...listChildren(it).map((k) => block(k, depth + 1))].join('')}</li>`);
  return items.length ? wrap(b.ordered === true ? 'ol' : 'ul', items.join('')) : '';
}

/** One block as field HTML: words in a <div>, lists, code in <pre>, an image or table by its alt or caption words. */
function block(b, depth = 0) {
  if (!isMap(b) || depth > MAX_DEPTH) return '';
  const type = typeOf(b);
  if (LIST_TYPES.includes(type)) return list(b, depth);
  if (type === 'code') return wrap('pre', codeSource(b).split(/\r\n?|\n/).map(esc).join('<br>'));
  if (type === 'paragraph' || isHeading(b)) return wrap('div', inline(body(b)));
  const words = type === 'image' ? nonblank(b.alt) || nonblank(b.caption) : type === 'table' ? nonblank(b.caption) || clean(toPlainText([b])) : clean(toPlainText([b]));
  return wrap('div', esc(words));
}

const BOLD = new Set(['bold', 'strong']);
/** True when every word of inline content is bold. */
function allBold(nodes, on = false, depth = 0) {
  if (depth > MAX_DEPTH) return false;
  if (typeof nodes === 'string') return on || nodes.trim() === '';
  if (Array.isArray(nodes)) return nodes.length > 0 && nodes.every((n) => allBold(n, on, depth + 1));
  if (!isMap(nodes)) return true;
  const bold = on || BOLD.has(str(nodes.type)) || asList(nodes.marks).some((m) => BOLD.has(markName(m)));
  if (Array.isArray(nodes.children) && str(nodes.type) !== 'text') return allBold(nodes.children, bold, depth + 1);
  return bold || inlineText(nodes).trim() === '';
}
const isDefinitions = (b) => LIST_TYPES.includes(typeOf(b)) && b.ordered !== true && b.task !== true && asList(b.items).length > 0
  && asList(b.items).every((it) => inlineText(itemContent(it)).trim() !== '' && allBold(itemContent(it)) && listChildren(it).length > 0);
// A term's words without its bold, which every term has: the Front is the term itself.
const term = (it) => esc(clean(inlineText(itemContent(it))));

/** The doc as Anki's import text: the header lines, then a row a card. */
function toAnki(doc) {
  const blocks = Array.isArray(doc) ? doc : isMap(doc) ? asList(doc.blocks) : [];
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const deck = plain(clean(isMap(doc) ? nonblank(doc.title) || nonblank(meta.title) || nonblank(doc.slug) || nonblank(meta.slug) : '') || 'Default');
  const tags = plain(asList(meta.tags).map((t) => clean(t).replace(/ /g, '_')).filter(Boolean).join(' '));
  const rows = [];
  const path = [];
  const card = (front, back, kind) => {
    if (front === '') return;
    const section = path.map((p) => p.text).join(' \u203a ');
    rows.push([front.replace(/^#/, '&#35;'), back, section, kind, deck, tags].join('\t'));
  };
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (isHeading(b)) {
      const words = clean(inlineText(body(b)));
      const level = levelOf(b);
      while (path.length && path.at(-1).level >= level) path.pop();
      if (words.endsWith('?')) {
        let end = i + 1;
        while (end < blocks.length && !isHeading(blocks[end])) end++;
        card(inline(body(b)).trim(), blocks.slice(i + 1, end).map((k) => block(k)).join(''), 'Basic');
        i = end - 1;
      }
      if (words !== '') path.push({ level, text: esc(words) });
    } else if (isDefinitions(b)) {
      for (const it of asList(b.items)) card(term(it), listChildren(it).map((k) => block(k)).join(''), 'Basic');
    } else if (typeOf(b) === 'paragraph') {
      const c = { n: 0 };
      const text = inline(body(b), c).trim();
      if (c.n > 0) card(text, '', 'Cloze');
    }
  }
  return `${[...HEADER, ...(rows.length ? rows : [NO_CARDS])].join('\n')}\n`;
}

export const writer = {
  order: 233,
  format: {
    // Not a playground tab yet.
    name: 'anki', writer: '@portable-doc/text toAnki', about: 'Anki flashcards to import as a deck: definition list items, headings that end in "?" and paragraphs with highlights as cloze cards', key: 'anki', ending: 'txt', mcp: true, options: [], flags: [],
    write: (doc) => toAnki(doc),
  },
};
