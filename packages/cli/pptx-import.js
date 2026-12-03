// SPDX-License-Identifier: Apache-2.0
// `import deck.pptx -o deck.json`: a PowerPoint deck as a doc. ppt/presentation.xml gives the slide order;
// each slide's title an h2 (a first title slide's the doc's title), its text frames paragraphs and lists,
// its tables, pictures (written beside the doc) and notes (an info callout titled Notes). zip.js unzips it
// with its caps, xml-read.js parses each part, and every part and every element read draws from the
// import's work meter (meterFor): once it is spent, the rest of the deck is left out with one notice.
// Nothing is fetched: an external relationship is only a link's address.

import path from 'node:path';
import { importMeta, meterFor } from '@portable-doc/text';
import { decode, inline, runDocx, safeHref } from './docx-import.js';
import { localName, parseXml } from './xml-read.js';
import { unzip } from './zip.js';

export const isPptx = (file) => typeof file === 'string' && /\.pptx$/i.test(file);

const IMAGE = /\.(?:png|jpe?g|gif|webp)$/i;
const EMU_PER_PX = 9525;
// What a slide and any element cost the meter beyond its part's bytes.
const SLIDE_WORK = 4096;
const TAG_WORK = 16;
const TITLE = new Set(['title', 'ctrTitle']);
const kids = (node, name) => (node?.children ?? []).filter((c) => localName(c.name) === name);
const child = (node, name) => kids(node, name)[0];
const attr = (node, name) => (node ? Object.entries(node.attrs).find(([k]) => localName(k) === name)?.[1] : undefined);
// A relationship id (r:id), not a plain id such as sldId's own.
const relId = (node) => (node ? Object.entries(node.attrs).find(([k]) => /:id$/.test(k))?.[1] : undefined);
const text = (value) => ({ type: 'text', value });

/** Each element under `node` (not itself), depth first, each charged TAG_WORK on the meter; none once it is spent. */
function* walk(node, meter, skip = () => false) {
  const stack = [...node.children].reverse();
  while (stack.length && meter.spend(TAG_WORK)) {
    const n = stack.pop();
    yield n;
    if (!skip(n)) for (let i = n.children.length - 1; i >= 0; i--) stack.push(n.children[i]);
  }
}
const first = (node, name, meter) => {
  for (const n of walk(node, meter)) if (localName(n.name) === name) return n;
};

// A paragraph's (a:p) text pieces with their marks and link: runs, fields and line breaks.
function pieces(p, ctx) {
  const out = [];
  for (const n of walk(p, ctx.meter)) {
    const name = localName(n.name);
    if (name === 'br') out.push({ text: '\n' });
    if (name !== 'r' && name !== 'fld') continue;
    const rPr = child(n, 'rPr');
    const rel = ctx.rels.get(relId(child(rPr, 'hlinkClick')));
    const href = rel?.external ? safeHref(rel.target) : null;
    if (rel && !href) ctx.drop('a link that is not http, https or mailto (its words kept)');
    const on = (k) => /^(?:1|true)$/.test(attr(rPr, k) ?? '');
    out.push({ text: decode(child(n, 't')?.text ?? ''), bold: on('b'), italic: on('i'), strike: /^(?:sng|dbl)Strike$/.test(attr(rPr, 'strike') ?? ''), href });
  }
  return out;
}

// A text body's (p:txBody) paragraphs as blocks into `blocks`: a bulleted paragraph (a body placeholder's unless
// buNone, any other's with buChar or buAutoNum) an item of a list nested by its lvl, the rest paragraphs.
function textBlocks(body, ctx, blocks, bullets) {
  let open = [];
  for (const p of kids(body, 'p')) {
    if (!ctx.meter.spend(TAG_WORK)) return;
    const pPr = child(p, 'pPr');
    const got = pieces(p, ctx);
    if (!got.map((x) => x.text).join('').trim()) continue;
    const numbered = !!child(pPr, 'buAutoNum');
    const listed = !child(pPr, 'buNone') && (bullets || numbered || !!child(pPr, 'buChar'));
    if (!listed) {
      open = [];
      blocks.push({ type: 'paragraph', content: inline(got) });
      continue;
    }
    const level = Math.min(Number(attr(pPr, 'lvl')) || 0, 8);
    while (open.length && open.at(-1).level > level) open.pop();
    let top = open.at(-1);
    if (!top || top.level < level || top.list.ordered !== (numbered || undefined)) {
      const container = top && top.level < level ? (top.list.items.at(-1).children ??= []) : top ? top.container : blocks;
      if (top && top.level === level) open.pop();
      const list = { type: 'list', ...(numbered ? { ordered: true } : {}), items: [] };
      container.push(list);
      open.push((top = { level, list, container }));
    }
    top.list.items.push({ content: inline(got) });
  }
}

