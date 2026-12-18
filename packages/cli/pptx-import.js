// SPDX-License-Identifier: Apache-2.0
// `import deck.pptx -o deck.json`: a PowerPoint deck (Office Open XML) as a doc. ppt/presentation.xml gives
// the slides' order; each slide's title placeholder is an h2 (the first slide's the doc's title when it is a
// title slide), its text frames paragraphs and lists by level, its tables tables with the first row the head,
// its pictures image blocks written to <doc>-images/ beside the doc, its notes an info callout titled Notes.
// zip.js unzips it with its caps; every scan of its XML draws from the import's work meter (meterFor) and
// stops when it is spent. A relationship to an address is only a name: nothing is fetched or read but the deck.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor } from '@portable-doc/text';
import { writeDataImages } from './data-images.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, sameFile, writeWords } from './shared.js';
import { shown } from './words.js';
import { unzip } from './zip.js';

export const isPptx = (file) => typeof file === 'string' && /\.pptx$/i.test(file);

// What any tag costs the meter beyond its bytes, and what a slide does.
const TAG_WORK = 16;
const SLIDE_WORK = 256;
const IMAGE = /\.(?:png|jpe?g|gif|webp)$/i;
const EMU_PER_PX = 9525;
// The tags read, prefix dropped. [^<>]* never scans past the next <, so one pass over a part is linear, however deep it nests.
const TAG = /<(\/?)(?:[\w.-]+:)?(sld|sldId|Relationship|sp|pic|graphicFrame|cNvPr|ph|p|pPr|buAutoNum|buNone|buChar|r|fld|rPr|hlinkClick|t|br|tbl|tr|tc|blip|ext|chart|relIds|title)\b([^<>]*?)(\/?)>/g;
const ATTR = /(?<![\w:.-])([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const point = (n) => (n <= 0x10ffff ? String.fromCodePoint(n) : '�');
const decode = (s) => s.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(amp|lt|gt|quot|apos));/g, (_, hex, dec, name) => (hex ? point(parseInt(hex, 16)) : dec ? point(Number(dec)) : ENTITY[name]));
// A tag's attributes: a plain name as written, a prefixed one by ':' and its local name (r:id as ':id'), so sldId's id and r:id stay apart.
const attrsOf = (s) => Object.fromEntries([...s.matchAll(ATTR)].map(([, k, d, q]) => [k.includes(':') ? k.slice(k.indexOf(':')) : k, decode(d ?? q)]));
const on = (v) => v === '1' || v === 'true';
const safeHref = (href) => (/^(?:https?:|mailto:)/i.test(href ?? '') ? href.trim() : null);
// Placeholders that are only a slide's furniture: a date, footer, number, header or the notes page's slide picture.
const FURNITURE = new Set(['dt', 'ftr', 'sldNum', 'hdr', 'sldImg']);

/** Each tag of `text` as { close, name, a, self, at, end }, its bytes since the last tag and TAG_WORK spent on `meter` first; none once the meter is over. */
function* tags(text, meter) {
  let last = 0;
  for (const m of text.matchAll(TAG)) {
    if (!meter.spend(m.index + m[0].length - last + TAG_WORK)) return;
    last = m.index + m[0].length;
    yield { close: m[1] === '/', name: m[2], a: m[3], self: m[4] === '/', at: m.index, end: last };
  }
}

/** Part `name`'s relationships, Id -> { external, target, file }: `file` the zip entry an inside target names. */
function relsOf(name, part, meter) {
  const rels = new Map();
  const dir = path.posix.dirname(name);
  for (const t of tags(part(`${dir}/_rels/${path.posix.basename(name)}.rels`), meter)) {
    if (t.name !== 'Relationship' || t.close) continue;
    const a = attrsOf(t.a);
    const external = a.TargetMode === 'External';
    const target = a.Target ?? '';
    rels.set(a.Id, { external, target, type: a.Type ?? '', file: external ? undefined : target.startsWith('/') ? target.slice(1) : path.posix.normalize(`${dir}/${target}`) });
  }
  return rels;
}

// Text pieces as inline nodes: neighbours with the same marks joined, marks as strong and em, links around them.
function inline(pieces) {
  const same = (a, b) => ['bold', 'italic', 'href'].every((k) => (a[k] || false) === (b[k] || false));
  const joined = [];
  for (const p of pieces) {
    if (joined.length && same(joined.at(-1), p)) joined.at(-1).text += p.text;
    else if (p.text) joined.push({ ...p });
  }
  const out = [];
  for (const p of joined) {
    let node = { type: 'text', value: p.text };
    for (const [mark, type] of [['italic', 'em'], ['bold', 'strong']]) if (p[mark]) node = { type, children: [node] };
    const last = out.at(-1);
    if (p.href && last?.type === 'link' && last.href === p.href) last.children.push(node);
    else out.push(p.href ? { type: 'link', href: p.href, children: [node] } : node);
  }
  return out;
}

