// SPDX-License-Identifier: Apache-2.0
// `portable-doc import` of a Word file (.docx): word/document.xml read with styles.xml and numbering.xml.
// Title and heading styles (or outline levels) become the title and headings, numbered and bulleted
// paragraphs nested lists, w:tbl a table, hyperlinks links, bold, italic, strike and monospace runs marks,
// and embedded pictures image blocks written beside the doc. Other content keeps its text.

import fs from 'node:fs';
import path from 'node:path';
import { withIds } from './import-ids.js';
import { read, readWords } from './shared.js';
import { unzip } from './unzip.js';
import { shown } from './words.js';

/** Whether `file` names a Word file. */
export const isDocx = (file) => typeof file === 'string' && file.toLowerCase().endsWith('.docx');

/** The name start of a Word file's pictures: report.docx gives report (its pictures report-image1.png, ...). */
export const docxStem = (file) => path.basename(file, path.extname(file)).replace(/[^\w.-]+/g, '-');

/** One input as read does, except that a Word file's `text` is its bytes, a Buffer, for readDocx. */
export async function readNote(file, io) {
  if (!isDocx(file)) return read(file, io);
  try {
    return { name: shown(file), text: fs.readFileSync(file) };
  } catch (error) {
    return { name: shown(file), failure: { kind: 'read', message: readWords(error) } };
  }
}

// ── XML: elements as { name, attrs, children }, text as strings ─────────────

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const point = (n) => (Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] !== '#' ? ENTITIES[e] ?? m : point(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))));
const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<\/[^>]*>|<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;

