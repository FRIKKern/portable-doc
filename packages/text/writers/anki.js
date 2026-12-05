// SPDX-License-Identifier: Apache-2.0
// render --format anki: a doc as flashcards, an Anki import file. Its row of the render formats
// (formats.js); this file is the whole of it. Header lines name the tab separator, HTML fields and the
// note type, deck and tags columns; then one card a row: Front, Back, Section (the heading path), Note
// type, Deck, Tags. Cards come from a definition list's items (a bold term over its definition), from a
// heading that ends in "?" (its blocks up to the next heading are the answer) and from a paragraph with
// highlighted words (a Cloze card, each highlighted run {{c1::…}}, {{c2::…}}). Other blocks make no card.
// Every word of the doc goes through esc: HTML-escaped, its braces too, so only this writer's own {{c1::
// opens a cloze, and a tab or line break never ends a field or a row. Nothing is fetched or read.
import { toPlainText } from '../index.js';
import { codeSource, body, LIST_TYPES } from '../blocks-prose.js';
import { codeValue, inlineText, leafValue } from '../inline.js';
import { itemContent, listChildren } from '../confluence.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, safeUrl, str } from '../util.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '{': '&#123;', '}': '&#125;', '#': '&#35;', '\t': ' ' };
/** Doc text as an Anki HTML field shows it as written: one line, a break as <br>. */
const esc = (s) => str(s).replace(/[&<>"'{}#\t]/g, (c) => ESC[c]).replace(/\r\n?|\n/g, '<br>');
// An address in an attribute: quotes and braces encoded, no break.
const attr = (u) => u.replace(/[\s"'<>{}]/g, (c) => encodeURIComponent(c)).replace(/&/g, '&amp;');
// A deck name or tag is no HTML field: only what would end a column or a row goes.
const plain = (s) => str(s).replace(/\s+/g, ' ').trim();

const HEADER = ['#separator:tab', '#html:true', '#notetype column:4', '#deck column:5', '#tags column:6'];
const NO_CARDS = '# No cards: Anki cards come from definition lists (a bold term over its definition), headings that end in "?" and paragraphs with highlighted words';

const MARK = { bold: 'b', strong: 'b', italic: 'i', em: 'i', code: 'code', link: 'a', highlight: 'hl', mark: 'hl' };
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const hrefOf = (x) => (isMap(x) ? (isMap(x.attrs) ? x.attrs.href : undefined) ?? x.href : undefined);

/** Inline nodes as leaves, each { text, marks: Set of b i code hl, href? }, a code node marked code. */
function leaves(nodes, marks = new Set(), href = null, depth = 0, out = []) {
  if (depth > MAX_DEPTH) return out.push({ text: TOO_DEEP, marks, href }), out;
  if (typeof nodes === 'string' || typeof nodes === 'number') return out.push({ text: str(nodes), marks, href }), out;
  if (Array.isArray(nodes)) {
    for (const n of nodes) leaves(n, marks, href, depth + 1, out);
    return out;
  }
  if (!isMap(nodes)) return out;
  const type = str(nodes.type);
  const own = new Set(marks);
  let to = href;
  for (const m of asList(nodes.marks)) {
    const k = MARK[markName(m)];
    if (k === 'a') to = to ?? safeUrl(hrefOf(m));
    else if (k) own.add(k);
  }
  if (type === 'code') return out.push({ text: codeValue(nodes), marks: own.add('code'), href: to }), out;
  if (type === 'text') return out.push({ text: leafValue(nodes), marks: own, href: to }), out;
  const k = MARK[type];
  if (k === 'a') to = to ?? safeUrl(hrefOf(nodes));
  else if (k) own.add(k);
  const kids = asList(nodes.children).length ? nodes.children : nodes.content;
  if (k && Array.isArray(kids)) return leaves(kids, own, to, depth + 1, out);
  return out.push({ text: inlineText(nodes), marks: own, href: to }), out;
}

/** A leaf as HTML: <code>, <b>, <i> and <a> about its escaped text. */
function leafHtml({ text, marks, href }) {
  let h = esc(text);
  if (h === '') return '';
  for (const [k, tag] of [['code', 'code'], ['b', 'b'], ['i', 'i']]) if (marks.has(k)) h = `<${tag}>${h}</${tag}>`;
  return href ? `<a href="${attr(href)}">${h}</a>` : h;
}
const inlineHtml = (nodes) => leaves(nodes).map(leafHtml).join('');

/** A paragraph's inline body with each highlighted run as its cloze, {{c1::…}} on; null with none. */
function cloze(nodes) {
  let n = 0;
  let out = '';
  let open = false;
  for (const leaf of leaves(nodes)) {
    const hl = leaf.marks.has('hl');
    if (hl && !open) out += `{{c${++n}::`;
    if (!hl && open) out += '}}';
    open = hl;
    out += leafHtml(leaf);
  }
  return n ? out + (open ? '}}' : '') : null;
}

const isList = (b) => isMap(b) && LIST_TYPES.includes(str(b.type));
/** A block as HTML for a Back field: a paragraph, a list as <ul>, code as <pre>, an image or table its alt or caption, else its plain text. */
function blockHtml(b, depth = 0) {
  if (!isMap(b)) return '';
  if (depth > MAX_DEPTH) return `<p>${esc(TOO_DEEP)}</p>`;
  const type = str(b.type);
  if (type === 'paragraph') return wrap('p', inlineHtml(body(b)));
  if (isList(b)) {
    const items = asList(b.items).map((it) => `<li>${inlineHtml(itemContent(it))}${listChildren(it).map((k) => blockHtml(k, depth + 1)).join('')}</li>`);
    return items.length ? `<${b.ordered === true ? 'ol' : 'ul'}>${items.join('')}</${b.ordered === true ? 'ol' : 'ul'}>` : '';
  }
  if (type === 'code') return wrap('pre', esc(codeSource(b).replace(/\n+$/, '')));
  if (type === 'image') return wrap('p', esc(plain(b.alt) || plain(b.caption)));
  if (type === 'table') return wrap('p', esc(plain(inlineText(b.caption))));
  if (type === 'figure') return wrap('p', esc(plain(inlineText(b.caption)) || (isMap(b.child) ? plain(b.child.alt) : '')));
  return wrap('p', esc(toPlainText([b]).trim()));
}
const wrap = (tag, h) => (h === '' ? '' : `<${tag}>${h}</${tag}>`);

// A definition list: every item a bold term over at least one paragraph, as importers write one.
const termOf = (it) => {
  const ls = leaves(itemContent(it)).filter((l) => l.text.trim() !== '');
  return ls.length && ls.every((l) => l.marks.has('b')) && listChildren(it).length ? ls.map((l) => l.text).join('').trim() : null;
};
const isDefinitions = (b) => isList(b) && b.ordered !== true && b.task !== true && asList(b.items).length > 0 && asList(b.items).every((it) => termOf(it) !== null);

const levelOf = (b) => {
  const n = Number(b.level);
  return Number.isInteger(n) && n >= 1 && n <= 6 ? n : 2;
};

/** The doc's cards, each [front, back, section, note type], in the doc's order. */
function cards(blocks) {
  const out = [];
  const path = [];
  const section = () => esc(path.map((p) => p.text).join(' › '));
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!isMap(b)) continue;
    if (str(b.type) === 'heading') {
      const text = inlineText(body(b)).replace(/\s+/g, ' ').trim();
      const level = levelOf(b);
      while (path.length && path.at(-1).level >= level) path.pop();
      if (text.endsWith('?')) {
        // The answer: the blocks under the question, up to the next heading.
        let j = i + 1;
        while (j < blocks.length && !(isMap(blocks[j]) && str(blocks[j].type) === 'heading')) j++;
        const back = blocks.slice(i + 1, j).map((k) => blockHtml(k)).join('');
        if (back !== '') out.push([inlineHtml(body(b)), back, section(), 'Basic']);
        i = j - 1;
      }
      if (text !== '') path.push({ level, text });
    } else if (isDefinitions(b)) {
      for (const it of asList(b.items)) out.push([esc(termOf(it)), listChildren(it).map((k) => blockHtml(k)).join(''), section(), 'Basic']);
    } else if (str(b.type) === 'paragraph') {
      const text = cloze(body(b));
      if (text !== null) out.push([text, '', section(), 'Cloze']);
    }
  }
  return out;
}

/** The doc as an Anki import file: the header, then a card a row; with no cards, the header and a notice. */
function toAnki(doc, o = {}) {
  const blocks = Array.isArray(doc) ? doc : isMap(doc) ? asList(doc.blocks) : [];
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const deck = plain(meta.title) || (isMap(doc) ? plain(doc.title) : '') || plain(meta.slug) || (isMap(doc) ? plain(doc.slug) : '') || plain(o.name) || 'Default';
  const tags = (Array.isArray(meta.tags) ? meta.tags : str(meta.tags).split(',')).map((t) => plain(t).replace(/ /g, '_')).filter(Boolean).join(' ');
  const rows = cards(blocks).map(([front, back, section, type]) => [front, back, section, type, deck, tags].join('\t'));
  return `${[...HEADER, ...(rows.length ? rows : [NO_CARDS])].join('\n')}\n`;
}

export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet.
    name: 'anki', writer: '@portable-doc/text toAnki', about: 'flashcards as an Anki import file: definition lists, question headings and highlighted words', key: 'anki', ending: 'txt', mcp: true, options: [], flags: [],
    write: (doc, o = {}) => toAnki(doc, { name: o.name }),
  },
};