// A table (a:tbl), its first row the head; a merged-over cell (hMerge, vMerge) empty.
function table(tbl, ctx) {
  const rows = kids(tbl, 'tr').map((tr) =>
    kids(tr, 'tc').map((tc) => {
      const content = [];
      if (attr(tc, 'hMerge') || attr(tc, 'vMerge')) return content;
      for (const p of kids(child(tc, 'txBody'), 'p')) {
        const words = inline(pieces(p, ctx));
        if (content.length && words.length) content.push(text('\n'));
        for (const w of words) content.push(w);
      }
      return content;
    }),
  );
  const width = rows.reduce((n, r) => Math.max(n, r.length), 0);
  if (!width || !ctx.meter.spend(rows.length * width * 64)) return null;
  const pad = (r) => [...r, ...Array.from({ length: width - r.length }, () => [])];
  return { type: 'table', head: pad(rows[0]), rows: rows.slice(1).map(pad) };
}

// A picture (p:pic) as an image block, its file kept to write as <stem>-images/<file>; null with a notice when it cannot be.
function picture(pic, ctx) {
  const rel = ctx.rels.get(attr(first(pic, 'blip', ctx.meter), 'embed'));
  const data = rel && !rel.external ? ctx.files.get(rel.file) : undefined;
  if (!data || !IMAGE.test(rel.file)) {
    ctx.drop(rel?.external ? 'a linked (not embedded) picture' : 'a picture that is not png, jpeg, gif or webp');
    return null;
  }
  if (!ctx.images.has(rel.file)) {
    const base = path.posix.basename(rel.file).replace(/[^\w.-]/g, '-');
    const taken = new Set([...ctx.images.values()].map((i) => i.name));
    let name = `${ctx.stem}-images/${base}`;
    for (let n = 2; taken.has(name); n++) name = `${ctx.stem}-images/${n}-${base}`;
    ctx.images.set(rel.file, { name, data });
  }
  const cNvPr = first(pic, 'cNvPr', ctx.meter);
  const ext = first(child(pic, 'spPr'), 'ext', ctx.meter);
  const px = (v) => Math.round(Number(v) / EMU_PER_PX);
  const size = px(attr(ext, 'cx')) > 0 && px(attr(ext, 'cy')) > 0 ? { width: px(attr(ext, 'cx')), height: px(attr(ext, 'cy')) } : {};
  const alt = (attr(cNvPr, 'descr') || '').trim();
  return { type: 'image', src: `./${ctx.images.get(rel.file).name}`, ...(alt ? { alt } : {}), ...size };
}

// A slide's (or notes slide's) shapes in order, groups opened, as { title, blocks }; `only` keeps the placeholders of that type.
function shapes(root, ctx, only) {
  const out = { title: null, words: '', ctr: false, blocks: [] };
  const tree = first(root, 'spTree', ctx.meter);
  const skip = (n) => ['sp', 'pic', 'graphicFrame', 'cxnSp', 'AlternateContent'].includes(localName(n.name));
  for (const n of tree ? walk(tree, ctx.meter, skip) : []) {
    const name = localName(n.name);
    const named = () => attr(first(n, 'cNvPr', ctx.meter), 'name') ?? name;
    if (name === 'AlternateContent') ctx.drop('a shape with alternate content (an add-in or equation)', named());
    if (name === 'cxnSp') ctx.drop('a connector', named());
    if (name === 'pic' && !only) {
      const image = picture(n, ctx);
      if (image) out.blocks.push(image);
    }
    if (name === 'graphicFrame' && !only) {
      const tbl = first(n, 'tbl', ctx.meter);
      const kind = attr(first(n, 'graphicData', ctx.meter), 'uri') ?? '';
      const t = tbl && table(tbl, ctx);
      if (t) out.blocks.push(t);
      else if (!tbl) ctx.drop(/chart/i.test(kind) ? 'a chart' : /diagram/i.test(kind) ? 'a SmartArt diagram' : 'an embedded object', named());
    }
    if (name !== 'sp') continue;
    const ph = first(child(n, 'nvSpPr'), 'ph', ctx.meter);
    const type = ph ? attr(ph, 'type') ?? 'body' : null;
    if (only && type !== only) continue;
    const body = child(n, 'txBody');
    const said = body ? kids(body, 'p').map((p) => pieces(p, ctx)).filter((w) => w.map((x) => x.text).join('').trim()) : [];
    if (!said.length) {
      if (!ph) ctx.drop('a shape with no text', named());
    } else if (TITLE.has(type) && out.title === null) {
      out.title = inline(said.flatMap((w, i) => (i ? [{ text: ' ' }, ...w] : w)));
      out.words = said.map((w) => w.map((x) => x.text).join('')).join(' ').replace(/\s+/g, ' ').trim();
      out.ctr = type === 'ctrTitle';
    } else textBlocks(body, ctx, out.blocks, !only && (type === 'body' || type === 'obj'));
  }
  return out;
}