const words = (para) => para.pieces.map((p) => p.text).join('').trim();

// A text frame's paragraphs as blocks: a bulleted one (by default in a body placeholder, `listed`) an item at its level, else a paragraph.
// A numbered list starts at its first paragraph's startAt, as toPptx writes it. A numbered paragraph whose startAt is
// neither its list's start nor the next number in it opens a new list: toPptx gives each item its own number.
function textBlocks(paras, listed) {
  const blocks = [];
  const open = [];
  const restarts = (top, para) => {
    if (top.kind !== 'ordered' || para.start === undefined) return false;
    const from = top.list.start ?? 1;
    return para.start !== from && para.start !== from + top.list.items.length;
  };
  for (const para of paras) {
    const kind = para.bullet ?? (listed ? 'bullet' : 'none');
    if (!words(para) || kind === 'none') {
      open.length = 0;
      if (words(para)) blocks.push({ type: 'paragraph', content: inline(para.pieces) });
      continue;
    }
    while (open.length && open.at(-1).lvl > para.lvl) open.pop();
    if (open.length && open.at(-1).lvl === para.lvl && (open.at(-1).kind !== kind || restarts(open.at(-1), para))) open.pop();
    let top = open.at(-1);
    if (!top || top.lvl < para.lvl) {
      const list = { type: 'list', ...(kind === 'ordered' ? { ordered: true, ...(para.start > 1 ? { start: para.start } : {}) } : {}), items: [] };
      (top ? (top.list.items.at(-1).children ??= []) : blocks).push(list);
      open.push((top = { lvl: para.lvl, kind, list }));
    }
    top.list.items.push({ content: inline(para.pieces) });
  }
  return blocks;
}

