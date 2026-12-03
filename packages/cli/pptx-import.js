// SPDX-License-Identifier: Apache-2.0
// `import deck.pptx -o deck.json`: a PowerPoint deck as a doc. presentation.xml gives the slide order; each
// slide's title is an h2 (a first title slide's the doc's title), its text frames paragraphs and lists by
// level, its tables tables, its pictures image files beside the doc, its notes an info callout titled Notes.
// zip.js unzips it with its inflate caps; every tag of every part read draws from the import's work meter
// (meterFor), with no loop of its own outside it, and nothing but the file is read: links are only names.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor } from '@portable-doc/text';
import { writeDataImages } from './data-images.js';
import { withIds } from './import-ids.js';
import { UsageError, jsonText, readWords, sameFile, writeWords } from './shared.js';
import { shown } from './words.js';
import { unzip } from './zip.js';

export const isPptx = (file) => typeof file === 'string' && /\.pptx$/i.test(file);

// What a slide costs the meter beyond its tags, what a table cell does (import-work.js CELL_WORK) and what any
// tag does: 10,000 empty slides pass the budget.
const SLIDE_WORK = 4096;
const CELL = 64;
const TAG_WORK = 16;
const EMU_PER_PX = 9525;
const IMAGE = /\.(?:png|jpe?g|gif|webp)$/i;
// The tags read, prefix dropped; the name must end there, so <p:cNvSpPr> is never read as <p>.
const TAG = /<(\/?)(?:[\w.-]+:)?(sld|sldId|Relationship|sp|pic|graphicFrame|graphicData|cNvPr|ph|p|pPr|r|fld|rPr|hlinkClick|t|br|buNone|buChar|buAutoNum|blip|ext|tbl|tr|tc|chart|Fallback)(?=[\s/>])([^<>]*?)(\/?)>/g;
const ATTR = /(?<![\w:.-])([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const point = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '�');
const decode = (s) => s.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(amp|lt|gt|quot|apos));/g, (_, hex, dec, name) => (hex ? point(parseInt(hex, 16)) : dec ? point(Number(dec)) : ENTITY[name]));
const attrsOf = (s) => Object.fromEntries([...s.matchAll(ATTR)].map(([, k, d, q]) => [k.slice(k.indexOf(':') + 1), decode(d ?? q)]));
const yes = (v) => v === '1' || v === 'true';
const safeHref = (href) => (/^(?:https?:|mailto:)/i.test(href ?? '') ? href.trim() : null);
// Placeholders that repeat on every slide (date, footer, number) or show the slide in its notes.
const CHROME = new Set(['dt', 'ftr', 'sldNum', 'hdr', 'sldImg']);

/** Each tag of `text` as { close, name, a, self, at, end }, its bytes since the last tag and TAG_WORK (CELL for a table cell) spent on `meter` first; none once it is over. */
function* tags(text, meter) {
  let last = 0;
  for (const m of text.matchAll(TAG)) {
    if (!meter.spend(m.index + m[0].length - last + TAG_WORK + (m[2] === 'tc' && !m[1] ? CELL : 0))) return;
    last = m.index + m[0].length;
    yield { close: m[1] === '/', name: m[2], a: m[3], self: m[4] === '/', at: m.index, end: last };
  }
}

// A part's relationships, Id -> { target, external, type, file }: file the zip entry an internal one names.
function relsOf(files, part, meter) {
  const rels = new Map();
  const dir = path.posix.dirname(part);
  for (const t of tags(files.get(`${dir}/_rels/${path.posix.basename(part)}.rels`)?.toString('utf8') ?? '', meter)) {
    if (t.name !== 'Relationship' || t.close) continue;
    const a = attrsOf(t.a);
    const target = a.Target ?? '';
    const external = a.TargetMode === 'External';
    rels.set(a.Id, { target, external, type: a.Type ?? '', file: external ? undefined : target.startsWith('/') ? target.slice(1) : path.posix.normalize(`${dir}/${target}`) });
  }
  return rels;
}

