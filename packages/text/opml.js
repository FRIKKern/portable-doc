// SPDX-License-Identifier: Apache-2.0
// toOpml: a PortableDoc document as an OPML 2.0 outline, for outliners (Workflowy, Dynalist,
// OmniOutliner, Logseq). The doc's title and meta.date are the head's <title> and <dateCreated>.
// Each heading is an <outline> holding the outlines of the blocks under it, sections nesting by
// level; each list item is an outline, its nested lists inside it; a checklist item carries
// _status="checked" or "unchecked". A paragraph right under a heading is that heading's _note,
// paragraphs parted by a blank line; anywhere else it is its own outline. A heading with nothing under
// it but notes, or nothing at all, carries _heading="true", as an outline with no children otherwise
// reads as a list item, its note run into its words. An outline whose words
// hold one link has them in text and the address in url, with type="link"; with more, each
// address stays in text, as plain text writes it. Code, tables and any other block are an outline
// of their plain text (toPlainText), with an equation kept as its TeX, so the word test
// (writers-keep-words.test.mjs) holds this writer to plain text's words. Every attribute value is
// XML-escaped; nothing is fetched or read. fromOpml (opml-import.js) reads it back.
// An outline's text is inline HTML to Workflowy, Dynalist and fromOpml, so in it a < that would open
// a tag is written as &lt; and an & that would start a reference as &amp;, before the XML escape:
// "use <div>" reads back as those words, not "use" with a tag dropped.

import { LIST_TYPES, body } from './blocks-prose.js';
import { heldText, itemContent, listChildren } from './confluence.js';
import { renderInline } from './inline.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, nonblank, str } from './util.js';

