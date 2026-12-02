// SPDX-License-Identifier: Apache-2.0
// A Word file (.docx) as a doc: Title and Heading1 to Heading6 styles (or outline levels) as the title and
// headings, numbered and bulleted paragraphs as nested lists, tables, links, bold, italic, strike and monospace
// runs as marks, pictures as image blocks. Other content keeps its text; what is dropped is one notice each.
// `import file.docx` uses it; unzip.js opens the file.

import fs from 'node:fs';
import path from 'node:path';
import { withIds } from './import-ids.js';
import { readWords, writeWords } from './shared.js';
import { unzip } from './unzip.js';

const ENT = Object.assign(Object.create(null), { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" });
const point = (n) => (n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] !== '#' ? ENT[e] ?? m : point(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))));

/** XML text as a tree of { name, attrs, kids }, text as strings in kids. Throws on unbalanced or too deep XML. */
export function parseXml(text) {
  const root = { name: '', attrs: {}, kids: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<(\/?)([^\s/>]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  for (const m of text.matchAll(re)) {
    const top = stack.at(-1);
    if (m[1] !== undefined) top.kids.push(m[1]);
    else if (m[6] !== undefined) top.kids.push(decode(m[6]));
    else if (m[3] === undefined) continue;
    else if (m[2]) {
      if (top.name !== m[3]) throw new Error(`</${m[3]}> closes <${top.name}>`);
      stack.pop();
    } else {
      const el = { name: m[3], attrs: {}, kids: [] };
      for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) el.attrs[a[1]] = decode(a[2] ?? a[3]);
      top.kids.push(el);
      if (!m[5]) stack.push(el);
      if (stack.length > 200) throw new Error('XML nested past 200 levels');
    }
  }
  if (stack.length > 1) throw new Error(`<${stack.at(-1).name}> is never closed`);
  return root;
}

const NONE = { name: '', attrs: {}, kids: [] };
const kids = (el, name) => (el ?? NONE).kids.filter((k) => typeof k === 'object' && (name === undefined || k.name === name));
const kid = (el, name) => kids(el, name)[0];
const all = (el, name, out = []) => {
  for (const k of kids(el)) (k.name === name ? out.push(k) : 0, all(k, name, out));
  return out;
};
const val = (el, name) => kid(el, name)?.attrs['w:val'];
const on = (el) => !!el && !/^(?:0|false|off|none)$/.test(el.attrs['w:val'] ?? '1');
const int = (s, d) => (/^-?\d+$/.test(s ?? '') ? Number(s) : d);
const own = (el) => el.kids.filter((k) => typeof k === 'string').join('');
const textOf = (el) => all(el, 'w:t').map(own).join('');
const safeHref = (h) => (/^(?:https?|mailto):/i.test(h ?? '') ? h : null);
const MONO = /mono|courier|consolas|menlo|monaco|lucida console|inconsolata|fira code|source code/i;
const IMAGE = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg']);
// Run content dropped, by element: one notice each.
const DROPPED = Object.assign(Object.create(null), { 'w:footnoteReference': 'a footnote', 'w:endnoteReference': 'an endnote', 'w:commentReference': 'a comment', 'w:object': 'an embedded object', 'w:pict': 'a legacy drawing' });

// A run's own marks, each true or false when set.
function marksOf(rPr) {
  const m = {};
  for (const [mark, names] of [['bold', ['w:b']], ['italic', ['w:i']], ['strike', ['w:strike', 'w:dstrike']]]) for (const n of names) if (kid(rPr, n)) m[mark] = m[mark] || on(kid(rPr, n));
  const font = kid(rPr, 'w:rFonts');
  const name = font?.attrs['w:ascii'] ?? font?.attrs['w:hAnsi'];
  if (name !== undefined) m.code = MONO.test(name);
  return m;
}

// A relationships part as a Map of id to { type, target, external }, targets resolved from `dir`.
function relsOf(root, dir) {
  const map = new Map();
  for (const r of all(root, 'Relationship')) {
    const external = r.attrs.TargetMode === 'External';
    const t = r.attrs.Target ?? '';
    map.set(r.attrs.Id, { type: r.attrs.Type ?? '', external, target: external ? t : path.posix.normalize(t.startsWith('/') ? t.slice(1) : path.posix.join(dir, t)) });
  }
  return map;
}

/**
 * Docx `bytes` as { doc, notices, media }. Pictures become image blocks at `./<images>/imageN.ext` with their bytes
 * in media, [{ name, data }]; without `images` each is dropped with a notice. Throws when the file cannot be read.
 */
export function readDocx(bytes, { images = null } = {}) {
  const files = unzip(bytes);
  const xml = (name) => (files.has(name) ? parseXml(files.get(name).toString('utf8').replace(/^\ufeff/, '')) : null);
  const main = [...relsOf(xml('_rels/.rels'), '').values()].find((r) => r.type.endsWith('/officeDocument'))?.target ?? 'word/document.xml';
  const document = xml(main);
  if (!document) throw new Error('not a Word file: it has no document part');
  const dir = path.posix.dirname(main);
  const rels = relsOf(xml(`${dir}/_rels/${path.posix.basename(main)}.rels`), dir);
  const partOf = (kind, file) => xml([...rels.values()].find((r) => r.type.endsWith(`/${kind}`))?.target ?? `${dir}/${file}`);

  const styleEls = new Map(all(partOf('styles', 'styles.xml'), 'w:style').map((s) => [s.attrs['w:styleId'], s]));
  const memo = new Map();
  const style = (id, depth = 0) => {
    const s = styleEls.get(id);
    if (!s || depth > 20) return {};
    if (memo.has(id)) return memo.get(id);
    const base = style(val(s, 'w:basedOn'), depth + 1);
    const key = (val(s, 'w:name') ?? id ?? '').toLowerCase();
    const pPr = kid(s, 'w:pPr');
    const outline = int(val(pPr, 'w:outlineLvl'), 9);
    const h = /^heading ?([1-6])$/.exec(key)?.[1];
    const numPr = kid(pPr, 'w:numPr');
    const info = {
      level: key === 'title' ? 'title' : h ? Number(h) : outline < 6 ? outline + 1 : base.level,
      num: numPr ? { numId: val(numPr, 'w:numId'), ilvl: val(numPr, 'w:ilvl') } : base.num,
      marks: { ...base.marks, ...marksOf(kid(s, 'w:rPr')), ...(/\bcode\b|verbatim|source text/.test(key) ? { code: true } : {}) },
    };
    memo.set(id, info);
    return info;
  };

  const levels = new Map(); // numId -> Map ilvl -> { ordered, start }
  const numbering = partOf('numbering', 'numbering.xml');
  const abstract = new Map(kids(numbering, 'w:abstractNum').map((a) => [a.attrs['w:abstractNumId'], kids(a, 'w:lvl')]));
  for (const n of kids(numbering, 'w:num')) {
    const lv = new Map((abstract.get(val(n, 'w:abstractNumId')) ?? []).map((l) => [int(l.attrs['w:ilvl'], 0), { ordered: !['bullet', 'none'].includes(val(l, 'w:numFmt') ?? 'decimal'), start: int(val(l, 'w:start'), 1) }]));
    for (const o of kids(n, 'w:lvlOverride')) {
      const il = int(o.attrs['w:ilvl'], 0);
      if (val(o, 'w:startOverride') !== undefined) lv.set(il, { ordered: true, ...lv.get(il), start: int(val(o, 'w:startOverride'), 1) });
    }
    levels.set(n.attrs['w:numId'], lv);
  }

  const blocks = [];
  const notices = [];
  const media = [];
  const written = new Map();
  let title;
  let at = 0; // the body element read, counted from 1: a notice's line
  let lists = []; // the open lists, outermost first: { level, ordered, numId, block }
  const counters = new Map(); // numId:ilvl -> the next number
  const push = (block) => (lists = [], blocks.push(block));

  // A paragraph's runs as segments { text, marks, href }; pictures into ctx.pics, what is dropped into ctx.dropped.
  function inline(el, ctx, href = null, out = []) {
    for (const k of kids(el)) {
      if (k.name === 'w:r') run(k, ctx, href, out);
      else if (k.name === 'w:hyperlink') {
        const rel = rels.get(k.attrs['r:id']);
        const h = rel ? safeHref(rel.target) : null;
        if (!h && !href) ctx.dropped.push(`a link to ${rel ? rel.target : `#${k.attrs['w:anchor'] ?? ''}`}: its text kept`);
        inline(k, ctx, href ?? h, out);
      } else if (k.name === 'w:fldSimple') inline(k, ctx, href ?? safeHref(/HYPERLINK\s+"([^"]+)"/.exec(k.attrs['w:instr'] ?? '')?.[1]), out);
      else if (k.name === 'm:r') out.push({ text: all(k, 'm:t').map(own).join(''), marks: '', href });
      else if (!['w:pPr', 'w:del', 'w:moveFrom'].includes(k.name)) inline(k, ctx, href, out);
    }
    return out;
  }

  function run(r, ctx, href, out) {
    const rPr = kid(r, 'w:rPr');
    const m = { ...style(val(rPr, 'w:rStyle')).marks, ...marksOf(rPr) };
    const marks = `${m.bold ? 'b' : ''}${m.italic ? 'i' : ''}${m.strike ? 's' : ''}${m.code ? 'c' : ''}`;
    const add = (text) => out.push({ text, marks, href });
    const each = (el) => {
      for (const k of kids(el)) {
        if (k.name === 'w:t') add(own(k));
        else if (k.name === 'w:tab') add('\t');
        else if (k.name === 'w:cr' || (k.name === 'w:br' && !['page', 'column'].includes(k.attrs['w:type']))) add('\n');
        else if (k.name === 'w:noBreakHyphen') add('-');
        else if (k.name === 'w:drawing') picture(k, ctx, add);
        else if (k.name === 'mc:AlternateContent') each(kid(k, 'mc:Choice') ?? kid(k, 'mc:Fallback'));
        else if (DROPPED[k.name]) (ctx.dropped.push(`${DROPPED[k.name]}${textOf(k) ? ': its text kept' : ''}`), add(textOf(k)));
      }
    };
    each(r);
  }

  function picture(d, ctx, add) {
    const blip = all(d, 'a:blip')[0];
    const pr = all(d, 'wp:docPr')[0]?.attrs ?? {};
    const alt = pr.descr || pr.title || '';
    const rel = rels.get(blip?.attrs['r:embed']);
    const ext = /\.(\w+)$/.exec(rel?.target ?? '')?.[1].toLowerCase() ?? '';
    if (!blip) return (ctx.dropped.push(`a drawing that is not a picture${textOf(d) ? ': its text kept' : ''}`), add(textOf(d)));
    if (!rel || rel.external || !files.has(rel.target) || !IMAGE.has(ext)) return ctx.dropped.push(`an image${alt ? ` (${alt})` : ''}: not a png, jpeg, gif, webp or svg in the file`);
    if (!images) return ctx.dropped.push(`an image${alt ? ` (${alt})` : ''}: give -o to write images next to the doc`);
    if (!written.has(rel.target)) {
      written.set(rel.target, `image${written.size + 1}.${ext}`);
      media.push({ name: written.get(rel.target), data: files.get(rel.target) });
    }
    const size = all(d, 'wp:extent')[0]?.attrs ?? {};
    const [width, height] = [size.cx, size.cy].map((v) => Math.round(int(v, 0) / 9525));
    ctx.pics.push({ type: 'image', src: `./${images}/${written.get(rel.target)}`, ...(alt ? { alt } : {}), ...(width > 0 && height > 0 ? { width, height } : {}) });
  }

  // Segments as inline nodes: neighbours with the same marks and link joined, marks as strong, em, strikethrough, code.
  function nodes(segs) {
    const out = [];
    let prev = null;
    for (const s of segs.filter((x) => x.text)) {
      if (prev && prev.marks === s.marks && prev.href === s.href) {
        prev.node.value += s.text;
        continue;
      }
      const leaf = { type: s.marks.includes('c') ? 'code' : 'text', value: s.text };
      let node = leaf;
      for (const [c, type] of [['s', 'strikethrough'], ['i', 'em'], ['b', 'strong']]) if (s.marks.includes(c)) node = { type, children: [node] };
      const last = out.at(-1);
      if (s.href && last?.type === 'link' && last.href === s.href) last.children.push(node);
      else out.push(s.href ? { type: 'link', href: s.href, children: [node] } : node);
      prev = { marks: s.marks, href: s.href, node: leaf };
    }
    return out;
  }
  const hasText = (segs) => segs.some((s) => s.text.trim());
  const report = (ctx) => {
    for (const fix of ctx.dropped) notices.push({ code: 'docx_dropped', path: `/blocks/${Math.max(0, blocks.length - 1)}`, line: at, fix });
    for (const pic of ctx.pics) push(pic);
  };

  function item(num, content) {
    const level = Math.min(Math.max(int(num.ilvl, 0), 0), 8);
    const { ordered, start } = levels.get(num.numId)?.get(level) ?? { ordered: false, start: 1 };
    for (const key of counters.keys()) if (key.startsWith(`${num.numId}:`) && Number(key.split(':')[1]) > level) counters.delete(key);
    const key = `${num.numId}:${level}`;
    const n = counters.get(key) ?? start;
    counters.set(key, n + 1);
    while (lists.length && lists.at(-1).level > level) lists.pop();
    const top = lists.at(-1);
    if (!top || top.level < level || top.ordered !== ordered || top.numId !== num.numId) {
      if (top?.level === level) lists.pop();
      const block = { type: 'list', ordered, ...(ordered && n !== 1 ? { start: n } : {}), items: [] };
      const parent = lists.at(-1)?.block.items.at(-1);
      if (parent) (parent.children ??= []).push(block);
      else blocks.push(block);
      lists.push({ level, ordered, numId: num.numId, block });
    }
    lists.at(-1).block.items.push({ content });
  }

  function paragraph(p) {
    const pPr = kid(p, 'w:pPr');
    const s = style(val(pPr, 'w:pStyle'));
    const outline = int(val(pPr, 'w:outlineLvl'), 9);
    const level = outline < 6 ? outline + 1 : s.level;
    const numPr = kid(pPr, 'w:numPr');
    const num = numPr ? { numId: val(numPr, 'w:numId'), ilvl: val(numPr, 'w:ilvl') } : s.num;
    const ctx = { pics: [], dropped: [] };
    const segs = inline(p, ctx);
    if (!hasText(segs)) {
      if (ctx.pics.length || ctx.dropped.length) lists = [];
    } else if (level === 'title' && title === undefined) title = segs.map((x) => x.text).join('').trim();
    else if (level) push({ type: 'heading', level: level === 'title' ? 1 : level, content: nodes(segs) });
    else if (num?.numId && num.numId !== '0') item(num, nodes(segs));
    else push({ type: 'paragraph', content: nodes(segs) });
    report(ctx);
  }

  function table(t) {
    const ctx = { pics: [], dropped: [] };
    const rows = kids(t, 'w:tr').map((tr) => ({
      head: on(kid(kid(tr, 'w:trPr'), 'w:tblHeader')),
      cells: kids(tr, 'w:tc').map((tc) => nodes(all(tc, 'w:p').flatMap((p, i) => [...(i ? [{ text: '\n', marks: '', href: null }] : []), ...inline(p, ctx)]))),
    }));
    if (rows.length) push(rows[0].head ? { type: 'table', head: rows[0].cells, rows: rows.slice(1).map((r) => r.cells) } : { type: 'table', rows: rows.map((r) => r.cells) });
    report(ctx);
  }

  function body(el) {
    for (const k of kids(el)) {
      if (k.name === 'w:p') (at++, paragraph(k));
      else if (k.name === 'w:tbl') (at++, table(k));
      else if (['w:sdt', 'w:sdtContent', 'w:customXml', 'w:ins', 'w:moveTo'].includes(k.name)) body(k);
      else if (!/Start$|End$|^w:(?:sectPr|proofErr|del|moveFrom|sdtPr|sdtEndPr)$/.test(k.name) && textOf(k).trim()) (at++, push({ type: 'paragraph', content: [{ type: 'text', value: textOf(k) }] }));
    }
  }
  body(kid(kid(document, 'w:document'), 'w:body'));
  return { doc: { ...(title ? { title } : {}), blocks }, notices, media };
}

/**
 * The .docx `file` as { doc, notices }, or { failure: { kind, message } }. With `out` (the doc's file), pictures
 * go in a folder beside it named for it (guide.json: guide-images/), written when `write` is set.
 */
export function importDocx(file, { out, ids = false, write = false } = {}) {
  let bytes;
  try {
    bytes = fs.readFileSync(file);
  } catch (error) {
    return { failure: { kind: 'read', message: readWords(error) } };
  }
  const folder = out === undefined ? null : `${path.basename(out, path.extname(out))}-images`;
  let got;
  try {
    got = readDocx(bytes, { images: folder });
  } catch (error) {
    return { failure: { kind: 'read', message: error.message } };
  }
  try {
    for (const m of write ? got.media : []) {
      fs.mkdirSync(path.join(path.dirname(out), folder), { recursive: true });
      fs.writeFileSync(path.join(path.dirname(out), folder, m.name), m.data);
    }
  } catch (error) {
    return { failure: { kind: 'write', message: `cannot write: ${writeWords(error)}` } };
  }
  return ids ? withIds(got.doc, got.notices) : { doc: got.doc, notices: got.notices };
}