// Text pieces as inline nodes: neighbours with the same marks and link joined, bold and italic as strong and em.
function inline(pieces) {
  const out = [];
  for (const p of pieces) {
    const last = out.at(-1);
    if (last && last.bold === p.bold && last.italic === p.italic && last.href === p.href) last.text += p.text;
    else if (p.text) out.push({ ...p });
  }
  return out.map((p) => {
    let node = { type: 'text', value: p.text };
    if (p.italic) node = { type: 'em', children: [node] };
    if (p.bold) node = { type: 'strong', children: [node] };
    return p.href ? { type: 'link', href: p.href, children: [node] } : node;
  });
}

// A text frame's paragraphs as blocks: a bulleted one (or, in a body placeholder, any not marked buNone, or one
// indented) an item of a list at its level, nested in the item above it; the rest paragraphs.
function frameBlocks(paras, bulleted) {
  const blocks = [];
  const open = [];
  for (const p of paras) {
    if (!p.pieces.map((x) => x.text).join('').trim()) continue;
    const content = inline(p.pieces);
    const listed = p.bullet === 'char' || p.bullet === 'num' || (p.bullet !== 'none' && (bulleted || p.level > 0));
    if (!listed) {
      open.length = 0;
      blocks.push({ type: 'paragraph', content });
      continue;
    }
    while (open.length && open.at(-1).level > p.level) open.pop();
    let top = open.at(-1);
    if (!top || top.level < p.level) {
      const list = { type: 'list', ...(p.bullet === 'num' ? { ordered: true } : {}), items: [] };
      (top ? (top.list.items.at(-1).children ??= []) : blocks).push(list);
      open.push((top = { level: p.level, list }));
    }
    top.list.items.push({ content });
  }
  return blocks;
}

/**
 * One slide (or notes) part's shapes in order, read in one pass over its tags: [{ kind, name, ph, paras, embed,
 * descr, size, table, chart }] and `hidden`. Group shapes add nothing of their own; their shapes are read in turn.
 */
function readShapes(xml, rels, meter, drop) {
  const shapes = [];
  let hidden = false;
  let shape = null;
  let para = null;
  let run = null;
  let cell = null;
  let row = null;
  let textAt = null;
  let fallback = 0;
  for (const t of tags(xml, meter)) {
    const opens = !t.close;
    if (t.name === 'Fallback') fallback = Math.max(0, fallback + (t.self ? 0 : opens ? 1 : -1));
    if (fallback) continue;
    const a = opens ? attrsOf(t.a) : {};
    if (t.name === 'sld' && opens) hidden = a.show === '0' || a.show === 'false';
    else if (['sp', 'pic', 'graphicFrame'].includes(t.name)) {
      if (opens && !t.self) shapes.push((shape = { kind: t.name, name: '', ph: undefined, paras: [] }));
      else if (!opens) shape = null;
    } else if (!shape) continue;
    else if (t.name === 'cNvPr' && opens && !shape.name) Object.assign(shape, { name: a.name ?? '', descr: (a.descr || a.title || '').trim() });
    else if (t.name === 'ph' && opens) shape.ph = a.type ?? 'body';
    else if (t.name === 'blip' && opens && shape.kind === 'pic') shape.embed ??= a.embed;
    else if (t.name === 'ext' && opens && shape.kind === 'pic' && a.cx !== undefined) shape.size ??= { width: Math.round(Number(a.cx) / EMU_PER_PX), height: Math.round(Number(a.cy) / EMU_PER_PX) };
    else if ((t.name === 'graphicData' && /chart/i.test(a.uri ?? '')) || (t.name === 'chart' && opens)) shape.chart = true;
    else if (t.name === 'tbl' && opens) shape.table = [];
    else if (t.name === 'tr' && shape.table) row = opens && !t.self ? shape.table[shape.table.push([]) - 1] : null;
    else if (t.name === 'tc' && row) {
      if (opens) row.push((cell = []));
      if (!opens || t.self) cell = null;
    } else if (t.name === 'p' && opens && !t.self) para = { level: 0, bullet: undefined, pieces: [] };
    else if (t.name === 'p' && para) {
      (cell ?? shape.paras).push(para);
      para = null;
    } else if (!para) continue;
    else if (t.name === 'pPr' && opens) para.level = Math.min(8, Math.max(0, Number(a.lvl) || 0));
    else if (/^bu/.test(t.name) && opens) para.bullet = { buNone: 'none', buChar: 'char', buAutoNum: 'num' }[t.name];
    else if ((t.name === 'r' || t.name === 'fld') && opens) run = {};
    else if (t.name === 'r' || t.name === 'fld') run = null;
    else if (t.name === 'rPr' && opens && run) Object.assign(run, { bold: yes(a.b), italic: yes(a.i) });
    else if (t.name === 'hlinkClick' && opens && run) {
      const rel = rels.get(a.id);
      const href = rel?.external ? safeHref(rel.target) : null;
      if (href) run.href = href;
      else drop('a link that is not http, https or mailto (its words kept)');
    } else if (t.name === 'br' && opens) para.pieces.push({ text: '\n' });
    else if (t.name === 't' && opens) textAt = t.self ? null : t.end;
    else if (t.name === 't' && textAt !== null) {
      para.pieces.push({ ...(run ?? {}), text: decode(xml.slice(textAt, t.at)) });
      textAt = null;
    }
  }
  return { shapes, hidden };
}