/** The XML in `text` as a tree under a #root element. Whitespace between elements is dropped, except in w:t. */
export function parseXml(text) {
  const root = { name: '#root', attrs: {}, children: [] };
  const stack = [root];
  for (const m of text.replace(/^﻿/, '').matchAll(TOKEN)) {
    const top = stack[stack.length - 1];
    if (m[0].startsWith('</')) {
      if (stack.length > 1) stack.pop();
    } else if (m[2] !== undefined) {
      const attrs = {};
      for (const a of m[3].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = decode(a[2] ?? a[3]);
      const el = { name: m[2], attrs, children: [] };
      top.children.push(el);
      if (!m[4]) stack.push(el);
    } else if (m[1] !== undefined) top.children.push(m[1]);
    else if (m[5] !== undefined && (top.name === 'w:t' || /\S/.test(m[5]))) top.children.push(decode(m[5]));
  }
  return root;
}

const elements = (el) => (el?.children ?? []).filter((c) => typeof c !== 'string');
const kids = (el, name) => elements(el).filter((c) => c.name === name);
const kid = (el, name) => elements(el).find((c) => c.name === name);
const find = (el, name) => {
  for (const c of elements(el)) {
    const hit = c.name === name ? c : find(c, name);
    if (hit) return hit;
  }
};
const val = (el) => el?.attrs['w:val'];
const on = (el) => el !== undefined && !['0', 'false', 'off', 'none'].includes(val(el) ?? 'true');
const words = (el) => (typeof el === 'string' ? '' : el.name === 'w:t' || el.name === 'm:t' ? el.children.join('') : elements(el).map(words).join(''));

// ── styles, numbering and relationships ─────────────────────────────────────

const MONO = /courier|consolas|menlo|monaco|mono|lucida console|source code|fira code|inconsolata/i;

/** Marks of a w:rPr over `base`: { strong, em, strike, code }. */
function marksOf(rPr, base = {}) {
  const m = { ...base };
  for (const [tag, mark] of [['w:b', 'strong'], ['w:i', 'em'], ['w:strike', 'strike'], ['w:dstrike', 'strike']]) {
    const e = kid(rPr, tag);
    if (e) m[mark] = on(e);
  }
  const font = kid(rPr, 'w:rFonts');
  if (font?.attrs['w:ascii'] ?? font?.attrs['w:hAnsi']) m.code = MONO.test(font.attrs['w:ascii'] ?? font.attrs['w:hAnsi']);
  return m;
}

/** styles.xml as a Map of styleId to { title, level, num, marks }, each from the style or what it is based on. */
function readStyles(root) {
  const byId = new Map(kids(kid(root, 'w:styles'), 'w:style').map((s) => [s.attrs['w:styleId'], s]));
  const out = new Map();
  for (const [id, style] of byId) {
    const chain = [];
    for (let s = style; s && !chain.includes(s); s = byId.get(val(kid(s, 'w:basedOn')))) chain.push(s);
    const nameOf = (s) => `${val(kid(s, 'w:name')) ?? ''}|${s.attrs['w:styleId'] ?? ''}`.toLowerCase();
    let level;
    for (const s of chain) {
      const heading = /(?:^|\|)heading ?([1-6])(?:\||$)/.exec(nameOf(s));
      const outline = Number(val(kid(kid(s, 'w:pPr'), 'w:outlineLvl')));
      level = heading ? Number(heading[1]) : outline >= 0 && outline <= 5 ? outline + 1 : undefined;
      if (level) break;
    }
    const num = chain.map((s) => kid(kid(s, 'w:pPr'), 'w:numPr')).find(Boolean);
    const marks = chain.reduceRight((m, s) => marksOf(kid(s, 'w:rPr'), m), {});
    if (/code|verbatim|monospace|typewriter/.test(nameOf(style))) marks.code = true;
    out.set(id, { title: /(?:^|\|)title(?:\||$)/.test(nameOf(style)), level, num, marks });
  }
  return out;
}

/** numbering.xml as a Map of numId to a Map of ilvl to { ordered, start }. */
function readNumbering(root) {
  const top = kid(root, 'w:numbering');
  const levelOf = (lvl, into) => {
    const fmt = val(kid(lvl, 'w:numFmt')) ?? 'decimal';
    const start = Number(val(kid(lvl, 'w:start')) ?? 1);
    into.set(Number(lvl.attrs['w:ilvl'] ?? 0), { ordered: fmt !== 'bullet' && fmt !== 'none', start: Number.isSafeInteger(start) ? start : 1 });
  };
  const abstract = new Map();
  for (const a of kids(top, 'w:abstractNum')) {
    const levels = new Map();
    for (const lvl of kids(a, 'w:lvl')) levelOf(lvl, levels);
    abstract.set(a.attrs['w:abstractNumId'], levels);
  }
  const nums = new Map();
  for (const n of kids(top, 'w:num')) {
    const levels = new Map(abstract.get(val(kid(n, 'w:abstractNumId'))) ?? []);
    for (const o of kids(n, 'w:lvlOverride')) {
      const ilvl = Number(o.attrs['w:ilvl'] ?? 0);
      if (kid(o, 'w:lvl')) levelOf({ ...kid(o, 'w:lvl'), attrs: { 'w:ilvl': String(ilvl) } }, levels);
      const start = Number(val(kid(o, 'w:startOverride')));
      if (Number.isSafeInteger(start)) levels.set(ilvl, { ordered: true, ...levels.get(ilvl), start });
    }
    nums.set(n.attrs['w:numId'], levels);
  }
  return nums;
}

/** document.xml.rels as a Map of Id to { target, external }: a part's target as its name in the zip. */
function readRels(root) {
  const rels = new Map();
  for (const r of kids(kid(root, 'Relationships'), 'Relationship')) {
    const target = r.attrs.Target ?? '';
    const external = r.attrs.TargetMode === 'External';
    rels.set(r.attrs.Id, { external, target: external ? target : target.startsWith('/') ? target.slice(1) : path.posix.normalize(`word/${target}`) });
  }
  return rels;
}

// ── inline content ──────────────────────────────────────────────────────────

const WRAPS = new Set(['strong', 'em', 'strikethrough']);

/** A run's text with its marks: code (or text) inside strikethrough, em and strong, outermost last. */
function leaf(value, m) {
  let node = m.code ? { type: 'code', value: value.replace(/\n/g, ' ') } : { type: 'text', value };
  if (m.strike) node = { type: 'strikethrough', children: [node] };
  if (m.em) node = { type: 'em', children: [node] };
  if (m.strong) node = { type: 'strong', children: [node] };
  return node;
}

/** Inline nodes with neighbours of one kind joined: Word splits a sentence into many runs. */
function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    const last = out[out.length - 1];
    if (last?.type === n.type && (n.type === 'text' || n.type === 'code')) out[out.length - 1] = { ...last, value: last.value + n.value };
    else if (last?.type === n.type && (WRAPS.has(n.type) || (n.type === 'link' && n.href === last.href))) out[out.length - 1] = { ...last, children: merge([...last.children, ...n.children]) };
    else out.push(n);
  }
  return out;
}

