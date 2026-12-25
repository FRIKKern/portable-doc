// SPDX-License-Identifier: Apache-2.0
// A doc as an OpenDocument Text file (.odt) for LibreOffice and other ODF readers: headings as text:h at their outline
// level, lists (and checklists) as text:list, tables with a header row, safe links, footnotes as text:note at their
// [n] markers, local and data: png, jpeg and gif images packed in under Pictures/, callouts and quotes in the
// Quotations style, code in the Code style. `render --format odt` writes it; zip.js packs the parts, with no clock.

import fs from 'node:fs';
import path from 'node:path';
import { toPlainText } from '@portable-doc/text';
import { MAX_DEPTH } from '@portable-doc/validate';
import { isRelative, target } from './commands/links.js';
import { DATA_IMAGE, MEDIA, esc } from './docx.js';
import { fileImageSize } from './image-file.js';
import { imageSize } from './image-size.js';
import { pageLang } from './page-lang.js';
import { zip } from './zip.js';

const XML = '<?xml version="1.0" encoding="UTF-8"?>\n';
const MIME = 'application/vnd.oasis.opendocument.text';
const ODF = 'urn:oasis:names:tc:opendocument:xmlns';
const NS = [['office', 'office'], ['style', 'style'], ['text', 'text'], ['table', 'table'], ['draw', 'drawing'], ['fo', 'xsl-fo-compatible'], ['svg', 'svg-compatible'], ['meta', 'meta']]
  .map(([prefix, name]) => `xmlns:${prefix}="${ODF}:${name}:1.0"`)
  .concat(['xmlns:xlink="http://www.w3.org/1999/xlink"', 'xmlns:dc="http://purl.org/dc/elements/1.1/"'])
  .join(' ');