/**
 * Deck `bytes` as { doc, notices, pictures } or { error }: pictures [{ name, data }] its embedded png, jpeg, gif
 * and webp pictures, each named `<stem>-images/<file>`. Hidden slides are left out unless `hidden`. `limits`: the
 * import's limits or work meter.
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
  const dropped = new Map();
  const drop = (what, name) => {
    const was = dropped.get(what) ?? { count: 0, names: [] };
    dropped.set(what, { count: was.count + 1, names: name && was.names.length < 5 ? [...was.names, name] : was.names });
  };
  const ctx = { files, stem, meter, images: new Map(), drop, rels: new Map() };
  // A part parsed after its bytes are charged; null when the meter is spent or the part is missing.
  const parse = (name) => {
    const data = files.get(name);
    return data && meter.spend(data.length) ? parseXml(data.toString('utf8').replace(/^﻿/, '')) : null;
  };
  const relsOf = (part) => {
    const rels = new Map();
    const root = parse(`${path.posix.dirname(part)}/_rels/${path.posix.basename(part)}.rels`);
    for (const r of root ? walk(root, meter) : []) {
      if (localName(r.name) !== 'Relationship') continue;
      const external = attr(r, 'TargetMode') === 'External';
      const target = attr(r, 'Target') ?? '';
      rels.set(r.attrs.Id, { external, target, type: attr(r, 'Type') ?? '', file: external ? undefined : target.startsWith('/') ? target.slice(1) : path.posix.normalize(`${path.posix.dirname(part)}/${target}`) });
    }
    return rels;
  };
  const blocks = [];
  let title;
  let hiddenLeft = 0;
  let part = 'ppt/presentation.xml';
  try {
    const deck = relsOf(part);
    const order = [];
    const pres = parse(part);
    for (const n of pres ? walk(pres, meter) : []) if (localName(n.name) === 'sldId' && deck.get(relId(n))?.file) order.push(deck.get(relId(n)).file);
    for (const [k, file] of order.entries()) {
      part = file;
      if (!meter.spend(SLIDE_WORK)) break;
      const slide = parse(file);
      if (!slide) continue;
      if (/^(?:0|false)$/.test(attr(slide, 'show') ?? '') && !hidden) {
        hiddenLeft++;
        continue;
      }
      ctx.rels = relsOf(file);
      const got = shapes(slide, ctx);
      if (k === 0 && got.ctr) title = got.words;
      else if (got.title) blocks.push({ type: 'heading', level: 2, content: got.title });
      for (const b of got.blocks) blocks.push(b);
      const notesFile = [...ctx.rels.values()].find((r) => r.type.endsWith('/notesSlide') && r.file)?.file;
      if (!notesFile) continue;
      part = notesFile;
      const notesRoot = parse(notesFile);
      if (!notesRoot) continue;
      ctx.rels = relsOf(notesFile);
      const notes = shapes(notesRoot, ctx, 'body').blocks;
      if (!notes.length) continue;
      const lead = notes[0].type === 'paragraph' ? notes.shift().content : [];
      blocks.push({ type: 'callout', tone: 'info', title: 'Notes', content: lead, ...(notes.length ? { slots: { body: notes } } : {}) });
    }
  } catch (error) {
    return { error: `${part}: ${error.message}` };
  }
  const notices = [...dropped].map(([what, { count, names }]) => ({ code: 'pptx_left_out', path: '/blocks', count, fix: `${count} × ${what} left out${names.length ? `: ${names.join(', ')}` : ''}` }));
  if (hiddenLeft) notices.push({ code: 'pptx_hidden_skipped', path: '/blocks', count: hiddenLeft, fix: `${hiddenLeft} hidden slide${hiddenLeft === 1 ? '' : 's'} left out; --hidden imports them` });
  if (meter.over) notices.push({ code: meter.limits.notice, rule: 'budget', path: `/blocks/${blocks.length}`, fix: `the deck passed the import's work budget at ${part}: the rest was left out; split it` });
  const doc = importMeta({ ...(title ? { title } : {}), blocks });
  return { doc, notices, pictures: [...ctx.images.values()] };
}

/** `import deck.pptx -o doc.json`: write the doc and its pictures beside it, as a Word file's are. */
export const runPptx = (file, output, opts, io) => runDocx(file, output, opts, io, readPptx, 'a PowerPoint deck');
