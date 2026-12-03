// SPDX-License-Identifier: Apache-2.0
// toOpml: a doc as an OPML 2.0 outline, for an outliner (Workflowy, Dynalist, OmniOutliner).
//   title, meta.date            <head><title> and <dateCreated> (an ISO date as RFC 822, in UTC)
//   heading                     an <outline text>; the blocks after it, up to a heading of its level
//                               or higher, are its children, so sections nest by level
//   list item                   an outline; its nested lists and blocks its children; in a checklist
//                               _status="checked" or "unchecked"
//   paragraph                   the _note of the outline above it, when that has no children yet;
//                               else, or at the top with none above it, an outline of its own
//   words that are one link     the words in text, the address in url, type="link"
//   footnote                    an outline "[n] its words" for each note
//   any other block             an outline of its plain words, as toPlainText writes them
// Each field is read as the plain-text writer reads it, so the word test holds this writer to the
// same words. Every value from the doc is escaped for an XML attribute or element (& < > " and a
// tab or line break as a character reference); characters XML 1.0 cannot hold are left out.
// Nothing is fetched and no file is read.

import { renderInline } from './inline.js';
import { LIST_TYPES, body } from './blocks-prose.js';
import { itemContent, listChildren } from './confluence.js';
import { levelOf } from './section.js';
import { MAX_DEPTH, TOO_DEEP, asList, isMap, safeUrl, str } from './util.js';
import { toPlainText } from './index.js';

const REF = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\t': '&#9;', '\n': '&#10;', '\r': '&#13;' };
/** A value as XML attribute or element text: & < > " and tab, line feed and return as references; no character XML 1.0 forbids. */
const esc = (s) =>
  str(s)
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
    .replace(/[&<>"\t\n\r]/g, (c) => REF[c]);
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();

/** The address of inline words that are one link and nothing else, when it is a safe one; else null. */
function loneLink(nodes) {
  const parts = asList(nodes).filter((n) => !(isMap(n) && n.type === 'text' && str(n.value).trim() === '' && !asList(n.marks).length));
  const [n] = parts;
  if (parts.length !== 1 || !isMap(n)) return null;
  if (n.type === 'link') return safeUrl(str(n.href));
  const mark = n.type === 'text' ? asList(n.marks).find((m) => isMap(m) && m.type === 'link') : null;
  return mark ? safeUrl(str((isMap(mark.attrs) ? mark.attrs.href : undefined) ?? mark.href)) : null;
}

/** An outline of inline words: as a link when they are one. */
function line(nodes) {
  const url = loneLink(nodes);
  const text = renderInline(nodes, false, { oneLine: true, bare: url !== null });
  return url === null ? { text, kids: [] } : { text, url, kids: [] };
}

/**
 * The outlines of some blocks at `depth`; `parent` is the outline they sit under, if any, whose note
 * a first paragraph becomes. A heading opens a section that holds the blocks after it.
 */
function outlines(list, depth, parent = null) {
  const out = [];
  if (depth >= MAX_DEPTH) return asList(list).length ? [{ text: TOO_DEEP, kids: [] }] : out;
  const open = [];
  const here = () => (open.length ? open.at(-1).node.kids : out);
  for (const b of asList(list)) {
    if (!isMap(b)) continue;
    try {
      const type = str(b.type);
      // h4 to h6 are no block type: they are written as an unknown block, as the plain-text writer does.
      if (/^(?:heading|h[1-3])$/.test(type)) {
        const level = levelOf(b);
        while (open.length && open.at(-1).level >= level) open.pop();
        const node = line(body(b));
        here().push(node);
        open.push({ level, node });
      } else if (type === 'paragraph' && loneLink(body(b)) === null) {
        const text = renderInline(body(b), false);
        if (text === '') continue;
        const above = here().at(-1) ?? open.at(-1)?.node ?? parent;
        if (above && !above.kids.length) above.note = above.note ? `${above.note}\n\n${text}` : text;
        else here().push({ text, kids: [] });
      } else if (type === 'paragraph') here().push(line(body(b)));
      else if (LIST_TYPES.includes(type) && Array.isArray(b.items)) {
        for (const it of b.items) {
          const node = line(itemContent(it));
          if (b.task === true) node.checked = isMap(it) && it.checked === true;
          node.kids = outlines(listChildren(it), depth + 1, node);
          here().push(node);
        }
      } else if (type === 'footnote') {
        asList(b.notes).forEach((note, i) => {
          const text = isMap(note) ? oneLine(str(note.text)) : '';
          if (text !== '') here().push({ text: `[${i + 1}] ${text}`, kids: [] });
        });
      } else here().push({ text: toPlainText([b]).trim(), kids: [] });
    } catch {
      // A block no writer can read is left out, as the other writers leave it.
    }
  }
  return out;
}

/** One outline element and its children, `pad` spaces in. */
function write(node, pad, lines) {
  const attrs = [
    ` text="${esc(node.text)}"`,
    node.url ? ` type="link" url="${esc(node.url)}"` : '',
    node.checked === undefined ? '' : ` _status="${node.checked ? 'checked' : 'unchecked'}"`,
    node.note ? ` _note="${esc(node.note)}"` : '',
  ].join('');
  if (!node.kids.length) {
    lines.push(`${pad}<outline${attrs}/>`);
    return;
  }
  lines.push(`${pad}<outline${attrs}>`);
  for (const kid of node.kids) write(kid, `${pad}  `, lines);
  lines.push(`${pad}</outline>`);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** meta.date as OPML's RFC 822 date when it is an ISO date (YYYY-MM-DD, any time after it read as UTC), else as written. */
function rfc822(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(date);
  const d = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
  if (!d || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) return date;
  return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()]}, ${m[3]} ${MONTHS[d.getUTCMonth()]} ${m[1]} 00:00:00 GMT`;
}

/**
 * The doc (or its blocks) as an OPML 2.0 file: <head> with the doc's title and meta.date, <body>
 * with an outline for each block as the rules above give. Never fetches or reads a file.
 */
export function toOpml(doc) {
  const blocks = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const title = isMap(doc) ? oneLine(str(doc.title)) : '';
  const date = isMap(doc) && isMap(doc.meta) ? oneLine(str(doc.meta.date)) : '';
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<opml version="2.0">', '  <head>'];
  if (title) lines.push(`    <title>${esc(title)}</title>`);
  if (date) lines.push(`    <dateCreated>${esc(rfc822(date))}</dateCreated>`);
  lines.push('  </head>', '  <body>');
  for (const node of outlines(blocks, 0)) write(node, '    ', lines);
  lines.push('  </body>', '</opml>');
  return `${lines.join('\n')}\n`;
}