const LIST_TYPES = ['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'ordered-list', 'numbered_list'];
// A4 with 2 cm margins: an image wider than the 17 cm of text is scaled down to fit; 96 pixels to the inch.
const TEXT_CM = 17;
const CM_PER_PX = 2.54 / 96;

const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const asList = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const pick = (...values) => values.map(str).find((v) => v.trim()) ?? '';
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
// An address kept as a link: http, https or mailto only.
const safeHref = (href) => {
  const t = str(href).replace(/[\x00-\x1f\x7f]/g, '').trim();
  return /^(?:https?|mailto):/i.test(t) ? t : null;
};
const bodyOf = (b) => (Array.isArray(b.content) && b.content.length ? b.content : str(b.text));
// Text as ODF holds it: escaped, a line break and a tab as elements, and runs of spaces kept as text:s.
const chars = (s) =>
  s.split(/\r\n?|\n/).map((line) => line.split('\t').map((t) => esc(t).replace(/^ +| {2,}/g, (sp, at) => (at === 0 ? `<text:s text:c="${sp.length}"/>` : ` <text:s text:c="${sp.length - 1}"/>`))).join('<text:tab/>')).join('<text:line-break/>');
// The text with its line ends at the close cut off, in one walk back from the end: /\n+$/ tries again from every
// newline of a long run that something follows, a square in the run's length.
const trimEndNewlines = (s) => {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return s.slice(0, end);
};
const p = (style, inner) => (inner ? `<text:p text:style-name="${style}">${inner}</text:p>` : '');
const cm = (n) => `${n.toFixed(3)}cm`;

/**
 * The doc as .odt bytes. `base` is the folder a local image is read from (never a file outside it); with
 * `files: false` no file is read. A web image is never fetched: its alt text is linked to it. Gives { data, notes }:
 * notes, one line each, name each image left out and why.
 */
export function toOdt(doc, { base = '.', files = true } = {}) {
  const notes = [];
  const media = []; // [{ name, type, data }]
  const mediaOf = new Map();
  const blocks = Array.isArray(doc) ? doc : isMap(doc) ? asList(doc.blocks) : [];
  // The doc's notes: the first footnote block's, each placed as a text:note at its first [n] marker.
  const notesBlock = blocks.find((b) => isMap(b) && b.type === 'footnote');
  const said = notesBlock ? asList(notesBlock.notes).map((n) => (isMap(n) ? str(n.text) : '')) : [];
  const placed = new Set();
  let frames = 0;
  let tables = 0;

  function run(text, m) {
    if (!text) return '';
    // A marker in code is the code's own: a[1] is no footnote.
    const body = (m.code ? [text] : text.split(/(\[\d+\])/)).map((part, i) => {
      const n = i % 2 ? Number(part.slice(1, -1)) : 0;
      if (!(n >= 1 && said[n - 1] && !placed.has(n))) return chars(part);
      placed.add(n);
      return `<text:note text:id="ftn${n}" text:note-class="footnote"><text:note-citation>${n}</text:note-citation><text:note-body>${p('Footnote', chars(said[n - 1]))}</text:note-body></text:note>`;
    }).join('');
    if (!body) return '';
    const wrapped = [[m.code, 'Source_20_Text'], [m.strike, 'Strike'], [m.italic, 'Emphasis'], [m.bold, 'Strong']].reduce((out, [on, style]) => (on ? `<text:span text:style-name="${style}">${out}</text:span>` : out), body);
    return m.href ? `<text:a xlink:type="simple" xlink:href="${esc(m.href)}" text:style-name="Internet_20_link">${wrapped}</text:a>` : wrapped;
  }

  function inline(nodes, m = {}, depth = 0) {
    if (depth >= MAX_DEPTH) return '';
    if (typeof nodes === 'string' || typeof nodes === 'number') return run(str(nodes), m);
    if (Array.isArray(nodes)) return nodes.map((n) => inline(n, m, depth + 1)).join('');
    if (!isMap(nodes)) return '';
    const n = nodes;
    const kids = (extra) => inline(asList(n.children).length ? n.children : asList(n.content), { ...m, ...extra }, depth + 1);
    switch (str(n.type)) {
      case 'text': {
        const own = { ...m };
        // A piece that is only a space is the space between two words, so it is read as it is, never passed over.
        let text = str(n.value) || str(n.text);
        for (const mark of asList(n.marks)) {
          const name = markName(mark);
          if (name === 'bold' || name === 'strong') own.bold = true;
          else if (name === 'italic' || name === 'em') own.italic = true;
          else if (name === 'strike' || name === 's' || name === 'strikethrough') own.strike = true;
          else if (name === 'code') own.code = true;
          else if (name === 'link' && !own.href) own.href = safeHref(markAttr(mark, 'href'));
          else if (name === 'tag') text = `#${markAttr(mark, 'name')}`;
          else if (name === 'wikilink') text = markAttr(mark, 'alias') || text;
        }
        return run(text, own);
      }
      case 'strong': case 'bold': return kids({ bold: true });
      case 'em': case 'italic': return kids({ italic: true });
      case 'strike': case 's': case 'strikethrough': return kids({ strike: true });
      case 'code': {
        const text = str(n.value) || str(n.text) || str(n.children);
        return text ? run(text, { ...m, code: true }) : kids({ code: true });
      }
      case 'link': return kids(m.href ? {} : { href: safeHref(n.href) });
      case 'tag': return run(`#${str(n.name)}`, m);
      case 'hardBreak': case 'break': return '<text:line-break/>';
      default: return asList(n.children).length || Array.isArray(n.content) ? kids({}) : run(str(n.text ?? n.value), m);
    }
  }

  // A list's items, each its words and then its own blocks (a nested list inside the item); a checklist's box ☐ or ☒.
  function list(b, depth, ordered) {
    const start = ordered && Number.isInteger(b.start) && b.start > 1 ? b.start : 1;
    const items = asList(b.items).map((item, i) => {
      const box = b.task === true ? (isMap(item) && item.checked === true ? '☒ ' : '☐ ') : '';
      const head = p('List_20_Contents', run(box, {}) + inline(isMap(item) ? bodyOf(item) : item)) || '<text:p text:style-name="List_20_Contents"/>';
      const kids = isMap(item) ? asList(item.children).map((c) => block(c, depth + 1)).join('') : '';
      return `<text:list-item${i === 0 && start > 1 ? ` text:start-value="${start}"` : ''}>${head}${kids}</text:list-item>`;
    });
    return items.length ? `<text:list text:style-name="${ordered ? 'Numbers' : 'Bullets'}">${items.join('')}</text:list>` : '';
  }

  // A table's head and rows, read as the PowerPoint writer reads them; the head in table:table-header-rows.
  function table(b) {
    let head = asList(b.head).length ? b.head : asList(b.header);
    let rows = asList(b.rows);
    const keys = asList(b.columns).map((c) => (isMap(c) ? str(c.key) : ''));
    const cellsOf = (row) => (isMap(row) && Array.isArray(row.cells) ? row.cells : Array.isArray(row) ? row : isMap(row) && keys.some(Boolean) ? keys.map((k) => (k ? row[k] : '')) : []);
    if (!head.length && rows.length && (b.header === true || (isMap(rows[0]) && rows[0].header === true))) [head, rows] = [cellsOf(rows[0]), rows.slice(1)];
    if (!head.length && asList(b.columns).length) head = asList(b.columns).map((c) => (isMap(c) ? pick(c.text, c.label, c.key) : c));
    const cols = rows.reduce((n, r) => Math.max(n, cellsOf(r).length), head.length);
    if (cols === 0) return '';
    const cell = (c, bold) => `<table:table-cell table:style-name="Cell" office:value-type="string">${p('Table_20_Contents', inline(isMap(c) && typeof c.text === 'string' ? c.text : isMap(c) && Array.isArray(c.content) ? c.content : c, { bold })) || '<text:p text:style-name="Table_20_Contents"/>'}</table:table-cell>`;
    const tr = (cells, bold) => `<table:table-row>${Array.from({ length: cols }, (_, i) => cell(cells[i] ?? '', bold)).join('')}</table:table-row>`;
    const top = head.length ? `<table:table-header-rows>${tr(head, true)}</table:table-header-rows>` : '';
    return `<table:table table:name="Table${++tables}"><table:table-column table:number-columns-repeated="${cols}"/>${top}${rows.map((r) => tr(cellsOf(r), false)).join('')}</table:table>`;
  }

  // A local or data: png, jpeg or gif packed in under Pictures/ at its size, scaled to fit; else its alt text, a web
  // image's linked to its address, with a note saying why.
  function image(b) {
    const src = str(b.src).trim();
    const alt = str(b.alt);
    const inData = DATA_IMAGE.exec(src);
    const left = (why) => {
      notes.push(`image ${inData ? 'data:' : src} ${why}; its alt text is written`);
      const href = inData ? null : safeHref(src);
      return p('Standard', run(alt || (href ? src : ''), href ? { href } : {}));
    };
    let key = src;
    let size;
    let read;
    if (inData) {
      const bytes = Buffer.from(inData[1], 'base64');
      [size, read] = [imageSize(bytes), () => bytes];
    } else if (!isRelative(src)) return left('is not a local file, and nothing is fetched');
    else if (!files) return left('is a local file, and no file is read here');
    else {
      try {
        const root = fs.realpathSync(path.resolve(base));
        key = fs.realpathSync(path.resolve(root, target(src)));
        const inside = path.relative(root, key);
        if (inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) return left("is outside the doc's folder, and is not read");
        [size, read] = [fileImageSize(key), () => fs.readFileSync(key)];
      } catch {
        return left('is not there');
      }
    }
    if (!size || !MEDIA[size.type] || !(size.width > 0 && size.height > 0)) return left('is not a png, jpeg or gif');
    if (!mediaOf.has(key)) mediaOf.set(key, `Pictures/image${media.push({ name: `Pictures/image${media.length + 1}.${size.type}`, type: size.type, data: read() })}.${size.type}`);
    const scale = Math.min(1, TEXT_CM / (size.width * CM_PER_PX));
    const [w, h] = [size.width * CM_PER_PX * scale, size.height * CM_PER_PX * scale];
    const n = ++frames;
    const desc = alt ? `<svg:desc>${chars(alt)}</svg:desc>` : '';
    return p('Standard', `<draw:frame draw:name="Image${n}" text:anchor-type="as-char" svg:width="${cm(w)}" svg:height="${cm(h)}" draw:z-index="0"><draw:image xlink:href="${mediaOf.get(key)}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>${desc}</draw:frame>`);
  }

  // Any block with no ODF form of its own: its plain text, a paragraph for each run of lines.
  const plain = (b) => toPlainText([b]).split(/\n{2,}/).filter((t) => t.trim() !== '').map((t) => p('Standard', run(t, {}))).join('');

  function block(b, depth = 0) {
    if (!isMap(b) || depth >= MAX_DEPTH) return '';
    const type = str(b.type);
    const kids = (children) => asList(children).map((c) => block(c, depth + 1)).join('');
    if (type === 'heading' || /^h[1-6]$/.test(type)) {
      const raw = type === 'heading' ? (typeof b.level === 'string' && /^\d+$/.test(b.level) ? Number(b.level) : b.level) : Number(type[1]);
      const level = Number.isInteger(raw) && raw >= 1 && raw <= 6 ? raw : 2;
      const words = inline(bodyOf(b));
      return words && `<text:h text:style-name="Heading_20_${level}" text:outline-level="${level}">${words}</text:h>`;
    }
    if (LIST_TYPES.includes(type)) return list(b, depth, b.ordered === true || type === 'ordered-list' || type === 'numbered_list');
    let out = '';
    switch (type) {
      case 'paragraph': out = p('Standard', inline(bodyOf(b))); break;
      case 'quote': case 'blockquote': case 'pullquote': {
        const cite = pick(b.cite, b.attribution).trim();
        out = p('Quotations', inline(bodyOf(b)) + (cite ? run(`\n— ${cite}`, {}) : ''));
        break;
      }
      case 'callout': {
        const label = str(b.title).trim() || str(b.tone).replace(/^./, (c) => c.toUpperCase()) || 'Note';
        const words = inline(bodyOf(b));
        out = p('Quotations', run(label, { bold: true }) + (words && `<text:line-break/>${words}`)) + kids(isMap(b.slots) ? b.slots.body : []);
        break;
      }
      case 'code': out = p('Code', run(trimEndNewlines(pick(b.value, b.code, b.content, b.text)), { code: true })); break;
      case 'divider': return '<text:p text:style-name="Rule"/>';
      case 'image': out = str(b.src).trim() ? image(b) : p('Standard', run(str(b.alt), {})); break;
      case 'figure': out = block(b.child, depth + 1) + p('Caption', run(str(b.caption), {})); break;
      case 'table': out = table(b); break;
      // The notes placed at their markers are gone from here; one no marker placed is a numbered paragraph.
      case 'footnote': if (b === notesBlock) return said.map((t, i) => (t && !placed.has(i + 1) ? p('Footnote', chars(`[${i + 1}] ${t}`)) : '')).join(''); break;
      default: break;
    }
    return out || plain(b);
  }

  const named = isMap(doc) && typeof doc.title === 'string' ? doc.title.trim() : '';
  // The title is shown once: not as a Title line too when the first block is a heading that says it.
  const sayIt = !(isMap(blocks[0]) && /^(heading|h[1-6])$/.test(str(blocks[0].type)) && toPlainText([blocks[0]]).trim() === named);
  // The footnote block is written last, so it knows which of its notes a marker placed.
  const body = blocks.map((b) => (b === notesBlock ? null : block(b)));
  const text = (named && sayIt ? p('Title', chars(named)) : '') + body.map((x, i) => x ?? block(blocks[i])).join('');
  const content = `${XML}<office:document-content ${NS} office:version="1.3"><office:automatic-styles><style:style style:name="Cell" style:family="table-cell"><style:table-cell-properties fo:border="0.5pt solid #a0a0a0" fo:padding="0.1cm"/></style:style></office:automatic-styles><office:body><office:text>${text}</office:text></office:body></office:document-content>`;

  // The doc's own title, author and date, and no clock: the same doc packs to the same bytes.
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const author = (Array.isArray(meta.author) ? meta.author.map(str) : [str(meta.author)]).map((a) => a.trim()).filter(Boolean).join(', ');
  const date = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(str(meta.date).trim()) ? str(meta.date).trim() : '';
  const { lang } = pageLang(doc);
  const metaXml = `${XML}<office:document-meta ${NS} office:version="1.3"><office:meta><meta:generator>portable-doc</meta:generator>${named ? `<dc:title>${esc(named)}</dc:title>` : ''}${author ? `<dc:creator>${esc(author)}</dc:creator><meta:initial-creator>${esc(author)}</meta:initial-creator>` : ''}${date ? `<dc:date>${date.includes('T') ? date : `${date}T00:00:00`}</dc:date>` : ''}${lang ? `<dc:language>${esc(lang)}</dc:language>` : ''}</office:meta></office:document-meta>`;
  const file = (name, type) => `<manifest:file-entry manifest:full-path="${name}" manifest:media-type="${type}"/>`;
  const manifest = `${XML}<manifest:manifest xmlns:manifest="${ODF}:manifest:1.0" manifest:version="1.3"><manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="${MIME}"/>${file('content.xml', 'text/xml')}${file('styles.xml', 'text/xml')}${file('meta.xml', 'text/xml')}${media.map((m) => file(m.name, MEDIA[m.type])).join('')}</manifest:manifest>`;
  const entries = [
    // An ODF reader knows the file by this first entry, stored, not deflated.
    { name: 'mimetype', data: MIME, store: true },
    { name: 'META-INF/manifest.xml', data: manifest },
    { name: 'content.xml', data: content },
    { name: 'styles.xml', data: STYLES },
    { name: 'meta.xml', data: metaXml },
    ...media.map((m) => ({ name: m.name, data: m.data, store: true })),
  ];
  return { data: zip(entries), notes };
}

const paraStyle = (name, display, props, parent = 'Standard') =>
  `<style:style style:name="${name}" style:display-name="${display}" style:family="paragraph" style:parent-style-name="${parent}" style:next-style-name="Standard">${props}</style:style>`;
const textStyle = (name, display, props) => `<style:style style:name="${name}" style:display-name="${display}" style:family="text"><style:text-properties ${props}/></style:style>`;
const MONO = 'style:font-name="Liberation Mono" fo:font-family="\'Liberation Mono\'" style:font-family-generic="modern" style:font-pitch="fixed"';
const TIERS = Array.from({ length: 10 }, (_, i) => i + 1);
const indent = (l) => `<style:list-level-properties text:list-level-position-and-space-mode="label-alignment"><style:list-level-label-alignment text:label-followed-by="listtab" text:list-tab-stop-position="${cm(0.635 * l)}" fo:text-indent="-0.635cm" fo:margin-left="${cm(0.635 * l)}"/></style:list-level-properties>`;
const STYLES = `${XML}<office:document-styles ${NS} office:version="1.3"><office:font-face-decls><style:font-face style:name="Liberation Mono" svg:font-family="'Liberation Mono'" style:font-family-generic="modern" style:font-pitch="fixed"/></office:font-face-decls><office:styles>\
<style:default-style style:family="paragraph"><style:paragraph-properties fo:margin-top="0cm" fo:margin-bottom="0.21cm"/><style:text-properties fo:font-size="11pt"/></style:default-style>\
<style:style style:name="Standard" style:family="paragraph" style:class="text"/>\
${paraStyle('Title', 'Title', '<style:paragraph-properties fo:margin-bottom="0.42cm"/><style:text-properties fo:font-size="28pt"/>')}\
${paraStyle('Heading', 'Heading', '<style:paragraph-properties fo:margin-top="0.42cm" fo:keep-with-next="always"/><style:text-properties fo:font-weight="bold"/>')}\
${[20, 16, 14, 13, 12, 11].map((pt, i) => paraStyle(`Heading_20_${i + 1}`, `Heading ${i + 1}`, `<style:text-properties fo:font-size="${pt}pt"/>`, 'Heading').replace('style:family="paragraph"', `style:family="paragraph" style:default-outline-level="${i + 1}"`)).join('')}\
${paraStyle('Quotations', 'Quotations', '<style:paragraph-properties fo:margin-left="1cm" fo:margin-right="1cm"/><style:text-properties fo:font-style="italic" fo:color="#404040"/>')}\
${paraStyle('Code', 'Code', `<style:paragraph-properties fo:background-color="#f2f2f2" fo:padding="0.1cm"/><style:text-properties ${MONO} fo:font-size="10pt"/>`)}\
${paraStyle('Caption', 'Caption', '<style:text-properties fo:font-style="italic" fo:font-size="9pt" fo:color="#595959"/>')}\
${paraStyle('Footnote', 'Footnote', '<style:text-properties fo:font-size="10pt"/>')}\
${paraStyle('List_20_Contents', 'List Contents', '<style:paragraph-properties fo:margin-bottom="0.07cm"/>')}\
${paraStyle('Table_20_Contents', 'Table Contents', '<style:paragraph-properties fo:margin-bottom="0cm"/>')}\
${paraStyle('Rule', 'Horizontal Line', '<style:paragraph-properties fo:border-bottom="0.5pt solid #a0a0a0"/>')}\
${textStyle('Strong', 'Strong Emphasis', 'fo:font-weight="bold"')}${textStyle('Emphasis', 'Emphasis', 'fo:font-style="italic"')}\
${textStyle('Strike', 'Strike', 'style:text-line-through-style="solid"')}${textStyle('Source_20_Text', 'Source Text', MONO)}\
${textStyle('Internet_20_link', 'Internet link', 'fo:color="#0563c1" style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"')}\
<text:list-style style:name="Bullets" style:display-name="Bullets">${TIERS.map((l) => `<text:list-level-style-bullet text:level="${l}" text:bullet-char="${['•', '◦', '▪'][(l - 1) % 3]}">${indent(l)}</text:list-level-style-bullet>`).join('')}</text:list-style>\
<text:list-style style:name="Numbers" style:display-name="Numbers">${TIERS.map((l) => `<text:list-level-style-number text:level="${l}" style:num-suffix="." style:num-format="1">${indent(l)}</text:list-level-style-number>`).join('')}</text:list-style>\
</office:styles><office:automatic-styles><style:page-layout style:name="Page"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin-top="2cm" fo:margin-bottom="2cm" fo:margin-left="2cm" fo:margin-right="2cm"/></style:page-layout></office:automatic-styles>\
<office:master-styles><style:master-page style:name="Standard" style:page-layout-name="Page"/></office:master-styles></office:document-styles>`;
