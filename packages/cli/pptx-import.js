// SPDX-License-Identifier: Apache-2.0
// `import deck.pptx -o deck.json`: a PowerPoint deck (Office Open XML) as a doc. ppt/presentation.xml gives the
// slide order; each slide's title is an h2 (a first title slide's is the doc's title), its text frames paragraphs
// and lists by level, its tables tables, its pictures written beside the doc as <doc>-images/<file>, and its notes
// an info callout titled Notes. zip.js unzips it, with its inflate caps, and xml-read.js parses each part. Every
// part parsed, slide read and element walked is charged on the import's work meter (import-work.js), so a hostile
// deck is cut with the meter's notice. External relationships are only names: nothing is fetched or read but the deck.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor } from '@portable-doc/text';
import { writeDataImages } from './data-images.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, sameFile, writeWords } from './shared.js';
import { shown } from './words.js';
import { localName, parseXml } from './xml-read.js';
import { unzip } from './zip.js';

export const isPptx = (file) => typeof file === 'string' && /\.pptx$/i.test(file);

/** What one slide costs the meter beyond its parts and elements: its parts found, its blocks kept. */
export const SLIDE_WORK = 4096;
// What one element read costs, and one table cell (about what a cell costs the Markdown reader).
const NODE_WORK = 16;
const CELL_WORK = 64;
const IMAGE = /\.(?:png|jpe?g|gif|webp)$/i;
const EMU_PER_PX = 9525;
const SKIPPED = new Set(['dt', 'ftr', 'hdr', 'sldNum', 'sldImg']);
const point = (n) => (Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '�');
// parseXml keeps an element's text as written; its five entities and character references read here.
const decode = (s) => s.replace(/&(?:#[xX]([0-9a-fA-F]+)|#(\d+)|(amp|lt|gt|quot|apos));/g, (m, hex, dec, name) => (hex ? point(parseInt(hex, 16)) : dec ? point(Number(dec)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name]));
const kids = (node, name) => (node?.children ?? []).filter((c) => localName(c.name) === name);
const child = (node, name) => kids(node, name)[0];
const attr = (node, name) => (node ? Object.entries(node.attrs).find(([k]) => localName(k) === name)?.[1] : undefined);
// A relationship id (r:id), told from a plain id="256" by its prefix.
const rid = (node) => (node ? Object.entries(node.attrs).find(([k]) => k.includes(':') && localName(k) === 'id')?.[1] : undefined);
const on = (v) => v === '1' || v === 'true';

/** A part's root element, its text charged on the meter first; null when the deck has no such part or the meter ran out. */
function part(ctx, name) {
  const text = ctx.files.get(name)?.toString('utf8').replace(/^﻿/, '');
  if (text === undefined || !ctx.meter.spend(text.length)) return null;
  ctx.part = name;
  return parseXml(text);
}

/** A part's relationships: Id -> { type, external, target, file }, `file` the zip entry an internal one names. */
function relsOf(ctx, name) {
  const rels = new Map();
  const dir = path.posix.dirname(name);
  for (const r of kids(part(ctx, `${dir}/_rels/${path.posix.basename(name)}.rels`), 'Relationship')) {
    if (!ctx.meter.spend(NODE_WORK)) break;
    const external = attr(r, 'TargetMode') === 'External';
    const target = attr(r, 'Target') ?? '';
    rels.set(attr(r, 'Id'), { type: (attr(r, 'Type') ?? '').split('/').at(-1), external, target, file: external ? undefined : target.startsWith('/') ? target.slice(1) : path.posix.normalize(`${dir}/${target}`) });
  }
  return rels;
}

/** A paragraph's runs as inline nodes: neighbours with the same marks joined, marks as strong, em and strikethrough, links around them. */
function inlineOf(p, ctx) {
  const pieces = [];
  if (!ctx.meter.spend(NODE_WORK)) return pieces;
  for (const r of p.children) {
    if (!ctx.meter.spend(NODE_WORK)) break;
    const k = localName(r.name);
    if (k === 'br') pieces.push({ text: '\n' });
    if (k !== 'r' && k !== 'fld') continue;
    const rPr = child(r, 'rPr');
    const click = child(rPr, 'hlinkClick');
    const rel = ctx.rels.get(rid(click));
    const href = rel?.external && /^(?:https?:|mailto:)/i.test(rel.target) ? rel.target.trim() : undefined;
    if (click && !href) ctx.drop(rel?.external ? 'a link that is not http, https or mailto (its words kept)' : 'a link within the deck (its words kept)');
    pieces.push({ text: decode(child(r, 't')?.text ?? ''), bold: on(attr(rPr, 'b')), italic: on(attr(rPr, 'i')), strike: /^(?:sng|dbl)Strike$/.test(attr(rPr, 'strike') ?? ''), href });
  }
  if (!pieces.map((x) => x.text).join('').trim()) return [];
  const out = [];
  for (const x of pieces) {
    const last = out.at(-1);
    if (last && ['bold', 'italic', 'strike', 'href'].every((m) => last[m] === x[m])) last.text += x.text;
    else if (x.text) out.push({ ...x });
  }
  const nodes = [];
  for (const x of out) {
    let node = { type: 'text', value: x.text };
    for (const [mark, type] of [['strike', 'strikethrough'], ['italic', 'em'], ['bold', 'strong']]) if (x[mark]) node = { type, children: [node] };
    const last = nodes.at(-1);
    if (x.href && last?.type === 'link' && last.href === x.href) last.children.push(node);
    else nodes.push(x.href ? { type: 'link', href: x.href, children: [node] } : node);
  }
  return nodes;
}

/** A text frame's paragraphs, `sep` between them, as one line of inline nodes. */
function joined(txBody, ctx, sep = ' ') {
  const content = [];
  for (const p of kids(txBody, 'p')) {
    const words = inlineOf(p, ctx);
    if (content.length && words.length) content.push({ type: 'text', value: sep });
    for (const w of words) content.push(w);
  }
  return content;
}

/** A text frame's paragraphs as paragraphs, and bulleted or numbered ones as lists nested by their level. */
function frame(txBody, ctx, bulleted) {
  let open = [];
  for (const p of kids(txBody, 'p')) {
    const pPr = child(p, 'pPr');
    const level = Math.min(Number(attr(pPr, 'lvl')) || 0, 8);
    const words = inlineOf(p, ctx);
    if (!words.length) continue;
    const ordered = !!child(pPr, 'buAutoNum');
    if (child(pPr, 'buNone') || !(bulleted || ordered || child(pPr, 'buChar') || level > 0)) {
      open = [];
      ctx.blocks.push({ type: 'paragraph', content: words });
      continue;
    }
    while (open.length && open.at(-1).level > level) open.pop();
    let top = open.at(-1);
    if (!top || top.level < level) {
      const list = { type: 'list', ...(ordered ? { ordered: true } : {}), items: [] };
      (top ? (top.list.items.at(-1).children ??= []) : ctx.blocks).push(list);
      open.push((top = { level, list }));
    }
    top.list.items.push({ content: words });
  }
}

/** A table's rows, the first as its head, each cell its paragraphs' words, a line apart. */
function table(tbl, ctx) {
  const rows = [];
  for (const tr of kids(tbl, 'tr')) {
    if (!ctx.meter.spend(NODE_WORK)) break;
    const cells = [];
    for (const tc of kids(tr, 'tc')) {
      if (!ctx.meter.spend(CELL_WORK)) break;
      cells.push(joined(child(tc, 'txBody'), ctx, '\n'));
    }
    rows.push(cells);
  }
  const width = rows.reduce((n, r) => Math.max(n, r.length), 0);
  if (!width) return;
  for (const r of rows) while (r.length < width) r.push([]);
  ctx.blocks.push(rows.length > 1 ? { type: 'table', head: rows[0], rows: rows.slice(1) } : { type: 'table', rows });
}

/** A picture's embedded png, jpeg, gif or webp, named `<stem>-images/<file>`, as an image block with its descr as alt. */
function picture(pic, ctx) {
  const rel = ctx.rels.get(attr(child(child(pic, 'blipFill'), 'blip'), 'embed'));
  const data = rel && !rel.external ? ctx.files.get(rel.file) : undefined;
  if (!data || !IMAGE.test(rel.file)) return ctx.drop(rel?.external ? 'a linked (not embedded) image' : 'an image that is not png, jpeg, gif or webp');
  if (!ctx.images.has(rel.file)) {
    const taken = new Set([...ctx.images.values()].map((i) => i.name));
    let name = `${ctx.stem}-images/${path.posix.basename(rel.file)}`;
    for (let n = 2; taken.has(name) && ctx.meter.spend(NODE_WORK); n++) name = `${ctx.stem}-images/${n}-${path.posix.basename(rel.file)}`;
    ctx.images.set(rel.file, { name, data });
  }
  const alt = (attr(child(child(pic, 'nvPicPr'), 'cNvPr'), 'descr') ?? '').trim();
  const ext = child(child(child(pic, 'spPr'), 'xfrm'), 'ext');
  const [width, height] = [attr(ext, 'cx'), attr(ext, 'cy')].map((v) => Math.round(Number(v) / EMU_PER_PX));
  ctx.blocks.push({ type: 'image', src: `./${ctx.images.get(rel.file).name}`, ...(alt ? { alt } : {}), ...(width > 0 && height > 0 ? { width, height } : {}) });
}

/** The shapes of a shape tree in order, groups opened, without recursion; each one charged on the meter. */
function shapesOf(tree, ctx) {
  const shapes = [];
  const stack = [...(tree?.children ?? [])].reverse();
  while (stack.length && ctx.meter.spend(NODE_WORK)) {
    const n = stack.pop();
    const k = localName(n.name);
    const inner = k === 'grpSp' ? n.children : k === 'AlternateContent' ? (child(n, 'Fallback') ?? n.children[0])?.children ?? [] : null;
    if (inner) for (let i = inner.length - 1; i >= 0; i--) stack.push(inner[i]);
    else if (['sp', 'pic', 'graphicFrame', 'cxnSp'].includes(k)) shapes.push(n);
  }
  return shapes;
}

const plain = (n) => n.value ?? (n.children ?? []).map(plain).join('');
const placeholder = (sp) => {
  const ph = child(child(child(sp, 'nvSpPr'), 'nvPr'), 'ph');
  return ph ? (attr(ph, 'type') ?? 'obj') : undefined;
};

/** One slide's blocks: its title as an h2 (or, on a first title slide, the doc's title), then its shapes in order, then its notes. */
function slide(root, file, ctx, first) {
  ctx.rels = relsOf(ctx, file);
  const shapes = shapesOf(child(child(root, 'cSld'), 'spTree'), ctx);
  const title = shapes.find((s) => localName(s.name) === 'sp' && /^(?:title|ctrTitle)$/.test(placeholder(s)));
  if (title) {
    const content = joined(child(title, 'txBody'), ctx);
    if (first && placeholder(title) === 'ctrTitle' && content.length) ctx.title = content.map(plain).join('').replace(/\s+/g, ' ').trim();
    else if (content.length) ctx.blocks.push({ type: 'heading', level: 2, content });
  }
  for (const s of shapes) {
    const k = localName(s.name);
    const name = attr(child(child(s, k === 'sp' ? 'nvSpPr' : k === 'pic' ? 'nvPicPr' : k === 'cxnSp' ? 'nvCxnSpPr' : 'nvGraphicFramePr'), 'cNvPr'), 'name');
    const data = child(child(s, 'graphic'), 'graphicData');
    if (s === title || SKIPPED.has(placeholder(s))) continue;
    if (k === 'pic') picture(s, ctx);
    else if (k === 'graphicFrame' && child(data, 'tbl')) table(child(data, 'tbl'), ctx);
    else if (k === 'graphicFrame') ctx.drop(/chart$/.test(attr(data, 'uri') ?? '') ? 'a chart' : 'an embedded object', name);
    else {
      const before = ctx.blocks.length;
      if (k === 'sp') frame(child(s, 'txBody'), ctx, ['body', 'obj'].includes(placeholder(s)));
      if (ctx.blocks.length === before) ctx.drop('a shape with no text', name);
    }
  }
  const notes = [...ctx.rels.values()].find((r) => r.type === 'notesSlide' && !r.external);
  const notesRoot = notes && part(ctx, notes.file);
  if (!notesRoot) return;
  ctx.rels = relsOf(ctx, notes.file);
  const said = [];
  for (const s of shapesOf(child(child(notesRoot, 'cSld'), 'spTree'), ctx)) {
    if (placeholder(s) !== 'body') continue;
    for (const p of kids(child(s, 'txBody'), 'p')) {
      const words = inlineOf(p, ctx);
      if (words.length) said.push(words);
    }
  }
  if (said.length) ctx.blocks.push({ type: 'callout', tone: 'info', title: 'Notes', content: said[0], ...(said.length > 1 ? { slots: { body: said.slice(1).map((content) => ({ type: 'paragraph', content })) } } : {}) });
}

/**
 * PowerPoint deck `bytes` as { doc, notices, pictures } or { error }: pictures [{ name, data }] the embedded images,
 * each named `<stem>-images/<file>`. Hidden slides are left out unless `hidden`. `limits` are the work meter's.
 */
export function readPptx(bytes, { stem = 'doc', hidden = false, limits } = {}) {
  let files;
  try {
    files = new Map(unzip(bytes).map((e) => [e.name, e.data]));
  } catch (error) {
    return { error: error.message };
  }
  if (!files.has('ppt/presentation.xml')) return { error: 'not a PowerPoint deck: it has no ppt/presentation.xml' };
  const dropped = new Map();
  const drop = (what, name) => {
    const seen = dropped.get(what) ?? { count: 0, names: [] };
    seen.count++;
    if (name && seen.names.length < 5) seen.names.push(name);
    dropped.set(what, seen);
  };
  const ctx = { files, stem, meter: meterFor(limits), blocks: [], images: new Map(), rels: new Map(), title: undefined, part: '', drop };
  const notices = [];
  try {
    const pres = part(ctx, 'ppt/presentation.xml');
    const order = relsOf(ctx, 'ppt/presentation.xml');
    const ids = kids(child(pres, 'sldIdLst'), 'sldId');
    // The one loop over the slides: each is charged SLIDE_WORK, and the first the meter cannot pay for, or that
    // runs it out while it is read, ends the import there with the meter's notice.
    for (let i = 0; i < ids.length; i++) {
      const rel = order.get(rid(ids[i]));
      const root = ctx.meter.spend(SLIDE_WORK) && rel && !rel.external ? part(ctx, rel.file) : null;
      if (!ctx.meter.over && !root) drop('a slide the deck names but does not hold');
      else if (!ctx.meter.over && !hidden && /^(?:0|false)$/.test(attr(root, 'show') ?? '')) drop('a hidden slide (--hidden imports it)', `slide ${i + 1}`);
      else if (!ctx.meter.over) slide(root, rel.file, ctx, i === 0);
      if (ctx.meter.over) {
        notices.push({ code: ctx.meter.limits.notice, rule: 'budget', path: '/blocks', line: i + 1, lines: ids.length - i, fix: `slide ${i + 1} on, of ${ids.length}, left out: past the import's work budget of ${ctx.meter.limits.budget}` });
        break;
      }
    }
  } catch (error) {
    return { error: `${ctx.part}: ${error.message}` };
  }
  for (const [what, { count, names }] of dropped) notices.push({ code: 'pptx_left_out', path: '/blocks', count, fix: `${count} × ${what} left out${names.length ? `: ${names.join(', ')}` : ''}` });
  const doc = importMeta({ ...(ctx.title ? { title: ctx.title } : {}), blocks: ctx.blocks });
  return { doc, notices, pictures: [...ctx.images.values()] };
}

/** `import deck.pptx -o doc.json`: write the doc and its images beside it; 0, or 2 when the deck cannot be read or written. */
export function runPptx(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a PowerPoint deck needs -o naming the doc to write');
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read a PowerPoint deck`);
  if (sameFile(file, output)) throw new UsageError('-o would overwrite the input file');
  const fail = (said, error, extra = {}) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...extra, error }));
    else io.stderr(`${said}: ${error.message}\n`);
    return 2;
  };
  let got;
  try {
    got = readPptx(fs.readFileSync(file), { stem: path.basename(output, path.extname(output)), hidden: !!opts.hidden });
  } catch (error) {
    return fail(shown(file), { kind: 'read', message: readWords(error) });
  }
  if (got.error) return fail(shown(file), { kind: 'read', message: got.error });
  const { doc, notices } = opts.ids ? withIds(got.doc, got.notices) : got;
  try {
    fs.writeFileSync(output, jsonText(doc));
  } catch (error) {
    return fail(shown(output), { kind: 'write', message: `cannot write: ${writeWords(error)}` }, { output: shown(output) });
  }
  const error = writeDataImages(got.pictures, path.dirname(output));
  if (error) return fail(shown(output), error, { output: shown(output) });
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), output: shown(output), notices }));
  else if (notices.length) io.stderr(notices.map((n) => `${shown(file)}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`).join(''));
  return 0;
}