const plain = (nodes) => nodes.map((n) => n.value ?? plain(n.children ?? [])).join('');
const blank = (nodes) => !plain(nodes).trim();
const WEB = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg']);

/** A w:drawing: its picture written once and an image block in ctx.found, or a notice. */
function drawing(d, ctx) {
  const blip = find(d, 'a:blip');
  const rel = blip && ctx.rels.get(blip.attrs['r:embed'] ?? blip.attrs['r:link']);
  if (!rel) return ctx.drop('docx_drawing_left_out', 'a chart, shape or text box: save it as a picture in Word to keep it');
  const ext = path.posix.extname(rel.target).toLowerCase();
  if (!WEB.has(ext)) return ctx.drop('docx_image_left_out', `a ${ext || 'linked'} picture: save it as PNG or JPEG in Word to keep it`);
  if (!ctx.found) return ctx.drop('docx_image_left_out', 'a picture in a table cell: move it out of the table to keep it');
  if (ctx.stem === undefined) return void ctx.imagesLeftOut++;
  const name = `${ctx.stem}-${path.posix.basename(rel.target).replace(/[^\w.-]+/g, '-')}`;
  if (!ctx.written.has(name)) {
    const data = rel.external ? undefined : ctx.zip.read(rel.target);
    if (!data) return ctx.drop('docx_image_left_out', 'a linked picture, not in the file: insert it into the document to keep it');
    ctx.written.add(name);
    ctx.images.push({ name, data });
  }
  const docPr = find(d, 'wp:docPr');
  const alt = (docPr?.attrs.descr || docPr?.attrs.title || '').trim();
  ctx.found.push({ type: 'image', src: name, ...(alt ? { alt } : {}) });
}

/** A w:r as inline nodes into `out`: its text, tabs and line breaks with its marks; pictures into ctx.found. */
function run(r, ctx, out) {
  const rPr = kid(r, 'w:rPr');
  const marks = marksOf(rPr, ctx.styles.get(val(kid(rPr, 'w:rStyle')))?.marks);
  let s = '';
  const flush = () => {
    if (s) out.push(leaf(s, marks));
    s = '';
  };
  for (const c of elements(r)) {
    if (c.name === 'w:t') s += c.children.join('');
    else if (c.name === 'w:tab') s += ' ';
    else if ((c.name === 'w:br' && (c.attrs['w:type'] ?? 'textWrapping') === 'textWrapping') || c.name === 'w:cr') s += '\n';
    else if (c.name === 'w:noBreakHyphen') s += '-';
    else if (c.name === 'w:drawing') drawing(c, ctx);
    else if (c.name === 'w:pict' || c.name === 'w:object') ctx.drop('docx_object_left_out', 'an old-style picture or embedded object: save it as a picture in Word to keep it');
    else if (c.name === 'w:footnoteReference' || c.name === 'w:endnoteReference') ctx.drop('docx_note_left_out', 'a footnote or endnote: its text is not imported');
  }
  flush();
}

