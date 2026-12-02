// SPDX-License-Identifier: Apache-2.0
// `portable-doc import` of a Word file (.docx): the document part with its styles, numbering and
// relationships read through unzip.js. Title and heading styles (and outline levels) become the title and
// headings, numbered paragraphs nested lists, w:tbl tables, hyperlinks links, bold, italic, strike and
// monospace runs marks, and pictures image blocks written beside the doc. Other content keeps its text.

import fs from 'node:fs';
import { withIds } from './import-ids.js';
import { read, readWords } from './shared.js';
import { unzip } from './unzip.js';
import { shown } from './words.js';

/** Whether `file` names a Word file. */
export const isDocx = (file) => typeof file === 'string' && file.toLowerCase().endsWith('.docx');

/** As shared.js read, but a Word file's bytes (a Buffer) come back as `text`, since they are not UTF-8. */
export async function readNote(file, io) {
  if (!isDocx(file)) return read(file, io);
  try {
    return { name: shown(file), text: fs.readFileSync(file) };
  } catch (error) {
    return { name: shown(file), failure: { kind: 'read', message: readWords(error) } };
  }
}

// ── a small XML reader: { name, attrs, kids }, kids elements and decoded strings ──

const MAX_XML_DEPTH = 256;
const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<(\/?)([\w:.-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const codePoint = (n) => (Number.isInteger(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '');
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#[0-9]+|\w+);/gi, (m, e) => (e[0] === '#' ? codePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e] ?? m));

export function parseXml(text) {
  const root = { name: '', attrs: {}, kids: [] };
  const stack = [root];
  for (const m of text.matchAll(TOKEN)) {
    const top = stack.at(-1);
    if (m[1] !== undefined) top.kids.push(m[1]);
    else if (m[6] !== undefined) top.kids.push(decode(m[6]));
    else if (m[3] === undefined) continue;
    else if (m[2]) {
      if (stack.length > 1 && top.name === m[3]) stack.pop();
    } else {
      const attrs = {};
      for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = decode(a[2] ?? a[3]);
      const el = { name: m[3], attrs, kids: [] };
      top.kids.push(el);
      if (!m[5]) stack.push(el);
      if (stack.length > MAX_XML_DEPTH) throw new Error(`XML nested past ${MAX_XML_DEPTH} levels`);
    }
  }
  return root;
}

const kids = (el, name) => (el?.kids ?? []).filter((k) => typeof k !== 'string' && (!name || k.name === name));
const kid = (el, name) => el?.kids.find((k) => typeof k !== 'string' && k.name === name);
const val = (el, name) => kid(el, name)?.attrs['w:val'];
const on = (el, name) => !!kid(el, name) && !/^(?:0|false|off|none)$/i.test(val(el, name) ?? '');
// Every descendant named `name`, in document order.
const all = (el, name) => kids(el).flatMap((k) => [...(k.name === name ? [k] : []), ...all(k, name)]);
const words = (el) => all(el, 'w:t').map((t) => t.kids.join('')).join('');

// ── relationships, styles and numbering ──

const folderOf = (part) => part.slice(0, part.lastIndexOf('/') + 1);
function resolve(from, target) {
  const parts = [];
  for (const p of (target.startsWith('/') ? target.slice(1) : folderOf(from) + target).split('/')) p === '..' ? parts.pop() : p && p !== '.' && parts.push(p);
  return parts.join('/');
}
function relsOf(xml, part) {
  const out = new Map();
  for (const r of kids(kid(xml, 'Relationships'), 'Relationship')) {
    const external = r.attrs.TargetMode === 'External';
    out.set(r.attrs.Id, { type: r.attrs.Type ?? '', external, target: external ? r.attrs.Target ?? '' : resolve(part, r.attrs.Target ?? '') });
  }
  return out;
}

const MONO = /courier|consolas|menlo|monaco|\bmono\b|monospace|lucida console|source code|fira code|cascadia/i;
function readStyles(xml) {
  const byId = new Map(kids(kid(xml, 'w:styles'), 'w:style').map((s) => [s.attrs['w:styleId'], s]));
  // The first answer `pick` gives along the style's basedOn chain.
  const up = (id, pick) => {
    for (let s = byId.get(id), n = 0; s && n < 20; s = byId.get(val(s, 'w:basedOn')), n++) {
      const got = pick(s);
      if (got !== undefined) return got;
    }
  };
  return {
    heading: (id) => up(id, (s) => {
      const name = (val(s, 'w:name') ?? '').toLowerCase();
      if (name === 'title' || s.attrs['w:styleId'] === 'Title') return 'title';
      const m = /^heading ([1-6])$/.exec(name) ?? /^Heading([1-6])$/.exec(s.attrs['w:styleId'] ?? '');
      const outline = Number(val(kid(s, 'w:pPr'), 'w:outlineLvl') ?? NaN);
      return m ? Number(m[1]) : outline >= 0 && outline <= 5 ? outline + 1 : undefined;
    }),
    numPr: (id) => up(id, (s) => kid(kid(s, 'w:pPr'), 'w:numPr')),
    flag: (id, name) => up(id, (s) => (kid(kid(s, 'w:rPr'), name) ? on(kid(s, 'w:rPr'), name) : undefined)),
    mono: (id) => !!up(id, (s) => (/code|verbatim/i.test(`${s.attrs['w:styleId']} ${val(s, 'w:name')}`) || MONO.test(kid(kid(s, 'w:rPr'), 'w:rFonts')?.attrs['w:ascii'] ?? '') ? true : undefined)),
  };
}

function readNumbering(xml) {
  const top = kid(xml, 'w:numbering');
  const abstract = new Map(kids(top, 'w:abstractNum').map((a) => [a.attrs['w:abstractNumId'], a]));
  const nums = new Map(kids(top, 'w:num').map((n) => [n.attrs['w:numId'], n]));
  return (numId, ilvl) => {
    const num = nums.get(numId);
    const lvl = kids(abstract.get(val(num, 'w:abstractNumId')), 'w:lvl').find((l) => l.attrs['w:ilvl'] === String(ilvl));
    const over = kids(num, 'w:lvlOverride').find((l) => l.attrs['w:ilvl'] === String(ilvl));
    const fmt = val(lvl, 'w:numFmt') ?? (lvl ? 'decimal' : 'bullet');
    return { ordered: fmt !== 'bullet' && fmt !== 'none', start: Number(val(over, 'w:startOverride') ?? val(lvl, 'w:start') ?? 1) };
  };
}

// ── runs and inline content ──

const SAFE_HREF = /^(?:https?:|mailto:|ftp:|#|[^:]*$)/i;
const IMAGE_TYPES = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg']);

function runKids(list, ctx, marks, href, segs, pics) {
  for (const c of list) {
    if (typeof c === 'string') continue;
    const add = (text) => segs.push({ text, href, ...marks });
    if (c.name === 'w:t') add(c.kids.join(''));
    else if (c.name === 'w:tab') add('\t');
    else if ((c.name === 'w:br' && !['page', 'column'].includes(c.attrs['w:type'])) || c.name === 'w:cr') add('\n');
    else if (c.name === 'w:noBreakHyphen') add('-');
    else if (c.name === 'mc:AlternateContent') runKids(kid(c, 'mc:Choice')?.kids ?? [], ctx, marks, href, segs, pics);
    else if (c.name === 'w:footnoteReference' || c.name === 'w:endnoteReference') ctx.notes++;
    else if (c.name === 'w:drawing' || c.name === 'w:pict') {
      const blip = all(c, 'a:blip')[0] ?? all(c, 'v:imagedata')[0];
      const box = all(c, 'w:txbxContent')[0];
      if (blip) pics.push({ rid: blip.attrs['r:embed'] ?? blip.attrs['r:id'], linked: !!blip.attrs['r:link'], alt: all(c, 'wp:docPr')[0]?.attrs.descr ?? all(c, 'v:shape')[0]?.attrs.alt ?? '' });
      else if (box) add(` ${all(box, 'w:p').map(words).join(' ')} `);
      else ctx.notice('docx_drawing_left_out', 'a drawing with no picture or text (a chart or shape): export it as an image to keep it');
    }
  }
}

function runsOf(el, ctx, href, segs, pics) {
  for (const k of kids(el)) {
    if (k.name === 'w:r') {
      const rPr = kid(k, 'w:rPr');
      const style = val(rPr, 'w:rStyle');
      const flag = (name) => (kid(rPr, name) ? on(rPr, name) : !!ctx.styles.flag(style, name));
      const marks = { b: flag('w:b'), i: flag('w:i'), s: flag('w:strike') || flag('w:dstrike'), code: MONO.test(kid(rPr, 'w:rFonts')?.attrs['w:ascii'] ?? '') || ctx.styles.mono(style) };
      runKids(k.kids, ctx, marks, href, segs, pics);
    } else if (k.name === 'w:hyperlink' || k.name === 'w:fldSimple') {
      const rel = ctx.rels.get(k.attrs['r:id']);
      const link = rel?.external ? rel.target : k.attrs['w:anchor'] ? undefined : /HYPERLINK\s+"([^"]+)"/.exec(k.attrs['w:instr'] ?? '')?.[1];
      if (link !== undefined && !SAFE_HREF.test(link)) ctx.notice('docx_link_left_out', `a link to ${link.split(':')[0]}: is kept as its text`);
      runsOf(k, ctx, link !== undefined && SAFE_HREF.test(link) ? link : href, segs, pics);
    } else if (k.name === 'm:oMath' || k.name === 'm:oMathPara') segs.push({ text: all(k, 'm:t').map((t) => t.kids.join('')).join(''), href });
    else if (!['w:del', 'w:moveFrom', 'w:pPr', 'w:rPr'].includes(k.name)) runsOf(k, ctx, href, segs, pics);
  }
}

const sameMarks = (a, b) => a.href === b.href && ['b', 'i', 's', 'code'].every((k) => !!a[k] === !!b[k]);
function inline(segs) {
  const merged = [];
  for (const s of segs) (merged.length && sameMarks(merged.at(-1), s) ? (merged.at(-1).text += s.text) : merged.push({ ...s }));
  const out = [];
  for (const s of merged.filter((m) => m.text)) {
    let n = s.code ? { type: 'code', value: s.text } : { type: 'text', value: s.text };
    for (const [k, type] of [['s', 'strikethrough'], ['i', 'em'], ['b', 'strong']]) if (s[k]) n = { type, children: [n] };
    const last = out.at(-1);
    if (s.href && last?.type === 'link' && last.href === s.href) last.children.push(n);
    else out.push(s.href ? { type: 'link', href: s.href, children: [n] } : n);
  }
  return out;
}

// ── blocks ──

const BODY_WRAPPERS = new Set(['w:sdt', 'w:sdtContent', 'w:customXml', 'w:ins', 'w:smartTag']);
const bodyKids = (el) => kids(el).flatMap((k) => (BODY_WRAPPERS.has(k.name) ? bodyKids(k) : [k]));
const listBlock = (l) => ({
  type: 'list',
  ordered: l.ordered,
  ...(l.ordered && Number.isSafeInteger(l.start) && l.start !== 1 ? { start: l.start } : {}),
  items: l.items.map((it) => (it.children.length ? { content: it.content, children: it.children.map(listBlock) } : it.content)),
});

function image(pic, ctx) {
  const rel = ctx.rels.get(pic.rid);
  const ext = (rel?.target.split('.').pop() ?? '').toLowerCase();
  if (pic.linked || !rel || rel.external || !IMAGE_TYPES.has(ext)) return ctx.notice('docx_image_left_out', `a picture ${pic.linked || rel?.external ? 'linked, not embedded' : `in a form import does not keep (${ext || 'missing'})`}`);
  if (ctx.stem === undefined) return void ctx.imagesLeftOut++;
  if (!ctx.written.has(rel.target)) {
    const data = ctx.zip.read(rel.target);
    if (!data) return ctx.notice('docx_image_left_out', `a picture whose part ${rel.target} is missing`);
    ctx.written.set(rel.target, `${ctx.stem}-image-${ctx.written.size + 1}.${ext}`);
    ctx.files.push({ name: ctx.written.get(rel.target), data });
  }
  ctx.blocks.push({ type: 'image', src: ctx.written.get(rel.target), ...(pic.alt.trim() ? { alt: pic.alt.trim() } : {}) });
}

function paragraph(p, ctx) {
  const pPr = kid(p, 'w:pPr');
  const style = val(pPr, 'w:pStyle');
  const segs = [];
  const pics = [];
  runsOf(p, ctx, undefined, segs, pics);
  const content = inline(segs);
  const outline = Number(val(pPr, 'w:outlineLvl') ?? NaN);
  const kind = outline >= 0 && outline <= 5 ? outline + 1 : ctx.styles.heading(style);
  const numPr = kid(pPr, 'w:numPr') ?? ctx.styles.numPr(style);
  const numId = val(numPr, 'w:numId');
  if (segs.some((s) => s.text.trim())) {
    if (kind === 'title' && ctx.title === undefined) ctx.title = segs.map((s) => s.text).join('').replace(/\s+/g, ' ').trim();
    else if (kind) (ctx.lists = []), ctx.blocks.push({ type: 'heading', level: kind === 'title' ? 1 : kind, content });
    else if (ctx.styles.mono(style)) {
      // A paragraph in a code style (Source Code, HTML Preformatted): code, the next one in that style joined to it.
      const value = segs.map((s) => s.text).join('');
      if (ctx.codeAt === ctx.blocks.length) ctx.blocks.at(-1).value += `\n${value}`;
      else (ctx.lists = []), ctx.blocks.push({ type: 'code', value });
      ctx.codeAt = ctx.blocks.length;
    } else if (numId && numId !== '0') item(content, Math.min(8, Math.max(0, Number(val(numPr, 'w:ilvl') ?? 0) || 0)), numId, ctx);
    else (ctx.lists = []), ctx.blocks.push({ type: 'paragraph', content });
  }
  if (pics.length) ctx.lists = [];
  for (const pic of pics) image(pic, ctx);
}

// One list item at Word level `ilvl`: in the open list at that level, a list nested in the last item above, or a new list.
function item(content, ilvl, numId, ctx) {
  const { ordered, start } = ctx.numbering(numId, ilvl);
  const stack = ctx.lists;
  while (stack.length && stack.at(-1).level > ilvl) stack.pop();
  if (stack.length && stack.at(-1).level === ilvl && (stack.at(-1).ordered !== ordered || (ordered && stack.at(-1).numId !== numId))) stack.pop();
  let top = stack.at(-1);
  if (!top || top.level < ilvl) {
    const list = { raw: true, level: ilvl, ordered, start, numId, items: [] };
    if (top) top.items.at(-1).children.push(list);
    else ctx.blocks.push(list);
    stack.push((top = list));
  }
  top.items.push({ content, children: [] });
}

function table(tbl, ctx) {
  let pictures = 0;
  const rows = kids(tbl, 'w:tr').map((tr) => ({
    head: on(kid(tr, 'w:trPr'), 'w:tblHeader'),
    cells: kids(tr, 'w:tc').map((tc) => {
      const segs = [];
      const pics = [];
      for (const [i, p] of all(tc, 'w:p').entries()) {
        if (i) segs.push({ text: ' ' });
        runsOf(p, ctx, undefined, segs, pics);
      }
      pictures += pics.length;
      return inline(segs);
    }),
  }));
  if (pictures) ctx.notice('docx_table_images_left_out', `${pictures} picture${pictures > 1 ? 's' : ''} in a table cell, which holds only text`);
  const width = Math.max(0, ...rows.map((r) => r.cells.length));
  if (!width) return;
  const full = rows.map((r) => [...r.cells, ...Array(width - r.cells.length).fill([])]);
  ctx.blocks.push(rows[0].head ? { type: 'table', head: full[0], rows: full.slice(1) } : { type: 'table', rows: full });
}

const fail = (message) => ({ failure: { kind: 'read', message } });

/**
 * A Word file's bytes as { doc, notices, images }, or { failure: { kind: 'read', message } } when it is not
 * a zip with a Word document in it. `images` is the file name start for pictures ('report' gives
 * report-image-1.png): each is an image block and an entry { name, data } in images to write beside the
 * doc; left undefined (a doc on stdout), pictures are left out with one notice. With `ids`, withIds.
 */
export function readDocx(bytes, { ids = false, images: stem } = {}) {
  const ctx = { stem, blocks: [], notices: [], files: [], lists: [], written: new Map(), notes: 0, imagesLeftOut: 0, title: undefined };
  ctx.notice = (code, fix) => void ctx.notices.push({ code, path: `/blocks/${ctx.blocks.length}`, fix });
  try {
    ctx.zip = unzip(bytes);
    const part = (name) => {
      const data = name && ctx.zip.read(name);
      return data ? parseXml(data.toString('utf8').replace(/^﻿/, '')) : undefined;
    };
    const top = relsOf(part('_rels/.rels'), '');
    const main = [...top.values()].find((r) => r.type.endsWith('/officeDocument'))?.target ?? 'word/document.xml';
    const xml = part(main);
    const body = kid(kid(xml, 'w:document'), 'w:body');
    if (!body) return fail('not a Word file: it has no document body');
    ctx.rels = relsOf(part(`${folderOf(main)}_rels/${main.slice(folderOf(main).length)}.rels`), main);
    const of = (type) => [...ctx.rels.values()].find((r) => !r.external && r.type.endsWith(`/${type}`))?.target;
    ctx.styles = readStyles(part(of('styles')));
    ctx.numbering = readNumbering(part(of('numbering')));
    for (const el of bodyKids(body)) {
      if (el.name === 'w:p') paragraph(el, ctx);
      else if (el.name === 'w:tbl') (ctx.lists = []), table(el, ctx);
    }
  } catch (error) {
    return fail(`not a Word file import reads: ${error.message}`);
  }
  if (ctx.notes) ctx.notices.push({ code: 'docx_notes_left_out', path: '/blocks', count: ctx.notes, fix: 'footnote and endnote marks are left out; their notes are not imported' });
  if (ctx.imagesLeftOut) ctx.notices.push({ code: 'docx_images_left_out', path: '/blocks', count: ctx.imagesLeftOut, fix: 'give -o so each picture is written beside the doc' });
  const doc = { ...(ctx.title ? { title: ctx.title } : {}), blocks: ctx.blocks.map((b) => (b.raw ? listBlock(b) : b)) };
  return { ...(ids ? withIds(doc, ctx.notices) : { doc, notices: ctx.notices }), images: ctx.files };
}
