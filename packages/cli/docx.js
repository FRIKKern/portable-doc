// SPDX-License-Identifier: Apache-2.0
// A doc as a Word document: a minimal Office Open XML package, zipped with zip.js. Headings take Word's own
// Title and Heading 1-6 styles (so its navigation pane and contents see them), lists its numbering, tables
// a repeated header row, links relationships (http, https, mailto only), local images embedded.

import { toPlainText } from '@portable-doc/text';
import { zip } from './zip.js';

const NS = {
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
  rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
};
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAX_DEPTH = 64;
const LIST_TYPES = ['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'ordered-list', 'numbered_list'];
const MEDIA = { png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif' };
const EMU = 9525; // one CSS pixel at 96 dpi
const PAGE_WIDTH = 624; // the text width of a Letter page with 1-inch margins, in pixels

const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const asList = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
// XML text: escaped, and the control characters XML 1.0 cannot hold dropped.
const esc = (s) => str(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f￾￿]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const webHref = (href) => {
  const t = str(href).replace(/[\x00-\x1f\x7f]/g, '').trim();
  return /^(?:https?|mailto):/i.test(t) ? t : null;
};
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markHref = (m) => (isMap(m) ? (isMap(m.attrs) ? m.attrs.href : undefined) ?? m.href : undefined);

/* ── runs ── */

function textRuns(text, m, ctx) {
  const rStyle = m.code ? 'CodeChar' : m.href ? 'Hyperlink' : '';
  const props = [rStyle && `<w:rStyle w:val="${rStyle}"/>`, m.bold && '<w:b/>', m.italic && '<w:i/>', m.strike && '<w:strike/>', m.underline && '<w:u w:val="single"/>'].filter(Boolean).join('');
  const rPr = props ? `<w:rPr>${props}</w:rPr>` : '';
  const parts = text.split(/\r\n?|\n/).map((line) => `<w:t xml:space="preserve">${esc(line)}</w:t>`);
  const run = `<w:r>${rPr}${parts.join('<w:br/>')}</w:r>`;
  return m.href ? `<w:hyperlink r:id="${ctx.link(m.href)}" w:history="1">${run}</w:hyperlink>` : run;
}

function runs(nodes, ctx, m = {}, depth = 0) {
  if (depth >= MAX_DEPTH) return '';
  if (typeof nodes === 'string' || typeof nodes === 'number') return str(nodes) === '' ? '' : textRuns(str(nodes), m, ctx);
  if (Array.isArray(nodes)) return nodes.map((n) => runs(n, ctx, m, depth + 1)).join('');
  if (!isMap(nodes)) return '';
  const n = nodes;
  const kids = (extra) => runs(asList(n.children).length ? n.children : asList(n.content), ctx, { ...m, ...extra }, depth + 1);
  switch (str(n.type)) {
    case 'text': {
      const own = { ...m };
      for (const mark of asList(n.marks)) {
        const name = markName(mark);
        if (name === 'bold' || name === 'strong') own.bold = true;
        else if (name === 'italic' || name === 'em') own.italic = true;
        else if (name === 'underline') own.underline = true;
        else if (name === 'strike' || name === 's' || name === 'strikethrough') own.strike = true;
        else if (name === 'code') own.code = true;
        else if (name === 'link' && !own.href) own.href = webHref(markHref(mark));
      }
      return runs(str(n.value ?? n.text), ctx, own, depth + 1);
    }
    case 'strong': case 'bold': return kids({ bold: true });
    case 'em': case 'italic': return kids({ italic: true });
    case 'underline': return kids({ underline: true });
    case 'strike': case 's': case 'strikethrough': return kids({ strike: true });
    case 'code': return runs(str(n.value ?? n.text), ctx, { ...m, code: true }, depth + 1);
    case 'link': return kids(m.href ? {} : { href: webHref(n.href) });
    case 'hardBreak': case 'break': return '<w:r><w:br/></w:r>';
    default: return asList(n.children).length || Array.isArray(n.content) ? kids({}) : runs(str(n.text ?? n.value), ctx, m, depth + 1);
  }
}

/* ── blocks ── */

const para = (inner, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${inner}</w:p>`;
const styled = (style, inner) => para(inner, `<w:pStyle w:val="${style}"/>`);
// A block's inline body; a block that keeps its words under another name writes its plain text instead.
const bodyOf = (b) => (Array.isArray(b.content) && b.content.length ? b.content : str(b.text));

// A block's plain text, as `render --format text` writes it, one paragraph per blank-line-parted part.
const plain = (b) => toPlainText([b]).trim().split(/\n{2,}/).filter(Boolean).map((t) => para(textRuns(t, {}, null)));

function list(b, ctx, depth, ordered) {
  const ilvl = Math.min(depth, 8);
  const numId = ctx.numbering(ordered, ilvl, ordered && Number.isInteger(b.start) && b.start >= 0 ? b.start : 1);
  return asList(b.items).map((item) => {
    const head = typeof item === 'string' ? item : isMap(item) ? (Array.isArray(item.content) ? item.content : str(item.text)) : '';
    const kids = isMap(item) ? asList(item.children).filter((c) => isMap(c) && typeof c.type === 'string') : [];
    const nested = kids.map((c) => (LIST_TYPES.includes(c.type) ? list(c, ctx, depth + 1, c.ordered === true || c.type === 'ordered-list' || c.type === 'numbered_list') : block(c, ctx, depth + 1))).join('');
    return para(runs(head, ctx), `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${numId}"/></w:numPr>`) + nested;
  }).join('');
}

