// SPDX-License-Identifier: Apache-2.0
// A doc as a Word file (Office Open XML): document, styles with Title and Heading1 to Heading6 (so Word's
// navigation pane and contents work), numbering for lists, tables, links, and local images packed in.
// `render --format docx` writes it; zip.js packs the parts.

import path from 'node:path';
import { MAX_ASSET_BYTES, insideFolder, readInside } from './inside-folder.js';
import { toPlainText } from '@portable-doc/text';
import { MAX_DEPTH, MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { fileImageSize } from './image-file.js';
import { imageSize } from './image-size.js';
import { pageLang } from './page-lang.js';
import { isRelative, target } from './commands/links.js';
import { zip } from './zip.js';

const NS = {
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
};
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
export const MEDIA = { png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif' };
// A picture written into its address: a base64 png, jpeg or gif.
export const DATA_IMAGE = /^data:image\/(?:png|jpeg|gif);base64,([A-Za-z0-9+/]*={0,2})$/i;
const LIST_TYPES = ['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'ordered-list', 'numbered_list'];
// A4 with 1-inch margins: the text is 9026 twips wide, 5731510 EMU; an image is scaled down to fit.
const TEXT_EMU = 5731510;
const EMU_PER_PX = 9525;

const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const asList = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
// XML-escaped, with the characters XML 1.0 cannot hold (controls, lone surrogates) left out.
export const esc = (s) =>
  str(s)
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f￾￿]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// An address kept as a link: http, https or mailto only.
const safeHref = (href) => {
  const t = str(href).replace(/[\x00-\x1f\x7f]/g, '').trim();
  return /^(?:https?|mailto):/i.test(t) ? t : null;
};
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
const markAttr = (m, k) => (isMap(m) ? str((isMap(m.attrs) ? m.attrs[k] : undefined) ?? m[k]) : '');
const bodyOf = (b) => (Array.isArray(b.content) && b.content.length ? b.content : str(b.text));

const para = (inner, props = '') => `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${inner}</w:p>`;
const styled = (style, inner, extra = '') => para(inner, `<w:pStyle w:val="${style}"/>${extra}`);

const spanInt = (v, min) => {
  const n = typeof v === 'string' && /^[+-]?\d+$/.test(v) ? Number(v) : v;
  return Number.isInteger(n) && n >= min ? n : null;
};
// A table's spans over its body rows as the renderer takes them, each [row, col, rows, cols]: clamped to the
// table, a 1x1 one dropped, and taken in order until the cells they cover would pass the table's own.
function tableSpans(spans, lens) {
  let left = lens.reduce((n, l) => n + l, 0);
  const out = [];
  for (const s of asList(spans).filter(isMap)) {
    const [r0, c0] = [spanInt(s.row, 0), spanInt(s.col, 0)];
    if (r0 === null || c0 === null || r0 >= lens.length || c0 >= lens[0] || c0 >= lens[r0]) continue;
    const [rs, cs] = [Math.min(spanInt(s.rowspan, 1) ?? 1, lens.length - r0), Math.min(spanInt(s.colspan, 1) ?? 1, lens[0] - c0)];
    let cells = 0;
    for (let r = r0; r < r0 + rs; r++) cells += Math.max(Math.min(c0 + cs, lens[r]) - c0, 0);
    if (rs * cs === 1) continue;
    if (Math.max(cells, rs) > left) break;
    left -= Math.max(cells, rs);
    out.push([r0, c0, rs, cs]);
  }
  return out;
}

/**
 * The doc as .docx bytes. `base` is the folder a local image's address is read from; with `files: false`
 * no file is read and a local image is its alt text. A data: image is packed in either way.
 * Gives { data, notes }: notes, one line each, name each image left out and why.
 */
export function toDocx(doc, { base = '.', files = true } = {}) {
  const rels = []; // [{ id, type, target, external }]
  const media = []; // [{ name, data }]
  const nums = []; // [{ ordered, start, level }]
  const notes = [];
  const linkIds = new Map();
  const imageIds = new Map();
  let pictures = 0;
  let inlineCode = false;
  let lastWasCode = false;
  const codeLangs = new Map(); // normalized lang -> styleId
  const rel = (type, target, external) => (rels.push({ id: `rId${rels.length + 3}`, type, target, external }), rels.at(-1).id);
  const linkId = (href) => linkIds.get(href) ?? (linkIds.set(href, rel('hyperlink', href, true)), linkIds.get(href));
  const cleanLang = (raw) =>
    str(raw)
      .replace(/[\x00-\x1f\x7f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
      .trim()
      .toLowerCase();
  // code.lang alias precedence (currentWhitespaceWins: false): lang, else language.
  const codeLang = (b) => {
    for (const k of ['lang', 'language']) {
      if (!Object.hasOwn(b, k)) continue;
      const cleaned = cleanLang(b[k]);
      if (cleaned) return cleaned;
    }
    return '';
  };
  const codeStyle = (lang) => {
    if (!lang) return 'Code';
    let id = codeLangs.get(lang);
    if (!id) {
      id = `CodeLang_${lang.replace(/[^a-z0-9]/gu, (ch) => `_${ch.codePointAt(0).toString(16)}_`)}`;
      codeLangs.set(lang, id);
    }
    return id;
  };
  const FALLBACK = Symbol('fallback');
  const ownProp = (obj, k) => (Object.hasOwn(obj, k) ? obj[k] : undefined);
  // inline:text alias precedence (currentWhitespaceWins: true): first non-empty own string/number across value, text.
  const leafText = (n) => str(ownProp(n, 'value')) || str(ownProp(n, 'text'));
  const hasNode = (v) =>
    (typeof v === 'string' && v !== '') ||
    (typeof v === 'number' && Number.isFinite(v)) ||
    (Array.isArray(v) ? v.length > 0 : isMap(v) && Object.keys(v).length > 0);
  const kidsOf = (n) => {
    const ch = ownProp(n, 'children');
    if (hasNode(ch)) return ch;
    const co = ownProp(n, 'content');
    return hasNode(co) ? co : null;
  };
  const objectText = (n) => {
    for (const k of ['text', 'title', 'label', 'name', 'value']) {
      const s = str(ownProp(n, k));
      if (s) return s;
    }
    return '';
  };
  function inlinePlain(nodes, initialFlat = false, initialDepth = 0) {
    let out = '';
    const stack = [[nodes, initialDepth, false, initialFlat]];
    while (stack.length) {
      const frame = stack.pop();
      if (frame[0] === FALLBACK) {
        if (out.length === frame[1]) out += frame[2];
        continue;
      }
      const [cur, depth, fromArray, flat] = frame;
      if (depth >= MAX_VALUE_DEPTH) continue;
      if (typeof cur === 'string' || typeof cur === 'number') {
        out += str(cur);
        continue;
      }
      if (Array.isArray(cur)) {
        const nextDepth = fromArray ? depth + 1 : depth;
        for (let i = cur.length - 1; i >= 0; i--) stack.push([cur[i], nextDepth, true, flat]);
        continue;
      }
      if (!isMap(cur)) continue;
      const kids = kidsOf(cur);
      if (flat) {
        const v = leafText(cur);
        if (v) out += v;
        else if (kids !== null) stack.push([kids, depth + 1, false, true]);
        continue;
      }
      const type = str(cur.type);
      if (type === 'hardBreak' || type === 'hard_break' || type === 'break' || type === 'lineBreak') {
        out += '\n';
        continue;
      }
      if (type === 'tag') {
        out += `#${str(cur.name)}`;
        continue;
      }
      if (type === 'blockref') {
        out += `^${str(cur.anchor)}`;
        continue;
      }
      if (type === 'chip') {
        out += [str(cur.text), str(cur.note)].filter(Boolean).join(' — ');
        continue;
      }
      if (type === 'valueref') {
        out += typeof cur.resolved === 'string' && cur.resolved !== '' ? cur.resolved : str(cur.fallback);
        continue;
      }
      if (type === 'text') {
        let text = leafText(cur);
        const marks = asList(cur.marks);
        for (let i = marks.length - 1; i >= 0; i--) {
          const m = marks[i];
          const name = markName(m);
          if (name === 'tag') text = `#${markAttr(m, 'name')}`;
          else if (name === 'wikilink') text = markAttr(m, 'alias') || text;
          else if (name === 'blockref') text = `^${markAttr(m, 'anchor')}`;
          else if (name === 'valueref') text = markAttr(m, 'fallback');
        }
        out += text;
        continue;
      }
      if (type === 'code') {
        // inline:code precedence: value (currentWhitespaceWins: true), else children/content read flat, else legacy text.
        const v = str(ownProp(cur, 'value'));
        if (v) out += v;
        else if (kids !== null) stack.push([kids, depth + 1, false, true]);
        else out += str(ownProp(cur, 'text'));
        continue;
      }
      if (type === 'wikilink') {
        const alias = str(cur.alias);
        if (alias) {
          out += alias;
        } else if (kids !== null) {
          const target = str(cur.target);
          if (target) stack.push([FALLBACK, out.length, target]);
          stack.push([kids, depth + 1, false, true]);
        } else {
          out += str(cur.target);
        }
        continue;
      }
      if (kids !== null) stack.push([kids, depth + 1, false, false]);
      else out += objectText(cur);
    }
    return out;
  }
  // code.value alias precedence (currentWhitespaceWins: false): value, code, content, text, plus block-level children.
  const codeText = (b) => {
    let spaced = '';
    for (const k of ['value', 'code', 'content', 'text', 'children']) {
      if (!Object.hasOwn(b, k)) continue;
      const v = b[k];
      if (typeof v === 'string') {
        if (/\S/.test(v)) return v;
        if (v && !spaced) spaced = v;
      } else if (typeof v === 'number' && Number.isFinite(v)) {
        return String(v);
      } else if (Array.isArray(v) ? v.length > 0 : k === 'children' && isMap(v) && Object.keys(v).length > 0) {
        return inlinePlain(v);
      }
    }
    return spaced;
  };

  function run(text, m) {
    const body = text.split(/\r\n?|\n/).map((line) => line.split('\t').map((t) => (t ? `<w:t xml:space="preserve">${esc(t)}</w:t>` : '')).join('<w:tab/>')).join('<w:br/>');
    if (body === '') return '';
    if (m.code && !m.href) inlineCode = true;
    const props = [m.href ? '<w:rStyle w:val="Hyperlink"/>' : m.code && '<w:rStyle w:val="InlineCode"/>', m.code && '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>', m.bold && '<w:b/>', m.italic && '<w:i/>', m.strike && '<w:strike/>'].filter(Boolean).join('');
    const r = `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${body}</w:r>`;
    return m.href ? `<w:hyperlink r:id="${linkId(m.href)}">${r}</w:hyperlink>` : r;
  }

  const applyMarks = (m, marks) => {
    const raw = asList(marks);
    if (!raw.length) return m;
    const own = { ...m };
    const firstLink = raw.findIndex((mk) => markName(mk) === 'link');
    for (let i = raw.length - 1; i >= 0; i--) {
      const mark = raw[i];
      const name = markName(mark);
      if (name === 'bold' || name === 'strong') own.bold = true;
      else if (name === 'italic' || name === 'em') own.italic = true;
      else if (name === 'strike' || name === 's' || name === 'strikethrough') own.strike = true;
      else if (name === 'code') own.code = true;
      else if (name === 'link' && i === firstLink && !own.href) own.href = safeHref(markAttr(mark, 'href'));
    }
    return own;
  };

  function inline(nodes, initialMarks = {}) {
    let out = '';
    const stack = [[nodes, initialMarks, 0, false]];
    while (stack.length) {
      const frame = stack.pop();
      if (frame[0] === FALLBACK) {
        if (out.length === frame[1]) out += run(frame[2], frame[3]);
        continue;
      }
      const [cur, m, depth, fromArray] = frame;
      if (depth >= MAX_VALUE_DEPTH) continue;
      if (typeof cur === 'string' || typeof cur === 'number') {
        out += run(str(cur), m);
        continue;
      }
      if (Array.isArray(cur)) {
        const nextDepth = fromArray ? depth + 1 : depth;
        for (let i = cur.length - 1; i >= 0; i--) stack.push([cur[i], m, nextDepth, true]);
        continue;
      }
      if (!isMap(cur)) continue;
      const kids = kidsOf(cur);
      const st = applyMarks(m, cur.marks);
      const pushKids = (extra) => {
        if (kids !== null) stack.push([kids, extra ? { ...st, ...extra } : st, depth + 1, false]);
      };
      switch (str(cur.type)) {
        case 'text': {
          let text = leafText(cur);
          const raw = asList(cur.marks);
          for (let i = raw.length - 1; i >= 0; i--) {
            const mark = raw[i];
            const name = markName(mark);
            if (name === 'tag') text = `#${markAttr(mark, 'name')}`;
            else if (name === 'wikilink') text = markAttr(mark, 'alias') || text;
            else if (name === 'blockref') text = `^${markAttr(mark, 'anchor')}`;
            else if (name === 'valueref') text = markAttr(mark, 'fallback');
          }
          out += run(text, st);
          break;
        }
        case 'strong': case 'bold': pushKids({ bold: true }); break;
        case 'em': case 'italic': pushKids({ italic: true }); break;
        case 'strike': case 's': case 'strikethrough': pushKids({ strike: true }); break;
        case 'underline': pushKids(null); break;
        case 'code': {
          const v = str(ownProp(cur, 'value'));
          const text = v || (kids !== null ? inlinePlain(kids, true, depth + 1) : str(ownProp(cur, 'text')));
          out += run(text, { ...st, code: true });
          break;
        }
        case 'link': pushKids(m.href ? null : { href: safeHref(cur.href) || st.href }); break;
        case 'wikilink': {
          const alias = str(cur.alias);
          if (alias) {
            out += run(alias, st);
          } else if (kids !== null) {
            const target = str(cur.target);
            if (target) stack.push([FALLBACK, out.length, target, st]);
            stack.push([kids, st, depth + 1, false]);
          } else {
            out += run(str(cur.target), st);
          }
          break;
        }
        case 'blockref': out += run(`^${str(cur.anchor)}`, st); break;
        case 'tag': out += run(`#${str(cur.name)}`, st); break;
        case 'chip': out += run([str(cur.text), str(cur.note)].filter(Boolean).join(' — '), st); break;
        case 'valueref': out += run(typeof cur.resolved === 'string' && cur.resolved !== '' ? cur.resolved : str(cur.fallback), st); break;
        case 'hardBreak': case 'hard_break': case 'break': case 'lineBreak': out += '<w:r><w:br/></w:r>'; break;
        default: {
          if (kids !== null) pushKids(null);
          else out += run(objectText(cur), st);
          break;
        }
      }
    }
    return out;
  }

  // Each list block is its own numbering instance, so an ordered list starts at its own number.
  function list(b, depth, level, ordered) {
    const numId = nums.push({ ordered, start: ordered && Number.isInteger(b.start) && b.start >= 0 ? b.start : 1, level: Math.min(level, 8) });
    return asList(b.items).map((item) => {
      const head = inline(isMap(item) ? bodyOf(item) : item);
      const kids = isMap(item) ? asList(item.children).filter((c) => isMap(c) && typeof c.type === 'string') : [];
      const numPr = `<w:numPr><w:ilvl w:val="${Math.min(level, 8)}"/><w:numId w:val="${numId}"/></w:numPr>`;
      lastWasCode = false;
      return styled('ListParagraph', head, numPr) + kids.map((c) => block(c, depth + 1, level + 1)).join('');
    }).join('');
  }

  function table(b) {
    let head = asList(b.head).length ? b.head : asList(b.header);
    let rows = asList(b.rows);
    const cellsOf = (row) => (isMap(row) && Array.isArray(row.cells) ? row.cells : Array.isArray(row) ? row : []);
    if (!head.length && rows.length && (b.header === true || (isMap(rows[0]) && rows[0].header === true))) [head, rows] = [cellsOf(rows[0]), rows.slice(1)];
    if (!head.length && asList(b.columns).length) head = asList(b.columns).map((c) => (isMap(c) ? (c.text ?? c.key ?? '') : c));
    const cols = rows.reduce((n, r) => Math.max(n, cellsOf(r).length), head.length);
    if (cols === 0) return '';
    const cell = (c, bold, span = 1, merge = '') => {
      const content = isMap(c) && typeof c.text === 'string' ? c.text : isMap(c) && Array.isArray(c.content) ? c.content : c;
      return `<w:tc><w:tcPr><w:tcW w:w="${Math.floor(9026 / cols) * span}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${merge}</w:tcPr>${para(inline(content, { bold }))}</w:tc>`;
    };
    // Merged cells as the renderer merges them: an origin spans its columns (gridSpan) and rows (vMerge);
    // a cell it covers is left out, or, in its first column below, continues it.
    const body = rows.map(cellsOf);
    const origin = new Map();
    const hidden = new Map(); // "r,c" → the columns a covered cell continues, 0 when it is left out
    for (const [r0, c0, rs, cs] of tableSpans(b.spans, body.map((r) => r.length))) {
      if (!origin.has(`${r0},${c0}`)) origin.set(`${r0},${c0}`, [rs, cs]);
      for (let r = r0; r < r0 + rs; r++) for (let c = c0; c < Math.min(c0 + cs, cols); c++) if ((r !== r0 || c !== c0) && !hidden.has(`${r},${c}`)) hidden.set(`${r},${c}`, c === c0 ? cs : 0);
    }
    const bodyCell = (r, c, k = `${r},${c}`, [rs, cs] = origin.get(k) ?? [1, 1]) =>
      hidden.has(k) ? (hidden.get(k) ? cell('', false, hidden.get(k), '<w:vMerge/>') : '') : cell(body[r][c] ?? '', false, cs, rs > 1 ? '<w:vMerge w:val="restart"/>' : '');
    const row = (cells, isHead, r) => `<w:tr>${isHead ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${Array.from({ length: cols }, (_, i) => (isHead ? cell(cells[i] ?? '', true) : bodyCell(r, i))).join('')}</w:tr>`;
    const border = (side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="A0A0A0"/>`;
    const props = `<w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders></w:tblPr>`;
    const grid = `<w:tblGrid>${`<w:gridCol w:w="${Math.floor(9026 / cols)}"/>`.repeat(cols)}</w:tblGrid>`;
    // A table followed straight by another merges with it in Word; the empty paragraph keeps them apart.
    return `<w:tbl>${props}${grid}${head.length ? row(head, true) : ''}${body.map((r, i) => row(r, false, i)).join('')}</w:tbl>${para('')}`;
  }

  // A local or data: png, jpeg or gif packed in at its width and height (the block's, else the picture's), scaled
  // to fit the page; a web image is its alt text linked to its address; a file not there, or another type, its alt text.
  function image(b) {
    const src = str(b.src).trim();
    const alt = str(b.alt);
    const left = (why) => (notes.push(why), alt ? para(run(alt, {})) : '');
    const inData = DATA_IMAGE.exec(src);
    let key;
    let size = null;
    let read;
    if (inData) {
      const bytes = Buffer.from(inData[1], 'base64');
      size = imageSize(bytes);
      if (!size || !MEDIA[size.type]) return left('a data: image is not a png, jpeg or gif; its alt text is written');
      [key, read] = [src, () => bytes];
    } else if (!isRelative(src)) {
      const href = safeHref(src);
      const words = alt || (href ? src : '');
      return words ? para(run(words, href ? { href } : {})) : '';
    } else if (!files) {
      return left(`image ${src} is a local file, and no file is read here; its alt text is written`);
    } else {
      // Only a plain file inside the doc's folder by real path: no ../, no absolute path, no symlink out.
      const file = insideFolder(base, path.resolve(base, target(src)));
      if (file === null) return left(`image ${src} is not a file in the doc's folder; its alt text is written`);
      try {
        size = fileImageSize(file);
      } catch {
        return left(`image ${src} is not there; its alt text is written`);
      }
      if (!size || !MEDIA[size.type]) return left(`image ${src} is not png, jpeg or gif; its alt text is written`);
      [key, read] = [file, () => readInside(base, file, { max: MAX_ASSET_BYTES })];
    }
    let id = imageIds.get(key);
    if (!id) {
      const name = `image${media.length + 1}.${size.type === 'jpeg' ? 'jpeg' : size.type}`;
      media.push({ name, data: read() });
      id = rel('image', `media/${name}`, false);
      imageIds.set(key, id);
    }
    // A width or height of the block's own: a whole number of pixels, or a string of one ("320" or "320px").
    const own = (v) => {
      const n = typeof v === 'string' && /^\d+(?:px)?$/.test(v.trim()) ? parseInt(v, 10) : v;
      return Number.isInteger(n) && n > 0 ? n : null;
    };
    const w = own(b.width) ?? (own(b.height) ? Math.round((size.width * own(b.height)) / size.height) : size.width);
    const h = own(b.height) ?? Math.round((size.height * w) / size.width);
    const scale = Math.min(1, TEXT_EMU / (w * EMU_PER_PX));
    const [cx, cy] = [Math.round(w * EMU_PER_PX * scale), Math.round(h * EMU_PER_PX * scale)];
    const n = ++pictures;
    const pic = `<pic:pic xmlns:pic="${NS.pic}"><pic:nvPicPr><pic:cNvPr id="${n}" name="Picture ${n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`;
    return para(`<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Picture ${n}" descr="${esc(alt)}"/><a:graphic xmlns:a="${NS.a}"><a:graphicData uri="${NS.pic}">${pic}</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`);
  }

  // Any block with no writer of its own: its plain text, a paragraph for each run of lines.
  const plain = (b) => toPlainText([b]).split(/\n{2,}/).filter((t) => t.trim() !== '').map((t) => para(run(t, {}))).join('');

  function block(b, depth = 0, level = 0) {
    if (!isMap(b) || depth >= MAX_DEPTH) return '';
    const type = str(b.type);
    const kids = (children) => asList(children).map((c) => block(c, depth + 1, level)).join('');
    const text = () => inline(bodyOf(b));
    const emit = (xml) => {
      if (xml) lastWasCode = false;
      return xml;
    };
    if (type === 'heading' || /^h[1-6]$/.test(type)) {
      const raw = type === 'heading' ? (typeof b.level === 'string' && /^\d+$/.test(b.level) ? Number(b.level) : b.level) : Number(type[1]);
      const words = text();
      return words ? emit(styled(`Heading${Number.isInteger(raw) && raw >= 1 && raw <= 6 ? raw : 2}`, words)) : '';
    }
    if (LIST_TYPES.includes(type)) return list(b, depth, level, b.ordered === true || type === 'ordered-list' || type === 'numbered_list');
    if (type === 'code') {
      const source = codeText(b);
      const lang = codeLang(b);
      if (!source && !lang) return '';
      const prefix = lastWasCode ? '<w:p/>' : '';
      lastWasCode = true;
      return `${prefix}${styled(codeStyle(lang), run(source, {}))}`;
    }
    if (type === 'callout') {
      const label = str(b.title).trim() || str(b.tone).replace(/^./, (c) => c.toUpperCase()) || 'Note';
      const head = emit(para(run(label, { bold: true })) + (text() && para(text())));
      return head + kids(isMap(b.slots) ? b.slots.body : []);
    }
    if (type === 'figure') {
      const childOut = block(b.child, depth + 1, level);
      const cap = str(b.caption) ? emit(styled('Caption', run(str(b.caption), {}))) : '';
      const out = childOut + cap;
      return out || emit(plain(b));
    }
    let out = '';
    switch (type) {
      case 'paragraph': out = text() && para(text()); break;
      case 'quote': case 'blockquote': case 'pullquote': {
        // A line under the quote: "— " and its speaker, linked to its source when that is a web address; with no
        // speaker, the address itself; a source that is no web address is written after the speaker as words.
        const [cite, by] = [str(b.cite).trim(), str(b.attribution).trim()];
        const href = /^https?:\/\//i.test(cite) ? safeHref(cite) : null;
        const name = href ? by || cite : [by, cite].filter(Boolean).join(', ');
        const words = text() + (name ? run('\n— ', {}) + run(name, href ? { href } : {}) : '');
        out = words && styled('Quote', words);
        break;
      }
      case 'divider': return emit(para('', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="A0A0A0"/></w:pBdr>'));
      case 'image': out = str(b.src).trim() ? image(b) : ''; break;
      case 'table': out = table(b); break;
      default: break;
    }
    return emit(out || plain(b));
  }

  const blocks = Array.isArray(doc) ? doc : isMap(doc) ? asList(doc.blocks) : [];
  const named = isMap(doc) && typeof doc.title === 'string' ? doc.title.trim() : '';
  // The title is shown once: not as a Title line too when the first block is a heading that says it.
  const said = isMap(blocks[0]) && /^(heading|h[1-6])$/.test(str(blocks[0].type)) && toPlainText([blocks[0]]).trim() === named;
  const title = named && !said ? styled('Title', run(named, {})) : '';
  // A body with no paragraph is one Word repairs, so a doc that writes nothing has one empty paragraph.
  const body = title + blocks.map((b) => block(b)).join('') || '<w:p/>';
  const { lang } = pageLang(doc);
  const document = `${XML}<w:document xmlns:w="${NS.w}" xmlns:r="${NS.r}" xmlns:wp="${NS.wp}"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const docRels = [
    `<Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/>`,
    `<Relationship Id="rId2" Type="${REL}/numbering" Target="numbering.xml"/>`,
    ...rels.map((r) => `<Relationship Id="${r.id}" Type="${REL}/${r.type}" Target="${esc(r.target)}"${r.external ? ' TargetMode="External"' : ''}/>`),
  ];
  const types = [...new Set(media.map((m) => m.name.split('.').pop()))].map((ext) => `<Default Extension="${ext}" ContentType="${MEDIA[ext]}"/>`).join('');
  const main = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
  const entries = [
    { name: '[Content_Types].xml', data: `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types}<Override PartName="/word/document.xml" ContentType="${main}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${main}.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="${main}.numbering+xml"/></Types>` },
    { name: '_rels/.rels', data: `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>` },
    { name: 'word/document.xml', data: document },
    { name: 'word/_rels/document.xml.rels', data: `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${docRels.join('')}</Relationships>` },
    // meta.lang, a language tag, is the language of every run, for Word's spelling and hyphenation.
    { name: 'word/styles.xml', data: stylesXml(lang, inlineCode, codeLangs) },
    { name: 'word/numbering.xml', data: numbering(nums) },
    ...media.map((m) => ({ name: `word/media/${m.name}`, data: m.data })),
  ];
  return { data: zip(entries), notes };
}

const BULLETS = ['•', '◦', '▪'];
// Two list kinds, bullet (abstractNum 0) and decimal (1), nine levels each; a num for each list, restarting it at its start.
function numbering(nums) {
  const lvl = (ordered) => (l) => `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="${ordered ? 'decimal' : 'bullet'}"/><w:lvlText w:val="${ordered ? `%${l + 1}.` : BULLETS[l % 3]}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (l + 1)}" w:hanging="360"/></w:pPr></w:lvl>`;
  const abstract = (id, ordered) => `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/>${Array.from({ length: 9 }, (_, l) => l).map(lvl(ordered)).join('')}</w:abstractNum>`;
  const num = (n, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${n.ordered ? 1 : 0}"/>${n.ordered ? `<w:lvlOverride w:ilvl="${n.level}"><w:startOverride w:val="${n.start}"/></w:lvlOverride>` : ''}</w:num>`;
  return `${XML}<w:numbering xmlns:w="${NS.w}">${abstract(0, false)}${abstract(1, true)}${nums.map(num).join('')}</w:numbering>`;
}

const SIZE_DEFAULT = '<w:sz w:val="22"/></w:rPr></w:rPrDefault>';
const heading = (n) => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${n < 3 ? 360 : 240}" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${[40, 32, 28, 26, 24, 22][n - 1]}"/></w:rPr></w:style>`;
const STYLES = `${XML}<w:styles xmlns:w="${NS.w}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>\
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>\
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="10"/><w:qFormat/><w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:sz w:val="56"/></w:rPr></w:style>\
${[1, 2, 3, 4, 5, 6].map(heading).join('')}\
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="34"/><w:qFormat/><w:pPr><w:spacing w:after="40"/><w:ind w:left="720"/><w:contextualSpacing/></w:pPr></w:style>\
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="29"/><w:qFormat/><w:pPr><w:ind w:left="720" w:right="720"/></w:pPr><w:rPr><w:i/><w:color w:val="404040"/></w:rPr></w:style>\
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:spacing w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="20"/></w:rPr></w:style>\
<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="35"/><w:qFormat/><w:rPr><w:i/><w:color w:val="595959"/><w:sz w:val="18"/></w:rPr></w:style>\
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:uiPriority w:val="99"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style></w:styles>`;
const INLINE_CODE_STYLE = '<w:style w:type="character" w:styleId="InlineCode"><w:name w:val="Inline Code"/><w:uiPriority w:val="99"/><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/></w:rPr></w:style>';
const codeLangStyle = (id, lang) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="Code ${esc(lang)}"/><w:basedOn w:val="Code"/><w:qFormat/></w:style>`;
function stylesXml(lang, inlineCode, codeLangs) {
  let xml = lang ? STYLES.replace(SIZE_DEFAULT, () => `<w:sz w:val="22"/><w:lang w:val="${lang}"/></w:rPr></w:rPrDefault>`) : STYLES;
  const extra = [
    ...(codeLangs ? [...codeLangs].map(([name, id]) => codeLangStyle(id, name)) : []),
    ...(inlineCode ? [INLINE_CODE_STYLE] : []),
  ].join('');
  if (extra) xml = xml.replace('</w:styles>', () => `${extra}</w:styles>`);
  return xml;
}