/** The inline content of a paragraph (or a part of one), as nodes into `out`. */
function inline(el, ctx, out = []) {
  for (const c of elements(el)) {
    if (c.name === 'w:r') run(c, ctx, out);
    else if (c.name === 'w:hyperlink') {
      const inner = merge(inline(c, ctx));
      const rel = ctx.rels.get(c.attrs['r:id']);
      const href = rel ? (rel.external ? rel.target : '') : c.attrs['w:anchor'] ? `#${c.attrs['w:anchor']}` : '';
      if (href && inner.length) out.push({ type: 'link', href, children: inner });
      else out.push(...inner);
    } else if (c.name === 'm:oMath' || c.name === 'm:oMathPara') {
      if (words(c)) out.push({ type: 'text', value: words(c) });
    } else if (!['w:pPr', 'w:rPr', 'w:del', 'w:moveFrom', 'w:instrText'].includes(c.name)) inline(c, ctx, out);
  }
  return out;
}

// ── blocks ──────────────────────────────────────────────────────────────────

/** The pending list paragraphs as nested lists: depth from ilvl, a new list where ordered and bulleted meet. */
function flushLists(ctx) {
  const entries = ctx.pending;
  ctx.pending = [];
  const levels = [];
  for (const e of entries) {
    while (levels.length && levels[levels.length - 1] > e.ilvl) levels.pop();
    if (!levels.length || levels[levels.length - 1] < e.ilvl) levels.push(e.ilvl);
    e.depth = levels.length - 1;
  }
  let i = 0;
  const build = (depth) => {
    const first = entries[i];
    const list = { type: 'list', ordered: first.ordered, ...(first.ordered && first.number !== 1 ? { start: first.number } : {}), items: [] };
    while (i < entries.length && entries[i].depth >= depth) {
      const e = entries[i];
      if (e.depth > depth) list.items[list.items.length - 1].children.push(build(e.depth));
      else if (e.ordered !== list.ordered) break;
      else {
        list.items.push({ content: e.content, children: e.images });
        i++;
      }
    }
    list.items = list.items.map((it) => (it.children.length ? it : it.content));
    return list;
  };
  while (i < entries.length) ctx.blocks.push(build(0));
}

function push(ctx, ...blocks) {
  if (ctx.pending.length) flushLists(ctx);
  ctx.blocks.push(...blocks);
}

function paragraph(p, ctx) {
  const pPr = kid(p, 'w:pPr');
  const style = ctx.styles.get(val(kid(pPr, 'w:pStyle')));
  ctx.found = [];
  const content = merge(inline(p, ctx));
  const images = ctx.found;
  const outline = Number(val(kid(pPr, 'w:outlineLvl')));
  const level = outline >= 0 && outline <= 5 ? outline + 1 : outline > 5 ? undefined : style?.level;
  const numPr = kid(pPr, 'w:numPr') ?? style?.num;
  const levels = ctx.nums.get(val(kid(numPr, 'w:numId')));
  if (blank(content) && !images.length) return;
  if (style?.title && !blank(content) && ctx.title === undefined) {
    ctx.title = plain(content).trim();
    return push(ctx, ...images);
  }
  if ((level || style?.title) && !blank(content)) return push(ctx, { type: 'heading', level: level ?? 1, content }, ...images);
  if (levels && !level) {
    const ilvl = Number(val(kid(numPr, 'w:ilvl')) ?? 0) || 0;
    const kind = levels.get(ilvl) ?? { ordered: false, start: 1 };
    // Word counts on across other paragraphs and restarts the deeper levels under a new item.
    const key = val(kid(numPr, 'w:numId'));
    const counts = ctx.counts.get(key) ?? [];
    const seen = counts[ilvl] ?? 0;
    counts.length = ilvl;
    counts[ilvl] = seen + 1;
    ctx.counts.set(key, counts);
    ctx.pending.push({ ilvl, ordered: kind.ordered, number: kind.start + seen, content, images });
    return;
  }
  push(ctx, ...(blank(content) ? [] : [{ type: 'paragraph', content }]), ...images);
}

