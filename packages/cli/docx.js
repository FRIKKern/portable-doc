// SPDX-License-Identifier: Apache-2.0
// render --format docx: a doc as a minimal Word (Office Open XML) package, packed with zip.js. Headings use
// Word's own Title and Heading1-6 styles, so its navigation pane and contents see them; lists number from
// numbering.xml; links keep only http, https and mailto; local png, jpeg and gif images are packed in.

import fs from 'node:fs';
import path from 'node:path';
import { toPlainText } from '@portable-doc/text';
import { MAX_DEPTH } from '@portable-doc/validate';
import { imageSize } from './image-size.js';
import { isRelative, target } from './commands/links.js';
import { zip } from './zip.js';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const PIC = 'http://schemas.openxmlformats.org/drawingml/2006/picture';
const WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
// XML 1.0 cannot hold most control characters, even escaped; they are dropped.
const esc = (s) => str(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f￾￿]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const webHref = (href, schemes = /^(?:https?|mailto):/i) => {
  const t = str(href).replace(/[\x00-\x1f\x7f]/g, '').trim();
  return schemes.test(t) ? t : null;
};
const LIST_TYPES = ['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'ordered-list', 'numbered_list'];
const MEDIA = { png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif' };
const EMU = 9525; // per pixel at 96 dpi
const MAX_WIDTH = 624; // 6.5 in, the text width of a Letter or A4 page with 1 in margins

/* ── inline ── */

const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');

function run(text, m) {
  const props = [m.href && '<w:rStyle w:val="Hyperlink"/>', m.code && !m.href && '<w:rStyle w:val="CodeChar"/>', m.bold && '<w:b/>', m.italic && '<w:i/>', m.strike && '<w:strike/>', m.underline && '<w:u w:val="single"/>'].filter(Boolean).join('');
  const parts = str(text).split(/\r\n?|\n/).map((t) => (t === '' ? '' : `<w:t xml:space="preserve">${esc(t)}</w:t>`));
  const xml = `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${parts.join('<w:br/>')}</w:r>`;
  return m.href && !m.inLink ? `<w:hyperlink r:id="${m.ctx.rel(m.href)}" w:history="1">${xml}</w:hyperlink>` : xml;
}

function inline(nodes, m, depth = 0) {
  if (depth >= MAX_DEPTH) return '';
  if (typeof nodes === 'string' || typeof nodes === 'number') return str(nodes) === '' ? '' : run(nodes, m);
  if (Array.isArray(nodes)) return nodes.map((n) => inline(n, m, depth + 1)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (extra) => inline(list(n.children).length ? n.children : list(n.content), { ...m, ...extra }, depth + 1);
  switch (str(n.type)) {
    case 'text': {
      const own = { ...m };
      let text = str(n.value ?? n.text);
      for (const mark of list(n.marks)) {
        const name = markName(mark);
        if (name === 'bold' || name === 'strong') own.bold = true;
        else if (name === 'italic' || name === 'em') own.italic = true;
        else if (name === 'underline') own.underline = true;
        else if (name === 'strike' || name === 's' || name === 'strikethrough') own.strike = true;
        else if (name === 'code') own.code = true;
        else if (name === 'link' && !own.href) own.href = webHref(markAttr(mark, 'href'));
        else if (name === 'tag') text = `#${markAttr(mark, 'name')}`;
        else if (name === 'wikilink') text = markAttr(mark, 'alias') || text;
      }
      return text === '' ? '' : run(text, own);
    }
    case 'strong': case 'bold': return kids({ bold: true });
    case 'em': case 'italic': return kids({ italic: true });
    case 'underline': return kids({ underline: true });
    case 'strike': case 's': case 'strikethrough': return kids({ strike: true });
    case 'code': return run(str(n.value ?? n.text), { ...m, code: true });
    case 'link': {
      const href = m.href ? null : webHref(n.href);
      if (!href) return kids({});
      const xml = kids({ href, inLink: true });
      return xml && `<w:hyperlink r:id="${m.ctx.rel(href)}" w:history="1">${xml}</w:hyperlink>`;
    }
    case 'tag': return run(`#${str(n.name)}`, m);
    case 'hardBreak': case 'break': return '<w:r><w:br/></w:r>';
    default: return list(n.children).length || Array.isArray(n.content) ? kids({}) : run(str(n.text ?? n.value), m);
  }
}

/* ── blocks ── */

const body = (b) => (Array.isArray(b.content) && b.content.length ? b.content : str(b.text));
const para = (runs, props = '') => `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${runs}</w:p>`;
const styled = (style, runs, more = '') => para(runs, `<w:pStyle w:val="${style}"/>${more}`);

function plain(b, ctx) {
  const text = toPlainText([b]).trim();
  return text === '' ? '' : text.split(/\n{2,}/).map((p) => para(run(p, { ctx }))).join('');
}

function listBlock(b, ctx, depth, level) {
  if (depth >= MAX_DEPTH) return '';
  const ordered = b.ordered === true || b.type === 'ordered-list' || b.type === 'numbered_list';
  const lvl = Math.min(level, 8);
  const numId = ordered ? ctx.numbered(lvl, Number.isInteger(b.start) && b.start >= 0 ? b.start : 1) : 1;
  return list(b.items).map((item) => {
    const head = Array.isArray(item) || typeof item === 'string' ? item : isMap(item) ? (Array.isArray(item.content) ? item.content : str(item.text ?? item.value)) : '';
    const kids = isMap(item) ? list(item.children).filter((c) => isMap(c) && typeof c.type === 'string') : [];
    const nested = kids.map((c) => (LIST_TYPES.includes(c.type) ? listBlock(c, ctx, depth + 1, level + 1) : block(c, ctx, depth + 1))).join('');
    return styled('ListParagraph', inline(head, { ctx }), `<w:numPr><w:ilvl w:val="${lvl}"/><w:numId w:val="${numId}"/></w:numPr>`) + nested;
  }).join('');
}

const cellsOf = (row) => (isMap(row) && Array.isArray(row.cells) ? row.cells : Array.isArray(row) ? row : []);
const cellBody = (c) => (isMap(c) && typeof c.text === 'string' ? c.text : isMap(c) && Array.isArray(c.content) ? c.content : c);

function table(b, ctx) {
  let head = list(b.head ?? b.header);
  let rows = list(b.rows);
  if (!head.length && rows.length && isMap(rows[0]) && rows[0].header === true) [head, rows] = [cellsOf(rows[0]), rows.slice(1)];
  const width = rows.reduce((w, r) => Math.max(w, cellsOf(r).length), head.length);
  if (!width) return '';
  const row = (cells, header) => {
    const tcs = Array.from({ length: width }, (_, i) => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${para(inline(cellBody(cells[i] ?? ''), { ctx, bold: header }))}</w:tc>`);
    return `<w:tr>${header ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${tcs.join('')}</w:tr>`;
  };
  const border = (side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`;
  const props = `<w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders></w:tblPr>`;
  const grid = `<w:tblGrid>${'<w:gridCol/>'.repeat(width)}</w:tblGrid>`;
  return `<w:tbl>${props}${grid}${head.length ? row(head, true) : ''}${rows.map((r) => row(cellsOf(r), false)).join('')}</w:tbl>${para('')}`;
}

function image(b, ctx) {
  const alt = str(b.alt);
  const src = str(b.src);
  const picture = isRelative(src) ? ctx.image(target(src)) : null;
  if (!picture) {
    const web = webHref(src, /^https?:/i);
    const words = alt || src;
    return words ? para(run(words, { ctx, href: web })) : '';
  }
  const given = (k) => (Number.isInteger(b[k]) && b[k] > 0 ? b[k] : null);
  let [w, h] = [given('width'), given('height')];
  if (w && !h) h = Math.round((w * picture.height) / picture.width);
  else if (h && !w) w = Math.round((h * picture.width) / picture.height);
  else if (!w) [w, h] = [picture.width, picture.height];
  if (w > MAX_WIDTH) [w, h] = [MAX_WIDTH, Math.max(1, Math.round((h * MAX_WIDTH) / w))];
  const id = ctx.drawing();
  const [cx, cy] = [w * EMU, h * EMU];
  const name = `Picture ${id}`;
  return para(`<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="${name}" descr="${esc(alt)}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="${PIC}"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="${name}" descr="${esc(alt)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${picture.rel}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`);
}

const HEADINGS = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };

function block(b, ctx, depth) {
  if (!isMap(b) || depth >= MAX_DEPTH) return '';
  const type = str(b.type);
  if (type === 'heading' || Object.hasOwn(HEADINGS, type)) {
    const n = Number(type === 'heading' ? b.level : HEADINGS[type]);
    const runs = inline(body(b), { ctx });
    return runs && styled(`Heading${Number.isInteger(n) && n >= 1 && n <= 6 ? n : 2}`, runs);
  }
  if (LIST_TYPES.includes(type)) return listBlock(b, ctx, depth, 0);
  switch (type) {
    case 'paragraph': case 'text': {
      const runs = inline(body(b), { ctx });
      return runs && para(runs);
    }
    case 'quote': case 'blockquote': case 'pullquote': {
      const cite = str(b.cite ?? b.attribution).trim();
      const runs = inline(body(b), { ctx }) + (cite ? `<w:r><w:br/></w:r>${run(`— ${cite}`, { ctx })}` : '');
      return runs && styled('Quote', runs);
    }
    case 'callout': {
      const title = str(b.title).trim() || str(b.tone).trim();
      const text = inline(body(b), { ctx });
      return (title ? para(run(title, { ctx, bold: true })) : '') + (text ? para(text) : '') + blocks(isMap(b.slots) ? b.slots.body : [], ctx, depth + 1);
    }
    case 'code': {
      const value = b.value ?? b.code;
      const source = (Array.isArray(value) ? value.map((n) => (isMap(n) ? str(n.value ?? n.text) : str(n))).join('') : str(value)).replace(/\n+$/, '');
      return source.trim() === '' ? '' : styled('Code', run(source, { ctx }));
    }
    case 'divider': return para('', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFBFBF"/></w:pBdr>');
    case 'image': return image(b, ctx);
    case 'figure': return block(b.child, ctx, depth + 1) + (str(b.caption) ? styled('Caption', run(b.caption, { ctx })) : '');
    case 'table': return table(b, ctx);
    default: return plain(b, ctx);
  }
}

const blocks = (bs, ctx, depth) => list(bs).map((b) => block(b, ctx, depth)).join('');

/* ── the package ── */

const LEVELS = (ordered) =>
  Array.from({ length: 9 }, (_, i) => {
    const text = ordered ? `%${i + 1}.` : ['•', '◦', '▪'][i % 3];
    return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${ordered ? ['decimal', 'lowerLetter', 'lowerRoman'][i % 3] : 'bullet'}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`;
  }).join('');

const heading = (n) =>
  `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${n <= 2 ? 360 : 240}" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${[0, 36, 32, 28, 26, 24, 22][n]}"/></w:rPr></w:style>`;

const STYLES = `${HEAD}<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>\
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>\
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="10"/><w:qFormat/><w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:sz w:val="56"/></w:rPr></w:style>\
${[1, 2, 3, 4, 5, 6].map(heading).join('')}\
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720" w:right="720"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>\
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:spacing w:after="160" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="20"/></w:rPr></w:style>\
<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:rPr><w:i/><w:sz w:val="18"/></w:rPr></w:style>\
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="40"/><w:contextualSpacing/></w:pPr></w:style>\
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>\
<w:style w:type="character" w:styleId="CodeChar"><w:name w:val="Code Char"/><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/></w:rPr></w:style>\
</w:styles>\n`;

/**
 * A doc (an array of blocks, or { title, blocks }) as the bytes of a .docx file, and its notes: one line for
 * each local image not packed (not there, or not png, jpeg or gif), which is written as its alt text instead.
 * Relative image paths are read from `base`.
 */
export function toDocx(doc, { base = '.' } = {}) {
  const rels = [];
  const media = [];
  const nums = [];
  const notes = [];
  const links = new Map();
  const pictures = new Map();
  let drawings = 0;
  const addRel = (type, target, external) => {
    const id = `rId${rels.length + 3}`;
    rels.push(`<Relationship Id="${id}" Type="${REL}/${type}" Target="${esc(target)}"${external ? ' TargetMode="External"' : ''}/>`);
    return id;
  };
  const ctx = {
    rel: (href) => links.get(href) ?? (links.set(href, addRel('hyperlink', href, true)), links.get(href)),
    // Each ordered list its own numbering instance, so it starts again, at its own start.
    numbered: (lvl, start) => (nums.push(`<w:num w:numId="${nums.length + 2}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="${lvl}"><w:startOverride w:val="${start}"/></w:lvlOverride></w:num>`), nums.length + 1),
    drawing: () => ++drawings,
    image(file) {
      const at = path.resolve(base, file);
      if (pictures.has(at)) return pictures.get(at);
      let data;
      try {
        data = fs.readFileSync(at);
      } catch {
        notes.push(`image ${file} is not there; written as its alt text`);
        return pictures.set(at, null), null;
      }
      const size = imageSize(data);
      if (!size || !MEDIA[size.type]) {
        notes.push(`image ${file} is not png, jpeg or gif; written as its alt text`);
        return pictures.set(at, null), null;
      }
      const name = `media/image-${media.length + 1}.${size.type}`;
      media.push({ name: `word/${name}`, data });
      const picture = { rel: addRel('image', name), width: size.width, height: size.height };
      return pictures.set(at, picture), picture;
    },
  };
  const isDoc = isMap(doc);
  const title = isDoc && typeof doc.title === 'string' ? doc.title.trim() : '';
  const content = (title ? styled('Title', run(title, { ctx })) : '') + blocks(Array.isArray(doc) ? doc : isDoc ? doc.blocks : [], ctx, 0);
  const page = '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>';
  const document = `${HEAD}<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="${WP}" xmlns:a="${A}" xmlns:pic="${PIC}"><w:body>${content}${page}</w:body></w:document>\n`;
  const numbering = `${HEAD}<w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${LEVELS(false)}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${LEVELS(true)}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${nums.join('')}</w:numbering>\n`;
  const docRels = `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${REL}/numbering" Target="numbering.xml"/>${rels.join('')}</Relationships>\n`;
  const types = `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${Object.entries(MEDIA).map(([ext, type]) => `<Default Extension="${ext}" ContentType="${type}"/>`).join('')}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>\n`;
  const root = `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>\n`;
  const data = zip([
    { name: '[Content_Types].xml', data: types },
    { name: '_rels/.rels', data: root },
    { name: 'word/document.xml', data: document },
    { name: 'word/_rels/document.xml.rels', data: docRels },
    { name: 'word/styles.xml', data: STYLES },
    { name: 'word/numbering.xml', data: numbering },
    ...media,
  ]);
  return { data, notes };
}