const words = (paras) => paras.flatMap((p) => p.pieces.map((x) => x.text)).join('').replace(/\s+/g, ' ').trim();

/**
 * Deck `bytes` as { doc, notices, pictures } or { error }: pictures [{ name, data }] the images, each named
 * `<stem>-images/<file>` and pointed at by its image block. Hidden slides are skipped unless `hidden`.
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
    const d = dropped.get(what) ?? dropped.set(what, { count: 0, names: [] }).get(what);
    d.count++;
    if (name && d.names.length < 5) d.names.push(name);
  };
  const deck = relsOf(files, 'ppt/presentation.xml', meter);
  const order = [];
  for (const t of tags(files.get('ppt/presentation.xml').toString('utf8'), meter)) if (t.name === 'sldId' && !t.close) order.push(deck.get(attrsOf(t.a).id)?.file);
  const blocks = [];
  const notices = [];
  const images = new Map();
  const skipped = [];
  let title;
  const spent = (n, what) => notices.push({ code: meter.limits.notice, rule: 'budget', path: `/blocks/${blocks.length}`, fix: `slide ${n + 1} passed the import's work budget: ${what} left out; split the deck` });
  for (const [n, file] of order.entries()) {
    if (meter.over || !meter.spend(SLIDE_WORK)) {
      spent(n, `it and the ${order.length - n - 1} after it were`);
      break;
    }
    if (!file || !files.has(file)) {
      drop('a slide the deck lists but does not hold');
      continue;
    }
    const rels = relsOf(files, file, meter);
    const slide = readShapes(files.get(file).toString('utf8'), rels, meter, drop);
    if (slide.hidden && !hidden) {
      skipped.push(n + 1);
      continue;
    }
    const heading = slide.shapes.find((s) => s.ph === 'title' || s.ph === 'ctrTitle');
    const said = heading ? words(heading.paras) : '';
    const body = [];
    for (const s of slide.shapes) {
      if (s === heading || CHROME.has(s.ph)) continue;
      if (s.kind === 'sp') {
        const got = frameBlocks(s.paras, s.ph === 'body' || s.ph === 'obj');
        for (const b of got) body.push(b);
        if (!got.length) drop('a shape with no text', s.name);
      } else if (s.kind === 'pic') {
        const rel = rels.get(s.embed);
        const data = rel && !rel.external ? files.get(rel.file) : undefined;
        if (!data || !IMAGE.test(rel.file)) {
          drop(rel?.external ? 'a linked (not embedded) picture' : 'a picture that is not png, jpeg, gif or webp', s.name);
          continue;
        }
        if (!images.has(rel.file)) {
          // The entry's own name, kept to letters, digits, dot and dash, so the file lands in <stem>-images/ and nowhere else.
          const base = path.posix.basename(rel.file).replace(/[^\w.-]/g, '-');
          const taken = new Set([...images.values()].map((i) => i.name));
          let name = `${stem}-images/${base}`;
          for (let k = 2; taken.has(name); k++) name = `${stem}-images/${k}-${base}`;
          images.set(rel.file, { name, data });
        }
        const size = s.size?.width > 0 && s.size?.height > 0 ? s.size : {};
        body.push({ type: 'image', src: `./${images.get(rel.file).name}`, ...(s.descr ? { alt: s.descr } : {}), ...size });
      } else if (s.table?.length) {
        const width = s.table.reduce((w, r) => Math.max(w, r.length), 0);
        // The cells a short row is padded with are charged too, so a ragged table never builds past the budget.
        if (!meter.spend(s.table.reduce((k, r) => k + width - r.length, 0) * CELL)) break;
        const cells = s.table.map((r) => [...r, ...Array(width - r.length).fill([])].map((c) => inline(c.flatMap((p, i) => (i ? [{ text: '\n' }, ...p.pieces] : p.pieces)))));
        if (width) body.push({ type: 'table', head: cells[0], rows: cells.slice(1) });
      } else drop(s.chart ? 'a chart' : 'an object (SmartArt, media or an embedded file)', s.name);
    }
    if (n === 0 && heading?.ph === 'ctrTitle' && said) title = said;
    else if (said) blocks.push({ type: 'heading', level: 2, content: inline(heading.paras.flatMap((p, i) => (i ? [{ text: ' ' }, ...p.pieces] : p.pieces))) });
    for (const b of body) blocks.push(b);
    const notesFile = [...rels.values()].find((r) => r.type.endsWith('/notesSlide') && !r.external)?.file;
    if (notesFile && files.has(notesFile)) {
      const notes = readShapes(files.get(notesFile).toString('utf8'), relsOf(files, notesFile, meter), meter, drop);
      const said = notes.shapes.filter((s) => s.ph === 'body').flatMap((s) => frameBlocks(s.paras, false));
      // The first paragraph is the callout's words, the rest (or all, when a list comes first) its body.
      const lead = said[0]?.type === 'paragraph' ? said.shift().content : [];
      if (lead.length || said.length) blocks.push({ type: 'callout', tone: 'info', title: 'Notes', content: lead, ...(said.length ? { slots: { body: said } } : {}) });
    }
    if (meter.over) {
      spent(n, n + 1 < order.length ? `the rest of it and the ${order.length - n - 1} after it were` : 'the rest of it was');
      break;
    }
  }
  if (skipped.length) notices.push({ code: 'pptx_hidden_skipped', path: '/blocks', count: skipped.length, fix: `${skipped.length} hidden slide${skipped.length === 1 ? '' : 's'} skipped (${skipped.slice(0, 10).join(', ')}${skipped.length > 10 ? ', …' : ''}); --hidden imports them` });
  for (const [what, { count, names }] of dropped) notices.push({ code: 'pptx_left_out', path: '/blocks', count, fix: `${count} × ${what} left out${names.length ? `: ${names.join(', ')}${count > names.length ? ', …' : ''}` : ''}` });
  return { doc: importMeta({ title: title ?? stem, blocks }), notices, pictures: [...images.values()] };
}

/** `import deck.pptx -o doc.json`: write the doc and its images beside it; 0, or 2 when the file cannot be read or written. */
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
    got = readPptx(fs.readFileSync(file), { stem: path.basename(output, path.extname(output)), hidden: opts.hidden });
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