/** A w:tbl as a table: its first row the head when Word marks it a header row; rows padded to one width. */
function table(tbl, ctx) {
  const rows = kids(tbl, 'w:tr').map((tr) => ({
    head: on(kid(kid(tr, 'w:trPr'), 'w:tblHeader')),
    cells: kids(tr, 'w:tc').map((tc) => {
      const parts = [];
      for (const c of elements(tc)) {
        if (c.name === 'w:tbl') {
          ctx.drop('docx_table_kept_as_text', 'a table inside a table cell: its words are kept as text');
          parts.push([{ type: 'text', value: kids(c, 'w:tr').map((tr) => kids(tr, 'w:tc').map((x) => words(x).trim()).join(' | ')).join('\n') }]);
        } else if (c.name === 'w:p') {
          ctx.found = null;
          const content = merge(inline(c, ctx));
          if (!blank(content)) parts.push(content);
        }
      }
      return merge(parts.flatMap((p, i) => (i ? [{ type: 'text', value: '\n' }, ...p] : p)));
    }),
  }));
  if (!rows.length) return;
  const width = Math.max(...rows.map((r) => r.cells.length));
  const pad = (cells) => [...cells, ...Array.from({ length: width - cells.length }, () => [])];
  const head = rows[0].head ? pad(rows.shift().cells) : undefined;
  push(ctx, { type: 'table', ...(head ? { head } : {}), rows: rows.map((r) => pad(r.cells)) });
}

function body(el, ctx) {
  for (const c of elements(el)) {
    if (c.name === 'w:p') paragraph(c, ctx);
    else if (c.name === 'w:tbl') table(c, ctx);
    else if (c.name === 'w:sdt') body(kid(c, 'w:sdtContent'), ctx);
    else if (c.name === 'w:customXml' || c.name === 'w:ins' || c.name === 'w:moveTo') body(c, ctx);
  }
}

/**
 * A Word file's bytes as { doc, notices, images }, or { failure: { kind: 'read', message } } when it is not a zip
 * holding word/document.xml. `images` is the file name start for its pictures ('report' gives report-image1.png):
 * each is an image block and an entry { name, data } to write beside the doc; left undefined (a doc on stdout),
 * pictures are left out with one notice. Each other thing left out is one notice. With `ids`, withIds.
 */
export function readDocx(bytes, { ids = false, images: stem } = {}) {
  const ctx = { stem, blocks: [], notices: [], images: [], written: new Set(), pending: [], counts: new Map(), found: [], imagesLeftOut: 0 };
  ctx.drop = (code, fix) => void ctx.notices.push({ code, path: `/blocks/${ctx.blocks.length}`, fix });
  try {
    ctx.zip = unzip(bytes);
    const part = (name) => {
      const data = ctx.zip.read(name);
      return data ? parseXml(data.toString('utf8')) : undefined;
    };
    const document = part('word/document.xml');
    if (!document) return { failure: { kind: 'read', message: 'not a Word document: it has no word/document.xml' } };
    ctx.styles = readStyles(part('word/styles.xml'));
    ctx.nums = readNumbering(part('word/numbering.xml'));
    ctx.rels = readRels(part('word/_rels/document.xml.rels'));
    body(kid(kid(document, 'w:document'), 'w:body'), ctx);
    push(ctx);
  } catch (error) {
    if (error?.code !== 'BAD_ZIP') throw error;
    return { failure: { kind: 'read', message: `not a Word document import reads: ${error.message}` } };
  }
  if (ctx.imagesLeftOut) ctx.notices.push({ code: 'docx_images_left_out', path: '/blocks', count: ctx.imagesLeftOut, fix: 'give -o so each picture is written beside the doc' });
  const doc = { ...(ctx.title ? { title: ctx.title } : {}), blocks: ctx.blocks };
  return { ...(ids ? withIds(doc, ctx.notices) : { doc, notices: ctx.notices }), images: ctx.images };
}