// What XML 1.0 cannot hold (control characters, a lone surrogate) is the replacement character.
const NOT_XML = /[\x00-\x08\x0b\x0c\x0e-\x1f￾￿]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\n': '&#10;' };
/** Text escaped for an XML attribute in double quotes; a line break as &#10;, which a parser keeps. */
const esc = (s) => str(s).replace(NOT_XML, '�').replace(/[&<>"\n]/g, (c) => ESC[c]);
// White space as XML has it (space, tab, CR, LF): a no-break space is a word character, never folded or trimmed.
const oneLine = (s) => s.replace(/[ \t\n\r]+/g, ' ').replace(/^ | $/g, '');
/** An outline's words as the inline HTML its text attribute holds: only a tag-like < and a reference-like & escaped. */
const asHtml = (s) => s.replace(/<(?=\/?[A-Za-z])|&(?=[A-Za-z#][A-Za-z0-9]{1,31};)/g, (c) => (c === '<' ? '&lt;' : '&amp;'));

/** Inline content as an outline's { text, url }: the url when its words hold exactly one link. */
function said(content) {
  const urls = [];
  // Plain text numbers each address it would write after a link's words: those are the links. Each
  // address's number is kept by address, so many links are counted in linear time: urls.indexOf
  // looked through every address so far at each link, which took time square in their number.
  const numbers = new Map();
  const ref = (url) => {
    if (!numbers.has(url)) numbers.set(url, urls.push(url));
    return numbers.get(url);
  };
  const counted = renderInline(content, false, { oneLine: true, ref });
  if (urls.length === 0) return { text: oneLine(counted), url: '' };
  const text = oneLine(renderInline(content, false, { oneLine: true }));
  if (urls.length > 1) return { text, url: '' };
  // One link: its words alone, the address in url (a link with no words keeps its address in text too).
  return { text: oneLine(renderInline(content, false, { oneLine: true, bare: true })) || text, url: urls[0] };
}

const outline = ({ text, url = '' }, extra = {}) => ({ text, url, status: '', note: '', kids: [], ...extra });
// A paragraph's words for a note: its lines as plain text writes them, each one line.
const noteText = (b) => renderInline(body(b), false).split(/\n[ \t]*\n[ \t\n\r]*/).map(oneLine).filter(Boolean).join('\n\n');

const LEVELS = { heading: undefined, h1: 1, h2: 2, h3: 3 };
function levelOf(b) {
  const n = LEVELS[b.type] ?? (typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level);
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}
const PROSE = new Set(['paragraph', 'ingress', 'eyebrow']);

// Each item an outline, its nested lists and blocks one level down inside it.
function list(b, c) {
  return asList(b.items).map((item) => {
    const status = b.task === true ? (isMap(item) && item.checked === true ? 'checked' : 'unchecked') : '';
    return outline(said(itemContent(item)), { status, kids: blocks(listChildren(item), c) });
  });
}

// Each note its own outline, "n. words", as plain text numbers them.
const footnote = (b) =>
  asList(b.notes)
    .map((note, i) => [i + 1, isMap(note) ? oneLine(str(note.text)) : ''])
    .filter(([, t]) => t !== '')
    .map(([n, t]) => outline({ text: `${n}. ${t}` }));

// Any other block: one outline of its plain text, an equation in it kept as its TeX.
function fallback(b) {
  const text = oneLine(heldText(b, (s) => s, (tex) => tex));
  return text === '' ? [] : [outline({ text })];
}

function block(b, c) {
  if (!isMap(b)) return [];
  if (c.depth >= MAX_DEPTH) return [outline({ text: TOO_DEEP })];
  const type = str(b.type);
  try {
    if (Object.hasOwn(LEVELS, type) || PROSE.has(type)) {
      const o = said(body(b));
      return o.text === '' ? [] : [outline(o)];
    }
    if (LIST_TYPES.includes(type)) return list(b, c);
    if (type === 'footnote') return footnote(b);
    if (type === 'divider') return [];
    return fallback(b);
  } catch {
    return [];
  }
}

/** Blocks one level below the context's, as outlines. */
const blocks = (all, c) => asList(all).flatMap((b) => block(b, { ...c, depth: c.depth + 1 }));

/** The top-level blocks: each heading an outline holding what follows it, up to a heading of its level or above. */
function sections(all) {
  const root = outline({ text: '' });
  const open = [{ level: 0, node: root, fresh: false }];
  const c = { depth: 0 };
  for (const b of all) {
    const here = open.at(-1);
    const type = isMap(b) ? str(b.type) : '';
    const head = Object.hasOwn(LEVELS, type) ? said(body(b)) : null;
    if (head && head.text !== '') {
      const level = levelOf(b);
      while (open.at(-1).level >= level) open.pop();
      const node = outline(head, { heading: true });
      open.at(-1).node.kids.push(node);
      open.at(-1).fresh = false;
      open.push({ level, node, fresh: true });
      continue;
    }
    if (here.fresh && PROSE.has(type)) {
      const note = noteText(b);
      if (note !== '') here.node.note = here.node.note ? `${here.node.note}\n\n${note}` : note;
      continue;
    }
    const outs = block(b, c);
    if (outs.length) {
      for (const o of outs) here.node.kids.push(o);
      here.fresh = false;
    }
  }
  return root.kids;
}

/** An outline and those inside it, as lines indented by depth. */
function write(o, depth, out) {
  const attrs = [`text="${esc(asHtml(o.text))}"`];
  if (o.url) attrs.push('type="link"', `url="${esc(o.url)}"`);
  if (o.status) attrs.push(`_status="${o.status}"`);
  if (o.heading && !o.kids.length) attrs.push('_heading="true"');
  if (o.note) attrs.push(`_note="${esc(o.note)}"`);
  const pad = '  '.repeat(depth);
  if (!o.kids.length) return void out.push(`${pad}<outline ${attrs.join(' ')}/>`);
  out.push(`${pad}<outline ${attrs.join(' ')}>`);
  for (const k of o.kids) write(k, depth + 1, out);
  out.push(`${pad}</outline>`);
}

/**
 * The document as an OPML 2.0 outline: <head> with the doc's <title> and meta.date as
 * <dateCreated>, then the blocks as nested <outline>s in <body>.
 */
export function toOpml(doc) {
  const all = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const title = isMap(doc) ? oneLine(nonblank(doc.title)) : '';
  const date = isMap(doc) && isMap(doc.meta) ? oneLine(nonblank(doc.meta.date)) : '';
  const out = ['<?xml version="1.0" encoding="UTF-8"?>', '<opml version="2.0">', '  <head>'];
  if (title) out.push(`    <title>${esc(title)}</title>`);
  if (date) out.push(`    <dateCreated>${esc(date)}</dateCreated>`);
  out.push('  </head>', '  <body>');
  for (const o of sections(all)) write(o, 2, out);
  out.push('  </body>', '</opml>');
  return `${out.join('\n')}\n`;
}