/** One slide (or with `notes`, its notes page) as { title, titleText, center, blocks, hidden }: shapes read in order, each drawn from `meter`. */
function readSlide(xml, rels, ctx, meter, notes = false) {
  const out = { title: null, center: false, blocks: [], hidden: false };
  let shape = null;
  let table = null;
  let row = null;
  let cell = null;
  let para = null;
  let run = null;
  let inRPr = false;
  let textAt = -1;
  const add = (blocks) => {
    for (const b of blocks) out.blocks.push(b);
  };
  const finish = (s) => {
    if (notes) {
      if (s.kind === 'sp' && (s.ph === 'body' || s.ph === 'obj')) add(textBlocks(s.paras, false));
    } else if (s.kind === 'pic') picture(s, rels, ctx, out.blocks);
    else if (s.kind === 'graphicFrame') {
      if (s.table) out.blocks.push(s.table);
      else ctx.drop(s.chart ? 'a chart' : 'a diagram or other graphic', s.name);
    } else if (FURNITURE.has(s.ph)) {
      // Furniture the master repeats on every slide.
    } else if (!s.paras.some(words)) {
      if (!s.ph) ctx.drop('a shape with no text', s.name);
    } else if ((s.ph === 'title' || s.ph === 'ctrTitle') && out.title === null) {
      // A title's lines (its paragraphs and line breaks) as one line.
      out.title = inline(s.paras.filter(words).flatMap((p, i) => [{ text: i ? ' ' : '' }, ...p.pieces]).map((p) => ({ ...p, text: p.text.replace(/\n/g, ' ') })));
      out.center = s.ph === 'ctrTitle';
      out.titleText = s.paras.map(words).filter(Boolean).join(' ').replace(/\s+/g, ' ');
    } else add(textBlocks(s.paras, !!s.ph && !['subTitle', 'title', 'ctrTitle'].includes(s.ph)));
  };
  for (const t of tags(xml, meter)) {
    const a = t.close ? {} : attrsOf(t.a);
    if (t.name === 'sld' && !t.close) out.hidden = a.show === '0' || a.show === 'false';
    else if (t.name === 'sp' || t.name === 'pic' || t.name === 'graphicFrame') {
      if (t.close && shape?.kind === t.name) finish(shape);
      shape = t.close || t.self ? null : { kind: t.name, name: '', paras: [], ph: undefined, seen: false };
    } else if (!shape) continue;
    else if (t.name === 'cNvPr' && !t.close && !shape.seen) Object.assign(shape, { seen: true, name: a.name ?? '', descr: (a.descr || a.title || '').trim() });
    else if (t.name === 'ph' && !t.close) shape.ph = a.type ?? 'body';
    else if (t.name === 'ext' && !t.close && a.cx !== undefined && !shape.size) shape.size = { cx: a.cx, cy: a.cy };
    else if (t.name === 'blip' && !t.close) Object.assign(shape, { embed: a[':embed'], link: a[':link'] });
    else if (t.name === 'chart' && !t.close) shape.chart = true;
    else if (t.name === 'tbl') {
      if (t.close && table) shape.table = { type: 'table', head: table[0] ?? [], rows: table.slice(1) };
      table = t.close || t.self ? null : [];
    } else if (t.name === 'tr' && table) {
      if (t.close && row) table.push(row);
      row = t.close || t.self ? null : [];
    } else if (t.name === 'tc' && row) {
      if (t.close || t.self) row.push(inline((cell ?? []).filter(words).flatMap((p, i) => [{ text: i ? '\n' : '' }, ...p.pieces])));
      cell = t.close || t.self ? null : [];
    } else if (t.name === 'p') {
      const done = t.close ? para : t.self ? { lvl: 0, pieces: [] } : null;
      if (done) (cell ?? shape.paras).push(done);
      para = t.close || t.self ? null : { lvl: 0, bullet: undefined, pieces: [] };
    } else if (!para) continue;
    else if (t.name === 'pPr' && !t.close && !run) para.lvl = Math.min(Number(a.lvl) || 0, 8);
    else if ((t.name === 'buAutoNum' || t.name === 'buNone' || t.name === 'buChar') && !t.close && !run) {
      para.bullet = { buAutoNum: 'ordered', buNone: 'none', buChar: 'bullet' }[t.name];
      // A numbered paragraph's startAt is the number it shows: 1 to 32767 (ST_TextBulletStartAtNum), else none.
      const at = t.name === 'buAutoNum' && /^\d{1,5}$/.test(a.startAt ?? '') ? Number(a.startAt) : 0;
      para.start = at >= 1 && at <= 32767 ? at : undefined;
    }
    else if (t.name === 'r' || t.name === 'fld') run = t.close || t.self ? null : {};
    else if (t.name === 'rPr' && run) {
      if (!t.close) Object.assign(run, { bold: on(a.b), italic: on(a.i) });
      inRPr = !t.close && !t.self;
    } else if (t.name === 'hlinkClick' && run && inRPr && !t.close) {
      const rel = rels.get(a[':id']);
      run.href = rel?.external ? safeHref(rel.target) : null;
      if (!run.href) ctx.drop(rel?.external ? 'a link that is not http, https or mailto (its words kept)' : 'a link to another slide (its words kept)');
    } else if (t.name === 't' && run) {
      if (!t.close) textAt = t.self ? -1 : t.end;
      else if (textAt >= 0) para.pieces.push({ ...run, text: decode(xml.slice(textAt, t.at)) });
      if (t.close) textAt = -1;
    } else if (t.name === 'br' && !t.close) para.pieces.push({ text: '\n' });
  }
  return out;
}

// A picture's image block, its file kept to be written as <stem>-images/<file>; a linked or other image a notice.
function picture(s, rels, ctx, blocks) {
  const rel = rels.get(s.embed);
  const data = rel && !rel.external ? ctx.files.get(rel.file) : undefined;
  if (!data || !IMAGE.test(rel.file)) {
    ctx.drop(s.link !== undefined || rel?.external ? 'a linked (not embedded) image' : 'an image that is not png, jpeg, gif or webp', s.name);
    return;
  }
  if (!ctx.images.has(rel.file)) {
    const taken = new Set([...ctx.images.values()].map((i) => i.name));
    let name = `${ctx.stem}-images/${path.posix.basename(rel.file)}`;
    for (let n = 2; taken.has(name); n++) name = `${ctx.stem}-images/${n}-${path.posix.basename(rel.file)}`;
    ctx.images.set(rel.file, { name, data });
  }
  const px = (v) => Math.round(Number(v) / EMU_PER_PX);
  const size = s.size && px(s.size.cx) > 0 && px(s.size.cy) > 0 ? { width: px(s.size.cx), height: px(s.size.cy) } : {};
  blocks.push({ type: 'image', src: `./${ctx.images.get(rel.file).name}`, ...(s.descr ? { alt: s.descr } : {}), ...size });
}