const rowCells = (row) => (isMap(row) && Array.isArray(row.cells) ? row.cells : Array.isArray(row) ? row : []);
const cellBody = (c) => (isMap(c) && typeof c.text === 'string' ? c.text : isMap(c) && Array.isArray(c.content) ? c.content : c);
const BORDERS = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`).join('');

function table(b, ctx) {
  let head = asList(b.head ?? b.header);
  let rows = asList(b.rows);
  if (!head.length && rows.length && isMap(rows[0]) && rows[0].header === true) [head, rows] = [rowCells(rows[0]), rows.slice(1)];
  const width = Math.max(1, head.length, ...rows.map((r) => rowCells(r).length));
  const row = (cells, isHead) => {
    const filled = [...cells, ...Array(width - cells.length).fill('')];
    const tcs = filled.map((c) => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${para(runs(cellBody(c), ctx, isHead ? { bold: true } : {}))}</w:tc>`);
    return `<w:tr>${isHead ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${tcs.join('')}</w:tr>`;
  };
  if (!head.length && !rows.length) return '';
  const grid = `<w:tblGrid>${`<w:gridCol w:w="${Math.floor(9360 / width)}"/>`.repeat(width)}</w:tblGrid>`;
  const body = (head.length ? row(head, true) : '') + rows.map((r) => row(rowCells(r), false)).join('');
  // A paragraph after the table, so two tables in a row stay two.
  return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${BORDERS}</w:tblBorders></w:tblPr>${grid}${body}</w:tbl>${para('')}`;
}

function image(b, ctx) {
  const alt = str(b.alt);
  const src = str(b.src);
  const found = src ? ctx.image(src) : null;
  if (!found) {
    const href = webHref(src);
    const words = alt || src;
    return words ? para(textRuns(words, href ? { href } : { italic: true }, ctx)) : '';
  }
  const own = (k) => (Number.isInteger(b[k]) && b[k] > 0 ? b[k] : null);
  let w = own('width') ?? (own('height') ? Math.round((own('height') * found.width) / found.height) : found.width);
  let h = own('height') ?? Math.round((w * found.height) / found.width);
  if (w > PAGE_WIDTH) [w, h] = [PAGE_WIDTH, Math.max(1, Math.round((h * PAGE_WIDTH) / w))];
  const [cx, cy] = [w * EMU, h * EMU];
  const id = ++ctx.drawings;
  const pic = `<pic:pic xmlns:pic="${NS.pic}"><pic:nvPicPr><pic:cNvPr id="${id}" name="${found.name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${found.rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`;
  const drawing = `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Picture ${id}" descr="${esc(alt)}"/><a:graphic xmlns:a="${NS.a}"><a:graphicData uri="${NS.pic}">${pic}</a:graphicData></a:graphic></wp:inline></w:drawing>`;
  return para(`<w:r>${drawing}</w:r>`);
}

