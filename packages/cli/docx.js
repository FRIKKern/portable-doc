// SPDX-License-Identifier: Apache-2.0
// A doc as a Word document: a minimal Office Open XML package packed with zip.js. Headings use Word's
// own Title and Heading1 to Heading6 styles, so its navigation pane and contents list work; lists use
// numbering.xml; a link keeps only an http, https or mailto address; local png, jpeg and gif images are embedded.

import fs from 'node:fs';
import path from 'node:path';
import { toPlainText } from '@portable-doc/text';
import { fileImageSize } from './image-size.js';
import { isRelative, target } from './commands/links.js';
import { zip } from './zip.js';

const MAX_DEPTH = 64;
const MAX_WIDTH = 600; // px: the text width of an A4 page with 1 inch margins
const EMU = 9525; // per px at 96 dpi
const MEDIA = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif' };
const LIST_TYPES = new Set(['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'ordered-list', 'numbered_list']);
const HEADINGS = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };

const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const asList = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
// XML text: escaped, and the control characters XML 1.0 cannot hold dropped.
const esc = (s) => str(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f￾￿]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const body = (b) => (Array.isArray(b.content) && b.content.length ? b.content : str(b.text));
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');

/** `href` cleaned when it is an http, https or mailto address, else null. */
export function safeHref(href) {
  const t = str(href).replace(/[\x00-\x1f\x7f]/g, '').trim();
  return /^(?:https?|mailto):/i.test(t) ? t : null;
}

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** The doc (blocks, or { title, blocks }) as the bytes of a .docx; images resolve from `base`. { bytes, notes }: notes name images left out. */
export function toDocx(doc, { base = process.cwd() } = {}) {
  const rels = []; // [{ id, type, target, external }]
  const media = new Map(); // file on disk -> { id, name, data }
  const lists = []; // [{ ordered, level, start }], numId = index + 1
  const notes = [];
  let drawings = 0;
  const rel = (type, targetPath, external) => {
    const id = `rId${rels.length + 3}`;
    rels.push({ id, type, target: targetPath, external });
    return id;
  };
  const links = new Map();
  const linkId = (href) => links.get(href) ?? (links.set(href, rel('hyperlink', href, true)), links.get(href));

  const run = (text, m) => {
    const props = [m.code ? '<w:rStyle w:val="CodeChar"/>' : m.href ? '<w:rStyle w:val="Hyperlink"/>' : '', m.bold ? '<w:b/>' : '', m.italic ? '<w:i/>' : '', m.strike ? '<w:strike/>' : '', m.underline ? '<w:u w:val="single"/>' : ''].join('');
    const parts = str(text).split(/\r\n?|\n/).map((line) => line.split('\t').map((t) => (t ? `<w:t xml:space="preserve">${esc(t)}</w:t>` : '')).join('<w:tab/>'));
    return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${parts.join('<w:br/>')}</w:r>`;
  };

  // Inline nodes as runs; runs under one link are wrapped in a w:hyperlink to its relationship.
  function inline(nodes, m = {}, depth = 0) {
    if (depth >= MAX_DEPTH) return '';
    if (typeof nodes === 'string' || typeof nodes === 'number') return wrap(str(nodes), m);
    if (Array.isArray(nodes)) return nodes.map((n) => inline(n, m, depth + 1)).join('');
    if (!isMap(nodes)) return '';
    const n = nodes;
    const kids = (extra) => inline(asList(n.children).length ? n.children : asList(n.content), { ...m, ...extra }, depth + 1);
    switch (str(n.type)) {
      case 'text': {
        const own = { ...m };
        let text = str(n.value ?? n.text);
        for (const mark of asList(n.marks)) {
          const name = markName(mark);
          if (name === 'bold' || name === 'strong') own.bold = true;
          else if (name === 'italic' || name === 'em') own.italic = true;
          else if (name === 'underline') own.underline = true;
          else if (name === 'strike' || name === 's' || name === 'strikethrough') own.strike = true;
          else if (name === 'code') own.code = true;
          else if (name === 'link' && !own.href) own.href = safeHref(markAttr(mark, 'href'));
          else if (name === 'tag') text = `#${markAttr(mark, 'name')}`;
          else if (name === 'wikilink') text = markAttr(mark, 'alias') || text;
        }
        return wrap(text, own);
      }
      case 'strong': case 'bold': return kids({ bold: true });
      case 'em': case 'italic': return kids({ italic: true });
      case 'underline': return kids({ underline: true });
      case 'strike': case 's': case 'strikethrough': return kids({ strike: true });
      case 'code': return wrap(str(n.value ?? n.text), { ...m, code: true });
      case 'link': return kids(m.href ? {} : { href: safeHref(n.href) });
      case 'tag': return wrap(`#${str(n.name)}`, m);
      case 'hardBreak': case 'break': return '<w:r><w:br/></w:r>';
      default: return asList(n.children).length || Array.isArray(n.content) ? kids({}) : wrap(str(n.text ?? n.value), m);
    }
  }
  const wrap = (text, m) => (text === '' ? '' : m.href ? `<w:hyperlink r:id="${linkId(m.href)}">${run(text, m)}</w:hyperlink>` : run(text, m));

  const para = (runs, style, extra = '') => `<w:p>${style || extra ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${extra}</w:pPr>` : ''}${runs}</w:p>`;

  function list(b, depth, level, ordered) {
    const numId = lists.push({ ordered, level, start: ordered && Number.isInteger(b.start) && b.start >= 0 ? b.start : 1 });
    const num = `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${numId}"/></w:numPr>`;
    return asList(b.items).map((item) => {
      const head = isMap(item) ? body(item) : item;
      const kids = isMap(item) ? asList(item.children).filter((c) => isMap(c) && typeof c.type === 'string') : [];
      return para(inline(head), 'ListParagraph', num) + kids.map((c) => block(c, depth + 1, Math.min(level + 1, 8))).join('');
    }).join('');
  }

  function table(b) {
    const cells = (row) => (isMap(row) && Array.isArray(row.cells) ? row.cells : Array.isArray(row) ? row : []);
    const cellInline = (c) => (isMap(c) && typeof c.text === 'string' ? c.text : isMap(c) && Array.isArray(c.content) ? c.content : c);
    let head = asList(b.head);
    let rows = asList(b.rows);
    if (!head.length && rows.length && isMap(rows[0]) && rows[0].header === true) [head, rows] = [cells(rows[0]), rows.slice(1)];
    const all = [...(head.length ? [head] : []), ...rows.map(cells)];
    const width = Math.max(0, ...all.map((r) => r.length));
    if (!width) return '';
    const tr = (row, isHead) => {
      const tcs = Array.from({ length: width }, (_, i) => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${para(inline(cellInline(row[i]), isHead ? { bold: true } : {}), '')}</w:tc>`);
      return `<w:tr>${isHead ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${tcs.join('')}</w:tr>`;
    };
    const grid = `<w:tblGrid>${'<w:gridCol/>'.repeat(width)}</w:tblGrid>`;
    return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/></w:tblPr>${grid}${head.length ? tr(head, true) : ''}${rows.map((r) => tr(cells(r), false)).join('')}</w:tbl>`;
  }

  // A local png, jpeg or gif embedded at its width and height (read from the file when the block has none),
  // no wider than the page; any other image is its alt text, linked when its address is http or https.
  function image(b) {
    const src = str(b.src);
    const alt = str(b.alt);
    const fallback = () => {
      const href = /^https?:/i.test(src.trim()) ? safeHref(src) : null;
      const words = alt || src;
      return words ? para(wrap(words, href ? { href } : {}), '') : '';
    };
    if (!isRelative(src)) return fallback();
    const at = path.resolve(base, target(src));
    const type = MEDIA[path.extname(at).toLowerCase()];
    if (!type) return notes.push(`image ${src} is not png, jpeg or gif; its alt text is written instead`), fallback();
    let data;
    let size;
    try {
      data = media.get(at)?.data ?? fs.readFileSync(at);
      const given = [b.width, b.height].every((v) => Number.isInteger(v) && v > 0);
      size = given ? { width: b.width, height: b.height } : fileImageSize(at);
    } catch {
      return notes.push(`image ${src} is not there; its alt text is written instead`), fallback();
    }
    if (!size) return notes.push(`image ${src} has no width and height to read; its alt text is written instead`), fallback();
    if (!media.has(at)) {
      const name = `image${media.size + 1}${path.extname(at).toLowerCase()}`;
      media.set(at, { id: rel('image', `media/${name}`, false), name, data });
    }
    const entry = media.get(at);
    const scale = Math.min(1, MAX_WIDTH / size.width);
    const cx = Math.round(size.width * scale) * EMU;
    const cy = Math.round(size.height * scale) * EMU;
    const id = ++drawings;
    const pic = `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="${entry.name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${entry.id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`;
    const graphic = `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">${pic}</a:graphicData></a:graphic>`;
    return para(`<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Picture ${id}" descr="${esc(alt)}"/>${graphic}</wp:inline></w:drawing></w:r>`, '');
  }

  // A block Word has no form for: its plain text, a paragraph per blank-line-parted run.
  const plain = (b) => toPlainText([b]).split(/\n{2,}/).map((t) => t.replace(/^\n+|\n+$/g, '')).filter(Boolean).map((t) => para(run(t, {}), '')).join('');

  function block(b, depth = 0, level = 0) {
    if (!isMap(b) || depth >= MAX_DEPTH) return '';
    const type = str(b.type);
    const heading = type === 'heading' ? Number(b.level) : Object.hasOwn(HEADINGS, type) ? HEADINGS[type] : undefined;
    if (heading !== undefined) {
      const runs = inline(body(b));
      return runs ? para(runs, `Heading${Number.isInteger(heading) && heading >= 1 && heading <= 6 ? heading : 2}`) : '';
    }
    if (LIST_TYPES.has(type)) return list(b, depth, level, b.ordered === true || type === 'ordered-list' || type === 'numbered_list');
    switch (type) {
      case 'paragraph': {
        const runs = inline(body(b));
        return runs ? para(runs, '') : '';
      }
      case 'quote': case 'blockquote': case 'pullquote': {
        const runs = inline(body(b));
        return runs ? para(runs, 'Quote') : '';
      }
      case 'callout': {
        const title = run(str(b.title).trim() || str(b.tone) || 'Note', { bold: true });
        const runs = inline(body(b));
        return para(title, 'Quote') + (runs ? para(runs, 'Quote') : '') + asList(isMap(b.slots) ? b.slots.body : []).map((c) => block(c, depth + 1)).join('');
      }
      case 'code': {
        const v = b.value ?? b.code;
        const source = (Array.isArray(v) ? v.map((n) => (typeof n === 'string' ? n : isMap(n) ? str(n.value ?? n.text) : '')).join('') : str(v)).replace(/\n+$/, '');
        return source.trim() ? para(run(source, {}), 'Code') : '';
      }
      case 'divider': return para('', '', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr>');
      case 'image': return image(b);
      case 'figure': return (typeof b.src === 'string' ? image(b) : block(b.child, depth + 1)) + (str(b.caption) ? para(run(b.caption, {}), 'Caption') : '');
      case 'table': return table(b);
      default: return plain(b);
    }
  }

  const blocks = Array.isArray(doc) ? doc : isMap(doc) ? asList(doc.blocks) : [];
  const title = isMap(doc) && typeof doc.title === 'string' && doc.title.trim() ? para(run(doc.title.trim(), {}), 'Title') : '';
  const content = title + blocks.map((b) => block(b)).join('');
  const sect = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>';
  const document = `${HEAD}<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${content}${sect}</w:body></w:document>`;
  const documentRels = `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${REL}/numbering" Target="numbering.xml"/>${rels.map((r) => `<Relationship Id="${r.id}" Type="${REL}/${r.type}" Target="${esc(r.target)}"${r.external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
  const bytes = zip([
    { name: '[Content_Types].xml', data: CONTENT_TYPES },
    { name: '_rels/.rels', data: ROOT_RELS },
    { name: 'word/document.xml', data: document },
    { name: 'word/_rels/document.xml.rels', data: documentRels },
    { name: 'word/styles.xml', data: STYLES },
    { name: 'word/numbering.xml', data: numbering(lists) },
    ...[...media.values()].map((m) => ({ name: `word/media/${m.name}`, data: m.data })),
  ]);
  return { bytes, notes };
}

const CONTENT_TYPES = `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`;
const ROOT_RELS = `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`;

const style = (id, name, { type = 'paragraph', next = 'Normal', pPr = '', rPr = '', extra = '' } = {}) =>
  `<w:style w:type="${type}" w:styleId="${id}"><w:name w:val="${name}"/>${type === 'paragraph' && id !== 'Normal' ? '<w:basedOn w:val="Normal"/>' : ''}${type === 'paragraph' && next ? `<w:next w:val="${next}"/>` : ''}<w:qFormat/>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}${extra}</w:style>`;
const MONO = '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>';
const SIZES = [32, 28, 26, 24, 22, 22];
const STYLES = `${HEAD}<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>${[
  `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>`,
  style('Title', 'Title', { pPr: '<w:spacing w:after="240"/>', rPr: '<w:sz w:val="48"/>' }),
  ...SIZES.map((sz, i) => style(`Heading${i + 1}`, `heading ${i + 1}`, { pPr: `<w:keepNext/><w:spacing w:before="${i < 2 ? 360 : 240}" w:after="80"/><w:outlineLvl w:val="${i}"/>`, rPr: `<w:b/>${i === 5 ? '<w:i/>' : ''}<w:sz w:val="${sz}"/>` })),
  style('ListParagraph', 'List Paragraph', { pPr: '<w:spacing w:after="40"/><w:contextualSpacing/>' }),
  style('Quote', 'Quote', { pPr: '<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="1E5347"/></w:pBdr><w:ind w:left="360"/>', rPr: '<w:i/>' }),
  style('Code', 'Code', { pPr: '<w:shd w:val="clear" w:color="auto" w:fill="EAF1EE"/><w:spacing w:after="160" w:line="240" w:lineRule="auto"/>', rPr: `${MONO}<w:sz w:val="19"/>` }),
  style('Caption', 'caption', { rPr: '<w:i/><w:sz w:val="18"/>' }),
  style('CodeChar', 'Code Char', { type: 'character', rPr: `${MONO}<w:shd w:val="clear" w:color="auto" w:fill="EAF1EE"/>` }),
  style('Hyperlink', 'Hyperlink', { type: 'character', rPr: '<w:color w:val="0563C1"/><w:u w:val="single"/>' }),
  `<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`).join('')}</w:tblBorders><w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>`,
].join('')}</w:styles>`;

// Two lists of nine levels, bullets and decimal; each list in the doc is its own w:num, so numbering restarts
// for it, at its start, on its level.
const BULLETS = ['•', '◦', '▪'];
function numbering(lists) {
  const levels = (ordered) => Array.from({ length: 9 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${ordered ? 'decimal' : 'bullet'}"/><w:lvlText w:val="${ordered ? `%${i + 1}.` : BULLETS[i % 3]}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join('');
  const abstract = [false, true].map((ordered, id) => `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/>${levels(ordered)}</w:abstractNum>`).join('');
  const nums = lists.map((l, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${l.ordered ? 1 : 0}"/><w:lvlOverride w:ilvl="${l.level}"><w:startOverride w:val="${l.start}"/></w:lvlOverride></w:num>`).join('');
  return `${HEAD}<w:numbering xmlns:w="${W}">${abstract}${nums}</w:numbering>`;
}