/**
 * Deck `bytes` as { doc, notices, pictures } or { error }: pictures [{ name, data }] its embedded images, each
 * named `<stem>-images/<file>`. Hidden slides are left out (one notice) unless `hidden`; what else is left out is one
 * pptx_left_out notice per kind with its count and names; past the work budget the rest of the deck is left out.
 */
export function readPptx(bytes, { stem = 'deck', hidden = false, limits } = {}) {
  let files;
  try {
    files = new Map(unzip(bytes).map((e) => [e.name, e.data]));
  } catch (error) {
    return { error: error.message };
  }
  if (!files.has('ppt/presentation.xml')) return { error: 'not a PowerPoint deck: it has no ppt/presentation.xml' };
  const meter = meterFor(limits);
  const part = (name) => files.get(name)?.toString('utf8') ?? '';
  const left = new Map();
  // What is left out, by kind: how many, and the first few names.
  const drop = (what, name) => {
    const kind = left.get(what) ?? left.set(what, { count: 0, names: [] }).get(what);
    kind.count += 1;
    if (name && kind.names.length < 4) kind.names.push(name);
  };
  const ctx = { files, stem, images: new Map(), drop };
  const deck = relsOf('ppt/presentation.xml', part, meter);
  const slides = [];
  for (const t of tags(part('ppt/presentation.xml'), meter)) if (t.name === 'sldId' && !t.close) slides.push(deck.get(attrsOf(t.a)[':id'])?.file);
  // The file's own title (docProps/core.xml), when no title slide gives one.
  const core = part('docProps/core.xml');
  let docTitle;
  let at = -1;
  for (const t of tags(core, meter)) {
    if (t.name === 'title' && !t.close) at = t.self ? -1 : t.end;
    else if (t.name === 'title' && at >= 0 && docTitle === undefined) docTitle = decode(core.slice(at, t.at)).trim();
  }
  const blocks = [];
  const notices = [];
  const skipped = [];
  for (const [i, file] of slides.entries()) {
    if (!meter.spend(SLIDE_WORK)) break;
    if (!file || !files.has(file)) {
      ctx.drop('a slide the deck names but does not hold', `slide ${i + 1}`);
      continue;
    }
    const rels = relsOf(file, part, meter);
    const slide = readSlide(part(file), rels, ctx, meter);
    if (slide.hidden && !hidden) {
      skipped.push(i + 1);
      continue;
    }
    if (i === 0 && slide.center && slide.title?.length) docTitle = slide.titleText;
    else if (slide.title?.length) blocks.push({ type: 'heading', level: 2, content: slide.title });
    for (const b of slide.blocks) blocks.push(b);
    const notesFile = [...rels.values()].find((r) => /\/notesSlide$/.test(r.type) && r.file && files.has(r.file))?.file;
    const said = notesFile ? readSlide(part(notesFile), relsOf(notesFile, part, meter), ctx, meter, true).blocks : [];
    if (said.length) {
      const [lead, ...rest] = said[0].type === 'paragraph' ? said : [null, ...said];
      blocks.push({ type: 'callout', tone: 'info', title: 'Notes', content: lead?.content ?? [], ...(rest.length ? { slots: { body: rest } } : {}) });
    }
    if (meter.over) break;
  }
  if (meter.over) notices.push({ code: meter.limits.notice, rule: 'budget', path: `/blocks/${blocks.length}`, fix: "the deck passed the import's work budget: the slides after that were left out; split it" });
  if (skipped.length) notices.push({ code: 'pptx_hidden_left_out', path: '/blocks', count: skipped.length, fix: `${skipped.length} hidden slide${skipped.length === 1 ? '' : 's'} left out (slide ${skipped.slice(0, 5).join(', ')}${skipped.length > 5 ? ', …' : ''}); --hidden imports them` });
  for (const [what, { count, names }] of left) {
    const named = names.length ? `: ${names.slice(0, 3).join(', ')}${count > 3 ? ', …' : ''}` : '';
    notices.push({ code: 'pptx_left_out', path: '/blocks', count, fix: `${count} × ${what} left out${named}` });
  }
  const doc = importMeta({ ...(docTitle ? { title: docTitle } : {}), blocks });
  return { doc, notices, pictures: [...ctx.images.values()] };
}

/** `import deck.pptx -o doc.json [--hidden]`: write the doc and its images beside it; 0, or 2 when the deck cannot be read or written. */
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