const HEADINGS = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };

function block(b, ctx, depth) {
  if (!isMap(b) || depth >= MAX_DEPTH) return '';
  const type = str(b.type);
  const level = type === 'heading' ? Number(b.level) : HEADINGS[type];
  if (level !== undefined) {
    const words = runs(bodyOf(b), ctx);
    const inner = words || (toPlainText([b]).trim() ? textRuns(toPlainText([b]).trim(), {}, ctx) : '');
    return inner ? styled(`Heading${Number.isInteger(level) && level >= 1 && level <= 6 ? level : 2}`, inner) : '';
  }
  if (LIST_TYPES.includes(type)) return list(b, ctx, 0, b.ordered === true || type === 'ordered-list' || type === 'numbered_list');
  switch (type) {
    case 'paragraph': case 'text': {
      const inner = runs(bodyOf(b), ctx);
      return inner ? para(inner) : plain(b).join('');
    }
    case 'quote': case 'blockquote': case 'pullquote': {
      const inner = runs(bodyOf(b), ctx);
      return inner ? styled('Quote', inner) + (str(b.cite) ? styled('Quote', textRuns(`— ${b.cite}`, {}, ctx)) : '') : plain(b).join('');
    }
    case 'callout': {
      const title = str(b.title) || str(b.tone);
      const inner = runs(bodyOf(b), ctx);
      const rest = (isMap(b.slots) ? asList(b.slots.body) : []).map((c) => block(c, ctx, depth + 1)).join('');
      return (title ? para(textRuns(title, { bold: true }, ctx)) : '') + (inner ? para(inner) : '') + rest;
    }
    case 'code': {
      const source = str(b.value ?? b.code).replace(/\n+$/, '');
      return source.trim() === '' ? plain(b).join('') : styled('Code', textRuns(source, {}, ctx));
    }
    case 'divider': return para('', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFBFBF"/></w:pBdr>');
    case 'image': return image(b, ctx);
    case 'figure': return block(b.child, ctx, depth + 1) + (str(b.caption) ? styled('Caption', textRuns(b.caption, {}, ctx)) : '');
    case 'table': return table(b, ctx);
    // Any other block writes its plain text.
    default: return plain(b).join('');
  }
}

/* ── the package ── */

const lvl = (ilvl, ordered) => {
  const indent = `<w:pPr><w:ind w:left="${720 * (ilvl + 1)}" w:hanging="360"/></w:pPr>`;
  if (ordered) return `<w:lvl w:ilvl="${ilvl}"><w:start w:val="1"/><w:numFmt w:val="${['decimal', 'lowerLetter', 'lowerRoman'][ilvl % 3]}"/><w:lvlText w:val="%${ilvl + 1}."/><w:lvlJc w:val="left"/>${indent}</w:lvl>`;
  return `<w:lvl w:ilvl="${ilvl}"><w:numFmt w:val="bullet"/><w:lvlText w:val="${['•', '◦', '▪'][ilvl % 3]}"/><w:lvlJc w:val="left"/>${indent}</w:lvl>`;
};
const levels = (ordered) => Array.from({ length: 9 }, (_, i) => lvl(i, ordered)).join('');

const style = (id, name, pPr, rPr) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr>${pPr}</w:pPr><w:rPr>${rPr}</w:rPr></w:style>`;
const MONO = '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>';
const SIZES = [32, 26, 24, 22, 22, 22];
const STYLES = `${XML}<w:styles xmlns:w="${NS.w}">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
${style('Title', 'Title', '<w:spacing w:after="240"/>', '<w:sz w:val="56"/>')}
${SIZES.map((sz, i) => style(`Heading${i + 1}`, `heading ${i + 1}`, `<w:keepNext/><w:spacing w:before="${i ? 200 : 360}" w:after="80"/><w:outlineLvl w:val="${i}"/>`, `<w:b/><w:sz w:val="${sz}"/>`)).join('\n')}
${style('Quote', 'Quote', '<w:ind w:left="720" w:right="720"/>', '<w:i/>')}
${style('Code', 'Code', '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/>', `${MONO}<w:sz w:val="20"/>`)}
${style('ListParagraph', 'List Paragraph', '<w:spacing w:after="60"/><w:contextualSpacing/>', '')}
${style('Caption', 'caption', '', '<w:i/><w:sz w:val="18"/>')}
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="CodeChar"><w:name w:val="Code Char"/><w:rPr>${MONO}<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/></w:rPr></w:style>
</w:styles>
`;

/**
 * A doc (an array of blocks, or `{ title, blocks }`) as the bytes of a .docx file. `image(src)` gives a local image
 * as { data, type, width, height }, type png, jpeg or gif, or null; an image it does not give writes its alt text.
 */
export function toDocx(doc, { image = () => null } = {}) {
  const rels = [];
  const media = [];
  const nums = [];
  const hrefs = new Map();
  const srcs = new Map();
  const rel = (type, target, external) => {
    const rId = `rId${rels.length + 1}`;
    rels.push(`<Relationship Id="${rId}" Type="${REL}/${type}" Target="${esc(target)}"${external ? ' TargetMode="External"' : ''}/>`);
    return rId;
  };
  rel('styles', 'styles.xml');
  rel('numbering', 'numbering.xml');
  const ctx = {
    drawings: 0,
    link: (href) => hrefs.get(href) ?? hrefs.set(href, rel('hyperlink', href, true)).get(href),
    image: (src) => {
      if (!srcs.has(src)) {
        const got = image(src);
        if (!got || !MEDIA[got.type] || !(got.width > 0 && got.height > 0)) srcs.set(src, null);
        else {
          const name = `image${media.length + 1}.${got.type}`;
          media.push({ name: `word/media/${name}`, data: got.data });
          srcs.set(src, { ...got, name, rId: rel('image', `media/${name}`) });
        }
      }
      return srcs.get(src);
    },
    // Each list its own numbering instance, so every list counts from its own start.
    numbering: (ordered, ilvl, start) => (nums.push({ ordered, ilvl, start }), nums.length),
  };
  const blocks = Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [];
  const title = isMap(doc) && str(doc.title).trim() ? styled('Title', textRuns(str(doc.title).trim(), {}, ctx)) : '';
  const body = title + blocks.map((b) => block(b, ctx, 0)).join('');
  const document = `${XML}<w:document xmlns:w="${NS.w}" xmlns:r="${NS.r}" xmlns:wp="${NS.wp}"><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>\n`;
  const numbering = `${XML}<w:numbering xmlns:w="${NS.w}"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${levels(false)}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${levels(true)}</w:abstractNum>${nums
    .map((n, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${n.ordered ? 1 : 0}"/>${n.ordered ? `<w:lvlOverride w:ilvl="${n.ilvl}"><w:startOverride w:val="${n.start}"/></w:lvlOverride>` : ''}</w:num>`)
    .join('')}</w:numbering>\n`;
  const types = `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${Object.entries(MEDIA)
    .map(([ext, type]) => `<Default Extension="${ext}" ContentType="${type}"/>`)
    .join('')}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>\n`;
  return zip([
    { name: '[Content_Types].xml', data: types },
    { name: '_rels/.rels', data: `${XML}<Relationships xmlns="${NS.rel}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>\n` },
    { name: 'word/document.xml', data: document },
    { name: 'word/_rels/document.xml.rels', data: `${XML}<Relationships xmlns="${NS.rel}">${rels.join('')}</Relationships>\n` },
    { name: 'word/styles.xml', data: STYLES },
    { name: 'word/numbering.xml', data: numbering },
    ...media,
  ]);
}
